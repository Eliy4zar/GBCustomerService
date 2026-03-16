/**
 * Agentic Service — OpenAI function-calling engine for GBE Customer Service BOT.
 *
 * Instead of pre-fetching all data and stuffing it into the system prompt,
 * this service lets the AI decide what data it needs by calling tools.
 */

import OpenAI from 'openai';
import { VehicleService } from './vehicleService';
import { ToolCache } from './toolCache';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// ─── Types ───────────────────────────────────────────────────────────────────

type Mode = 'default' | 'cse' | 'sse';

interface AgenticResult {
    message: string;
    suggestions: string[];
    aiPowered: boolean;
    toolsUsed: string[];
}

interface ConversationMessage {
    role: 'user' | 'assistant';
    content: string;
}

// ─── A. Tool Definitions (OpenAI function-calling schemas) ───────────────────

const ALL_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
    // === All Modes ===
    {
        type: 'function',
        function: {
            name: 'getVehicleDetails',
            description: 'Get full vehicle details including next service date, mileage, warranty, service package balance, workshop location, repair history, contract/agreement details (contract end date, service entitlement, parts entitlement, previous agreement), and internal remarks.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number (e.g. YR1772H)' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getSalesman',
            description: 'Get the name of the sales person assigned to a vehicle. Only use this when user specifically asks about who the salesman is, NOT for contract details.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getPartHistory',
            description: 'Check if a specific part (battery, timing belt, tyres, oil, brake, filter) has been replaced or serviced for a vehicle.',
            parameters: {
                type: 'object',
                properties: {
                    regNo: { type: 'string', description: 'Vehicle registration number' },
                    partName: { type: 'string', description: 'Part name to check (e.g. Battery, Timing Belt, Tyre)' },
                },
                required: ['regNo', 'partName'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getServiceHistory',
            description: 'Get the last 10 service and repair records for a vehicle including work type (SERVICE/REPAIR), dates, mileage, and description. Use this when asked about last servicing or repair history.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getAccidentWorkOrders',
            description: 'Get accident-related work orders for a vehicle.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getCustomerInfo',
            description: 'Get the customer information (owner name, company, contact) for a vehicle.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getServicingAnalysis',
            description: 'Get the actual average servicing interval (mileage and months) vs the servicing standard for a vehicle. Use when asked about servicing compliance, interval analysis, or whether a vehicle is serviced on time.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getDriverName',
            description: 'Get the driver name and driver contact number for a vehicle from the most recent work order.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getPartsEntitlement',
            description: 'Get parts entitlement from CAENTITLE showing per-ops-code breakdown (description, total qty, used qty, balance qty) for a vehicle. Always display the full breakdown table to the user.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },

    // === CSE Mode ===
    {
        type: 'function',
        function: {
            name: 'getCSEVehicleSummary',
            description: 'Get a CSE (Customer Service Executive) summary for a vehicle including compliance and service status.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getServicingCompliance',
            description: 'Check servicing compliance status for a vehicle - whether services are on time.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getComplaintHistory',
            description: 'Get complaint history for a vehicle.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getOutstandingJobs',
            description: 'Get outstanding/open jobs for a vehicle that have not been completed.',
            parameters: {
                type: 'object',
                properties: { regNo: { type: 'string', description: 'Vehicle registration number' } },
                required: ['regNo'],
            },
        },
    },

    // === SSE Mode ===
    {
        type: 'function',
        function: {
            name: 'getCustomerVehicles',
            description: 'Get all vehicles belonging to a customer (fleet list).',
            parameters: {
                type: 'object',
                properties: { customerCode: { type: 'string', description: 'Customer code (e.g. C00001234)' } },
                required: ['customerCode'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getCustomerSummary',
            description: 'Get a summary of a customer account including fleet size, active contracts, and billing status.',
            parameters: {
                type: 'object',
                properties: { customerCode: { type: 'string', description: 'Customer code' } },
                required: ['customerCode'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getExpiringContracts',
            description: 'Get contracts expiring soon for a customer.',
            parameters: {
                type: 'object',
                properties: { customerCode: { type: 'string', description: 'Customer code' } },
                required: ['customerCode'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'getFullRenewalAnalysis',
            description: 'Get a full renewal analysis for a customer including fleet overview, contract status, and renewal likelihood.',
            parameters: {
                type: 'object',
                properties: { customerCode: { type: 'string', description: 'Customer code' } },
                required: ['customerCode'],
            },
        },
    },
];

// ─── B. Tool Executor Map ────────────────────────────────────────────────────

type ToolExecutor = (args: Record<string, any>) => Promise<any>;

const toolExecutors: Record<string, ToolExecutor> = {
    // --- Implemented tools (backed by existing VehicleService methods) ---

    getVehicleDetails: async (args) => {
        const result = await VehicleService.getVehicleDetails(args.regNo);
        if (!result) return { error: `Vehicle ${args.regNo} not found in the system.` };
        return result;
    },

    getPartHistory: async (args) => {
        const result = await VehicleService.getPartHistory(args.regNo, args.partName);
        return { result: result || `No ${args.partName} history found for vehicle ${args.regNo}.` };
    },

    getServiceHistory: async (args) => {
        const records = await VehicleService.getServiceHistory(args.regNo);
        if (!records || records.length === 0) return { result: `No service history found for vehicle ${args.regNo}.` };
        return { services: records };
    },

    getFullRenewalAnalysis: async (args) => {
        const result = await VehicleService.getFullRenewalAnalysis(args.customerCode);
        return result;
    },

    getSalesman: async (args) => {
        const result = await VehicleService.getSalesman(args.regNo);
        if (!result) return { error: `No salesman info found for vehicle ${args.regNo}.` };
        return result;
    },

    getAccidentWorkOrders: async (args) => {
        const records = await VehicleService.getAccidentWorkOrders(args.regNo);
        if (!records || records.length === 0) return { result: `No accident work orders found for vehicle ${args.regNo}.` };
        return { workOrders: records };
    },

    getCustomerInfo: async (args) => {
        const result = await VehicleService.getCustomerInfo(args.regNo);
        if (!result) return { error: `No customer info found for vehicle ${args.regNo}.` };
        return result;
    },

    getServicingAnalysis: async (args) => {
        const result = await VehicleService.getServicingAnalysis(args.regNo);
        if (!result) return { error: `Could not analyze servicing intervals for vehicle ${args.regNo}.` };
        return result;
    },

    getDriverName: async (args) => {
        const result = await VehicleService.getDriverName(args.regNo);
        if (!result) return { error: `No driver name found for vehicle ${args.regNo}.` };
        return result;
    },

    getPartsEntitlement: async (args) => {
        const result = await VehicleService.getPartsEntitlementAndConsumption(args.regNo);
        if (!result) return { error: `No parts entitlement info found for vehicle ${args.regNo}.` };
        return result;
    },

    getCSEVehicleSummary: async (args) => {
        const result = await VehicleService.getCSEVehicleSummary(args.regNo);
        if (!result) return { error: `Vehicle ${args.regNo} not found.` };
        return result;
    },

    getServicingCompliance: async (args) => {
        const result = await VehicleService.getServicingCompliance(args.regNo);
        if (!result) return { error: `Vehicle ${args.regNo} not found.` };
        return result;
    },

    getComplaintHistory: async (args) => {
        const records = await VehicleService.getComplaintHistory(args.regNo);
        if (!records || records.length === 0) return { result: `No complaint/repair history found for vehicle ${args.regNo}.` };
        return { complaints: records };
    },

    getOutstandingJobs: async (args) => {
        const records = await VehicleService.getOutstandingJobs(args.regNo);
        if (!records || records.length === 0) return { result: `No outstanding jobs for vehicle ${args.regNo}.` };
        return { jobs: records };
    },

    getCustomerVehicles: async (args) => {
        const records = await VehicleService.getCustomerVehicles(args.customerCode);
        if (!records || records.length === 0) return { error: `No vehicles found for customer ${args.customerCode}.` };
        return { vehicles: records, count: records.length };
    },

    getCustomerSummary: async (args) => {
        const result = await VehicleService.getCustomerSummary(args.customerCode);
        if (!result) return { error: `Customer ${args.customerCode} not found.` };
        return result;
    },

    getExpiringContracts: async (args) => {
        const records = await VehicleService.getExpiringContracts(args.customerCode);
        if (!records || records.length === 0) return { result: `No contracts expiring in the next 6 months for customer ${args.customerCode}.` };
        return { contracts: records };
    },
};

// ─── C. Mode-Specific Tool Sets ─────────────────────────────────────────────

const MODE_TOOLS: Record<Mode, string[]> = {
    default: [
        'getVehicleDetails', 'getSalesman', 'getDriverName', 'getPartHistory',
        'getServiceHistory', 'getServicingAnalysis', 'getServicingCompliance', 'getAccidentWorkOrders', 'getCustomerInfo',
        'getPartsEntitlement',
    ],
    cse: [
        'getVehicleDetails', 'getSalesman', 'getDriverName', 'getPartHistory',
        'getServiceHistory', 'getServicingAnalysis', 'getAccidentWorkOrders', 'getCustomerInfo',
        'getPartsEntitlement',
        // CSE-specific
        'getCSEVehicleSummary', 'getServicingCompliance',
        'getComplaintHistory', 'getOutstandingJobs',
    ],
    sse: [
        'getVehicleDetails', 'getSalesman', 'getDriverName', 'getPartHistory',
        'getServiceHistory', 'getServicingAnalysis', 'getAccidentWorkOrders', 'getCustomerInfo',
        'getPartsEntitlement',
        // SSE-specific
        'getCustomerVehicles', 'getCustomerSummary',
        'getExpiringContracts', 'getFullRenewalAnalysis',
    ],
};

function getToolsForMode(mode: Mode): OpenAI.Chat.Completions.ChatCompletionTool[] {
    const allowedNames = MODE_TOOLS[mode];
    return ALL_TOOLS.filter(t => 'function' in t && allowedNames.includes(t.function.name));
}

// ─── D. Slim System Prompts ─────────────────────────────────────────────────

const BASE_PROMPT = `You are a Vehicle Service Assistant for Goldbell Customer Service.

RULES:
- Use the provided tools to fetch data. NEVER guess or make up numbers, dates, or statuses.
- When the user asks about overdue, due, mileage comparison, or time interval comparison, you MUST call getServicingCompliance (if available) or getServicingAnalysis to get actual overdue days and km figures. Then compare: Next Service Date vs Current Date (overdue by X days), Next Service Mileage vs Current Mileage (overdue by X km). Show both comparisons clearly.
- If a tool returns an error, relay it politely and suggest the user contact the relevant hotline.
- If the user hasn't provided a vehicle registration number and the question requires one, ask for it.
- Keep responses concise and conversational. Use plain text only (NO markdown: no **, *, #, or - bullets).
- Do NOT add unsolicited advice like "ensure regular servicing" or "maintain warranty". Only answer what was asked.
- CRITICAL: When user asks about "last servicing", "when was last service", or any service history question, you MUST call getServiceHistory and show BOTH the most recent SERVICE entry AND the most recent REPAIR entry separately. Label them "Last Service" and "Last Repair" with date and mileage for each. Never show only one type.
- Each piece of info on its own line with blank lines between sections.
- End with a helpful follow-up suggestion on its own line.
- IMPORTANT: When the user asks about "contract details", "agreement", "contract end date", or "last contract", call getVehicleDetails to get contractEndDate, internalRemarks, prevAgreementNum, prevContractEndDate, prevContractType, serviceEntitlement, and partsEntitlement. Parse the internalRemarks field carefully: look for lines containing agreement numbers (like ECVMCP-...) followed by duration (e.g., "7 YEARS OR 700,000km") and date range (e.g., "FROM 01/11/2021 TO 31/10/2028"). The MCP contract line is the main contract — show its agreement number, type, duration, start/end dates, and service count. The WARRANTY line is separate from the contract. Do NOT call getSalesman for contract questions.
- For off-topic questions, politely redirect: "I specialize in vehicle service enquiries."

CONTACT DIRECTORY:
General Hotline: 6864 0698 (Mon-Fri 8:30am-5:30pm, Sat 8:30am-12:30pm)
Breakdown/Emergency: 9128 5667 (24/7)
Sales (FUSO/FIAT/IVECO): 9111 0007
Sales (FOTON): 9117 0007
Motor Claims/Accidents: 9755 7336
Parts: Clorens 6864 0939, Lawrence 6864 0910
Service Contract Renewal: Nancy Lim 6864 0691
Service Contracts: Sunny Tan 9787 8831, Kingsly Tay 8498 8966, Joshua Cheong 9797 5787
Booking: 6864 0698
FUSO Booking: https://www.goldbell.com.sg/service-booking-fuso/
FIAT Booking: https://www.goldbell.com.sg/service-booking-fiat-professional/

WORKSHOPS:
Tuas: 8 Tuas Avenue 18, S638892
Changi: 48 Changi South Street 1, S486130
Pandan: Block K, Pandan Loop Ind. Estate, #01-12, S128219 (8525 7679)
Ang Mo Kio: Block 5035 AMK Industrial Park 2, #01-363, S569538 (9739 6433)
Woodlands: 39 Woodlands Close #01-28, S737856 (9739 6433)`;

const MODE_PROMPTS: Record<Mode, string> = {
    default: `${BASE_PROMPT}

You are in DEFAULT mode — helping vehicle owners and drivers with service enquiries.
Use tools to look up vehicle details, service history, parts history, etc.`,

    cse: `${BASE_PROMPT}

You are in CSE (Customer Service Executive) mode — helping internal CSE staff.
You have access to compliance checks, complaint history, and outstanding jobs in addition to standard vehicle tools.
Provide concise, actionable summaries suitable for internal staff.`,

    sse: `${BASE_PROMPT}

You are in SSE (Senior Service Executive) mode — helping senior staff with fleet/customer management.
You have access to fleet listings, customer summaries, contract expiry, and renewal analysis.
Focus on account-level insights and renewal opportunities.`,
};

// ─── E. Agentic Loop ────────────────────────────────────────────────────────

const MAX_ITERATIONS = 5;

/**
 * Execute a single tool call with caching and error handling.
 */
async function executeTool(name: string, args: Record<string, any>): Promise<string> {
    // Check cache first
    const cached = ToolCache.get(name, args);
    if (cached) {
        try {
            return cached.message; // CacheService wraps in { message: JSON.stringify(result) }
        } catch {
            // Cache format issue, proceed with fresh call
        }
    }

    const executor = toolExecutors[name];
    if (!executor) {
        return JSON.stringify({ error: `Unknown tool: ${name}` });
    }

    try {
        const result = await executor(args);
        // Cache the result
        ToolCache.set(name, args, result);
        return JSON.stringify(result);
    } catch (err: any) {
        console.error(`Tool ${name} failed:`, err.message);
        return JSON.stringify({ error: `Failed to fetch data: ${err.message}` });
    }
}

/**
 * Main agentic loop.
 *
 * @param query       User's question
 * @param mode        Chatbot mode (default / cse / sse)
 * @param history     Conversation history
 * @param regNo       Vehicle registration from context (optional)
 * @param customerCode Customer code from context (optional, SSE mode)
 */
export async function runAgenticLoop(
    query: string,
    mode: Mode,
    history: ConversationMessage[],
    regNo?: string,
    customerCode?: string,
): Promise<AgenticResult> {
    const tools = getToolsForMode(mode);
    const toolsUsed: string[] = [];

    // Build context hint so AI knows what vehicle/customer is in scope
    let contextHint = '';
    if (regNo) contextHint += `\n[Context: The user's vehicle registration is ${regNo}]`;
    if (customerCode) contextHint += `\n[Context: The customer code is ${customerCode}]`;

    // Build messages
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
        { role: 'system', content: MODE_PROMPTS[mode] },
    ];

    // Add last 10 conversation history messages
    const recentHistory = history.slice(-10);
    for (const msg of recentHistory) {
        messages.push({ role: msg.role, content: msg.content });
    }

    // Add user query with context hint
    messages.push({
        role: 'user',
        content: contextHint ? `${query}${contextHint}` : query,
    });

    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

    // Agentic loop: iterate until AI stops calling tools or we hit the limit
    for (let i = 0; i < MAX_ITERATIONS; i++) {
        const completion = await openai.chat.completions.create({
            model,
            messages,
            tools,
            tool_choice: 'auto',
            max_tokens: 600,
            temperature: 0.5,
        });

        const choice = completion.choices[0];
        const assistantMessage = choice.message;

        // If no tool calls, we're done — return the final text
        if (!assistantMessage.tool_calls || assistantMessage.tool_calls.length === 0) {
            const text = assistantMessage.content ||
                "I'm sorry, I couldn't process that. Please try again or contact General Hotline: 6864 0698.";

            // Generate suggestions based on mode and query
            const suggestions = generateSuggestions(query, mode, toolsUsed);

            return {
                message: text,
                suggestions,
                aiPowered: true,
                toolsUsed,
            };
        }

        // Process tool calls
        messages.push(assistantMessage);

        for (const toolCall of assistantMessage.tool_calls) {
            if (!('function' in toolCall)) continue;
            const fnName = toolCall.function.name;
            const fnArgs = JSON.parse(toolCall.function.arguments);

            console.log(`[Agentic] Calling tool: ${fnName}(${JSON.stringify(fnArgs)})`);
            toolsUsed.push(fnName);

            const result = await executeTool(fnName, fnArgs);

            messages.push({
                role: 'tool',
                tool_call_id: toolCall.id,
                content: result,
            });
        }
    }

    // If we exhausted iterations, return whatever we have
    return {
        message: "I gathered some information but couldn't complete the analysis. Please try a more specific question or contact General Hotline: 6864 0698.",
        suggestions: ['Try a simpler question', 'Contact support'],
        aiPowered: true,
        toolsUsed,
    };
}

/**
 * Generate contextual follow-up suggestions.
 */
function generateSuggestions(query: string, mode: Mode, toolsUsed: string[]): string[] {
    const lq = query.toLowerCase();

    if (mode === 'sse') {
        return ['Fleet overview', 'Expiring contracts', 'Renewal analysis'];
    }

    if (mode === 'cse') {
        return ['Compliance check', 'Outstanding jobs', 'Complaint history'];
    }

    // Default mode suggestions based on what was already asked
    if (lq.includes('service') || toolsUsed.includes('getVehicleDetails')) {
        return ['Warranty status', 'Service package balance', 'Repair history'];
    }
    if (lq.includes('warranty')) {
        return ['Next service date', 'Service package', 'Contact for renewal'];
    }
    if (lq.includes('battery') || lq.includes('repair') || lq.includes('part')) {
        return ['Service history', 'Next service date', 'Book appointment'];
    }

    return ['Check vehicle status', 'Workshop locations', 'Contact numbers'];
}

// ─── Exports ─────────────────────────────────────────────────────────────────

export const AgenticService = {
    runAgenticLoop,
};
