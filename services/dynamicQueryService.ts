import OpenAI from 'openai';
import { executeQuery } from '../lib/db';
import sql from 'mssql';

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

// Database schema information for AI - ONLY verified columns that exist
const DB_SCHEMA = `
DATABASE SCHEMA:

TABLE: GBVehicleNextService (Main vehicle service information - USE THIS TABLE)
VERIFIED COLUMNS:
- Vehicle (VARCHAR) - Vehicle registration number (e.g., YR1772H)
- NextServiceDate (DATE) - Next scheduled service date
- Description (VARCHAR) - Type of next service
- WarrantyDate (DATE) - Warranty expiry date
- ServicePackageCount (INT) - Total services in package
- ServiceDoneCount (INT) - Services completed
- ServicePackageBalance (INT) - Services remaining
- LastServiceDate (DATE) - Date of last service
- LastMileage (INT) - Mileage at last service
- CurrentMileage (INT) - Current vehicle mileage
- Location (VARCHAR) - Assigned workshop location
- LastRepairJob (VARCHAR) - Description of last repair work
- MonthlyFrequency (INT) - Service interval in months
- MeterFrequency (INT) - Service interval in KM

IMPORTANT RULES:
1. ONLY use GBVehicleNextService table - it has all the data you need
2. DO NOT use GBCustomerService table - it is slow and times out
3. Only use the columns listed above - do NOT assume other columns exist
4. Always filter by Vehicle = @vehicleReg
`;

// Query classification types
export type QueryType = 'standard' | 'dynamic_db' | 'off_topic';

export interface QueryClassification {
    type: QueryType;
    confidence: number;
    reason: string;
}

export interface DynamicQueryResult {
    success: boolean;
    data?: any[];
    message: string;
    sqlQuery?: string;
}

export class DynamicQueryService {

    // Classify what type of query this is
    static async classifyQuery(userQuery: string, hasVehicleContext: boolean): Promise<QueryClassification> {
        if (!process.env.OPENAI_API_KEY) {
            return { type: 'standard', confidence: 0.5, reason: 'AI not available' };
        }

        try {
            const completion = await openai.chat.completions.create({
                model: 'gpt-4o-mini',
                messages: [
                    {
                        role: 'system',
                        content: `You are a query classifier for a vehicle service chatbot. Classify user queries into one of three categories:

1. "standard" - Basic vehicle service questions that can be answered from common fields:
   - Next service date, service type, warranty status, service package balance
   - Mileage, last service info, workshop location, contact numbers
   - Booking appointments, breakdown assistance, sales enquiries

2. "dynamic_db" - Advanced questions that need database querying:
   - Questions about specific costs, amounts, or financial data
   - Questions about work order numbers or specific service records
   - Comparisons, aggregations, or historical analysis
   - Questions about customer details, chassis/engine numbers
   - Any question mentioning specific dates, ranges, or filters
   - Questions like "how much did I spend", "show all services", "list repairs"

3. "off_topic" - Questions completely unrelated to vehicle service:
   - General knowledge, weather, news, jokes, math, etc.
   - Anything not about vehicles or service

Respond with JSON only: {"type": "standard|dynamic_db|off_topic", "confidence": 0.0-1.0, "reason": "brief explanation"}`
                    },
                    {
                        role: 'user',
                        content: `Query: "${userQuery}"\nHas vehicle context: ${hasVehicleContext}`
                    }
                ],
                max_tokens: 100,
                temperature: 0,
            });

            const response = completion.choices[0]?.message?.content || '';
            const parsed = JSON.parse(response);
            return {
                type: parsed.type || 'standard',
                confidence: parsed.confidence || 0.5,
                reason: parsed.reason || ''
            };
        } catch (error) {
            console.error('Query classification error:', error);
            return { type: 'standard', confidence: 0.5, reason: 'Classification failed' };
        }
    }

    // Generate SQL query from natural language
    static async generateSQL(userQuery: string, vehicleReg: string | null): Promise<string | null> {
        if (!process.env.OPENAI_API_KEY) {
            return null;
        }

        try {
            const completion = await openai.chat.completions.create({
                model: 'gpt-4o-mini',
                messages: [
                    {
                        role: 'system',
                        content: `You are a SQL query generator for a vehicle service database. Generate SAFE, READ-ONLY SQL queries.

${DB_SCHEMA}

RULES:
1. ONLY generate SELECT queries - NO INSERT, UPDATE, DELETE, DROP, etc.
2. ALWAYS use WITH (NOLOCK) for better performance
3. ALWAYS limit results to TOP 10 unless user asks for more
4. If vehicle registration is provided, filter by it
5. Use proper column aliases for readable output
6. Handle NULL values appropriately
7. For date comparisons, use proper SQL Server date functions
8. Return ONLY the SQL query, nothing else
9. If the question cannot be answered from the schema, return "CANNOT_QUERY"
10. Always use parameterized query placeholder @vehicleReg for vehicle registration

Example outputs:
- "SELECT TOP 10 Vehicle, CurrentMileage, LastServiceDate FROM GBVehicleNextService WITH (NOLOCK) WHERE Vehicle = @vehicleReg"
- "SELECT TOP 10 WOCOMPLETEDDATE as ServiceDate, TOTALAMOUNT as Cost FROM GBCustomerService WITH (NOLOCK) WHERE GB_ASSETREGISTRATIONNO = @vehicleReg ORDER BY WOCOMPLETEDDATE DESC"`
                    },
                    {
                        role: 'user',
                        content: `Question: "${userQuery}"\nVehicle Registration: ${vehicleReg || 'Not provided'}`
                    }
                ],
                max_tokens: 300,
                temperature: 0,
            });

            const sqlQuery = completion.choices[0]?.message?.content?.trim() || '';

            // Safety check - only allow SELECT queries
            if (!sqlQuery || sqlQuery === 'CANNOT_QUERY') {
                return null;
            }

            const upperQuery = sqlQuery.toUpperCase();
            if (!upperQuery.startsWith('SELECT') ||
                upperQuery.includes('INSERT') ||
                upperQuery.includes('UPDATE') ||
                upperQuery.includes('DELETE') ||
                upperQuery.includes('DROP') ||
                upperQuery.includes('TRUNCATE') ||
                upperQuery.includes('ALTER') ||
                upperQuery.includes('EXEC') ||
                upperQuery.includes('EXECUTE')) {
                console.error('Unsafe SQL query rejected:', sqlQuery);
                return null;
            }

            return sqlQuery;
        } catch (error) {
            console.error('SQL generation error:', error);
            return null;
        }
    }

    // Execute a dynamic query safely
    static async executeDynamicQuery(sqlQuery: string, vehicleReg: string | null): Promise<DynamicQueryResult> {
        try {
            const params = vehicleReg ? [
                { name: 'vehicleReg', type: sql.NVarChar, value: vehicleReg }
            ] : [];

            const result = await executeQuery(sqlQuery, params);

            return {
                success: true,
                data: result,
                message: `Found ${result.length} record(s)`,
                sqlQuery
            };
        } catch (error: any) {
            console.error('Dynamic query execution error:', error);
            return {
                success: false,
                message: `Query failed: ${error.message}`,
                sqlQuery
            };
        }
    }

    // Format query results into natural language
    static async formatResults(userQuery: string, results: any[], vehicleReg: string | null): Promise<string> {
        if (!process.env.OPENAI_API_KEY) {
            return JSON.stringify(results, null, 2);
        }

        if (!results || results.length === 0) {
            return vehicleReg
                ? `I couldn't find any data matching your query for vehicle ${vehicleReg}.`
                : `I couldn't find any data matching your query. Please provide a vehicle registration number for more specific results.`;
        }

        try {
            const completion = await openai.chat.completions.create({
                model: 'gpt-4o-mini',
                messages: [
                    {
                        role: 'system',
                        content: `You are a helpful assistant that formats database query results into clear, conversational responses.

RULES:
1. Present the data in a clear, easy-to-read format
2. Use bullet points or numbered lists for multiple records
3. Format dates nicely (e.g., "15 Jan 2024")
4. Format numbers with commas (e.g., "90,311 km")
5. Format currency with $ symbol (e.g., "$1,234.50")
6. Keep the response concise but complete
7. If there are many records, summarize key findings
8. Be conversational and helpful`
                    },
                    {
                        role: 'user',
                        content: `Original question: "${userQuery}"
Vehicle: ${vehicleReg || 'Not specified'}
Query results (${results.length} records):
${JSON.stringify(results, null, 2)}

Please format this data as a helpful response.`
                    }
                ],
                max_tokens: 500,
                temperature: 0.7,
            });

            return completion.choices[0]?.message?.content || JSON.stringify(results, null, 2);
        } catch (error) {
            console.error('Result formatting error:', error);
            // Fallback to simple formatting
            return `Here's what I found:\n${JSON.stringify(results, null, 2)}`;
        }
    }

    // Main method: Process a dynamic query end-to-end
    static async processDynamicQuery(userQuery: string, vehicleReg: string | null): Promise<string> {
        console.log('Processing dynamic query:', userQuery, 'Vehicle:', vehicleReg);

        // Generate SQL
        const sqlQuery = await this.generateSQL(userQuery, vehicleReg);
        if (!sqlQuery) {
            return "I couldn't generate a query for that question. Could you try rephrasing it, or ask about something specific like service costs, work orders, or service history?";
        }

        console.log('Generated SQL:', sqlQuery);

        // Execute query
        const result = await this.executeDynamicQuery(sqlQuery, vehicleReg);
        if (!result.success) {
            return "I encountered an issue while looking that up. Please try again or contact our hotline at 6864 0698 for assistance.";
        }

        // Format results
        const formattedResponse = await this.formatResults(userQuery, result.data || [], vehicleReg);
        return formattedResponse;
    }
}
