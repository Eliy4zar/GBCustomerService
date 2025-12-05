import sql from 'mssql';

const config: sql.config = {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    server: process.env.DB_SERVER!,
    database: process.env.DB_DATABASE,
    connectionTimeout: 30000, // 30 seconds
    requestTimeout: 60000, // 60 seconds
    options: {
        encrypt: true, // for azure
        trustServerCertificate: true // change to true for local dev / self-signed certs
    }
};

export async function executeQuery(query: string, params: { name: string; type: any; value: any }[] = []) {
    try {
        console.log('Connecting to DB with requestTimeout:', config.requestTimeout);
        const pool = await new sql.ConnectionPool(config).connect();
        const request = pool.request();

        params.forEach(p => {
            request.input(p.name, p.type, p.value);
        });

        const result = await request.query(query);
        await pool.close(); // Close connection after use to avoid leaks in this simple implementation
        return result.recordset;
    } catch (err) {
        console.error('SQL error', err);
        throw err;
    }
}
