// Check if vehicle GBJ7969H exists in the database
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

async function checkVehicle() {
    try {
        await sql.connect(config);

        const vehicleReg = 'GBJ7969H';

        // Check GBCustomerService
        const result1 = await sql.query`
            SELECT TOP 1
                GB_ASSETREGISTRATIONNO,
                SITEID,
                WONUM,
                STATUS,
                WORKTYPE,
                WOCOMPLETEDDATE
            FROM GBCustomerService WITH(NOLOCK)
            WHERE GB_ASSETREGISTRATIONNO = ${vehicleReg}
        `;

        console.log(`\n=== Checking for ${vehicleReg} in GBCustomerService ===`);
        if (result1.recordset.length > 0) {
            console.log('✓ Vehicle FOUND');
            console.table(result1.recordset);
        } else {
            console.log('✗ Vehicle NOT FOUND in GBCustomerService');
        }

        // Check GBVehicleNextService
        const result2 = await sql.query`
            SELECT TOP 1
                Vehicle,
                Location,
                NextServiceDate,
                Description
            FROM GBVehicleNextService WITH(NOLOCK)
            WHERE Vehicle = ${vehicleReg}
        `;

        console.log(`\n=== Checking for ${vehicleReg} in GBVehicleNextService ===`);
        if (result2.recordset.length > 0) {
            console.log('✓ Vehicle FOUND');
            console.table(result2.recordset);
        } else {
            console.log('✗ Vehicle NOT FOUND in GBVehicleNextService');
        }

        await sql.close();
    } catch (error) {
        console.error('Error:', error.message);
    }
}

checkVehicle();
