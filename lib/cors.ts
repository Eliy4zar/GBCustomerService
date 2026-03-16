import type { NextApiRequest, NextApiResponse } from 'next';

const DEFAULT_ORIGIN = 'http://10.88.0.69:3000';

function getAllowedOrigins(): string[] {
    const envOrigins = process.env.ALLOWED_ORIGINS;
    if (envOrigins) {
        return envOrigins.split(',').map(o => o.trim()).filter(Boolean);
    }
    return [DEFAULT_ORIGIN];
}

/**
 * Sets CORS headers for the response. Returns true if the request is an OPTIONS preflight
 * (caller should return early). Returns false for normal requests.
 */
export function handleCors(req: NextApiRequest, res: NextApiResponse): boolean {
    const origin = req.headers.origin;
    const allowed = getAllowedOrigins();

    if (origin && allowed.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    } else if (allowed.includes('*')) {
        res.setHeader('Access-Control-Allow-Origin', '*');
    }
    // If origin doesn't match, no CORS header is set (browser will block)

    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Vary', 'Origin');

    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return true;
    }
    return false;
}
