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

// Maximo Production Database (MAXDB76) - READ ONLY
// All credentials must be provided via environment variables
const requiredMaximoVars = ['MAXIMO_DB_USER', 'MAXIMO_DB_PASSWORD', 'MAXIMO_DB_SERVER', 'MAXIMO_DB_DATABASE'] as const;
for (const envVar of requiredMaximoVars) {
    if (!process.env[envVar]) {
        console.error(`Missing required environment variable: ${envVar}`);
    }
}

const maximoConfig: sql.config = {
    user: process.env.MAXIMO_DB_USER,
    password: process.env.MAXIMO_DB_PASSWORD,
    server: process.env.MAXIMO_DB_SERVER!,
    database: process.env.MAXIMO_DB_DATABASE,
    connectionTimeout: 30000,
    requestTimeout: 60000,
    options: {
        encrypt: false,
        trustServerCertificate: true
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
        await pool.close();
        return result.recordset;
    } catch (err) {
        console.error('SQL error', err);
        throw new Error('A database error occurred. Please try again later.');
    }
}

export async function executeMaximoQuery(query: string, params: { name: string; type: any; value: any }[] = []) {
    try {
        console.log('Connecting to Maximo DB');
        const pool = await new sql.ConnectionPool(maximoConfig).connect();
        const request = pool.request();

        params.forEach(p => {
            request.input(p.name, p.type, p.value);
        });

        const result = await request.query(query);
        await pool.close();
        return result.recordset;
    } catch (err) {
        console.error('Maximo SQL error', err);
        throw new Error('A database error occurred. Please try again later.');
    }
}
