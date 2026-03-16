import { executeQuery, executeMaximoQuery } from '../lib/db';
import sql from 'mssql';

export interface AccidentWorkOrder {
    workOrder: string;
    completedDate: Date | null;
    description: string | null;
    nature: string | null;
    partsCount: number;
    claimType: string | null;  // OD (Own Damage), TP (Third Party), WS (Windscreen)
}

export interface PartsEntitlementInfo {
    agreement: string | null;
    partsEntitlement: number;
    partsConsumed: number;
    partsBalance: number;
    entitlementDetails: Array<{
        description: string | null;
        quantity: number;
        usedQty: number;
        balanceQty: number;
    }>;
    consumptionDetails: Array<{
        workOrder: string;
        itemNum: string;
        description: string | null;
        quantity: number;
        transDate: Date | null;
    }>;
}

export interface CustomerInfo {
    customerCode: string | null;
    customerName: string | null;
    paymentTerm: string | null;
    // Additional fields that may be available
    address: string | null;
    contactPerson: string | null;
    phone: string | null;
}

// ============ CSE Mode Interfaces ============
export interface CSEVehicleSummary {
    regNo: string;
    currentMileage: number | null;
    customerName: string | null;
    customerCode: string | null;
    warrantyStatus: string;
    warrantyEndDate: Date | null;
    isWarrantyExtended: boolean;
    servicePackageTotal: number;
    servicePackageUsed: number;
    servicePackageRemaining: number;
    contractTerms: string | null;
    contractEndDate: Date | null;
    // Entitlement tracking
    serviceEntitlement: number | null;
    serviceUsed: number | null;
    partsEntitlement: number | null;
    partsConsumed: number | null;
    // Previous agreement (after renewal)
    prevAgreementNum: string | null;
    prevContractEndDate: Date | null;
    prevContractType: string | null;
    lastServiceDate: Date | null;
    lastServiceMileage: number | null;
    nextServiceDate: Date | null;
    nextServiceMileage: number | null;
    isOverdueByTime: boolean;
    isOverdueByMileage: boolean;
    serviceType: string | null;
    location: string | null;
}

export interface ComplianceReport {
    lastServiceDate: Date | null;
    lastServiceMileage: number | null;
    nextServiceDate: Date | null;
    nextServiceMileage: number | null;
    currentMileage: number | null;
    overdueByDays: number;
    overdueByKm: number;
    averageIntervalMonths: number | null;
    standardIntervalMonths: number | null;
    averageIntervalKm: number | null;
    standardIntervalKm: number | null;
    complianceStatus: 'ON_TRACK' | 'OVERDUE_TIME' | 'OVERDUE_MILEAGE' | 'OVERDUE_BOTH';
}

export interface ComplaintRecord {
    workOrder: string;
    date: Date | null;
    description: string | null;
    nature: string | null;
    workType: string | null;
    daysFromPrevious: number | null;
}

export interface OutstandingJob {
    workOrder: string;
    description: string | null;
    status: string;
    createdDate: Date | null;
    workType: string | null;
}

// ============ SSE Mode Interfaces ============
export interface CustomerSummary {
    customerCode: string;
    customerName: string | null;
    paymentTerm: string | null;
    totalVehicles: number;
    totalRevenue: number;
    totalVisits: number;
}

export interface FleetVehicle {
    regNo: string;
    packageTotal: number;
    packageUsed: number;
    packageRemaining: number;
    warrantyEndDate: Date | null;
    warrantyStatus: 'active' | 'expiring' | 'expired' | 'none';
    contractStatus: 'active' | 'expiring' | 'expired' | 'none';
    location: string | null;
    nextServiceDate: Date | null;
    currentMileage: number | null;
}

export interface RenewalScore {
    score: 'HIGH' | 'MEDIUM' | 'LOW';
    factors: string[];
}

export interface VehicleInfo {
    regNo: string;
    nextServiceDate: Date;
    serviceType: string;
    warrantyEndDate: Date | null;
    warrantyExtendDate: Date | null;
    servicePackageTotal: number;
    servicePackageUsed: number;
    servicePackageRemaining: number;
    lastServiceDate: Date | null;
    lastMileage: number;
    currentMileage: number;
    location: string;
    lastRepairJob: string | null;
    interval: string;
    // New fields for enhanced service info
    nextServiceMileage: number | null;
    serviceInterval: string | null;
    // Repair tracking fields
    lastRepairDate: Date | null;
    lastRepairDescription: string | null;
    recentRepairs: string | null;
    // Battery replacement fields
    batteryReplaced: string;
    batteryReplacementDate: Date | null;
    // Customer info fields
    customerCode: string | null;
    customerName: string | null;
    paymentTerm: string | null;
    // Warranty and term information from internal remarks
    internalRemarks: string | null;
    // Detailed warranty terms from GB_VEHSPECANDCOMM
    vehSpecAndComm: string | null;
    // Contract end date from PLUSPAGREEMENT
    contractEndDate: Date | null;
    // Entitlement information from CAENTITLE
    serviceEntitlement: number | null;
    serviceUsed: number | null;
    partsEntitlement: number | null;
    partsConsumed: number | null;
    // Previous agreement (after renewal)
    prevAgreementNum: string | null;
    prevContractEndDate: Date | null;
    prevContractType: string | null;
}

export class VehicleService {

    static async getVehicleDetails(regNo: string): Promise<VehicleInfo | null> {
        // Main query from GBVehicleNextService with fallback to GBCustomerService for mileage when NULL
        const query = `
      SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

      -- Get the last completed service mileage from GBCustomerService (fallback when LastMileage is NULL)
      ;WITH ServiceFrequency AS (
        SELECT TOP 1
          GB_ASSETREGISTRATIONNO,
          FREQUENCY as freq,
          FREQUNIT as freqUnit,
          METER_FREQUENCY as meterFreq,
          GB_SERVCODE as servCode
        FROM GBCustomerService WITH(NOLOCK)
        WHERE GB_ASSETREGISTRATIONNO = @regNo
          AND WORKTYPE = 'SERVICE'
          AND FREQUENCY IS NOT NULL
        ORDER BY WOCOMPLETEDDATE DESC
      ),
      LastCompletedService AS (
        SELECT TOP 1
          GB_ASSETREGISTRATIONNO,
          CAST(LASTWOMILEAGE AS DECIMAL(18,0)) as LastCompletedMileage
        FROM GBCustomerService WITH(NOLOCK)
        WHERE GB_ASSETREGISTRATIONNO = @regNo
          AND WORKTYPE IN ('SERVICE', 'ACCIDENT')
          AND STATUS = 'CLOSED'
          AND LASTWOMILEAGE IS NOT NULL
        ORDER BY WOCOMPLETEDDATE DESC
      )
      SELECT TOP 1
        v.Vehicle as regNo,
        v.NextServiceDate as nextServiceDate,
        v.Description as serviceType,
        v.WarrantyDate as warrantyEndDate,
        v.WarrantyExtendDate as warrantyExtendDate,
        v.ServicePackageCount as servicePackageTotal,
        v.ServiceDoneCount as servicePackageUsed,
        v.ServicePackageBalance as servicePackageRemaining,
        -- Use LastServiceDate from GBVehicleNextService (this is the authoritative source)
        v.LastServiceDate as lastServiceDate,
        -- Use LastMileage from GBVehicleNextService, fallback to GBCustomerService if NULL
        COALESCE(v.LastMileage, lcs.LastCompletedMileage, v.CurrentMileage) as lastMileage,
        v.CurrentMileage as currentMileage,
        v.Location as location,
        COALESCE(
          CONCAT(CAST(v.MonthlyFrequency AS INT), ' Months / ', FORMAT(v.MeterFrequency, 'N0'), ' KM'),
          CONCAT(CAST(sf.freq AS INT), ' ', sf.freqUnit, ' / ', FORMAT(sf.meterFreq, 'N0'), ' KM')
        ) as interval,
        v.NextServiceMileage as nextServiceMileage,
        COALESCE(v.ServiceInterval, sf.servCode) as serviceInterval,
        v.LastRepairDate as lastRepairDate,
        v.LastRepairDescription as lastRepairDescription,
        v.RecentRepairs as recentRepairs,
        v.BatteryReplaced as batteryReplaced,
        v.BatteryReplacementDate as batteryReplacementDate,
        v.CUSTOMER as customerCode,
        v.NAME as customerName,
        v.PAYTERM as paymentTerm,
        v.GB_INTERNALREMARKS as internalRemarks,
        v.GB_VEHSPECANDCOMM as vehSpecAndComm,
        v.CONTRACT_ENDDATE as contractEndDate,
        v.SERVICE_ENTITLEMENT as serviceEntitlement,
        v.SERVICE_USED as serviceUsed,
        v.PARTS_ENTITLEMENT as partsEntitlement,
        v.PARTS_CONSUMED as partsConsumed,
        v.PREV_AGREEMENT_NUM as prevAgreementNum,
        v.PREV_CONTRACT_ENDDATE as prevContractEndDate,
        v.PREV_CONTRACT_TYPE as prevContractType,
        v.GB_DRIVERNAME as driverName
      FROM GBVehicleNextService v WITH(NOLOCK)
      LEFT JOIN LastCompletedService lcs ON lcs.GB_ASSETREGISTRATIONNO = v.Vehicle
      LEFT JOIN ServiceFrequency sf ON sf.GB_ASSETREGISTRATIONNO = v.Vehicle
      WHERE v.Vehicle = @regNo
    `;

        const result = await executeQuery(query, [
            { name: 'regNo', type: sql.NVarChar, value: regNo }
        ]);

        return result[0] || null;
    }

    /**
     * Get agreement sales person from PLUSPAGREEMENT.GB_SALESMANCODE
     * Joins via ASSET.GB_CUSTOMERAGREEMENT → PLUSPAGREEMENT.agreement
     */
    static async getSalesman(regNo: string): Promise<string | null> {
        // Try Maximo DB first — get salesman from the vehicle's agreement
        try {
            const query = `
                SELECT TOP 1 pa.gb_salesmancode
                FROM ASSET a WITH(NOLOCK)
                JOIN PLUSPAGREEMENT pa WITH(NOLOCK) ON pa.agreement = a.GB_CUSTOMERAGREEMENT
                WHERE (a.gb_registrationno = @regNo OR a.gb_assetregistrationno = @regNo)
                  AND pa.gb_salesmancode IS NOT NULL AND pa.gb_salesmancode != ''
            `;
            const result = await executeMaximoQuery(query, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);
            if (result[0]?.gb_salesmancode) return result[0].gb_salesmancode;
        } catch (err) {
            console.error('Failed to fetch agreement salesman from Maximo:', err);
        }

        // Fallback: try ASSET.GB_SALESMAN
        try {
            const fallbackQuery = `
                SELECT TOP 1 GB_SALESMAN
                FROM ASSET WITH(NOLOCK)
                WHERE (gb_registrationno = @regNo OR gb_assetregistrationno = @regNo) AND SITEID = 'GBE'
                  AND GB_SALESMAN IS NOT NULL AND GB_SALESMAN != ''
            `;
            const fallbackResult = await executeMaximoQuery(fallbackQuery, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);
            if (fallbackResult[0]?.GB_SALESMAN) return fallbackResult[0].GB_SALESMAN;
        } catch (err) {
            console.error('Failed to fetch salesman from asset:', err);
        }

        // Final fallback: staging DB
        try {
            const stagingQuery = `
                SELECT TOP 1 GB_SALESMAN
                FROM GBVehicleNextService WITH(NOLOCK)
                WHERE Vehicle = @regNo AND GB_SALESMAN IS NOT NULL
            `;
            const stagingResult = await executeQuery(stagingQuery, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);
            return stagingResult[0]?.GB_SALESMAN || null;
        } catch (err) {
            console.error('Failed to fetch salesman from staging:', err);
            return null;
        }
    }

    /**
     * Get driver name — first from GBVehicleNextService (synced by BOT.py),
     * then fall back to Maximo WORKORDER if not found.
     */
    static async getDriverName(regNo: string): Promise<{ driverName: string; driverContact: string | null } | null> {
        // 1. Try GBVehicleNextService (StagingDB, synced by BOT.py) — fast & reliable
        try {
            const stagingResult = await executeQuery(
                `SELECT TOP 1 GB_DRIVERNAME FROM GBVehicleNextService WITH(NOLOCK) WHERE Vehicle = @regNo AND GB_DRIVERNAME IS NOT NULL AND GB_DRIVERNAME != ''`,
                [{ name: 'regNo', type: sql.NVarChar, value: regNo }]
            );
            if (stagingResult[0]?.GB_DRIVERNAME) {
                return {
                    driverName: stagingResult[0].GB_DRIVERNAME,
                    driverContact: null
                };
            }
        } catch (err) {
            console.error('Failed to fetch driver name from StagingDB:', err);
        }

        // 2. Fallback to Maximo WORKORDER (live data, includes driver contact)
        try {
            const query = `
                SELECT TOP 1 w.GB_DRIVERNAME, w.GB_CUSTOMERDRIVERCONT as driverContact
                FROM WORKORDER w WITH(NOLOCK)
                LEFT JOIN ASSET a WITH(NOLOCK) ON a.ASSETNUM = w.ASSETNUM AND a.SITEID = w.SITEID
                WHERE (w.gb_assetregistrationno = @regNo OR a.gb_registrationno = @regNo OR a.gb_assetregistrationno = @regNo)
                  AND w.GB_DRIVERNAME IS NOT NULL AND w.GB_DRIVERNAME != ''
                ORDER BY w.STATUSDATE DESC
            `;
            const result = await executeMaximoQuery(query, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);
            if (result[0]?.GB_DRIVERNAME) {
                return {
                    driverName: result[0].GB_DRIVERNAME,
                    driverContact: result[0].driverContact || null
                };
            }
            return null;
        } catch (err) {
            console.error('Failed to fetch driver name from Maximo:', err);
            return null;
        }
    }

    static async getPartHistory(vehicleReg: string, partName: string): Promise<string | null> {
        try {
            const query = `
                SELECT
                    LastRepairDate,
                    LastRepairDescription,
                    RecentRepairs,
                    BatteryReplaced,
                    BatteryReplacementDate,
                    LastServiceDate,
                    LastMileage
                FROM GBVehicleNextService WITH (NOLOCK)
                WHERE Vehicle = @vehicleReg
            `;

            const result = await executeQuery(query, [
                { name: 'vehicleReg', type: sql.NVarChar, value: vehicleReg }
            ]);

            if (!result || result.length === 0) return null;

            const record = result[0];
            const lowerPart = partName.toLowerCase();

            // Special handling for battery queries
            if (lowerPart.includes('battery') || lowerPart.includes('batt')) {
                if (record.BatteryReplaced === 'Yes' && record.BatteryReplacementDate) {
                    const date = new Date(record.BatteryReplacementDate).toLocaleDateString('en-GB', {
                        day: '2-digit', month: '2-digit', year: 'numeric'
                    });
                    return `Yes, the battery was replaced on ${date}.`;
                }
                return `No battery replacement has been recorded for this vehicle.`;
            }

            // Check in recent repairs for other parts
            const recentRepairs = (record.RecentRepairs || '').toLowerCase();
            const lastRepairDesc = (record.LastRepairDescription || '').toLowerCase();

            if (recentRepairs.includes(lowerPart) || lastRepairDesc.includes(lowerPart)) {
                // Try to find the specific repair from recent repairs
                const repairs = (record.RecentRepairs || '').split(' | ');
                for (const repair of repairs) {
                    if (repair.toLowerCase().includes(lowerPart)) {
                        return `Yes, ${partName} work was done: ${repair}`;
                    }
                }

                if (record.LastRepairDate) {
                    const date = new Date(record.LastRepairDate).toLocaleDateString('en-GB', {
                        day: '2-digit', month: '2-digit', year: 'numeric'
                    });
                    return `Yes, ${partName} was serviced/replaced on ${date}.`;
                }
            }

            return null;
        } catch (error) {
            console.error("Error in getPartHistory:", error);
            return null;
        }
    }

    static async getServiceHistory(regNo: string) {
        const query = `
      SELECT TOP 10
        WORKTYPE as workType,
        STATUS as status,
        WOCOMPLETEDDATE as date,
        LASTWOMILEAGE as mileage,
        GB_LOCATION as location,
        WO_DESCRIPTION as description,
        NATUREOFCOMPLAINT as repairs
      FROM GBCustomerService WITH(NOLOCK)
      WHERE GB_ASSETREGISTRATIONNO = @regNo
        AND UPPER(STATUS) = 'CLOSED'
        AND UPPER(WORKTYPE) IN ('SERVICE', 'REPAIR')
      ORDER BY WOCOMPLETEDDATE DESC
    `;

        return await executeQuery(query, [
            { name: 'regNo', type: sql.VarChar, value: regNo }
        ]);
    }

    /**
     * Get servicing interval analysis — actual average vs standard
     * Calculates average mileage and period between SERVICE work orders
     */
    static async getServicingAnalysis(regNo: string): Promise<any> {
        try {
            // Get all closed SERVICE work orders with dates and mileage (from Maximo)
            const serviceQuery = `
                SELECT gk.WOCOMPLETEDDATE as completedDate, gk.MILEAGE as mileage
                FROM WORKORDER w WITH(NOLOCK)
                JOIN ASSET a WITH(NOLOCK) ON a.ASSETNUM = w.ASSETNUM AND a.SITEID = w.SITEID
                JOIN GB_KARDEX gk ON gk.WONUM = w.WONUM AND gk.ASSETNUM = w.ASSETNUM AND gk.SITEID = w.SITEID
                WHERE (a.gb_registrationno = @regNo OR a.gb_assetregistrationno = @regNo)
                  AND w.STATUS = 'CLOSED' AND w.WORKTYPE = 'SERVICE'
                  AND gk.WOCOMPLETEDDATE IS NOT NULL AND gk.MILEAGE IS NOT NULL
                ORDER BY gk.WOCOMPLETEDDATE ASC
            `;
            const services = await executeMaximoQuery(serviceQuery, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);

            if (services.length < 2) {
                return { error: `Not enough service records to calculate intervals (found ${services.length}).` };
            }

            // Get service standard (frequency and meter frequency from PM)
            const standardQuery = `
                SELECT TOP 1 pm.frequency as freqMonths, pmm.frequency as freqKm
                FROM WORKORDER w WITH(NOLOCK)
                JOIN ASSET a WITH(NOLOCK) ON a.ASSETNUM = w.ASSETNUM AND a.SITEID = w.SITEID
                JOIN PM pm WITH(NOLOCK) ON pm.pmnum = w.pmnum AND pm.siteid = w.siteid
                LEFT JOIN PMMETER pmm WITH(NOLOCK) ON pmm.pmnum = pm.pmnum AND pmm.siteid = pm.siteid
                WHERE (a.gb_registrationno = @regNo OR a.gb_assetregistrationno = @regNo)
                  AND w.WORKTYPE = 'SERVICE'
                  AND pm.frequency IS NOT NULL
                ORDER BY w.STATUSDATE DESC
            `;
            const standardResult = await executeMaximoQuery(standardQuery, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);

            const standardKm = standardResult[0]?.freqKm || null;
            const standardMonths = standardResult[0]?.freqMonths || null;

            // Calculate intervals between consecutive services
            let totalKmGap = 0;
            let totalMonthGap = 0;
            let intervals = 0;

            for (let i = 1; i < services.length; i++) {
                const prevMileage = parseFloat(services[i - 1].mileage);
                const currMileage = parseFloat(services[i].mileage);
                const prevDate = new Date(services[i - 1].completedDate);
                const currDate = new Date(services[i].completedDate);

                const kmGap = currMileage - prevMileage;
                const monthGap = (currDate.getTime() - prevDate.getTime()) / (1000 * 60 * 60 * 24 * 30.44);

                if (kmGap > 0) {
                    totalKmGap += kmGap;
                    totalMonthGap += monthGap;
                    intervals++;
                }
            }

            if (intervals === 0) {
                return { error: 'Could not calculate intervals — no valid mileage gaps found.' };
            }

            const avgKm = Math.round(totalKmGap / intervals);
            const avgMonths = Math.round((totalMonthGap / intervals) * 10) / 10;

            return {
                totalServices: services.length,
                actualAvgMileageInterval: avgKm,
                standardMileageInterval: standardKm ? parseFloat(standardKm) : null,
                mileageStatus: standardKm ? (avgKm <= parseFloat(standardKm) ? 'WITHIN STANDARD' : 'EXCEEDS STANDARD') : 'NO STANDARD SET',
                actualAvgMonthInterval: avgMonths,
                standardMonthInterval: standardMonths ? parseFloat(standardMonths) : null,
                monthStatus: standardMonths ? (avgMonths <= parseFloat(standardMonths) ? 'WITHIN STANDARD' : 'EXCEEDS STANDARD') : 'NO STANDARD SET',
            };
        } catch (err) {
            console.error('Error in servicing analysis:', err);
            return null;
        }
    }

    /**
     * Get accident work orders with parts count for a vehicle
     * Queries GBCustomerService and joins with GBWorkOrderParts for parts count
     */
    static async getAccidentWorkOrders(regNo: string): Promise<AccidentWorkOrder[]> {
        const query = `
            SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

            SELECT TOP 10
                cs.WONUM as workOrder,
                cs.WOCOMPLETEDDATE as completedDate,
                cs.WO_DESCRIPTION as description,
                cs.NATUREOFCOMPLAINT as nature,
                ISNULL(wp.PARTS_COUNT, 0) as partsCount
            FROM GBCustomerService cs WITH(NOLOCK)
            LEFT JOIN GBWorkOrderParts wp WITH(NOLOCK)
                ON cs.WONUM = wp.WONUM
            WHERE cs.GB_ASSETREGISTRATIONNO = @regNo
              AND UPPER(cs.WORKTYPE) = 'ACCIDENT'
              AND UPPER(cs.STATUS) = 'CLOSED'
            ORDER BY cs.WOCOMPLETEDDATE DESC
        `;

        try {
            const result = await executeQuery(query, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);

            return result.map((row: any) => ({
                workOrder: row.workOrder,
                completedDate: row.completedDate,
                description: row.description,
                nature: row.nature,
                partsCount: row.partsCount || 0,
                claimType: extractClaimType(row.description)
            }));
        } catch (error: any) {
            // If GBWorkOrderParts table doesn't exist yet, fallback to query without it
            if (error.message?.includes('Invalid object name') && error.message?.includes('GBWorkOrderParts')) {
                console.log('GBWorkOrderParts table not found, returning accident WOs without parts count');
                return await this.getAccidentWorkOrdersWithoutParts(regNo);
            }
            console.error('Error fetching accident work orders:', error);
            return [];
        }
    }

    /**
     * Fallback: Get accident work orders without parts count (when GBWorkOrderParts doesn't exist)
     */
    private static async getAccidentWorkOrdersWithoutParts(regNo: string): Promise<AccidentWorkOrder[]> {
        const query = `
            SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

            SELECT TOP 10
                WONUM as workOrder,
                WOCOMPLETEDDATE as completedDate,
                WO_DESCRIPTION as description,
                NATUREOFCOMPLAINT as nature
            FROM GBCustomerService WITH(NOLOCK)
            WHERE GB_ASSETREGISTRATIONNO = @regNo
              AND UPPER(WORKTYPE) = 'ACCIDENT'
              AND UPPER(STATUS) = 'CLOSED'
            ORDER BY WOCOMPLETEDDATE DESC
        `;

        try {
            const result = await executeQuery(query, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);

            return result.map((row: any) => ({
                workOrder: row.workOrder,
                completedDate: row.completedDate,
                description: row.description,
                nature: row.nature,
                partsCount: 0, // Parts count not available yet
                claimType: extractClaimType(row.description)
            }));
        } catch (error) {
            console.error('Error fetching accident work orders (fallback):', error);
            return [];
        }
    }

    // ============ CSE Mode Methods ============

    /**
     * Get CSE vehicle summary for incoming call handling
     */
    static async getCSEVehicleSummary(regNo: string): Promise<CSEVehicleSummary | null> {
        const vehicle = await this.getVehicleDetails(regNo);
        if (!vehicle) return null;

        const now = new Date();
        const warrantyDate = vehicle.warrantyEndDate ? new Date(vehicle.warrantyEndDate) : null;
        const nextServiceDate = vehicle.nextServiceDate ? new Date(vehicle.nextServiceDate) : null;

        // Calculate warranty status
        let warrantyStatus = 'N/A';
        if (warrantyDate) {
            if (warrantyDate > now) {
                warrantyStatus = vehicle.warrantyExtendDate ? 'Extended warranty active' : 'Warranty active';
            } else {
                warrantyStatus = 'Expired';
            }
        }

        // Calculate overdue status
        const isOverdueByTime = nextServiceDate ? nextServiceDate < now : false;
        const isOverdueByMileage = vehicle.nextServiceMileage && vehicle.currentMileage
            ? vehicle.currentMileage > vehicle.nextServiceMileage
            : false;

        // Parse contract terms from internal remarks
        const contractTerms = this.parseContractTerms(vehicle.internalRemarks);

        return {
            regNo: vehicle.regNo,
            currentMileage: vehicle.currentMileage,
            customerName: vehicle.customerName,
            customerCode: vehicle.customerCode,
            warrantyStatus,
            warrantyEndDate: vehicle.warrantyEndDate,
            warrantyExtendDate: vehicle.warrantyExtendDate,
            isWarrantyExtended: !!vehicle.warrantyExtendDate,
            servicePackageTotal: vehicle.servicePackageTotal,
            servicePackageUsed: vehicle.servicePackageUsed,
            servicePackageRemaining: vehicle.servicePackageRemaining,
            contractTerms,
            contractEndDate: vehicle.contractEndDate,
            serviceEntitlement: vehicle.serviceEntitlement,
            serviceUsed: vehicle.serviceUsed,
            partsEntitlement: vehicle.partsEntitlement,
            partsConsumed: vehicle.partsConsumed,
            prevAgreementNum: vehicle.prevAgreementNum,
            prevContractEndDate: vehicle.prevContractEndDate,
            prevContractType: vehicle.prevContractType,
            lastServiceDate: vehicle.lastServiceDate,
            lastServiceMileage: vehicle.lastMileage,
            nextServiceDate: vehicle.nextServiceDate,
            nextServiceMileage: vehicle.nextServiceMileage,
            isOverdueByTime,
            isOverdueByMileage,
            serviceType: vehicle.serviceType,
            location: vehicle.location
        };
    }

    /**
     * Get servicing compliance report
     */
    static async getServicingCompliance(regNo: string): Promise<ComplianceReport | null> {
        const vehicle = await this.getVehicleDetails(regNo);
        if (!vehicle) return null;

        const now = new Date();
        let nextServiceDate = vehicle.nextServiceDate ? new Date(vehicle.nextServiceDate) : null;
        let nextServiceMileage = vehicle.nextServiceMileage;

        // Parse standard intervals from service interval string (e.g., "30000km / 4 months")
        let standardIntervalMonths: number | null = null;
        let standardIntervalKm: number | null = null;
        if (vehicle.serviceInterval) {
            const monthMatch = vehicle.serviceInterval.match(/(\d+)\s*months?/i);
            const kmMatch = vehicle.serviceInterval.match(/(\d+)\s*km/i);
            if (monthMatch) standardIntervalMonths = parseInt(monthMatch[1]);
            if (kmMatch) standardIntervalKm = parseInt(kmMatch[1]);
        }
        // Also parse from interval field (e.g., "4 Months / 30,000 KM")
        if (!standardIntervalMonths && vehicle.interval) {
            const monthMatch = vehicle.interval.match(/(\d+)\s*Months?/i);
            if (monthMatch) standardIntervalMonths = parseInt(monthMatch[1]);
        }
        if (!standardIntervalKm && vehicle.interval) {
            const kmMatch = vehicle.interval.match(/([\d,]+)\s*KM/i);
            if (kmMatch) standardIntervalKm = parseInt(kmMatch[1].replace(/,/g, ''));
        }

        // Fix stale NextServiceDate: if it's before LastServiceDate, recalculate from last service + interval
        const lastServiceDate = vehicle.lastServiceDate ? new Date(vehicle.lastServiceDate) : null;
        if (nextServiceDate && lastServiceDate && nextServiceDate < lastServiceDate) {
            console.log(`Stale NextServiceDate detected: ${nextServiceDate.toISOString()} < LastServiceDate ${lastServiceDate.toISOString()}`);
            if (standardIntervalMonths) {
                const recalculated = new Date(lastServiceDate);
                recalculated.setMonth(recalculated.getMonth() + standardIntervalMonths);
                nextServiceDate = recalculated;
                console.log(`Recalculated NextServiceDate: ${nextServiceDate.toISOString()}`);
            }
            if (standardIntervalKm && vehicle.lastMileage) {
                nextServiceMileage = vehicle.lastMileage + standardIntervalKm;
                console.log(`Recalculated NextServiceMileage: ${nextServiceMileage}`);
            }
        }

        // Calculate overdue days
        let overdueByDays = 0;
        if (nextServiceDate && nextServiceDate < now) {
            overdueByDays = Math.floor((now.getTime() - nextServiceDate.getTime()) / (1000 * 60 * 60 * 24));
        }

        // Calculate overdue km
        let overdueByKm = 0;
        if (nextServiceMileage && vehicle.currentMileage) {
            if (vehicle.currentMileage > nextServiceMileage) {
                overdueByKm = vehicle.currentMileage - nextServiceMileage;
            }
        }

        // Determine compliance status
        let complianceStatus: ComplianceReport['complianceStatus'] = 'ON_TRACK';
        if (overdueByDays > 0 && overdueByKm > 0) {
            complianceStatus = 'OVERDUE_BOTH';
        } else if (overdueByDays > 0) {
            complianceStatus = 'OVERDUE_TIME';
        } else if (overdueByKm > 0) {
            complianceStatus = 'OVERDUE_MILEAGE';
        }

        return {
            lastServiceDate: vehicle.lastServiceDate,
            lastServiceMileage: vehicle.lastMileage,
            nextServiceDate: nextServiceDate,
            nextServiceMileage: nextServiceMileage,
            currentMileage: vehicle.currentMileage,
            overdueByDays,
            overdueByKm,
            averageIntervalMonths: null,
            standardIntervalMonths,
            averageIntervalKm: null,
            standardIntervalKm,
            complianceStatus
        };
    }

    /**
     * Get complaint history for a vehicle
     */
    static async getComplaintHistory(regNo: string): Promise<ComplaintRecord[]> {
        const query = `
            SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

            SELECT TOP 20
                WONUM as workOrder,
                WOCOMPLETEDDATE as date,
                WO_DESCRIPTION as description,
                NATUREOFCOMPLAINT as nature,
                WORKTYPE as workType
            FROM GBCustomerService WITH(NOLOCK)
            WHERE GB_ASSETREGISTRATIONNO = @regNo
              AND UPPER(STATUS) = 'CLOSED'
              AND NATUREOFCOMPLAINT IS NOT NULL
              AND LEN(TRIM(NATUREOFCOMPLAINT)) > 0
            ORDER BY WOCOMPLETEDDATE DESC
        `;

        try {
            const result = await executeQuery(query, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);

            // Calculate days from previous complaint
            const complaints: ComplaintRecord[] = [];
            for (let i = 0; i < result.length; i++) {
                const row = result[i];
                let daysFromPrevious: number | null = null;

                if (i < result.length - 1 && row.date && result[i + 1].date) {
                    const current = new Date(row.date);
                    const previous = new Date(result[i + 1].date);
                    daysFromPrevious = Math.floor((current.getTime() - previous.getTime()) / (1000 * 60 * 60 * 24));
                }

                complaints.push({
                    workOrder: row.workOrder,
                    date: row.date,
                    description: row.description,
                    nature: row.nature,
                    workType: row.workType,
                    daysFromPrevious
                });
            }

            return complaints;
        } catch (error) {
            console.error('Error fetching complaint history:', error);
            return [];
        }
    }

    /**
     * Get outstanding (non-closed) jobs for a vehicle
     */
    static async getOutstandingJobs(regNo: string): Promise<OutstandingJob[]> {
        const query = `
            SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

            SELECT
                WONUM as workOrder,
                WO_DESCRIPTION as description,
                STATUS as status,
                WOTARSTARTDATE as createdDate,
                WORKTYPE as workType
            FROM GBCustomerService WITH(NOLOCK)
            WHERE GB_ASSETREGISTRATIONNO = @regNo
              AND UPPER(STATUS) NOT IN ('CLOSED', 'CANCELLED')
            ORDER BY WOTARSTARTDATE DESC
        `;

        try {
            const result = await executeQuery(query, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);

            return result.map((row: any) => ({
                workOrder: row.workOrder,
                description: row.description,
                status: row.status,
                createdDate: row.createdDate,
                workType: row.workType
            }));
        } catch (error) {
            console.error('Error fetching outstanding jobs:', error);
            return [];
        }
    }

    /**
     * Parse contract terms from internal remarks field
     */
    static parseContractTerms(internalRemarks: string | null): string | null {
        if (!internalRemarks) return null;

        // Extract key information from the remarks
        const lines = internalRemarks.split('\n').map(l => l.trim()).filter(l => l);
        const relevantLines: string[] = [];

        for (const line of lines) {
            const upper = line.toUpperCase();
            // Look for contract-related information
            if (upper.includes('SERVICE') ||
                upper.includes('INTERVAL') ||
                upper.includes('INCLUDE') ||
                upper.includes('EXCLUDE') ||
                upper.includes('OVERHAUL') ||
                upper.includes('AIR-CON') ||
                upper.includes('BRAKE') ||
                upper.includes('CLUTCH') ||
                upper.includes('PACKAGE') ||
                upper.includes('CONTRACT') ||
                upper.includes('MTH') ||
                upper.includes('MONTH')) {
                relevantLines.push(line);
            }
        }

        return relevantLines.length > 0 ? relevantLines.join('\n') : null;
    }

    // ============ SSE Mode Methods ============

    /**
     * Get customer code from a vehicle registration
     */
    static async getCustomerByVehicle(regNo: string): Promise<string | null> {
        const query = `
            SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
            SELECT TOP 1 CUSTOMER as customerCode
            FROM GBVehicleNextService WITH(NOLOCK)
            WHERE Vehicle = @regNo
        `;

        try {
            const result = await executeQuery(query, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);
            return result[0]?.customerCode || null;
        } catch (error) {
            console.error('Error getting customer by vehicle:', error);
            return null;
        }
    }

    /**
     * Get customer summary with fleet statistics
     */
    static async getCustomerSummary(customerCode: string): Promise<CustomerSummary | null> {
        const query = `
            SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

            -- Get customer info and vehicle count
            SELECT TOP 1
                v.CUSTOMER as customerCode,
                v.NAME as customerName,
                v.PAYTERM as paymentTerm,
                (SELECT COUNT(*) FROM GBVehicleNextService WITH(NOLOCK) WHERE CUSTOMER = @customerCode) as totalVehicles
            FROM GBVehicleNextService v WITH(NOLOCK)
            WHERE v.CUSTOMER = @customerCode
        `;

        const revenueQuery = `
            SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

            -- Get total revenue and visits
            SELECT
                COUNT(DISTINCT cs.WONUM) as totalVisits,
                ISNULL(SUM(CASE WHEN cs.STATUS = 'CLOSED' THEN 1 ELSE 0 END), 0) as completedVisits
            FROM GBCustomerService cs WITH(NOLOCK)
            WHERE cs.GB_ASSETREGISTRATIONNO IN (
                SELECT Vehicle FROM GBVehicleNextService WITH(NOLOCK) WHERE CUSTOMER = @customerCode
            )
        `;

        try {
            const [customerResult, revenueResult] = await Promise.all([
                executeQuery(query, [{ name: 'customerCode', type: sql.NVarChar, value: customerCode }]),
                executeQuery(revenueQuery, [{ name: 'customerCode', type: sql.NVarChar, value: customerCode }])
            ]);

            if (!customerResult[0]) return null;

            return {
                customerCode: customerResult[0].customerCode,
                customerName: customerResult[0].customerName,
                paymentTerm: customerResult[0].paymentTerm,
                totalVehicles: customerResult[0].totalVehicles || 0,
                totalRevenue: 0, // TOTALAMOUNT not yet synced - will be 0 for now
                totalVisits: revenueResult[0]?.totalVisits || 0
            };
        } catch (error) {
            console.error('Error fetching customer summary:', error);
            return null;
        }
    }

    /**
     * Get all vehicles for a customer with contract status
     */
    static async getCustomerVehicles(customerCode: string): Promise<FleetVehicle[]> {
        const query = `
            SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

            SELECT
                v.Vehicle as regNo,
                v.ServicePackageCount as packageTotal,
                v.ServiceDoneCount as packageUsed,
                v.ServicePackageBalance as packageRemaining,
                v.WarrantyDate as warrantyEndDate,
                v.Location as location,
                v.NextServiceDate as nextServiceDate,
                v.CurrentMileage as currentMileage
            FROM GBVehicleNextService v WITH(NOLOCK)
            WHERE v.CUSTOMER = @customerCode
            ORDER BY v.NextServiceDate
        `;

        try {
            const result = await executeQuery(query, [
                { name: 'customerCode', type: sql.NVarChar, value: customerCode }
            ]);

            const now = new Date();
            const threeMonthsFromNow = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

            return result.map((row: any) => {
                const warrantyDate = row.warrantyEndDate ? new Date(row.warrantyEndDate) : null;

                // Determine warranty status
                let warrantyStatus: FleetVehicle['warrantyStatus'] = 'none';
                if (warrantyDate) {
                    if (warrantyDate < now) {
                        warrantyStatus = 'expired';
                    } else if (warrantyDate < threeMonthsFromNow) {
                        warrantyStatus = 'expiring';
                    } else {
                        warrantyStatus = 'active';
                    }
                }

                // Determine contract status based on service package balance
                let contractStatus: FleetVehicle['contractStatus'] = 'none';
                const remaining = row.packageRemaining || 0;
                const total = row.packageTotal || 0;
                if (total > 0) {
                    if (remaining <= 0) {
                        contractStatus = 'expired';
                    } else if (remaining <= 2) {
                        contractStatus = 'expiring';
                    } else {
                        contractStatus = 'active';
                    }
                }

                return {
                    regNo: row.regNo,
                    packageTotal: total,
                    packageUsed: row.packageUsed || 0,
                    packageRemaining: remaining,
                    warrantyEndDate: row.warrantyEndDate,
                    warrantyStatus,
                    contractStatus,
                    location: row.location,
                    nextServiceDate: row.nextServiceDate,
                    currentMileage: row.currentMileage
                };
            });
        } catch (error) {
            console.error('Error fetching customer vehicles:', error);
            return [];
        }
    }

    /**
     * Get vehicles with expiring contracts or warranties
     */
    static async getExpiringContracts(customerCode: string): Promise<FleetVehicle[]> {
        const vehicles = await this.getCustomerVehicles(customerCode);
        return vehicles.filter(v =>
            v.contractStatus === 'expiring' ||
            v.warrantyStatus === 'expiring'
        );
    }

    /**
     * Calculate renewal likelihood based on customer data
     */
    static calculateRenewalLikelihood(vehicles: FleetVehicle[], paymentTerm: string | null): RenewalScore {
        const factors: string[] = [];
        let score = 0;

        // Factor 1: Fleet size
        if (vehicles.length >= 5) {
            score += 2;
            factors.push('Large fleet (5+ vehicles)');
        } else if (vehicles.length >= 3) {
            score += 1;
            factors.push('Medium fleet (3-4 vehicles)');
        }

        // Factor 2: Payment term
        if (paymentTerm?.toUpperCase() === 'CREDIT') {
            score += 2;
            factors.push('Good payment history (Credit terms)');
        }

        // Factor 3: Active contracts ratio
        const activeContracts = vehicles.filter(v => v.contractStatus === 'active').length;
        const contractRatio = vehicles.length > 0 ? activeContracts / vehicles.length : 0;
        if (contractRatio >= 0.5) {
            score += 2;
            factors.push(`${Math.round(contractRatio * 100)}% vehicles under active contract`);
        }

        // Factor 4: Vehicles with service history (not expired)
        const withPackages = vehicles.filter(v => v.packageTotal > 0).length;
        if (withPackages === vehicles.length && vehicles.length > 0) {
            score += 1;
            factors.push('All vehicles have had service packages');
        }

        // Determine final score
        let finalScore: RenewalScore['score'];
        if (score >= 5) {
            finalScore = 'HIGH';
        } else if (score >= 3) {
            finalScore = 'MEDIUM';
        } else {
            finalScore = 'LOW';
        }

        if (factors.length === 0) {
            factors.push('Limited customer history');
        }

        return {
            score: finalScore,
            factors
        };
    }

    /**
     * Get customer/company information for a vehicle
     * Uses synced data from GBVehicleNextService view
     */
    static async getCustomerInfo(regNo: string): Promise<CustomerInfo | null> {
        try {
            const query = `
                SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
                SELECT TOP 1
                    CUSTOMER as customerCode,
                    NAME as customerName,
                    PAYTERM as paymentTerm
                FROM GBVehicleNextService WITH(NOLOCK)
                WHERE Vehicle = @regNo
            `;

            const result = await executeQuery(query, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);

            if (!result || result.length === 0) {
                return null;
            }

            const row = result[0];
            return {
                customerCode: row.customerCode,
                customerName: row.customerName,
                paymentTerm: row.paymentTerm,
                address: null, // Not available in current synced data
                contactPerson: null,
                phone: null
            };
        } catch (error) {
            console.error('Error fetching customer info:', error);
            return null;
        }
    }

    /**
     * Get parts entitlement and consumption for a vehicle
     * Uses synced data from GBVehicleNextService view (PARTS_ENTITLEMENT, PARTS_CONSUMED columns)
     */
    static async getPartsEntitlementAndConsumption(regNo: string): Promise<PartsEntitlementInfo | null> {
        try {
            // Query Maximo CAENTITLE directly via ASSET lookup
            const query = `
                SELECT ce.opscode, ce.quantity, ce.usedqty, ce.balanceqty,
                       ce.startdate, ce.enddate, ce.lastwo, ce.lastwodate,
                       ce.agreement, ce.gb_vehiclenum,
                       c.description as opsDescription
                FROM ASSET a WITH(NOLOCK)
                JOIN CAENTITLE ce WITH(NOLOCK) ON ce.gb_vehiclenum = a.ASSETNUM
                LEFT JOIN (
                    SELECT gb_opscode, description,
                           ROW_NUMBER() OVER (PARTITION BY gb_opscode ORDER BY craft) as rn
                    FROM craft WITH(NOLOCK)
                    WHERE gb_opscode IS NOT NULL
                ) c ON c.gb_opscode = ce.opscode AND c.rn = 1
                WHERE (a.gb_registrationno = @regNo OR a.gb_assetregistrationno = @regNo)
                ORDER BY ce.opscode
            `;

            const result = await executeMaximoQuery(query, [
                { name: 'regNo', type: sql.NVarChar, value: regNo }
            ]);

            if (!result || result.length === 0) {
                console.log(`No entitlement found for vehicle: ${regNo}`);
                return null;
            }

            const agreement = result[0].agreement || null;
            let totalQty = 0;
            let totalUsed = 0;
            let totalBalance = 0;

            const entitlementDetails = result.map((row: any) => {
                const qty = row.quantity || 0;
                const used = row.usedqty || 0;
                const balance = row.balanceqty != null ? Number(row.balanceqty) : (qty - used);
                totalQty += qty;
                totalUsed += used;
                totalBalance += balance;
                return {
                    description: row.opsDescription || row.opscode,
                    quantity: qty,
                    usedQty: used,
                    balanceQty: balance,
                };
            });

            return {
                agreement,
                partsEntitlement: totalQty,
                partsConsumed: totalUsed,
                partsBalance: totalBalance >= 0 ? totalBalance : 0,
                entitlementDetails,
                consumptionDetails: []
            };
        } catch (error) {
            console.error('Error fetching parts entitlement and consumption:', error);
            return null;
        }
    }

    /**
     * Full renewal analysis for SSE mode — combines fleet, summary, and expiring contracts
     */
    static async getFullRenewalAnalysis(customerCode: string): Promise<any> {
        try {
            const [vehicles, summary, expiring] = await Promise.all([
                this.getCustomerVehicles(customerCode),
                this.getCustomerSummary(customerCode),
                this.getExpiringContracts(customerCode)
            ]);

            const lowPackageVehicles = vehicles.filter((v: any) =>
                v.servicePackageRemaining !== null && v.servicePackageRemaining <= 2
            );

            return {
                summary,
                totalVehicles: vehicles.length,
                expiringContracts: expiring,
                lowPackageVehicles,
                renewalUrgency: expiring.length > 0 ? 'HIGH' : lowPackageVehicles.length > 0 ? 'MEDIUM' : 'LOW'
            };
        } catch (error) {
            console.error('Error in full renewal analysis:', error);
            return null;
        }
    }
}

/**
 * Extract claim type from work order description
 * OD = Own Damage, TP = Third Party, WS = Windscreen
 */
function extractClaimType(description: string | null): string | null {
    if (!description) return null;
    const upper = description.toUpperCase();
    if (upper.includes('OD CLAIM') || upper.includes('OWN DAMAGE')) return 'OD';
    if (upper.includes('TP CLAIM') || upper.includes('THIRD PARTY')) return 'TP';
    if (upper.includes('WS CLAIM') || upper.includes('WINDSCREEN') || upper.includes('WINDSHIELD')) return 'WS';
    return null;
}
