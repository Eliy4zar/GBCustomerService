import type { NextApiRequest, NextApiResponse } from 'next';
import { executeQuery } from '../../lib/db';

type HealthStatus = {
    status: 'healthy' | 'unhealthy';
    timestamp: string;
    database: 'connected' | 'disconnected';
    uptime: number;
};

export default async function handler(
    req: NextApiRequest,
    res: NextApiResponse<HealthStatus>
) {
    let dbStatus: 'connected' | 'disconnected' = 'disconnected';

    try {
        await executeQuery('SELECT 1 AS test');
        dbStatus = 'connected';
    } catch (error) {
        dbStatus = 'disconnected';
    }

    const health: HealthStatus = {
        status: dbStatus === 'connected' ? 'healthy' : 'unhealthy',
        timestamp: new Date().toISOString(),
        database: dbStatus,
        uptime: process.uptime()
    };

    const statusCode = health.status === 'healthy' ? 200 : 503;
    res.status(statusCode).json(health);
}
