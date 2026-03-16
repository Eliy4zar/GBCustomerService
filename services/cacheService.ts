/**
 * Simple in-memory cache service for chatbot responses
 * Caches responses to frequently asked questions to avoid repeated API calls
 */

interface CacheEntry {
    response: any;
    timestamp: number;
    ttl: number; // time to live in milliseconds
}

export class CacheService {
    private static cache: Map<string, CacheEntry> = new Map();
    private static maxCacheSize = 1000; // Max entries
    private static cleanupInterval: NodeJS.Timeout | null = null;

    /**
     * Generate a cache key from query and vehicle registration
     */
    static generateKey(query: string, vehicleReg: string | null): string {
        // Normalize query: lowercase, trim, remove extra spaces
        const normalizedQuery = query.toLowerCase().trim().replace(/\s+/g, ' ');
        const key = vehicleReg
            ? `${vehicleReg}:${normalizedQuery}`
            : normalizedQuery;
        return key;
    }

    /**
     * Get a cached response if it exists and hasn't expired
     */
    static get(query: string, vehicleReg: string | null): any | null {
        const key = this.generateKey(query, vehicleReg);
        const entry = this.cache.get(key);

        if (!entry) {
            return null;
        }

        // Check if expired
        if (Date.now() - entry.timestamp > entry.ttl) {
            this.cache.delete(key);
            return null;
        }

        console.log(`Cache HIT: ${key} (age: ${Math.round((Date.now() - entry.timestamp) / 1000)}s)`);
        return entry.response;
    }

    /**
     * Set a cached response
     * ttlSeconds: time to live in seconds (default: 300 = 5 minutes)
     */
    static set(query: string, vehicleReg: string | null, response: any, ttlSeconds = 300): void {
        const key = this.generateKey(query, vehicleReg);

        // Don't cache error responses
        if (!response || !response.message || response.message.includes('error') || response.message.includes('Error')) {
            console.log(`Cache SKIP (error response): ${key}`);
            return;
        }

        // Implement simple LRU: remove oldest entry if cache is full
        if (this.cache.size >= this.maxCacheSize) {
            const firstKey = this.cache.keys().next().value as string | undefined;
            if (firstKey) this.cache.delete(firstKey);
            console.log(`Cache EVICT (full): ${firstKey}`);
        }

        this.cache.set(key, {
            response,
            timestamp: Date.now(),
            ttl: ttlSeconds * 1000
        });

        console.log(`Cache SET: ${key} (TTL: ${ttlSeconds}s)`);
    }

    /**
     * Clear all cache
     */
    static clear(): void {
        const size = this.cache.size;
        this.cache.clear();
        console.log(`Cache CLEARED (${size} entries)`);
    }

    /**
     * Get cache statistics
     */
    static getStats(): {
        size: number;
        maxSize: number;
        entries: Array<{ key: string; age: number; ttl: number }>;
    } {
        const entries: Array<{ key: string; age: number; ttl: number }> = [];

        this.cache.forEach((entry, key) => {
            entries.push({
                key,
                age: Date.now() - entry.timestamp,
                ttl: entry.ttl
            });
        });

        return {
            size: this.cache.size,
            maxSize: this.maxCacheSize,
            entries: entries.sort((a, b) => b.age - a.age).slice(0, 10) // Top 10 oldest
        };
    }

    /**
     * Setup automatic cleanup of expired entries every minute
     */
    static startCleanup(): void {
        if (this.cleanupInterval) {
            return; // Already running
        }

        this.cleanupInterval = setInterval(() => {
            let cleaned = 0;
            const now = Date.now();
            const keysToDelete: string[] = [];

            // Use forEach instead of for...of to avoid TypeScript iterator issues
            this.cache.forEach((entry, key) => {
                if (now - entry.timestamp > entry.ttl) {
                    keysToDelete.push(key);
                }
            });

            // Delete expired entries
            keysToDelete.forEach(key => {
                this.cache.delete(key);
                cleaned++;
            });

            if (cleaned > 0) {
                console.log(`Cache CLEANUP: removed ${cleaned} expired entries`);
            }
        }, 60000); // Run every minute

        console.log('Cache cleanup started (every 60 seconds)');
    }

    /**
     * Stop automatic cleanup
     */
    static stopCleanup(): void {
        if (this.cleanupInterval) {
            clearInterval(this.cleanupInterval);
            this.cleanupInterval = null;
            console.log('Cache cleanup stopped');
        }
    }

    /**
     * Query-specific cache configuration
     * Different query types get different cache durations
     */
    static getTTLForQuery(query: string): number {
        const lowerQuery = query.toLowerCase();

        // Service schedule queries: cache for 24 hours (unlikely to change frequently)
        if (lowerQuery.includes('service') && (lowerQuery.includes('when') || lowerQuery.includes('date') || lowerQuery.includes('next'))) {
            return 86400; // 24 hours
        }

        // Warranty/mileage queries: cache for 24 hours (relatively static)
        if (lowerQuery.includes('warranty') || lowerQuery.includes('mileage') || lowerQuery.includes('km')) {
            return 86400; // 24 hours
        }

        // Package balance: cache for 1 hour (may change if services completed)
        if (lowerQuery.includes('package') || lowerQuery.includes('balance') || lowerQuery.includes('remaining')) {
            return 3600; // 1 hour
        }

        // Contact/location info: cache for 7 days (unlikely to change)
        if (lowerQuery.includes('contact') || lowerQuery.includes('location') || lowerQuery.includes('workshop') || lowerQuery.includes('address')) {
            return 604800; // 7 days
        }

        // Service history/costs: cache for 30 minutes (may have new services)
        if (lowerQuery.includes('history') || lowerQuery.includes('spent') || lowerQuery.includes('cost') || lowerQuery.includes('price')) {
            return 1800; // 30 minutes
        }

        // Default: cache for 5 minutes
        return 300; // 5 minutes
    }
}

// Start cleanup on module load
CacheService.startCleanup();
