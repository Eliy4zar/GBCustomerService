// Diagnostic script to check if GBJ7969H was synced to StagingDB
const sql = require('mssql');
require('dotenv').config({ path: '.env.local' });

const config = {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    server: process.env.DB_SERVER,
    database: process.env.DB_DATABASE,
    options: {
        encrypt: true,
        trustServerCertificate: false,
        connectTimeout: 30000,
        requestTimeout: 60000
    }
};

async function diagnose() {
    try {
        console.log('\n🔍 DIAGNOSTIC: Checking ETL Sync Status\n');
        console.log('Connecting to:', config.server, '/', config.database);

        await sql.connect(config);
        console.log('✅ Connected successfully\n');

        // 1. Check SyncLog for recent syncs
        console.log('=' .repeat(70));
        console.log('1. RECENT ETL SYNC HISTORY (Last 5 runs)');
        console.log('=' .repeat(70));
        const syncLog = await sql.query`
            SELECT TOP 5
                TableName,
                Status,
                RecordsProcessed,
                SyncStartDate,
                SyncEndDate,
                ErrorMessage
            FROM SyncLog
            ORDER BY SyncEndDate DESC
        `;
        console.table(syncLog.recordset);

        // 2. Check if GBJ7969H exists in GBCustomerService
        console.log('\n' + '=' .repeat(70));
        console.log('2. CHECKING GBJ7969H IN GBCustomerService');
        console.log('=' .repeat(70));
        const gbcs = await sql.query`
            SELECT TOP 5
                GB_ASSETREGISTRATIONNO,
                SITEID,
                WONUM,
                STATUS,
                WORKTYPE,
                WOCOMPLETEDDATE,
                CHANGEDATE
            FROM GBCustomerService WITH(NOLOCK)
            WHERE GB_ASSETREGISTRATIONNO = 'GBJ7969H'
            ORDER BY CHANGEDATE DESC
        `;

        if (gbcs.recordset.length > 0) {
            console.log('✅ FOUND in GBCustomerService');
            console.table(gbcs.recordset);
        } else {
            console.log('❌ NOT FOUND in GBCustomerService');
        }

        // 3. Check if GBJ7969H exists in GBVehicleNextService
        console.log('\n' + '=' .repeat(70));
        console.log('3. CHECKING GBJ7969H IN GBVehicleNextService');
        console.log('=' .repeat(70));
        const gbvns = await sql.query`
            SELECT *
            FROM GBVehicleNextService WITH(NOLOCK)
            WHERE Vehicle = 'GBJ7969H'
        `;

        if (gbvns.recordset.length > 0) {
            console.log('✅ FOUND in GBVehicleNextService');
            console.table(gbvns.recordset);
        } else {
            console.log('❌ NOT FOUND in GBVehicleNextService');
        }

        // 4. Check MV vs GBE record counts
        console.log('\n' + '=' .repeat(70));
        console.log('4. SITE DISTRIBUTION IN STAGINGDB');
        console.log('=' .repeat(70));
        const siteCounts = await sql.query`
            SELECT
                SITEID,
                COUNT(DISTINCT GB_ASSETREGISTRATIONNO) as UniqueVehicles,
                COUNT(*) as TotalRecords
            FROM GBCustomerService WITH(NOLOCK)
            GROUP BY SITEID
            ORDER BY SITEID
        `;
        console.table(siteCounts.recordset);

        // 5. Sample MV vehicles (to see if ANY MV data exists)
        console.log('\n' + '=' .repeat(70));
        console.log('5. SAMPLE MV VEHICLES IN STAGINGDB (Top 10)');
        console.log('=' .repeat(70));
        const mvSample = await sql.query`
            SELECT DISTINCT TOP 10
                GB_ASSETREGISTRATIONNO,
                SITEID,
                MAX(WOCOMPLETEDDATE) as LastServiceDate
            FROM GBCustomerService WITH(NOLOCK)
            WHERE SITEID = 'MV'
            GROUP BY GB_ASSETREGISTRATIONNO, SITEID
            ORDER BY MAX(WOCOMPLETEDDATE) DESC
        `;

        if (mvSample.recordset.length > 0) {
            console.log('✅ MV data exists in StagingDB');
            console.table(mvSample.recordset);
        } else {
            console.log('❌ NO MV data found in StagingDB - ETL may not have run or failed');
        }

        await sql.close();

        console.log('\n' + '=' .repeat(70));
        console.log('DIAGNOSTIC COMPLETE');
        console.log('=' .repeat(70));

    } catch (error) {
        console.error('\n❌ ERROR:', error.message);

        if (error.message.includes('firewall')) {
            console.log('\n💡 SOLUTION: Add your IP to Azure SQL firewall rules');
            console.log('   Current IP: Check https://whatismyipaddress.com/');
            console.log('   Azure Portal → SQL Database → Firewalls and virtual networks');
        }
    }
}

diagnose();
