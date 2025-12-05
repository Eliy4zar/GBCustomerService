import { executeQuery } from '../lib/db';
import sql from 'mssql';

export interface VehicleInfo {
    regNo: string;
    nextServiceDate: Date;
    serviceType: string;
    warrantyEndDate: Date | null;
    servicePackageTotal: number;
    servicePackageUsed: number;
    servicePackageRemaining: number;
    lastServiceDate: Date | null;
    lastMileage: number;
    currentMileage: number;
    location: string;
    lastRepairJob: string | null;
    interval: string;
}

export class VehicleService {

    static async getVehicleDetails(regNo: string): Promise<VehicleInfo | null> {
        const query = `
      SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
      SELECT TOP 1
v.Vehicle as regNo,
    v.NextServiceDate as nextServiceDate,
    v.Description as serviceType,
    v.WarrantyDate as warrantyEndDate,
    v.ServicePackageCount as servicePackageTotal,
    v.ServiceDoneCount as servicePackageUsed,
    v.ServicePackageBalance as servicePackageRemaining,
    v.LastServiceDate as lastServiceDate,
    v.LastMileage as lastMileage,
    v.CurrentMileage as currentMileage,
    v.Location as location,
    CONCAT(CAST(v.MonthlyFrequency AS INT), ' Months / ', FORMAT(v.MeterFrequency, 'N0'), ' KM') as interval
      FROM GBVehicleNextService v WITH(NOLOCK)
      WHERE v.Vehicle = @regNo
    `;

        const result = await executeQuery(query, [
            { name: 'regNo', type: sql.NVarChar, value: regNo }
        ]);

        return result[0] || null;
    }

    static async getPartHistory(vehicleReg: string, partName: string): Promise<string | null> {
        // Fallback to GBVehicleNextService due to GBCustomerService performance issues
        try {
            const query = `
                SELECT LastRepairJob, LastServiceDate, LastMileage
                FROM GBVehicleNextService WITH (NOLOCK)
                WHERE Vehicle = @vehicleReg
            `;

            const result = await executeQuery(query, [
                { name: 'vehicleReg', type: sql.NVarChar, value: vehicleReg }
            ]);

            if (!result || result.length === 0) return null;

            const record = result[0];
            const lastJob = (record.LastRepairJob || '').toLowerCase();
            const lowerPart = partName.toLowerCase();

            if (lastJob.includes(lowerPart)) {
                const date = record.LastServiceDate ? new Date(record.LastServiceDate).toLocaleDateString() : 'Unknown Date';
                return `Yes, '${partName}' was replaced/serviced during your last visit on ${date} at ${record.LastMileage}km.`;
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
}
