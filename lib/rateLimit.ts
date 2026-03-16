import type { NextApiRequest, NextApiResponse } from 'next';

interface RateLimitEntry {
    timestamps: number[];
}

const store = new Map<string, RateLimitEntry>();

const WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS = parseInt(process.env.RATE_LIMIT_MAX || '30', 10);

// Clean up old entries every 5 minutes
setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of Array.from(store.entries())) {
        entry.timestamps = entry.timestamps.filter((t: number) => now - t < WINDOW_MS);
        if (entry.timestamps.length === 0) {
            store.delete(key);
        }
    }
}, 5 * 60 * 1000);

function getClientIP(req: NextApiRequest): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
    if (Array.isArray(forwarded)) return forwarded[0];
    return req.socket?.remoteAddress || 'unknown';
}

/**
 * Returns true if the request is rate-limited (should be blocked).
 * Sets 429 status and appropriate headers when blocked.
 */
export function rateLimit(req: NextApiRequest, res: NextApiResponse): boolean {
    const ip = getClientIP(req);
    const now = Date.now();

    let entry = store.get(ip);
    if (!entry) {
        entry = { timestamps: [] };
        store.set(ip, entry);
    }

    // Remove timestamps outside the window
    entry.timestamps = entry.timestamps.filter(t => now - t < WINDOW_MS);

    if (entry.timestamps.length >= MAX_REQUESTS) {
        const retryAfter = Math.ceil((entry.timestamps[0] + WINDOW_MS - now) / 1000);
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({ message: 'Too many requests. Please try again shortly.' });
        return true;
    }

    entry.timestamps.push(now);
    return false;
}
