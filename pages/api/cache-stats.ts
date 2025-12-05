import type { NextApiRequest, NextApiResponse } from 'next';
import { CacheService } from '../../services/cacheService';

export default function handler(
    req: NextApiRequest,
    res: NextApiResponse
) {
    if (req.method === 'GET') {
        // Return cache statistics
        const stats = CacheService.getStats();
        return res.status(200).json(stats);
    } else if (req.method === 'DELETE') {
        // Clear cache
        CacheService.clear();
        return res.status(200).json({ message: 'Cache cleared' });
    } else {
        return res.status(405).json({ message: 'Method not allowed' });
    }
}
