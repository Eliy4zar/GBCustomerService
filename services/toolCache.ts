/**
 * Tool-level caching wrapper for agentic tool calls.
 * Uses the existing CacheService infrastructure with tool-specific TTLs.
 */

import { CacheService } from './cacheService';

// Per-tool TTL configuration (in seconds)
const TOOL_TTLS: Record<string, number> = {
    // Static data - cache 24 hours
    getVehicleDetails: 86400,
    getSalesman: 86400,
    getCustomerInfo: 86400,
    getPartsEntitlement: 86400,
    getCSEVehicleSummary: 86400,

    // Semi-static - cache 1 hour
    getDriverName: 3600,
    getServicingAnalysis: 3600,
    getServiceHistory: 3600,
    getPartHistory: 3600,
    getAccidentWorkOrders: 3600,
    getServicingCompliance: 3600,
    getComplaintHistory: 3600,
    getCustomerVehicles: 3600,
    getCustomerSummary: 3600,
    getFullRenewalAnalysis: 3600,

    // Dynamic data - cache 5 minutes
    getOutstandingJobs: 300,
    getExpiringContracts: 300,
};

const DEFAULT_TTL = 300; // 5 minutes

export class ToolCache {
    /**
     * Generate a cache key for a tool call
     */
    static generateKey(toolName: string, args: Record<string, any>): string {
        return `tool:${toolName}:${JSON.stringify(args)}`;
    }

    /**
     * Get cached tool result if available
     */
    static get(toolName: string, args: Record<string, any>): any | null {
        const key = this.generateKey(toolName, args);
        return CacheService.get(key, null);
    }

    /**
     * Cache a tool result with tool-specific TTL
     */
    static set(toolName: string, args: Record<string, any>, result: any): void {
        const key = this.generateKey(toolName, args);
        const ttl = TOOL_TTLS[toolName] ?? DEFAULT_TTL;
        // Wrap result in the shape CacheService expects
        CacheService.set(key, null, { message: JSON.stringify(result) }, ttl);
    }

    /**
     * Get the TTL for a specific tool
     */
    static getTTL(toolName: string): number {
        return TOOL_TTLS[toolName] ?? DEFAULT_TTL;
    }
}
