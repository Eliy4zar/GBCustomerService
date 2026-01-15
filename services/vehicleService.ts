import { executeQuery } from '../lib/db';
import sql from 'mssql';

export interface AccidentWorkOrder {
    workOrder: string;
    completedDate: Date | null;
    description: string | null;
    nature: string | null;
    partsCount: number;
    claimType: string | null;  // OD (Own Damage), TP (Third Party), WS (Windscreen)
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
}

export class VehicleService {

    static async getVehicleDetails(regNo: string): Promise<VehicleInfo | null> {
        // Main query from GBVehicleNextService with fallback to GBCustomerService for mileage when NULL
        const query = `
      SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

      -- Get the last completed service mileage from GBCustomerService (fallback when LastMileage is NULL)
      ;WITH LastCompletedService AS (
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
        COALESCE(v.WarrantyExtendDate, v.WarrantyDate) as warrantyEndDate,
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
        CONCAT(CAST(v.MonthlyFrequency AS INT), ' Months / ', FORMAT(v.MeterFrequency, 'N0'), ' KM') as interval,
        v.NextServiceMileage as nextServiceMileage,
        v.ServiceInterval as serviceInterval,
        v.LastRepairDate as lastRepairDate,
        v.LastRepairDescription as lastRepairDescription,
        v.RecentRepairs as recentRepairs,
        v.BatteryReplaced as batteryReplaced,
        v.BatteryReplacementDate as batteryReplacementDate,
        v.CUSTOMER as customerCode,
        v.NAME as customerName,
        v.PAYTERM as paymentTerm,
        v.GB_INTERNALREMARKS as internalRemarks
      FROM GBVehicleNextService v WITH(NOLOCK)
      LEFT JOIN LastCompletedService lcs ON lcs.GB_ASSETREGISTRATIONNO = v.Vehicle
      WHERE v.Vehicle = @regNo
    `;

        const result = await executeQuery(query, [
            { name: 'regNo', type: sql.NVarChar, value: regNo }
        ]);

        return result[0] || null;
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
      SELECT TOP 5
WOCOMPLETEDDATE as date,
    WOMILEAGE as mileage,
    GB_LOCATION as location,
    WO_DESCRIPTION as description,
    NATUREOFCOMPLAINT as repairs
      FROM GBCustomerService
      WHERE GB_ASSETREGISTRATIONNO = @regNo
      ORDER BY WOCOMPLETEDDATE DESC
    `;

        return await executeQuery(query, [
            { name: 'regNo', type: sql.VarChar, value: regNo }
        ]);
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
