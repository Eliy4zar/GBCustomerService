require('dotenv').config({ path: '.env.local' });
const sql = require('mssql');

const config = {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    server: process.env.DB_SERVER,
    database: process.env.DB_DATABASE,
    options: {
        encrypt: true,
        trustServerCertificate: true,
        connectionTimeout: 30000,
        requestTimeout: 30000
    }
};

async function testConnection() {
    try {
        console.log('Testing connection to:', config.server);
        await sql.connect(config);
        console.log('Connected successfully!');

        console.log('Running simple query: SELECT 1');
        const result = await sql.query('SELECT 1 as val');
        console.log('Query successful:', result.recordset);

        console.log('Running table check: SELECT TOP 1 GB_ASSETREGISTRATIONNO FROM GBCustomerService');
        const tableResult = await sql.query('SELECT TOP 1 GB_ASSETREGISTRATIONNO FROM GBCustomerService');
        console.log('Table check successful:', tableResult.recordset);

        process.exit(0);
    } catch (err) {
        console.error('Connection/Query failed:', err);
        process.exit(1);
    }
}

testConnection();
