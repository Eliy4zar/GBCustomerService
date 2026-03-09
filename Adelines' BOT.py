from pyspark.sql import functions as F
from pyspark.sql.window import Window
from pyspark.sql.types import TimestampType
from notebookutils import mssparkutils
import pyodbc
from datetime import datetime

# Note: In managed Spark environments (Synapse/Fabric), 'spark' is pre-initialized
# Do NOT call SparkSession.builder.getOrCreate() - it will cause "Promise already completed" error

# Azure SQL Connection Configuration
sql_server = "azstgd01v.database.windows.net"
sql_database = "StagingDB"
sql_user = "gbsqladmin"
sql_password = "GBSql@dmin"  # Move to Key Vault in production

# JDBC URL
jdbc_url = f"jdbc:sqlserver://{sql_server}:1433;database={sql_database};user={sql_user}@azstgdb01v;password={sql_password};encrypt=true;trustServerCertificate=false;hostNameInCertificate=*.database.windows.net;loginTimeout=30;"

# JDBC properties
jdbc_props = {
    "user": sql_user,
    "password": sql_password,
    "driver": "com.microsoft.sqlserver.jdbc.SQLServerDriver"
}


def table_exists(sql_table, target_schema="dbo"):
    """Check if table exists in Azure SQL Database"""
    try:
        test_query = f"SELECT TOP 1 * FROM {target_schema}.{sql_table}"
        df = (
            spark.read.format("jdbc")
            .option("url", jdbc_url)
            .option("query", test_query)
            .options(**jdbc_props)
            .load()
        )
        return True
    except Exception as e:
        print(f"Table {sql_table} does not exist or is not accessible")
        return False


def get_last_sync_date(table_name):
    """Get last sync date from SyncLog table"""
    try:
        query = f"""
            SELECT MAX(LastSyncDate) as LastSyncDate 
            FROM dbo.SyncLog 
            WHERE TableName = '{table_name}' AND Status = 'SUCCESS'
        """
        df = (
            spark.read.format("jdbc")
            .option("url", jdbc_url)
            .option("query", query)
            .options(**jdbc_props)
            .load()
        )
        result = df.collect()
        if result and result[0]["LastSyncDate"]:
            return result[0]["LastSyncDate"]
        return None
    except Exception as e:
        print(f"Could not get last sync date: {str(e)}")
        return None


def execute_sql(sql):
    """Execute arbitrary SQL on Azure SQL using pyodbc"""
    conn_str = (
        f"DRIVER={{ODBC Driver 18 for SQL Server}};"
        f"SERVER={sql_server};"
        f"DATABASE={sql_database};"
        f"UID={sql_user};"
        f"PWD={sql_password};"
        f"Encrypt=yes;"
        f"TrustServerCertificate=no;"
        f"Connection Timeout=30;"
    )
    try:
        conn = pyodbc.connect(conn_str)
        cursor = conn.cursor()
        cursor.execute(sql)
        conn.commit()
        print("SQL executed successfully")
    except Exception as e:
        print(f"Error executing SQL: {str(e)}")
        raise
    finally:
        if 'conn' in locals():
            conn.close()


def log_sync(table_name, status, records_processed, sync_start, sync_end, error_msg=None):
    """Log sync operation to SyncLog table"""
    error_escaped = error_msg.replace("'", "''") if error_msg else None
    sql = f"""
        INSERT INTO dbo.SyncLog (TableName, Status, RecordsProcessed, SyncStartDate, SyncEndDate, LastSyncDate, ErrorMessage)
        VALUES ('{table_name}', '{status}', {records_processed}, '{sync_start}', '{sync_end}', '{sync_end}', {f"'{error_escaped}'" if error_escaped else 'NULL'})
    """
    try:
        execute_sql(sql)
    except Exception as e:
        print(f"Warning: Could not log sync: {str(e)}")


# =============================================================================
# STEP 0: Create SyncLog table if not exists
# =============================================================================
print("=" * 60)
print("STEP 0: Ensuring SyncLog table exists")
print("=" * 60)

create_synclog_sql = """
IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'dbo.SyncLog') AND type = 'U')
BEGIN
    CREATE TABLE dbo.SyncLog (
        SyncLogId INT IDENTITY(1,1) PRIMARY KEY,
        TableName NVARCHAR(255) NOT NULL,
        Status NVARCHAR(50) NOT NULL,
        RecordsProcessed INT,
        SyncStartDate DATETIME2,
        SyncEndDate DATETIME2,
        LastSyncDate DATETIME2,
        ErrorMessage NVARCHAR(MAX),
        CreatedDate DATETIME2 DEFAULT GETDATE()
    );
    CREATE INDEX IX_SyncLog_TableName ON dbo.SyncLog(TableName, Status, LastSyncDate);
END
"""
execute_sql(create_synclog_sql)
print("SyncLog table ready")


# =============================================================================
# STEP 1: Load source tables from Fabric Lakehouse
# =============================================================================
print("=" * 60)
print("STEP 1: Loading source tables from Fabric Lakehouse")
print("=" * 60)

# Get last sync dates
last_sync_customer_service = get_last_sync_date("GBCustomerService")
last_sync_vehicle_service = get_last_sync_date("GBVehicleNextService")

print(f"Last sync for GBCustomerService: {last_sync_customer_service}")
print(f"Last sync for GBVehicleNextService: {last_sync_vehicle_service}")

# Determine sync mode
target_exists = table_exists("GBCustomerService")
is_first_load = last_sync_customer_service is None
is_full_refresh = is_first_load or not target_exists

if is_full_refresh:
    print("=" * 60)
    print("FULL REFRESH MODE: Loading OPTIMIZED records (5-year history)")
    print("=" * 60)

    # ==========================================================================
    # OPTIMIZED: Load only records needed by chatbot
    # - CLOSED SERVICE/REPAIR records from last 5 years (for history)
    # - INITIATED SERVICE records (for next service scheduling)
    # - Recent in-progress work (for current mileage)
    # - Open/pending work orders (for outstanding jobs in CSE mode)
    # This reduces records from ~400K to ~190K (53% reduction)
    # ==========================================================================
    workorder = spark.sql("""
        SELECT * FROM workorder
        WHERE UPPER(siteid) IN ('GBE', 'MV')
        AND (
            -- Completed SERVICE/REPAIR records (last 5 years for history)
            (
                UPPER(status) = 'CLOSED'
                AND UPPER(worktype) IN ('SERVICE', 'REPAIR', 'BREAKDOWN', 'RECALL(C)', 'RECALLPROM', 'ACCIDENT', 'WARRANTY')
                AND actfinish >= date_sub(current_date(), 365 * 5)
            )
            OR
            -- Scheduled future services (for NextServiceDate)
            (
                UPPER(status) = 'INITIATED'
                AND UPPER(worktype) = 'SERVICE'
            )
            OR
            -- Recent in-progress work (for current mileage tracking)
            (
                UPPER(status) IN ('VEHCOLLECTED', 'JOBCOMPLETED', 'WKSPCOMPLETED', 'ASSIGNTOTECH')
                AND changedate >= date_sub(current_date(), 30)
            )
            OR
            -- Open/pending work orders (for outstanding jobs in CSE mode)
            (
                UPPER(status) NOT IN ('CLOSED', 'CANCELLED', 'INITIATED')
                AND changedate >= date_sub(current_date(), 90)
            )
        )
    """)
    
else:
    print("=" * 60)
    print(f"INCREMENTAL MODE: Records changed after {last_sync_customer_service}")
    print("=" * 60)

    # =========================================================================
    # INCREMENTAL: Check changedate on ALL relevant tables
    # A record needs to be synced if ANY of the joined tables changed
    # FIX: Now includes GB_KARDEX using wocompleteddate for change detection
    # (GB_KARDEX records are inserted when work order is closed)
    # =========================================================================

    last_sync_str = last_sync_customer_service.strftime('%Y-%m-%d %H:%M:%S') if hasattr(last_sync_customer_service, 'strftime') else str(last_sync_customer_service)

    # Get WONUMs where ANY related table has changed (including GB_KARDEX)
    # FIX: Added GB_KARDEX join - use wocompleteddate since records are inserted on WO close
    workorder = spark.sql(f"""
        SELECT DISTINCT wo.*
        FROM workorder wo
        LEFT JOIN asset a ON wo.assetnum = a.assetnum AND wo.siteid = a.siteid
        LEFT JOIN pm ON wo.pmnum = pm.pmnum AND wo.siteid = pm.siteid
        LEFT JOIN GB_KARDEX gk ON wo.wonum = gk.wonum AND wo.assetnum = gk.assetnum AND wo.siteid = gk.siteid
        WHERE UPPER(wo.siteid) IN ('GBE', 'MV')
        AND (
            wo.changedate > '{last_sync_str}'           -- Workorder changed
            OR a.changedate > '{last_sync_str}'         -- Asset changed
            OR pm.changedate > '{last_sync_str}'        -- PM changed
            OR gk.wocompleteddate > '{last_sync_str}'   -- GB_KARDEX record inserted (WO closed)
        )
        AND (
            -- Only include relevant work types and statuses
            (
                UPPER(wo.status) = 'CLOSED'
                AND UPPER(wo.worktype) IN ('SERVICE', 'REPAIR', 'BREAKDOWN', 'RECALL(C)', 'RECALLPROM', 'ACCIDENT', 'WARRANTY')
            )
            OR
            (
                UPPER(wo.status) = 'INITIATED'
                AND UPPER(wo.worktype) = 'SERVICE'
            )
            OR
            UPPER(wo.status) IN ('VEHCOLLECTED', 'JOBCOMPLETED', 'WKSPCOMPLETED', 'ASSIGNTOTECH')
            OR
            -- Open/pending work orders (for outstanding jobs in CSE mode)
            UPPER(wo.status) NOT IN ('CLOSED', 'CANCELLED', 'INITIATED')
        )
    """)

print(f"workorder records to process: {workorder.count()}")

# Load reference tables (full load - for joining)
# OPTIMIZED: Filter GB_KARDEX to last 5 years (reduces from 1M to ~185K records)
gb_kardex = spark.sql("""
    SELECT
        wonum,
        assetnum,
        siteid,
        wocompleteddate,
        natureofcomplaint,
        mileage,
        description as gk_description_raw
    FROM GB_KARDEX
    WHERE UPPER(siteid) IN ('GBE', 'MV')
    AND (
        wocompleteddate >= date_sub(current_date(), 365 * 5)
        OR wocompleteddate IS NULL
    )
""")
print(f"GB_KARDEX records: {gb_kardex.count()}")

# Load asset table - include GB_INTERNALREMARKS for warranty/term information
# Also include GB_VEHSPECANDCOMM for detailed warranty terms
asset = spark.sql("""
    SELECT *,
           GB_INTERNALREMARKS as INTERNALREMARKS,
           GB_VEHSPECANDCOMM as VEHSPECANDCOMM
    FROM asset
""")
print(f"asset records: {asset.count()}")

pm = spark.sql("SELECT * FROM pm")
print(f"pm records: {pm.count()}")

pmsequence = spark.sql("SELECT * FROM PMSEQUENCE")
print(f"PMSEQUENCE records: {pmsequence.count()}")

jobplan = spark.sql("SELECT * FROM jobplan")
print(f"jobplan records: {jobplan.count()}")

pmmeter = spark.sql("SELECT * FROM pmmeter")
print(f"pmmeter records: {pmmeter.count()}")

pluspcustomer = spark.sql("SELECT * FROM pluspcustomer")
print(f"pluspcustomer records: {pluspcustomer.count()}")

# Load PLUSPAGREEMENT table for contract end dates and service contract info
# This table contains ENDDATE for service agreements
# Note: Column names are 'agreement' (not agreementnum) and 'orgid' (not siteid)
# gb_agreementtype indicates the type of agreement (SERVICE, LEASE, etc.)
try:
    pluspagreement = spark.sql("""
        SELECT
            agreement as agreementnum,
            orgid as siteid,
            enddate as CONTRACT_ENDDATE,
            startdate as CONTRACT_STARTDATE,
            description as CONTRACT_DESCRIPTION
        FROM pluspagreement
        WHERE UPPER(orgid) IN ('GBE', 'MV')
    """)
    print(f"pluspagreement records: {pluspagreement.count()}")
    pluspagreement_available = True
except Exception as e:
    print(f"WARNING: pluspagreement table not available in Lakehouse: {str(e)}")
    print("CONTRACT_ENDDATE field will be NULL. To enable, add pluspagreement to your Lakehouse sync.")
    from pyspark.sql.types import StructType, StructField, StringType, DateType
    empty_schema = StructType([
        StructField("agreementnum", StringType(), True),
        StructField("siteid", StringType(), True),
        StructField("CONTRACT_ENDDATE", DateType(), True),
        StructField("CONTRACT_STARTDATE", DateType(), True),
        StructField("CONTRACT_DESCRIPTION", StringType(), True)
    ])
    pluspagreement = spark.createDataFrame([], empty_schema)
    pluspagreement_available = False

# Load CAENTITLE table for entitlement information (parts/service counts)
# This table tracks service entitlements and parts consumption per agreement
# Note: Column names are 'agreement' (not agreementnum), 'entitlement' (not entitlementid)
# Uses laborhrs/usedhrs for service tracking and quantity/usedqty for parts tracking
try:
    caentitle = spark.sql("""
        SELECT
            agreement as agreementnum,
            siteid,
            entitlement as entitlementid,
            description as ENTITLE_DESCRIPTION,
            opscode as entitletype,
            laborhrs as ENTITLE_MAXUSES,
            usedhrs as ENTITLE_CURRENTUSES,
            quantity as ENTITLE_MAXQTY,
            usedqty as ENTITLE_CURRENTQTY
        FROM caentitle
        WHERE UPPER(siteid) IN ('GBE', 'MV')
    """)
    print(f"caentitle records: {caentitle.count()}")
    caentitle_available = True
except Exception as e:
    print(f"WARNING: caentitle table not available in Lakehouse: {str(e)}")
    print("Entitlement fields will be NULL. To enable, add caentitle to your Lakehouse sync.")
    from pyspark.sql.types import StructType, StructField, StringType, IntegerType, DecimalType
    empty_schema = StructType([
        StructField("agreementnum", StringType(), True),
        StructField("siteid", StringType(), True),
        StructField("entitlementid", StringType(), True),
        StructField("ENTITLE_DESCRIPTION", StringType(), True),
        StructField("entitletype", StringType(), True),
        StructField("ENTITLE_MAXUSES", DecimalType(18, 2), True),
        StructField("ENTITLE_CURRENTUSES", DecimalType(18, 2), True),
        StructField("ENTITLE_MAXQTY", DecimalType(18, 2), True),
        StructField("ENTITLE_CURRENTQTY", DecimalType(18, 2), True)
    ])
    caentitle = spark.createDataFrame([], empty_schema)
    caentitle_available = False

# Aggregate entitlements per agreement (sum of all entitlements)
caentitle_agg = (
    caentitle
    .groupBy("agreementnum", "siteid")
    .agg(
        F.sum("ENTITLE_MAXUSES").alias("TOTAL_SERVICE_ENTITLEMENT"),
        F.sum("ENTITLE_CURRENTUSES").alias("TOTAL_SERVICE_USED"),
        F.sum("ENTITLE_MAXQTY").alias("TOTAL_PARTS_ENTITLEMENT"),
        F.sum("ENTITLE_CURRENTQTY").alias("TOTAL_PARTS_CONSUMED")
    )
)

# Load gb_creditlimits if available (for PAYTERM - CASH/CREDIT)
# This table may not be in the Lakehouse yet - handle gracefully
try:
    gb_creditlimits = spark.sql("SELECT * FROM gb_creditlimits")
    print(f"gb_creditlimits records: {gb_creditlimits.count()}")
    gb_creditlimits_available = True
except Exception as e:
    print(f"WARNING: gb_creditlimits table not available in Lakehouse: {str(e)}")
    print("PAYTERM field will be NULL. To enable, add gb_creditlimits to your Lakehouse sync.")
    # Create empty DataFrame with expected schema for left join to work
    from pyspark.sql.types import StructType, StructField, StringType
    empty_schema = StructType([
        StructField("customer", StringType(), True),
        StructField("siteid", StringType(), True),
        StructField("gb_payterm", StringType(), True)
    ])
    gb_creditlimits = spark.createDataFrame([], empty_schema)
    gb_creditlimits_available = False

# NOTE: GB_FaultCode table is NOT needed - the "REPLACE BATTERY" text is in gb_kardex.description
# gb_kardex.description contains the actual repair actions (e.g., "REPLACE BATTERY", "STARTED ENGINE")
# This field is joined below and aliased as GK_DESCRIPTION for battery replacement detection

# =============================================================================
# Load matusetrans for parts count per work order (for GBWorkOrderParts table)
# =============================================================================
try:
    matusetrans = spark.sql("""
        SELECT
            refwo as WONUM,
            COUNT(*) as PARTS_COUNT,
            SUM(ABS(quantity)) as TOTAL_QTY
        FROM matusetrans
        WHERE UPPER(siteid) IN ('GBE', 'MV')
        AND refwo IS NOT NULL
        GROUP BY refwo
    """)
    print(f"matusetrans aggregated records: {matusetrans.count()}")
    matusetrans_available = True
except Exception as e:
    print(f"WARNING: matusetrans table not available in Lakehouse: {str(e)}")
    print("GBWorkOrderParts sync will be skipped.")
    matusetrans_available = False


# =============================================================================
# STEP 2: Build GBCustomerService from joined tables
# =============================================================================
print("=" * 60)
print("STEP 2: Building GBCustomerService with joins")
print("=" * 60)

sync_start_time = datetime.now()

df_customer_service = (
    workorder.alias("WO")
    .join(
        gb_kardex.alias("GK"),
        (F.col("WO.wonum") == F.col("GK.wonum")) &
        (F.col("WO.assetnum") == F.col("GK.assetnum")) &
        (F.col("WO.siteid") == F.col("GK.siteid")),
        "left"
    )
    .join(
        asset.alias("A"),
        (F.col("WO.assetnum") == F.col("A.assetnum")) &
        (F.col("WO.siteid") == F.col("A.siteid")),
        "left"
    )
    .join(
        pm.alias("PM"),
        (F.col("WO.pmnum") == F.col("PM.pmnum")) &
        (F.col("WO.siteid") == F.col("PM.siteid")),
        "left"
    )
    .join(
        pmsequence.alias("PMS"),
        (F.col("PM.pmnum") == F.col("PMS.pmnum")) &
        (F.col("PM.siteid") == F.col("PMS.siteid")),
        "left"
    )
    .join(
        jobplan.alias("JP"),
        (F.col("PM.jpnum") == F.col("JP.jpnum")) &
        (F.col("PM.siteid") == F.col("JP.siteid")),
        "left"
    )
    .join(
        pmmeter.alias("PMM"),
        (F.col("PM.pmnum") == F.col("PMM.pmnum")) &
        (F.col("PM.siteid") == F.col("PMM.siteid")),
        "left"
    )
    .join(
        pluspcustomer.alias("PC"),
        F.col("WO.pluspcustomer") == F.col("PC.customer"),
        "left"
    )
    .join(
        gb_creditlimits.alias("CL"),
        (F.col("WO.pluspcustomer") == F.col("CL.customer")) &
        (F.col("WO.siteid") == F.col("CL.siteid")) &
        (F.col("WO.gb_department") == F.col("CL.dept")),
        "left"
    )
    .join(
        pluspagreement.alias("PA"),
        (F.col("A.gb_customeragreement") == F.col("PA.agreementnum")) &
        (F.col("WO.siteid") == F.col("PA.siteid")),
        "left"
    )
    .join(
        caentitle_agg.alias("CE"),
        (F.col("A.gb_customeragreement") == F.col("CE.agreementnum")) &
        (F.col("WO.siteid") == F.col("CE.siteid")),
        "left"
    )
    .select(
        # =====================================================================
        # COLUMNS MATCHING TARGET TABLE dbo.GBCustomerService (32 columns)
        # =====================================================================
        F.col("A.gb_assetregistrationno").alias("GB_ASSETREGISTRATIONNO"),
        F.col("WO.wonum").alias("WONUM"),
        F.col("WO.pmnextduedate").alias("PMNEXTDUEDATE"),
        F.col("PMS.gb_servcode").alias("GB_SERVCODE"),
        F.col("JP.description").alias("DESCRIPTION"),
        F.col("A.gb_warrantyenddate").alias("GB_WARRANTYENDDATE"),
        F.col("A.gbextdwarenddate").alias("GBEXTDWARENDDATE"),
        F.col("PM.gb_servicepkgcount").alias("GB_SERVICEPKGCOUNT"),
        F.col("PM.pmcounter").alias("PMCOUNTER"),
        F.col("WO.gb_location").alias("GB_LOCATION"),
        F.col("WO.targstartdate").alias("WOTARSTARTDATE"),
        F.col("PMM.lastpmwogenread").alias("LASTPMWOGENREAD"),
        F.col("WO.worktype").alias("WORKTYPE"),
        F.col("PM.frequency").alias("FREQUENCY"),
        F.col("PM.frequnit").alias("FREQUNIT"),
        F.col("WO.siteid").alias("SITEID"),
        F.col("WO.assetnum").alias("ASSETNUM"),
        F.col("GK.wocompleteddate").alias("WOCOMPLETEDDATE"),
        F.col("WO.description").alias("WO_DESCRIPTION"),
        F.col("GK.natureofcomplaint").alias("NATUREOFCOMPLAINT"),
        F.col("WO.status").alias("STATUS"),
        F.col("WO.gb_odometerreading").alias("WOMILEAGE"),
        F.col("GK.mileage").alias("LASTWOMILEAGE"),
        F.col("A.gb_customeragreement").alias("GB_CUSTOMERAGREEMENT"),
        F.col("WO.gb_salesmancode").alias("GB_SALESMANCODE"),
        F.col("A.gb_salesman").alias("GB_SALESMAN"),
        # ENDDATE - Contract end date from PLUSPAGREEMENT table
        F.col("PA.CONTRACT_ENDDATE").alias("ENDDATE"),
        F.col("A.installdate").alias("INSTALLDATE"),
        F.col("PM.laststartdate").alias("LASTSERVICEDATE"),
        F.col("PM.frequency").alias("UNIT_FREQUENCY"),
        F.col("PMM.frequency").alias("METER_FREQUENCY"),
        F.col("PM.laststartdate").alias("LASTSTARTDATE"),
        F.col("PM.pmnum").alias("PMNUM"),
        # GB_SERVICEPKGTYPE: Extract from PM description (e.g., "PMP SVC - 3 MTH/10,000KM" -> "PMP")
        # This identifies if it's a PMP (regular package) or PMS (irregular milestones)
        F.when(
            F.upper(F.col("JP.description")).startswith("PMP"),
            F.lit("PMP")
        ).when(
            F.upper(F.col("JP.description")).startswith("PMS"),
            F.lit("PMS")
        ).when(
            F.upper(F.col("JP.description")).startswith("CMP"),
            F.lit("CMP")
        ).otherwise(
            F.lit(None)
        ).alias("GB_SERVICEPKGTYPE"),
        F.col("WO.changedate").alias("CHANGEDATE"),
        # GK_DESCRIPTION: From gb_kardex.description - contains actual repair actions
        # e.g., "REPLACE BATTERY", "STARTED ENGINE - CHECK CHARGING OK"
        # This is the field where battery replacements are recorded
        F.col("GK.gk_description_raw").alias("GK_DESCRIPTION"),
        # Customer Code and Name from workorder (better coverage than asset)
        F.col("WO.pluspcustomer").alias("CUSTOMER"),
        F.col("PC.name").alias("NAME"),
        # Payment term (CASH/CREDIT) from gb_creditlimits table
        F.col("CL.gb_payterm").alias("PAYTERM"),
        # Internal remarks containing warranty/term information
        F.col("A.INTERNALREMARKS").alias("GB_INTERNALREMARKS"),
        # Detailed warranty terms from GB_VEHSPECANDCOMM field
        F.col("A.VEHSPECANDCOMM").alias("GB_VEHSPECANDCOMM"),
        # Driver name from workorder
        F.col("WO.gb_drivername").alias("GB_DRIVERNAME"),
        # Total amount for SSE revenue calculation
        # Note: Using actlabcost + actmatcost + actservcost as total
        # Update this if different cost field is needed
        (F.coalesce(F.col("WO.actlabcost"), F.lit(0)) +
         F.coalesce(F.col("WO.actmatcost"), F.lit(0)) +
         F.coalesce(F.col("WO.actservcost"), F.lit(0))).alias("TOTALAMOUNT"),
        # Entitlement fields from CAENTITLE (service counts and parts consumption)
        F.col("CE.TOTAL_SERVICE_ENTITLEMENT").alias("SERVICE_ENTITLEMENT"),
        F.col("CE.TOTAL_SERVICE_USED").alias("SERVICE_USED"),
        F.col("CE.TOTAL_PARTS_ENTITLEMENT").alias("PARTS_ENTITLEMENT"),
        F.col("CE.TOTAL_PARTS_CONSUMED").alias("PARTS_CONSUMED"),
        # Previous agreement tracking (for renewals) - column doesn't exist, using nulls
        F.lit(None).cast("string").alias("PREV_AGREEMENT_NUM"),
        F.lit(None).cast("timestamp").alias("PREV_CONTRACT_ENDDATE"),
        F.lit(None).cast("string").alias("PREV_CONTRACT_TYPE")
    )
)

# =============================================================================
# DEDUPLICATE: Remove duplicate rows per primary key (WONUM, SITEID, ASSETNUM)
# This is necessary because joins with PMSEQUENCE/PMMETER can create duplicates
# =============================================================================
print("Deduplicating records by primary key (WONUM, SITEID, ASSETNUM)...")

dedup_window = Window.partitionBy("WONUM", "SITEID", "ASSETNUM").orderBy(
    F.col("CHANGEDATE").desc_nulls_last(),
    F.col("WOCOMPLETEDDATE").desc_nulls_last()
)

df_customer_service = (
    df_customer_service
    .withColumn("_row_num", F.row_number().over(dedup_window))
    .filter(F.col("_row_num") == 1)
    .drop("_row_num")
)

# Cache for reuse
df_customer_service.cache()
customer_service_count = df_customer_service.count()
print(f"GBCustomerService joined records: {customer_service_count}")


# =============================================================================
# STEP 3: Push GBCustomerService to Azure SQL
# =============================================================================
print("=" * 60)
print("STEP 3: Pushing GBCustomerService to Azure SQL")
print("=" * 60)

# =============================================================================
# SCHEMA MIGRATION: Ensure PMNUM column exists
# =============================================================================
try:
    print("Checking if PMNUM column exists in target tables...")
    add_column_sql = """
    -- 1. Update Target Table Schema
    IF EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND type = 'U')
    BEGIN
        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'PMNUM')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD PMNUM NVARCHAR(50) NULL;
            PRINT 'Added PMNUM column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'GB_SERVICEPKGTYPE')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD GB_SERVICEPKGTYPE NVARCHAR(50) NULL;
            PRINT 'Added GB_SERVICEPKGTYPE column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'GK_DESCRIPTION')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD GK_DESCRIPTION NVARCHAR(MAX) NULL;
            PRINT 'Added GK_DESCRIPTION column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'CUSTOMER')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD CUSTOMER NVARCHAR(50) NULL;
            PRINT 'Added CUSTOMER column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'NAME')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD NAME NVARCHAR(255) NULL;
            PRINT 'Added NAME column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'PAYTERM')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD PAYTERM NVARCHAR(50) NULL;
            PRINT 'Added PAYTERM column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'GB_INTERNALREMARKS')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD GB_INTERNALREMARKS NVARCHAR(MAX) NULL;
            PRINT 'Added GB_INTERNALREMARKS column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'TOTALAMOUNT')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD TOTALAMOUNT DECIMAL(18,2) NULL;
            PRINT 'Added TOTALAMOUNT column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'GB_VEHSPECANDCOMM')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD GB_VEHSPECANDCOMM NVARCHAR(MAX) NULL;
            PRINT 'Added GB_VEHSPECANDCOMM column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'SERVICE_ENTITLEMENT')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD SERVICE_ENTITLEMENT INT NULL;
            PRINT 'Added SERVICE_ENTITLEMENT column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'SERVICE_USED')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD SERVICE_USED INT NULL;
            PRINT 'Added SERVICE_USED column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'PARTS_ENTITLEMENT')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD PARTS_ENTITLEMENT DECIMAL(18,2) NULL;
            PRINT 'Added PARTS_ENTITLEMENT column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'PARTS_CONSUMED')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD PARTS_CONSUMED DECIMAL(18,2) NULL;
            PRINT 'Added PARTS_CONSUMED column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'PREV_AGREEMENT_NUM')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD PREV_AGREEMENT_NUM NVARCHAR(50) NULL;
            PRINT 'Added PREV_AGREEMENT_NUM column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'PREV_CONTRACT_ENDDATE')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD PREV_CONTRACT_ENDDATE DATE NULL;
            PRINT 'Added PREV_CONTRACT_ENDDATE column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'PREV_CONTRACT_TYPE')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD PREV_CONTRACT_TYPE NVARCHAR(255) NULL;
            PRINT 'Added PREV_CONTRACT_TYPE column to GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBCustomerService') AND name = 'GB_SALESMAN')
        BEGIN
            ALTER TABLE dbo.GBCustomerService ADD GB_SALESMAN NVARCHAR(255) NULL;
            PRINT 'Added GB_SALESMAN column to GBCustomerService';
        END
    END

    -- 2. Update Staging Table Schema (Only if it exists)
    IF EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND type = 'U')
    BEGIN
        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'PMNUM')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD PMNUM NVARCHAR(50) NULL;
            PRINT 'Added PMNUM column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'GB_SERVICEPKGTYPE')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD GB_SERVICEPKGTYPE NVARCHAR(50) NULL;
            PRINT 'Added GB_SERVICEPKGTYPE column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'GK_DESCRIPTION')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD GK_DESCRIPTION NVARCHAR(MAX) NULL;
            PRINT 'Added GK_DESCRIPTION column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'CUSTOMER')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD CUSTOMER NVARCHAR(50) NULL;
            PRINT 'Added CUSTOMER column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'NAME')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD NAME NVARCHAR(255) NULL;
            PRINT 'Added NAME column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'PAYTERM')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD PAYTERM NVARCHAR(50) NULL;
            PRINT 'Added PAYTERM column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'GB_INTERNALREMARKS')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD GB_INTERNALREMARKS NVARCHAR(MAX) NULL;
            PRINT 'Added GB_INTERNALREMARKS column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'TOTALAMOUNT')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD TOTALAMOUNT DECIMAL(18,2) NULL;
            PRINT 'Added TOTALAMOUNT column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'GB_VEHSPECANDCOMM')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD GB_VEHSPECANDCOMM NVARCHAR(MAX) NULL;
            PRINT 'Added GB_VEHSPECANDCOMM column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'SERVICE_ENTITLEMENT')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD SERVICE_ENTITLEMENT INT NULL;
            PRINT 'Added SERVICE_ENTITLEMENT column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'SERVICE_USED')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD SERVICE_USED INT NULL;
            PRINT 'Added SERVICE_USED column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'PARTS_ENTITLEMENT')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD PARTS_ENTITLEMENT DECIMAL(18,2) NULL;
            PRINT 'Added PARTS_ENTITLEMENT column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'PARTS_CONSUMED')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD PARTS_CONSUMED DECIMAL(18,2) NULL;
            PRINT 'Added PARTS_CONSUMED column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'PREV_AGREEMENT_NUM')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD PREV_AGREEMENT_NUM NVARCHAR(50) NULL;
            PRINT 'Added PREV_AGREEMENT_NUM column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'PREV_CONTRACT_ENDDATE')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD PREV_CONTRACT_ENDDATE DATE NULL;
            PRINT 'Added PREV_CONTRACT_ENDDATE column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'PREV_CONTRACT_TYPE')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD PREV_CONTRACT_TYPE NVARCHAR(255) NULL;
            PRINT 'Added PREV_CONTRACT_TYPE column to staging_GBCustomerService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.staging_GBCustomerService') AND name = 'GB_SALESMAN')
        BEGIN
            ALTER TABLE dbo.staging_GBCustomerService ADD GB_SALESMAN NVARCHAR(255) NULL;
            PRINT 'Added GB_SALESMAN column to staging_GBCustomerService';
        END
    END
    """
    execute_sql(add_column_sql)
except Exception as e:
    print(f"Warning: Could not check/update schema: {str(e)}")

target_table = "dbo.GBCustomerService"
staging_table = "dbo.staging_GBCustomerService"
primary_key = ["WONUM", "SITEID", "ASSETNUM"]

try:
    if is_full_refresh:
        # =================================================================
        # FULL REFRESH: TRUNCATE + INSERT (much faster than MERGE for full load)
        # =================================================================
        print("Performing TRUNCATE + INSERT (Full Refresh Mode)")
        
        if target_exists:
            print("Truncating existing table...")
            execute_sql(f"TRUNCATE TABLE {target_table}")
        
        print("Inserting all records...")
        (
            df_customer_service.select(
            "GB_ASSETREGISTRATIONNO", "WONUM", "PMNEXTDUEDATE", "GB_SERVCODE", "DESCRIPTION",
            "GB_WARRANTYENDDATE", "GBEXTDWARENDDATE", "GB_SERVICEPKGCOUNT", "PMCOUNTER", "GB_LOCATION",
            "WOTARSTARTDATE", "LASTPMWOGENREAD", "WORKTYPE", "FREQUENCY", "FREQUNIT", "SITEID",
            "ASSETNUM", "WOCOMPLETEDDATE", "WO_DESCRIPTION", "NATUREOFCOMPLAINT", "STATUS",
            "WOMILEAGE", "LASTWOMILEAGE", "GB_CUSTOMERAGREEMENT", "GB_SALESMANCODE", "ENDDATE",
            "INSTALLDATE", "LASTSERVICEDATE", "UNIT_FREQUENCY", "METER_FREQUENCY", "CHANGEDATE",
            "LASTSTARTDATE", "PMNUM", "GB_SERVICEPKGTYPE", "GK_DESCRIPTION", "CUSTOMER", "NAME", "PAYTERM", "GB_INTERNALREMARKS", "GB_VEHSPECANDCOMM", "TOTALAMOUNT",
            "SERVICE_ENTITLEMENT", "SERVICE_USED", "PARTS_ENTITLEMENT", "PARTS_CONSUMED", "PREV_AGREEMENT_NUM", "PREV_CONTRACT_ENDDATE", "PREV_CONTRACT_TYPE", "GB_SALESMAN"
        ).write.format("jdbc")
            .option("url", jdbc_url)
            .option("dbtable", target_table)
            .options(**jdbc_props)
            .option("batchsize", "10000")  # Larger batch for full load
            .mode("append" if target_exists else "overwrite")
            .save()
        )
        print("Full refresh completed!")
        
    elif customer_service_count > 0:
        # =================================================================
        # INCREMENTAL: MERGE only changed records
        # =================================================================
        print(f"Performing INCREMENTAL MERGE ({customer_service_count} changed records)")
        
        # Write only changed records to staging
        print("Writing changed records to staging table...")
        (
            df_customer_service.write.format("jdbc")
            .option("url", jdbc_url)
            .option("dbtable", staging_table)
            .options(**jdbc_props)
            .option("batchsize", "5000")
            .mode("overwrite")
            .save()
        )
        
        # Note: Staging index skipped - Spark writes strings as NVARCHAR(MAX) which can't be indexed
        # The target table already has indexes which will be used for the MERGE
        
        # Get columns for MERGE
        columns = df_customer_service.columns
        on_condition = ' AND '.join([f"target.[{col}] = source.[{col}]" for col in primary_key])
        update_set = ', '.join([f"target.[{col}] = source.[{col}]" for col in columns if col not in primary_key])
        insert_columns = ', '.join([f"[{col}]" for col in columns])
        insert_values = ', '.join([f"source.[{col}]" for col in columns])
        
        # MERGE - UPSERT only (no DELETE for incremental)
        merge_sql = f"""
        MERGE INTO {target_table} AS target
        USING (SELECT * FROM {staging_table}) AS source
        ON {on_condition}
        WHEN MATCHED THEN
            UPDATE SET {update_set}
        WHEN NOT MATCHED BY TARGET THEN
            INSERT ({insert_columns})
            VALUES ({insert_values});
        """
        
        print("Executing MERGE...")
        execute_sql(merge_sql)
        print("MERGE completed!")
    else:
        print("No changed records to sync")
    
    # Log successful sync
    sync_end_time = datetime.now()
    log_sync("GBCustomerService", "SUCCESS", customer_service_count, sync_start_time, sync_end_time)
    
except Exception as e:
    sync_end_time = datetime.now()
    log_sync("GBCustomerService", "FAILED", 0, sync_start_time, sync_end_time, str(e))
    raise


# =============================================================================
# STEP 4: Build GBVehicleNextService
# =============================================================================
print("=" * 60)
print("STEP 4: Building GBVehicleNextService")
print("=" * 60)

vehicle_sync_start = datetime.now()

# =============================================================================
# Load only necessary columns from Azure SQL (much faster than full table)
# =============================================================================

print("Loading GBCustomerService columns needed for aggregation...")

# Only select columns we actually need
columns_needed = """
    GB_ASSETREGISTRATIONNO, WONUM, STATUS, WORKTYPE, WOCOMPLETEDDATE,
    WOTARSTARTDATE, LASTWOMILEAGE, CHANGEDATE, GB_WARRANTYENDDATE,
    GBEXTDWARENDDATE, GB_SERVICEPKGCOUNT, PMCOUNTER, DESCRIPTION,
    GB_LOCATION, INSTALLDATE, METER_FREQUENCY, FREQUENCY, PMNEXTDUEDATE,
    NATUREOFCOMPLAINT, WO_DESCRIPTION, PMNUM, GB_SERVICEPKGTYPE, GK_DESCRIPTION,
    CUSTOMER, NAME, PAYTERM, GB_INTERNALREMARKS, GB_VEHSPECANDCOMM, TOTALAMOUNT, ENDDATE,
    SERVICE_ENTITLEMENT, SERVICE_USED, PARTS_ENTITLEMENT, PARTS_CONSUMED,
    PREV_AGREEMENT_NUM, PREV_CONTRACT_ENDDATE, PREV_CONTRACT_TYPE, GB_SALESMAN,
    GB_DRIVERNAME
"""

df_full_customer_service = (
    spark.read.format("jdbc")
    .option("url", jdbc_url)
    .option("query", f"SELECT {columns_needed} FROM dbo.GBCustomerService")
    .options(**jdbc_props)
    .load()
)

# Cache for multiple uses
df_full_customer_service.cache()
full_count = df_full_customer_service.count()
print(f"Loaded {full_count} records (selected columns only)")

# =============================================================================
# Helper function to extract service type from WO_DESCRIPTION
# Pattern: "PMS SVC - 100,000KM (EURO 6)" anywhere in the text
# WO_DESCRIPTION often has prefixes like "**JR-17.02.2024**\n" before the actual service type
# =============================================================================
def extract_service_type_from_description(wo_description_col):
    """Extract service type (e.g., 'PMS SVC - 100,000KM (EURO 6)') from WO_DESCRIPTION"""
    # Pattern to match service descriptions like "PMS SVC - 100,000KM (EURO 6)" or "CMP SVC OEM- 3 MTH (EURO 6)"
    # This regex captures the service type pattern from anywhere in the text
    extracted = F.regexp_extract(wo_description_col, r'((?:PMS|CMP|SVC)[^\n]*?(?:KM|MTH)[^\n]*?\([^)]+\))', 1)
    return F.when(extracted != '', extracted).otherwise(None)

# =============================================================================
# Helper function to extract milestone mileage from service description
# Pattern: "PMS SVC - 100,000KM" -> 100000, "PMS SVC - 50,000KM" -> 50000
# =============================================================================
def extract_milestone_mileage_from_description(description_col):
    """Extract milestone mileage from PMS service description (e.g., 'PMS SVC - 100,000KM' -> 100000)"""
    # Regex to extract number before "KM" in patterns like "100,000KM" or "50000KM"
    extracted = F.regexp_extract(description_col, r'(\d{1,3}(?:,\d{3})*)\s*KM', 1)
    # Remove commas and convert to number
    cleaned = F.regexp_replace(extracted, ',', '')
    return F.when(cleaned != '', cleaned.cast('decimal(18,0)')).otherwise(None)

# =============================================================================
# Helper function to extract mileage from WO_DESCRIPTION when LASTWOMILEAGE is NULL
# Pattern: "M: 121199" or "M:121199KM" or "M: 121,199"
# =============================================================================
def extract_mileage_from_description(wo_description_col, lastwomileage_col):
    """Extract mileage from WO_DESCRIPTION if LASTWOMILEAGE is NULL"""
    # Regex to extract number after "M:" or "M :" (with optional spaces and KM suffix)
    extracted = F.regexp_extract(wo_description_col, r'M\s*:\s*([0-9,]+)', 1)
    # Remove commas and convert to number
    cleaned = F.regexp_replace(extracted, ',', '')
    return F.when(
        (lastwomileage_col.isNull()) | (lastwomileage_col == 0),
        F.when(cleaned != '', cleaned.cast('decimal(18,0)'))
    ).otherwise(lastwomileage_col.cast('decimal(18,0)'))

# Window for last completed - use COALESCE(WOCOMPLETEDDATE, CHANGEDATE) for ordering
# This handles cases where WOCOMPLETEDDATE is NULL for CLOSED records
window_spec = Window.partitionBy("GB_ASSETREGISTRATIONNO").orderBy(
    F.coalesce(F.col("WOCOMPLETEDDATE"), F.col("CHANGEDATE")).desc_nulls_last()
)

# Get LAST completed SERVICE work order per vehicle (for LastServiceDate, LastMileage)
# Filter by WORKTYPE = 'SERVICE' to exclude REPAIR work orders
# VALIDATED: In Maximo, WORKTYPE='SERVICE' is used for PMS (Preventive Maintenance Service)
# FIX: Include CLOSED records even if WOCOMPLETEDDATE is NULL (use CHANGEDATE as fallback)
df_last_completed = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.trim(F.upper(F.col("STATUS"))) == "CLOSED") &
        (F.trim(F.upper(F.col("WORKTYPE"))) == "SERVICE")
        # REMOVED: (F.col("WOCOMPLETEDDATE").isNotNull()) - this was excluding valid CLOSED records
    )
    .withColumn("RowNum", F.row_number().over(window_spec))
    .filter(F.col("RowNum") == 1)
    .withColumn(
        "ExtractedMileage",
        extract_mileage_from_description(F.col("WO_DESCRIPTION"), F.col("LASTWOMILEAGE"))
    )
    .select(
        F.col("GB_ASSETREGISTRATIONNO").alias("Vehicle"),
        # Use WOCOMPLETEDDATE if available, otherwise CHANGEDATE
        F.coalesce(F.col("WOCOMPLETEDDATE"), F.col("CHANGEDATE")).cast("date").alias("LastServiceDate"),
        # Use extracted mileage if LASTWOMILEAGE is NULL
        F.col("ExtractedMileage").alias("LastMileage")
    )
)

# =============================================================================
# Count ACTUAL completed services per vehicle
# MOVED: Logic moved below df_service_info to allow filtering by PMNUM
# =============================================================================


# Get CURRENT MILEAGE from most recent work order with mileage
# FIX: Also extract mileage from WO_DESCRIPTION if LASTWOMILEAGE is NULL
current_mileage_window = Window.partitionBy("GB_ASSETREGISTRATIONNO").orderBy(
    F.col("CHANGEDATE").desc_nulls_last(),
    F.col("WOCOMPLETEDDATE").desc_nulls_last()
)

df_current_mileage = (
    df_full_customer_service
    .withColumn(
        "EffectiveMileage",
        extract_mileage_from_description(F.col("WO_DESCRIPTION"), F.col("LASTWOMILEAGE"))
    )
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.col("EffectiveMileage").isNotNull()) &
        (F.col("EffectiveMileage") > 0)
    )
    .withColumn("RowNum", F.row_number().over(current_mileage_window))
    .filter(F.col("RowNum") == 1)
    .select(
        F.col("GB_ASSETREGISTRATIONNO").alias("Vehicle"),
        F.col("EffectiveMileage").alias("CurrentMileage")
    )
)

# Get NEXT scheduled service date per vehicle (use latest PMNEXTDUEDATE)
# Also get the WONUM and CHANGEDATE from this record for LastServiceDate
next_service_window = Window.partitionBy("GB_ASSETREGISTRATIONNO").orderBy(
    F.col("PMNEXTDUEDATE").desc_nulls_last()
)

df_next_service = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.col("PMNEXTDUEDATE").isNotNull())
    )
    .withColumn("RowNum", F.row_number().over(next_service_window))
    .filter(F.col("RowNum") == 1)
    .select(
        F.col("GB_ASSETREGISTRATIONNO").alias("Vehicle"),
        F.col("PMNEXTDUEDATE").alias("NextServiceDate"),
        F.col("WONUM").alias("LatestPMWonum"),
        F.col("CHANGEDATE").cast("date").alias("LatestPMChangeDate")
    )
)

# =============================================================================
# Get NEXT SERVICE DESCRIPTION from INITIATED work orders
# The INITIATED work order's WO_DESCRIPTION has the correct next service type
# (e.g., "PMS SVC - 130,000KM (EURO 6)" instead of PM's description "PMS SVC - 140,000KM")
# =============================================================================
initiated_service_window = Window.partitionBy("GB_ASSETREGISTRATIONNO").orderBy(
    F.col("CHANGEDATE").desc_nulls_last()
)

df_initiated_service = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.trim(F.upper(F.col("STATUS"))) == "INITIATED") &
        (F.trim(F.upper(F.col("WORKTYPE"))) == "SERVICE")
    )
    .withColumn("RowNum", F.row_number().over(initiated_service_window))
    .filter(F.col("RowNum") == 1)
    .select(
        F.col("GB_ASSETREGISTRATIONNO").alias("Vehicle"),
        # WO_DESCRIPTION has the actual next service description (e.g., "PMS SVC - 130,000KM")
        F.col("WO_DESCRIPTION").alias("NextServiceDescription")
    )
)

# Get latest completed SERVICE record per vehicle (for package info)
# VALIDATED: WORKTYPE='SERVICE' is used for PMS service in Maximo (not 'PM')
# FIX: Use COALESCE(WOCOMPLETEDDATE, CHANGEDATE) for ordering to handle NULL WOCOMPLETEDDATE
service_window = Window.partitionBy("GB_ASSETREGISTRATIONNO").orderBy(
    F.coalesce(F.col("WOCOMPLETEDDATE"), F.col("CHANGEDATE")).desc_nulls_last()
)

df_service_info = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.trim(F.upper(F.col("STATUS"))) == "CLOSED") &
        (F.trim(F.upper(F.col("WORKTYPE"))) == "SERVICE")
        # REMOVED: (F.col("WOCOMPLETEDDATE").isNotNull()) - this was excluding valid CLOSED records
    )
    .withColumn("RowNum", F.row_number().over(service_window))
    .filter(F.col("RowNum") == 1)
    .select(
        F.col("GB_ASSETREGISTRATIONNO").alias("Vehicle"),
        F.col("GB_WARRANTYENDDATE").alias("WarrantyDate"),
        F.col("GBEXTDWARENDDATE").alias("WarrantyExtendDate"),
        F.col("GB_SERVICEPKGCOUNT").alias("ServicePackageCount"),
        F.col("PMCOUNTER"),
        F.col("DESCRIPTION").alias("Description"),
        # FIX: Extract service type from WO_DESCRIPTION for exhausted packages (when no INITIATED WO exists)
        # This handles cases like "**JR-17.02.2024**\nPMS SVC - 100,000KM (EURO 6)-(12/12)"
        extract_service_type_from_description(F.col("WO_DESCRIPTION")).alias("LastServiceDescription"),
        F.col("GB_LOCATION"),
        F.col("INSTALLDATE").alias("RegistrationDate"),
        F.col("WONUM").alias("WorkOrderNum"),
        F.col("METER_FREQUENCY"),
        F.col("FREQUENCY"),
        F.col("METER_FREQUENCY"),
        F.col("FREQUENCY"),
        F.col("PMNUM").alias("ServicePackageId"),
        F.col("GB_SERVICEPKGTYPE").alias("ServicePackageType"),
        F.col("CUSTOMER"),
        F.col("NAME"),
        F.col("PAYTERM"),
        F.col("GB_INTERNALREMARKS").alias("InternalRemarks"),
        F.col("GB_VEHSPECANDCOMM").alias("VehSpecAndComm"),
        F.col("ENDDATE").alias("ContractEndDate"),
        # Entitlement fields
        F.col("SERVICE_ENTITLEMENT"),
        F.col("SERVICE_USED"),
        F.col("PARTS_ENTITLEMENT"),
        F.col("PARTS_CONSUMED"),
        # Previous agreement fields
        F.col("PREV_AGREEMENT_NUM"),
        F.col("PREV_CONTRACT_ENDDATE"),
        F.col("PREV_CONTRACT_TYPE"),
        # Salesman from ASSET table
        F.col("GB_SALESMAN")
    )
)

# =============================================================================
# Count ACTUAL completed services per vehicle (for accurate ServiceDoneCount)
# FIX: Filter by PMNUM to only count services for the CURRENT package
# =============================================================================
df_service_count = (
    df_full_customer_service.alias("WO")
    .join(df_service_info.alias("INFO"), 
          F.col("WO.GB_ASSETREGISTRATIONNO") == F.col("INFO.Vehicle"))
    .filter(
        (F.col("WO.PMNUM") == F.col("INFO.ServicePackageId")) &
        (F.trim(F.upper(F.col("WO.STATUS"))) == "CLOSED") &
        (F.trim(F.upper(F.col("WO.WORKTYPE"))) == "SERVICE")
    )
    .groupBy(F.col("INFO.Vehicle"))
    .agg(F.count("*").alias("ActualServicesDone"))
)

# =============================================================================
# Get REPAIR work orders per vehicle (for LastRepairDate, LastRepairDescription, RecentRepairs)
# VALIDATED work types from MAXDB76:
#   SERVICE (452K) - Regular PMS service
#   REPAIR (535K) - Repairs, battery replacement, recalls
#   BREAKDOWN (64K), RECALL(C) (1.2K), ACCIDENT, TOW, etc.
# FIX: Use COALESCE(WOCOMPLETEDDATE, CHANGEDATE) for ordering to handle NULL WOCOMPLETEDDATE
# =============================================================================
repair_window = Window.partitionBy("GB_ASSETREGISTRATIONNO").orderBy(
    F.coalesce(F.col("WOCOMPLETEDDATE"), F.col("CHANGEDATE")).desc_nulls_last()
)

# Define repair work types (excludes SERVICE which is regular PMS)
# VALIDATED: In Maximo, recalls/battery work use WORKTYPE='REPAIR', not CD/RC
repair_work_types = ["REPAIR", "BREAKDOWN", "RECALL(C)", "RECALLPROM", "ACCIDENT", "WARRANTY"]

# Get last repair info
df_last_repair = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.trim(F.upper(F.col("STATUS"))) == "CLOSED") &
        (F.trim(F.upper(F.col("WORKTYPE"))).isin(repair_work_types))
        # REMOVED: (F.col("WOCOMPLETEDDATE").isNotNull()) - use CHANGEDATE as fallback
    )
    .withColumn("RowNum", F.row_number().over(repair_window))
    .filter(F.col("RowNum") == 1)
    .select(
        F.col("GB_ASSETREGISTRATIONNO").alias("Vehicle"),
        F.coalesce(F.col("WOCOMPLETEDDATE"), F.col("CHANGEDATE")).cast("date").alias("LastRepairDate"),
        F.substring(F.col("NATUREOFCOMPLAINT"), 1, 500).alias("LastRepairDescription")
    )
)

# Get recent repairs (last 5 repairs concatenated)
df_recent_repairs = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.trim(F.upper(F.col("STATUS"))) == "CLOSED") &
        (F.trim(F.upper(F.col("WORKTYPE"))).isin(repair_work_types))
        # REMOVED: (F.col("WOCOMPLETEDDATE").isNotNull()) - use CHANGEDATE as fallback
    )
    .withColumn("RowNum", F.row_number().over(repair_window))
    .filter(F.col("RowNum") <= 5)
    .withColumn(
        "EffectiveDate",
        F.coalesce(F.col("WOCOMPLETEDDATE"), F.col("CHANGEDATE"))
    )
    .withColumn(
        "RepairEntry",
        F.concat(
            F.date_format(F.col("EffectiveDate"), "dd.MM.yyyy"),
            F.lit(": "),
            F.substring(F.col("NATUREOFCOMPLAINT"), 1, 100)
        )
    )
    .groupBy("GB_ASSETREGISTRATIONNO")
    .agg(
        F.concat_ws(" | ", F.collect_list("RepairEntry")).alias("RecentRepairs")
    )
    .select(
        F.col("GB_ASSETREGISTRATIONNO").alias("Vehicle"),
        F.col("RecentRepairs")
    )
)

# Get battery replacement info (check if battery was actually REPLACED, not just diagnosed)
# FIX: Must contain "REPLACE BATTERY" or "BATTERY REPLACE" as adjacent words
# Example: "CHECK BATTERY CONDITION" + "REPLACE PCV FILTER" should NOT match
# Only "REPLACE BATTERY" or "REPLACED BATTERY" or "BATTERY REPLACEMENT" should match
# GK_DESCRIPTION (from gb_kardex.description) contains the actual repair actions like "REPLACE BATTERY"
battery_window = Window.partitionBy("GB_ASSETREGISTRATIONNO").orderBy(
    F.coalesce(F.col("WOCOMPLETEDDATE"), F.col("CHANGEDATE")).desc_nulls_last()
)

df_battery_info = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.trim(F.upper(F.col("STATUS"))) == "CLOSED") &
        # Must have "REPLACE" and "BATTERY" as adjacent words (within a few characters)
        # Patterns: "REPLACE BATTERY", "REPLACED BATTERY", "BATTERY REPLACE", "BATTERY REPLACED", "BATTERY REPLACEMENT"
        # Use regex to match these patterns
        (
            F.upper(F.coalesce(F.col("GK_DESCRIPTION"), F.lit(""))).rlike("REPLACE[D]?\\s+BATTERY|BATTERY\\s+REPLACE[D]?|BATTERY\\s+REPLACEMENT") |
            F.upper(F.col("NATUREOFCOMPLAINT")).rlike("REPLACE[D]?\\s+BATTERY|BATTERY\\s+REPLACE[D]?|BATTERY\\s+REPLACEMENT") |
            F.upper(F.col("WO_DESCRIPTION")).rlike("REPLACE[D]?\\s+BATTERY|BATTERY\\s+REPLACE[D]?|BATTERY\\s+REPLACEMENT")
        )
    )
    .withColumn("RowNum", F.row_number().over(battery_window))
    .filter(F.col("RowNum") == 1)
    .select(
        F.col("GB_ASSETREGISTRATIONNO").alias("Vehicle"),
        F.lit("Yes").alias("BatteryReplaced"),
        F.coalesce(F.col("WOCOMPLETEDDATE"), F.col("CHANGEDATE")).cast("date").alias("BatteryReplacementDate")
    )
)

# Get latest driver name per vehicle (from most recent work order with driver info)
driver_window = Window.partitionBy("GB_ASSETREGISTRATIONNO").orderBy(
    F.coalesce(F.col("WOCOMPLETEDDATE"), F.col("CHANGEDATE")).desc_nulls_last()
)

df_driver_info = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.col("GB_DRIVERNAME").isNotNull()) &
        (F.trim(F.col("GB_DRIVERNAME")) != "")
    )
    .withColumn("RowNum", F.row_number().over(driver_window))
    .filter(F.col("RowNum") == 1)
    .select(
        F.col("GB_ASSETREGISTRATIONNO").alias("Vehicle"),
        F.trim(F.col("GB_DRIVERNAME")).alias("DriverName")
    )
)

# Join all together (including repair data, battery info, and initiated service description)
df_vehicle_service = (
    df_service_info.alias("svc")
    .join(df_last_completed.alias("last"), "Vehicle", "left")
    .join(df_next_service.alias("next"), "Vehicle", "left")
    .join(df_initiated_service.alias("init"), "Vehicle", "left")
    .join(df_current_mileage.alias("curr"), "Vehicle", "left")
    .join(df_last_repair.alias("repair"), "Vehicle", "left")
    .join(df_recent_repairs.alias("repairs"), "Vehicle", "left")
    .join(df_battery_info.alias("batt"), "Vehicle", "left")
    .join(df_service_count.alias("svccount"), "Vehicle", "left")
    .join(df_driver_info.alias("drv"), "Vehicle", "left")
    .select(
        F.col("svc.Vehicle"),
        F.col("next.NextServiceDate"),
        F.col("svc.WarrantyDate"),
        F.col("svc.WarrantyExtendDate"),
        F.col("svc.ServicePackageCount"),
        # ServiceDoneCount: Use actual count of CLOSED SERVICE work orders
        # FIX: PMCOUNTER - 1 was unreliable for exhausted packages (PC9860U showed 11 instead of 12)
        F.coalesce(F.col("svccount.ActualServicesDone"), F.lit(0)).alias("ServiceDoneCount"),
        # LastServiceDate from the most recent CLOSED work order's WOCOMPLETEDDATE
        F.col("last.LastServiceDate"),
        F.col("last.LastMileage"),
        # NextServiceMileage calculation:
        # PMP = Regular package → LastMileage + MeterFrequency (e.g., 87217 + 10000 = 97217)
        # PMS = Milestone service → Extract from next service description (e.g., "PMS SVC - 100,000KM" → 100000)
        # CMP = Comprehensive maintenance → Often time-based, no mileage calc needed
        F.when(
            # PMP: Calculate as LastMileage + MeterFrequency
            (F.col("svc.ServicePackageType").startswith("PMP")) &
            (F.col("last.LastMileage").isNotNull()) &
            (F.col("svc.METER_FREQUENCY").isNotNull()) &
            (F.col("svc.METER_FREQUENCY") > 0),
            F.col("last.LastMileage") + F.col("svc.METER_FREQUENCY")
        ).when(
            # PMS: Extract milestone mileage from next service description
            (F.col("svc.ServicePackageType").startswith("PMS")) &
            (F.col("init.NextServiceDescription").isNotNull()),
            extract_milestone_mileage_from_description(F.col("init.NextServiceDescription"))
        ).when(
            # PMS fallback: Extract from last service description if no INITIATED WO
            (F.col("svc.ServicePackageType").startswith("PMS")) &
            (F.col("svc.LastServiceDescription").isNotNull()),
            extract_milestone_mileage_from_description(F.col("svc.LastServiceDescription"))
        ).otherwise(None).cast("decimal(18,0)").alias("NextServiceMileage"),
        # ServicePackageBalance: Use actual ServiceDoneCount for accuracy
        # FIX: PMCOUNTER formula was unreliable (showed 1 remaining when all 12 done for PC9860U)
        F.greatest(
            F.col("svc.ServicePackageCount") - F.coalesce(F.col("svccount.ActualServicesDone"), F.lit(0)),
            F.lit(0)
        ).alias("ServicePackageBalance"),
        # Description: Use INITIATED work order's WO_DESCRIPTION (correct next service type)
        # Fall back to last completed service's WO_DESCRIPTION for exhausted packages
        # Final fallback to PM's Description template
        F.coalesce(F.col("init.NextServiceDescription"), F.col("svc.LastServiceDescription"), F.col("svc.Description")).alias("Description"),
        F.when(F.col("svc.GB_LOCATION") == 7, "Tuas")
         .when(F.col("svc.GB_LOCATION") == 9, "Changi")
         .otherwise(None).alias("Location"),
        F.col("curr.CurrentMileage"),
        F.col("svc.RegistrationDate"),
        F.col("svc.WorkOrderNum"),
        F.col("svc.FREQUENCY").cast("decimal(10,2)").alias("MonthlyFrequency"),
        F.col("svc.METER_FREQUENCY").cast("decimal(10,2)").alias("MeterFrequency"),
        # ServiceInterval as human-readable string (e.g., "10000km / 3 months")
        F.when(
            (F.col("svc.METER_FREQUENCY").isNotNull()) & (F.col("svc.FREQUENCY").isNotNull()),
            F.concat(
                F.col("svc.METER_FREQUENCY").cast("int"),
                F.lit("km / "),
                F.col("svc.FREQUENCY").cast("int"),
                F.lit(" months")
            )
        ).alias("ServiceInterval"),
        # Repair fields
        F.col("repair.LastRepairDate"),
        F.col("repair.LastRepairDescription"),
        F.col("repairs.RecentRepairs"),
        # Battery replacement info
        F.coalesce(F.col("batt.BatteryReplaced"), F.lit("No")).alias("BatteryReplaced"),
        F.col("batt.BatteryReplacementDate"),
        # Customer info
        F.col("svc.CUSTOMER").alias("CUSTOMER"),
        F.col("svc.NAME").alias("NAME"),
        F.col("svc.PAYTERM").alias("PAYTERM"),
        # Internal remarks containing warranty/term information
        F.col("svc.InternalRemarks").alias("GB_INTERNALREMARKS"),
        # Detailed warranty terms from GB_VEHSPECANDCOMM
        F.col("svc.VehSpecAndComm").alias("GB_VEHSPECANDCOMM"),
        # Contract end date from PLUSPAGREEMENT
        F.col("svc.ContractEndDate").alias("CONTRACT_ENDDATE"),
        # Entitlement information from CAENTITLE
        F.col("svc.SERVICE_ENTITLEMENT"),
        F.col("svc.SERVICE_USED"),
        F.col("svc.PARTS_ENTITLEMENT"),
        F.col("svc.PARTS_CONSUMED"),
        # Previous agreement (after renewal)
        F.col("svc.PREV_AGREEMENT_NUM"),
        F.col("svc.PREV_CONTRACT_ENDDATE"),
        F.col("svc.PREV_CONTRACT_TYPE"),
        # Salesman from ASSET table
        F.col("svc.GB_SALESMAN"),
        # Driver name from most recent work order
        F.col("drv.DriverName").alias("GB_DRIVERNAME")
    )
)

vehicle_service_count = df_vehicle_service.count()
print(f"GBVehicleNextService records: {vehicle_service_count}")

# Uncache after use
df_full_customer_service.unpersist()


# =============================================================================
# STEP 5: Push GBVehicleNextService to Azure SQL
# =============================================================================
print("=" * 60)
print("STEP 5: Pushing GBVehicleNextService to Azure SQL")
print("=" * 60)

target_table_vehicle = "dbo.GBVehicleNextService"
vehicle_target_exists = table_exists("GBVehicleNextService")

# =============================================================================
# SCHEMA MIGRATION: Ensure CUSTOMER and NAME columns exist
# =============================================================================
try:
    print("Checking if CUSTOMER/NAME columns exist in GBVehicleNextService...")
    add_vehicle_columns_sql = """
    IF EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND type = 'U')
    BEGIN
        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'CUSTOMER')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD CUSTOMER NVARCHAR(50) NULL;
            PRINT 'Added CUSTOMER column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'NAME')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD NAME NVARCHAR(255) NULL;
            PRINT 'Added NAME column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'PAYTERM')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD PAYTERM NVARCHAR(50) NULL;
            PRINT 'Added PAYTERM column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'GB_INTERNALREMARKS')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD GB_INTERNALREMARKS NVARCHAR(MAX) NULL;
            PRINT 'Added GB_INTERNALREMARKS column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'GB_VEHSPECANDCOMM')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD GB_VEHSPECANDCOMM NVARCHAR(MAX) NULL;
            PRINT 'Added GB_VEHSPECANDCOMM column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'CONTRACT_ENDDATE')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD CONTRACT_ENDDATE DATE NULL;
            PRINT 'Added CONTRACT_ENDDATE column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'SERVICE_ENTITLEMENT')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD SERVICE_ENTITLEMENT INT NULL;
            PRINT 'Added SERVICE_ENTITLEMENT column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'SERVICE_USED')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD SERVICE_USED INT NULL;
            PRINT 'Added SERVICE_USED column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'PARTS_ENTITLEMENT')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD PARTS_ENTITLEMENT DECIMAL(18,2) NULL;
            PRINT 'Added PARTS_ENTITLEMENT column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'PARTS_CONSUMED')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD PARTS_CONSUMED DECIMAL(18,2) NULL;
            PRINT 'Added PARTS_CONSUMED column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'PREV_AGREEMENT_NUM')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD PREV_AGREEMENT_NUM NVARCHAR(50) NULL;
            PRINT 'Added PREV_AGREEMENT_NUM column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'PREV_CONTRACT_ENDDATE')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD PREV_CONTRACT_ENDDATE DATE NULL;
            PRINT 'Added PREV_CONTRACT_ENDDATE column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'PREV_CONTRACT_TYPE')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD PREV_CONTRACT_TYPE NVARCHAR(255) NULL;
            PRINT 'Added PREV_CONTRACT_TYPE column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'GB_SALESMAN')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD GB_SALESMAN NVARCHAR(255) NULL;
            PRINT 'Added GB_SALESMAN column to GBVehicleNextService';
        END

        IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.GBVehicleNextService') AND name = 'GB_DRIVERNAME')
        BEGIN
            ALTER TABLE dbo.GBVehicleNextService ADD GB_DRIVERNAME NVARCHAR(255) NULL;
            PRINT 'Added GB_DRIVERNAME column to GBVehicleNextService';
        END
    END
    """
    execute_sql(add_vehicle_columns_sql)
except Exception as e:
    print(f"Warning: Could not check/update GBVehicleNextService schema: {str(e)}")

try:
    # =================================================================
    # ALWAYS do TRUNCATE + INSERT for GBVehicleNextService
    # Since it's an aggregated view rebuilt from full GBCustomerService data
    # =================================================================
    print("Performing TRUNCATE + INSERT for GBVehicleNextService (full rebuild)")
    
    if vehicle_target_exists:
        print("Truncating existing table...")
        execute_sql(f"TRUNCATE TABLE {target_table_vehicle}")
    
    print(f"Inserting {vehicle_service_count} records...")
    (
        df_vehicle_service.write.format("jdbc")
        .option("url", jdbc_url)
        .option("dbtable", target_table_vehicle)
        .options(**jdbc_props)
        .option("batchsize", "10000")
        .mode("append" if vehicle_target_exists else "overwrite")
        .save()
    )
    print("GBVehicleNextService refresh completed!")
    
    # Log successful sync
    vehicle_sync_end = datetime.now()
    log_sync("GBVehicleNextService", "SUCCESS", vehicle_service_count, vehicle_sync_start, vehicle_sync_end)
    
except Exception as e:
    vehicle_sync_end = datetime.now()
    log_sync("GBVehicleNextService", "FAILED", 0, vehicle_sync_start, vehicle_sync_end, str(e))
    raise


# =============================================================================
# STEP 6: Sync GBWorkOrderParts (Parts count per work order)
# =============================================================================
print("=" * 60)
print("STEP 6: Syncing GBWorkOrderParts (Parts count per work order)")
print("=" * 60)

if matusetrans_available:
    parts_sync_start = datetime.now()
    target_table_parts = "dbo.GBWorkOrderParts"

    try:
        # Create table if not exists
        create_parts_table_sql = """
        IF NOT EXISTS (SELECT * FROM sys.objects WHERE object_id = OBJECT_ID(N'dbo.GBWorkOrderParts') AND type = 'U')
        BEGIN
            CREATE TABLE dbo.GBWorkOrderParts (
                WONUM NVARCHAR(50) PRIMARY KEY,
                PARTS_COUNT INT NOT NULL DEFAULT 0,
                TOTAL_QTY DECIMAL(18,2) NULL,
                LAST_UPDATED DATETIME2 DEFAULT GETUTCDATE()
            );
            CREATE INDEX IX_GBWorkOrderParts_PartsCount ON dbo.GBWorkOrderParts(PARTS_COUNT);
            PRINT 'Created GBWorkOrderParts table';
        END
        """
        execute_sql(create_parts_table_sql)

        # Add LAST_UPDATED column with current timestamp
        matusetrans_with_timestamp = matusetrans.withColumn(
            "LAST_UPDATED",
            F.current_timestamp()
        )

        parts_count = matusetrans_with_timestamp.count()
        print(f"GBWorkOrderParts records to sync: {parts_count}")

        # Truncate and reload (full refresh for this small table)
        parts_exists = table_exists("GBWorkOrderParts")
        if parts_exists:
            print("Truncating existing GBWorkOrderParts table...")
            execute_sql(f"TRUNCATE TABLE {target_table_parts}")

        print(f"Inserting {parts_count} records...")
        (
            matusetrans_with_timestamp.write.format("jdbc")
            .option("url", jdbc_url)
            .option("dbtable", target_table_parts)
            .options(**jdbc_props)
            .option("batchsize", "10000")
            .mode("append" if parts_exists else "overwrite")
            .save()
        )
        print("GBWorkOrderParts sync completed!")

        # Log successful sync
        parts_sync_end = datetime.now()
        log_sync("GBWorkOrderParts", "SUCCESS", parts_count, parts_sync_start, parts_sync_end)

    except Exception as e:
        parts_sync_end = datetime.now()
        log_sync("GBWorkOrderParts", "FAILED", 0, parts_sync_start, parts_sync_end, str(e))
        print(f"WARNING: GBWorkOrderParts sync failed: {str(e)}")
        # Don't raise - allow pipeline to continue
else:
    print("Skipping GBWorkOrderParts sync (matusetrans not available)")


# =============================================================================
# STEP 7: Cleanup
# =============================================================================
print("=" * 60)
print("STEP 7: Cleanup staging tables")
print("=" * 60)

cleanup_sql = """
IF OBJECT_ID('dbo.staging_GBCustomerService', 'U') IS NOT NULL 
    DROP TABLE dbo.staging_GBCustomerService;
"""

try:
    execute_sql(cleanup_sql)
    print("Staging tables dropped")
except Exception as e:
    print(f"Cleanup warning: {str(e)}")

# Uncache
df_customer_service.unpersist()


# =============================================================================
# SUMMARY
# =============================================================================
print("=" * 60)
print("PROCESSING COMPLETE")
print("=" * 60)
print(f"Mode: {'FULL REFRESH (TRUNCATE + INSERT)' if is_full_refresh else 'INCREMENTAL (MERGE)'}")
print(f"GBCustomerService records processed: {customer_service_count}")
print(f"GBVehicleNextService records processed: {vehicle_service_count}")
if matusetrans_available:
    print(f"GBWorkOrderParts records processed: {parts_count if 'parts_count' in dir() else 'N/A'}")
else:
    print("GBWorkOrderParts: Skipped (matusetrans not available)")
print(f"Sync logged to SyncLog table")
print("=" * 60)

# =============================================================================
# STEP 8: Cleanup and Release Resources
# =============================================================================
print("Releasing Spark resources...")

# Clear all cached DataFrames
spark.catalog.clearCache()

# Note: Do NOT call spark.stop() in managed environments (Synapse/Fabric)
# The session is shared and managed by the platform

print("Notebook complete.")