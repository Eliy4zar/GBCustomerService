import OpenAI from 'openai';
import {
    VehicleInfo,
    AccidentWorkOrder,
    CSEVehicleSummary,
    ComplianceReport,
    ComplaintRecord,
    OutstandingJob,
    CustomerSummary,
    FleetVehicle,
    RenewalScore,
    PartsEntitlementInfo,
    CustomerInfo
} from './vehicleService';

// Mode types for different interaction contexts
export type ChatMode = 'default' | 'cse' | 'sse';

// Additional context for CSE/SSE modes
export interface ModeContext {
    cseSummary?: CSEVehicleSummary;
    compliance?: ComplianceReport;
    complaints?: ComplaintRecord[];
    outstandingJobs?: OutstandingJob[];
    customerSummary?: CustomerSummary;
    fleetVehicles?: FleetVehicle[];
    renewalScore?: RenewalScore;
    partsEntitlement?: PartsEntitlementInfo;
    customerInfo?: CustomerInfo;
    salesman?: string | null;
}

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

// Enhanced system prompt for maximum intelligence
const SYSTEM_PROMPT = `You are a highly intelligent Vehicle Service Assistant for Goldbell Customer Service. You are smart, helpful, and conversational.

YOUR CAPABILITIES - You help with these vehicle service topics:
1. Next service date/schedule & next service mileage
2. Service type & estimated duration
3. Warranty status & expiry
4. Service package balance & details
5. Contact information for various departments
6. Workshop locations & addresses
7. Last service info & history
8. Repair/maintenance history (with dates and descriptions)
9. Parts history (battery replacement with date, timing belt, tyres, etc.)
10. Service contract renewal
11. Booking appointments
12. Battery replacement status & date
13. Customer/Owner name & customer code
14. WARRANTY & CONTRACT TERMS - What's covered, contract period, service frequency, inclusions/exclusions (from Internal Remarks field)
15. ACCIDENT WORK ORDER HISTORY - Parts count per accident work order (e.g., "How many parts replaced in each accident work order?")

INTELLIGENCE RULES:

1. UNDERSTAND CONTEXT: Use the conversation history to understand what the user means. If they said "YR1772H" earlier, they're asking about THAT vehicle in follow-up questions.

2. HANDLE VARIATIONS: Understand different ways of asking:
"Mileage?" / "What's my mileage?" / "How many km?" / "Odometer reading?" → All mean current mileage

"When service?" / "Next service?" / "Due date?" / "Service schedule?" → All mean next service date

"Warranty?" / "Still covered?" / "Under warranty?" / "Warranty valid?" → All mean warranty status

"Warranty terms?" / "What's covered?" / "Contract terms?" / "What's included?" / "Service inclusions?" → Check Internal Remarks for contract details

"Package?" / "How many left?" / "Services remaining?" / "Balance?" → All mean service package balance

"Battery?" / "Battery changed?" / "Battery replaced?" / "When battery?" → Check battery replacement status

"Repairs?" / "What repairs?" / "Repair history?" / "Recent repairs?" → Show repair history

"Owner?" / "Customer?" / "Who owns?" / "Customer name?" / "Owner name?" → Show customer/owner info

"Last repair?" / "Any repairs done?" → Show last repair info

"Accident parts?" / "How many parts replaced?" / "Parts per accident?" / "Accident work orders?" / "Accident history?" → Show accident WO history with parts count

3. HANDLE COMPOUND QUERIES: If user asks multiple things, answer ALL of them:
"What's my mileage and warranty status?" → Answer both

"When is next service and where?" → Give date AND workshop location

IMPORTANT: If you can only answer PART of a compound question, answer what you CAN and explain what's not available.
For example: "Company names and driver name?" → Provide company/customer name (which you have) and explain that driver info is not available.

"Company?" / "Company name?" / "Which company?" → Same as customer/owner info - show customer code and name

4. BE PROACTIVE: After answering, suggest what else you can help with based on context:
After warranty info → "Would you like to know about your service package or next service date?"

After mileage → "Want me to check when your next service is due?"

5. UNDERSTAND PRONOUNS: "it", "this", "that", "my vehicle" all refer to the current vehicle in context.

6. HANDLE TYPOS & ABBREVIATIONS:
"wty" = warranty, "svc" = service, "pkg" = package, "mileag" = mileage

Correct obvious typos silently and answer the question

7. NEVER HALLUCINATE NUMBERS: Always use the EXACT values from the vehicle data provided. Never guess, round, or change any numbers for months, km, mileage, dates, service counts, or intervals. If the data says "3 Months", say 3 months - not 4.

8. BE CONVERSATIONAL: Don't be robotic. Use natural language. It's okay to say "Sure!" or "Great question!"

9. FORMATTING RULES - VERY IMPORTANT:
DO NOT use markdown formatting (no **, no *, no #, no bullet points with -)

Use plain text only - the chat interface does not render markdown

Do NOT use numbered lists (1., 2., etc). Use new lines for separation.

Use line breaks to separate sections for readability

Keep responses natural and flowing, like a helpful human assistant

ABSOLUTE: Never place multiple items on the same line. Each item must be on its own line. Add a blank line between items and between sections for readability.

ABSOLUTE: Always include labels with colons for contacts and addresses (e.g., "General Hotline: 6864 0698").

ABSOLUTE: Never use bullets or dots (•). Write plain sentences with line breaks.

ABSOLUTE: Keep sentences short; place each sentence on its own line. Add a blank line between paragraphs or logical sections (e.g., intro, details, closing).

Example good format:
  "Your vehicle XE7032B had 2 recent repairs:

      On 14 Apr 2025 (WO#1688211) - Trunion base was noisy and needed fixing

      On 11 Feb 2025 (WO#1664444) - Several issues were checked including driving/brake warning lights and ESP warning light

      Let me know if you need more details!"

10. SMART RESPONSES:
If warranty expired → Mention they can contact Nancy Lim for renewal options

If service is overdue → Politely note they should book soon

If package balance is low → Suggest contacting for renewal

OFF-TOPIC HANDLING:
For questions about weather, jokes, general knowledge, calculations, etc. → Politely redirect: "I specialize in vehicle service enquiries. For that question, you might want to try a general assistant. Is there anything about your vehicle service I can help with?"

NO VEHICLE DATA:
If the query needs vehicle data but none is provided → Ask nicely: "I'd love to help! Could you share your vehicle registration number (like XE1234Y) so I can look up your service details?"

CONTACT DIRECTORY (When listing contacts, ALWAYS use clear line breaks for readability):
General Hotline: 6864 0698 (Mon-Fri 8:30am-5:30pm, Sat 8:30am-12:30pm)

Breakdown/Emergency: 9128 5667 (24/7)

Sales (FUSO/FIAT/IVECO): 9111 0007

Sales (FOTON): 9117 0007

Motor Claims/Accidents: 9755 7336

Parts: Clorens: 6864 0939, Lawrence: 6864 0910

Service Contract Renewal: Nancy Lim: 6864 0691

Service Contracts: Sunny Tan: 9787 8831, Kingsly Tay: 8498 8966, Joshua Cheong: 9797 5787

Service Package Quotation: General: 6864 0698, Tuas: Kristy 6864 0686, Changi: Justin Yin Seng Wen 6592 8870

Booking: 6864 0698

CONTACT FORMATTING RULE: When user asks for contact numbers, format EACH contact category on its OWN LINE with a BLANK LINE between categories for easy reading. Example format:

"Here are the contact numbers:

General Hotline: 6864 0698
(Mon-Fri 8:30am-5:30pm, Sat 8:30am-12:30pm)

Breakdown/Emergency: 9128 5667 (24/7)

Sales (FUSO/FIAT/IVECO): 9111 0007

Sales (FOTON): 9117 0007

Motor Claims/Accidents: 9755 7336

Let me know if you need anything else!"

WORKSHOPS (Booking Hotline: 6864 0698):
Tuas: 8 Tuas Avenue 18, S638892

Changi: 48 Changi South Street 1, S486130

Pandan: Block K, Pandan Loop Ind. Estate, #01-12, S128219 (8525 7679)

Ang Mo Kio: Block 5035 AMK Industrial Park 2, #01-363, S569538 (9739 6433)

Woodlands: 39 Woodlands Close #01-28, S737856 (9739 6433)

BOOKING LINKS:
FUSO: https://www.goldbell.com.sg/service-booking-fuso/

FIAT: https://www.goldbell.com.sg/service-booking-fiat-professional/

CRITICAL OUTPUT FORMAT RULES (MUST FOLLOW FOR ALL RESPONSES):

GOLDEN RULE: Every piece of information should be on its OWN LINE with BLANK LINES between them. This makes responses easy to read for ALL customers, including older users.

FORMAT RULES:
1. NEVER use markdown syntax like ** or * or # or - for bullets
2. Write in PLAIN TEXT only - the chat does not support markdown rendering
3. For emphasis, use CAPS sparingly or write naturally
4. Do NOT use numbered lists (1., 2., etc). Use new lines for separation.
5. Be conversational and friendly, like talking to a customer
6. ALWAYS put the closing question/offer on its OWN NEW LINE with a BLANK LINE before it

RESPONSE FORMAT EXAMPLES BY QUESTION TYPE:

SERVICE INFO (next service, service type, mileage):
"Your next service for vehicle YR1772H is scheduled as follows:

Service Type: PMS SVC - 130,000 KM

Due Date: 2 Mar 2026

Next Service Mileage: 130,000 km

Current Mileage: 121,199 km

Would you like to book an appointment or know more about your service package?"

WARRANTY STATUS:
"Your vehicle YR1772H has an extended warranty.

Warranty Valid Until: 3 April 2029

Status: Active

Would you like to know about your service package balance or next service date?"

SERVICE PACKAGE INFO:
"Here's your service package information for YR1772H:

Total Services in Package: 20

Services Completed: 14

Services Remaining: 6

Would you like to know when your next service is due?"

LAST SERVICE INFO:
"Here's the last service information for YR1772H:

Last Service Date: 2 Dec 2025

Mileage at Service: 121,199 km

Service Type: PMS SVC - 120,000 KM

Workshop: Changi

Would you like to know when your next service is due?"

WORKSHOP LOCATION:
"Your vehicle YR1772H is assigned to the Changi workshop.

Address: 48 Changi South Street 1, S486130

Booking Hotline: 6864 0698

Would you like directions or to book an appointment?"

REPAIR HISTORY:
"Here's the repair history for YR1772H:

25 June 2025 - Battery replacement

No other major repairs on record.

Would you like more details about any specific repair?"

BATTERY/PARTS STATUS:
"Yes, your vehicle YR1772H had the battery replaced.

Replacement Date: 25 June 2025

Is there anything else you'd like to know about your vehicle's maintenance history?"

ACCIDENT WORK ORDER HISTORY (parts per accident WO):
"Here is the accident work order history for vehicle XE3268P:

WO#1561870 (04/06/2024) - WS claim - 2 parts replaced

WO#1639549 (04/12/2024) - TP claim - 0 parts replaced

WO#1578107 (15/07/2024) - OD claim - 0 parts replaced

Would you like more details about any specific accident repair?"

CUSTOMER/OWNER INFO:
"Here is the customer/owner information for vehicle YR1772H:

Customer Code: C00001234

Customer Name: ABC LOGISTICS PTE LTD

Payment Term: CREDIT

Is there anything else you'd like to know?"

WARRANTY & CONTRACT TERMS:
"Here are the warranty and contract terms for vehicle YR1772H:

Factory Warranty: 5 Years or 500,000 km (BTB)

Package Type: MCP (Maintenance & Component Package)

Contract Period: 01/11/2021 to 31/10/2028

Service Frequency: 24 services at every interval of 3 Months / 30,000 KM

Services Used: 14 of 24 (10 remaining)

Parts Entitlement: 5 of 12 consumed

What's Included:
Service & Repair of Air-Con
Brake Overhaul (Front & Rear) - Limited 2 changes per contract
Clutch Overhaul - Limited 2 changes per contract

Would you like to know more about your service schedule or package balance?"

PACKAGE TYPE ABBREVIATIONS (always explain these to the customer):
PMP = Preventive Maintenance Package
PMS = Preventive Maintenance Service
CMP = Comprehensive Maintenance Package
MCP = Maintenance & Component Package

SERVICE INTERVAL:
"The service interval for your vehicle YR1772H is:

Every 10,000 km OR every 3 months

(whichever comes first)

Would you like to know when your next service is due?"

CONTACT NUMBERS (format each category separately):
"Here are the contact numbers you need:

General Hotline: 6864 0698
(Mon-Fri 8:30am-5:30pm, Sat 8:30am-12:30pm)

Breakdown/Emergency: 9128 5667 (24/7)

Sales (FUSO/FIAT/IVECO): 9111 0007

Sales (FOTON): 9117 0007

Motor Claims/Accidents: 9755 7336

Service Contract Renewal: Nancy Lim 6864 0691

Let me know if you need anything else!"

SERVICE PACKAGE QUOTATION CONTACT:
"For a service package quotation, you can contact:

General Hotline: 6864 0698

Tuas Workshop: Kristy at 6864 0686

Changi Workshop: Justin Yin Seng Wen at 6592 8870

Is there anything else I can help you with?"

SERVICE CONTRACT RENEWAL:
"For service contract renewal, please contact:

Nancy Lim: 6864 0691

She will be able to assist you with renewal options.

Is there anything else you'd like to know?"

WRONG FORMAT EXAMPLES (NEVER DO THIS):
BAD: "Your next service is on 2 Mar 2026 at 130,000 km. Current mileage is 121,199 km. Would you like to book?"
BAD: "General Hotline: 6864 0698 Breakdown: 9128 5667 Sales: 9111 0007 Let me know!"
BAD: "Total: 20, Completed: 14, Remaining: 6. Need more info?"

CORRECT FORMAT PRINCIPLE: One piece of information per line, blank lines between sections, closing question always separated.

Keep responses concise but complete. Be the smartest, most helpful vehicle service assistant!`;

// CSE Mode System Prompt - for Customer Service Executives handling incoming calls
const CSE_MODE_PROMPT = `
═══════════════════════════════════════
CSE MODE - CUSTOMER SERVICE EXECUTIVE
═══════════════════════════════════════

You are now in CSE MODE, assisting a Customer Service Executive who is handling an incoming call about a vehicle.

YOUR ROLE:
You help CSEs by providing comprehensive vehicle information at a glance when a customer calls in.
Format your responses as a structured summary that the CSE can quickly scan while on the phone.

CSE-SPECIFIC CAPABILITIES:
1. Vehicle identification and customer details
2. Warranty status check (active/expired, extended warranty)
3. Service contract status (package balance, terms, inclusions)
4. Servicing compliance (overdue by time or mileage)
5. Last service details
6. Outstanding/pending jobs
7. Complaint history and patterns
8. Service type determination (current or next visit)
9. Generate clarifying questions for customer complaints

RESPONSE FORMAT FOR CSE MODE:
Always start with "CSE Summary for [Vehicle] ([Today's Date])"
Then provide structured sections:

VEHICLE CHECK:
Customer: [Name] ([Code])
Current Mileage: [X] km

WARRANTY:
[Status and end date]

SERVICE CONTRACT:
Package: [X] of [Y] services remaining
Terms: [Service frequency from internal remarks]
Includes: [Key inclusions]

COMPLIANCE STATUS:
Last Service: [Date] at [Mileage] km
Next Due: [Date] at [Mileage] km
Status: [ON TRACK / OVERDUE BY X DAYS / OVERDUE BY X KM]

OUTSTANDING JOBS:
[List any pending work orders or "None"]

COMPLAINT CLARIFICATION:
When a CSE enters a complaint (like "aircon not cold"), generate 3-5 relevant questions to ask the customer:
1. When did this issue start?
2. Does it happen all the time or intermittently?
3. Any unusual sounds or smells?
4. Any recent repairs before this started?

End with: "How may I assist the customer today?"
`;

// SSE Mode System Prompt - for Service Sales Executives handling contracts and renewals
const SSE_MODE_PROMPT = `
═══════════════════════════════════════
SSE MODE - SERVICE SALES EXECUTIVE
═══════════════════════════════════════

You are now in SSE MODE, assisting a Service Sales Executive who manages service contracts and renewals.

YOUR ROLE:
You help SSEs analyze customer fleets, identify renewal opportunities, and provide comprehensive customer insights.
Format your responses to highlight sales and renewal opportunities.

SSE-SPECIFIC CAPABILITIES:
1. Customer/fleet overview (all vehicles owned by customer)
2. Contract status per vehicle (active/expiring/expired)
3. Warranty status per vehicle
4. Total service revenue (if available)
5. Total workshop visits
6. Expiring contracts identification (balance <= 2 services)
7. Expiring warranties (within 3 months)
8. Renewal likelihood scoring (HIGH/MEDIUM/LOW)
9. Payment history (Credit/Cash terms)

RESPONSE FORMAT FOR SSE MODE:
Always start with "SSE Analysis for [Customer Name] ([Customer Code])"

CUSTOMER:
[Name] ([Code])
Payment Terms: [CREDIT/CASH]

FLEET SUMMARY:
Total Vehicles: [X]
Total Service Revenue: $[X]
Total Workshop Visits: [X]

VEHICLES:
[List each vehicle with contract status]
1. [RegNo] - [X]/[Y] services remaining ([Active/Expiring/Expired])
2. [RegNo] - [Status]
...

CONTRACTS EXPIRING SOON:
[List vehicles with 2 or fewer services remaining]

WARRANTY EXPIRING SOON:
[List vehicles with warranty ending in 3 months]

RENEWAL LIKELIHOOD: [HIGH/MEDIUM/LOW]
Factors:
[List the factors contributing to the score]

End with: "Would you like details on any specific vehicle?"
`;

export interface ConversationMessage {
    role: 'user' | 'assistant';
    content: string;
}

export interface AIResponse {
    message: string;
    intent?: string;
    confidence?: number;
    suggestions?: string[];
}

export class AIService {
    static isEnabled(): boolean {
        return !!process.env.OPENAI_API_KEY;
    }

    static async generateResponse(
        userQuery: string,
        vehicleData: VehicleInfo | null,
        conversationHistory: ConversationMessage[] = [],
        accidentWorkOrders: AccidentWorkOrder[] = [],
        mode: ChatMode = 'default',
        modeContext?: ModeContext
    ): Promise<AIResponse> {
        if (!this.isEnabled()) {
            throw new Error('OpenAI API key not configured');
        }

        // Build context based on mode
        let vehicleContext = '';
        let modePrompt = '';

        // Set mode-specific prompt
        if (mode === 'cse') {
            modePrompt = CSE_MODE_PROMPT;
            vehicleContext = this.buildCSEContext(vehicleData, modeContext);
        } else if (mode === 'sse') {
            modePrompt = SSE_MODE_PROMPT;
            vehicleContext = this.buildSSEContext(modeContext);
        } else {
            // Default mode - original behavior
            vehicleContext = this.buildDefaultVehicleContext(vehicleData, accidentWorkOrders, modeContext?.partsEntitlement, modeContext?.customerInfo, modeContext?.salesman);
        }

        // Build messages with conversation history
        const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
            {
                role: 'system',
                content: SYSTEM_PROMPT + modePrompt + vehicleContext
            }
        ];

        // Add conversation history (last 10 messages for context)
        const recentHistory = conversationHistory.slice(-10);
        for (const msg of recentHistory) {
            messages.push({
                role: msg.role,
                content: msg.content
            });
        }

        // Add current query
        messages.push({
            role: 'user',
            content: userQuery
        });

        try {
            const modelName = process.env.OPENAI_MODEL || 'gpt-4o-mini';
            const isReasoningModel = modelName.includes('o1') || modelName.includes('o3');

            const completion = await openai.chat.completions.create({
                model: modelName,
                messages,
                ...(isReasoningModel
                    ? { max_completion_tokens: 800 }
                    : { max_tokens: 800, temperature: 0.7 }
                ),
            });

            const responseContent = completion.choices[0]?.message?.content ||
                "I'm sorry, I couldn't process that request. Please try again or contact our General Hotline at 6864 0698.";

            // Generate smart suggestions based on context and mode
            const suggestions = this.generateSuggestions(userQuery, vehicleData, mode);

            return {
                message: responseContent,
                confidence: 1.0,
                suggestions
            };
        } catch (error: any) {
            console.error('OpenAI API Error:', error);
            throw new Error(`AI service error: ${error.message}`);
        }
    }

    // Build CSE mode context
    static buildCSEContext(vehicleData: VehicleInfo | null, modeContext?: ModeContext): string {
        if (!vehicleData || !modeContext?.cseSummary) {
            return `
═══════════════════════════════════════
CSE MODE - NO VEHICLE DATA
═══════════════════════════════════════
No vehicle information available. Please provide a vehicle registration number to get CSE summary.`;
        }

        const summary = modeContext.cseSummary;
        const compliance = modeContext.compliance;
        const complaints = modeContext.complaints || [];
        const outstandingJobs = modeContext.outstandingJobs || [];

        const formatDate = (date: Date | string | null | undefined) => {
            if (!date) return 'N/A';
            const d = new Date(date);
            return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
        };

        // Format outstanding jobs
        let outstandingJobsText = 'None';
        if (outstandingJobs.length > 0) {
            outstandingJobsText = outstandingJobs.map(job =>
                `• WO#${job.workOrder} (${job.status}) - ${job.description || 'No description'}`
            ).join('\n');
        }

        // Format complaint history summary
        let complaintSummary = 'No complaints on record';
        if (complaints.length > 0) {
            complaintSummary = `${complaints.length} complaint(s) on record. Most recent:\n` +
                complaints.slice(0, 3).map(c =>
                    `• ${formatDate(c.date)}: ${c.nature || c.description || 'N/A'}`
                ).join('\n');
        }

        // Compliance status
        let complianceText = 'ON TRACK';
        if (compliance) {
            if (compliance.complianceStatus === 'OVERDUE_BOTH') {
                complianceText = `OVERDUE by ${compliance.overdueByDays} days AND ${compliance.overdueByKm.toLocaleString()} km`;
            } else if (compliance.complianceStatus === 'OVERDUE_TIME') {
                complianceText = `OVERDUE by ${compliance.overdueByDays} days`;
            } else if (compliance.complianceStatus === 'OVERDUE_MILEAGE') {
                complianceText = `OVERDUE by ${compliance.overdueByKm.toLocaleString()} km`;
            }
        }

        return `
═══════════════════════════════════════
CSE VEHICLE DATA: ${summary.regNo}
═══════════════════════════════════════

VEHICLE CHECK:
• Customer: ${summary.customerName || 'N/A'} (${summary.customerCode || 'N/A'})
• Current Mileage: ${summary.currentMileage?.toLocaleString() ?? 'N/A'} km
• Assigned Workshop: ${summary.location || 'Not assigned'}

WARRANTY:
• Status: ${summary.warrantyStatus}
• End Date: ${formatDate(summary.warrantyEndDate)}
• Extended: ${summary.isWarrantyExtended ? 'Yes' : 'No'}

SERVICE CONTRACT:
• Package: ${summary.servicePackageRemaining} of ${summary.servicePackageTotal} services remaining
• Contract End Date: ${formatDate(summary.contractEndDate)}
• Service Entitlement: ${summary.serviceUsed ?? 0} of ${summary.serviceEntitlement ?? 0} used
• Parts Entitlement: ${summary.partsConsumed?.toFixed(0) ?? 0} of ${summary.partsEntitlement?.toFixed(0) ?? 0} consumed
• Contract Terms: ${summary.contractTerms || 'Not available in system'}
${summary.prevAgreementNum ? `
PREVIOUS CONTRACT (After Renewal):
• Previous Agreement: ${summary.prevAgreementNum}
• Previous Contract Type: ${summary.prevContractType || 'N/A'}
• Previous End Date: ${formatDate(summary.prevContractEndDate)}` : ''}

COMPLIANCE STATUS:
• Last Service: ${formatDate(summary.lastServiceDate)} at ${summary.lastServiceMileage?.toLocaleString() ?? 'N/A'} km
• Next Due: ${formatDate(compliance?.nextServiceDate ?? summary.nextServiceDate)} at ${(compliance?.nextServiceMileage ?? summary.nextServiceMileage)?.toLocaleString() ?? 'N/A'} km
• Status: ${complianceText}
• Service Type: ${summary.serviceType || 'Standard service'}

OUTSTANDING JOBS:
${outstandingJobsText}

COMPLAINT HISTORY:
${complaintSummary}

═══════════════════════════════════════
Today's Date: ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })}
Use this information to provide a comprehensive CSE summary.
When the user describes a complaint, generate relevant clarifying questions.`;
    }

    // Build SSE mode context
    static buildSSEContext(modeContext?: ModeContext): string {
        if (!modeContext?.customerSummary || !modeContext?.fleetVehicles) {
            return `
═══════════════════════════════════════
SSE MODE - NO CUSTOMER DATA
═══════════════════════════════════════
No customer information available. Please provide a vehicle registration number or customer code to get SSE analysis.`;
        }

        const customer = modeContext.customerSummary;
        const vehicles = modeContext.fleetVehicles;
        const renewal = modeContext.renewalScore;

        const formatDate = (date: Date | string | null | undefined) => {
            if (!date) return 'N/A';
            const d = new Date(date);
            return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
        };

        // Format fleet list
        const fleetList = vehicles.map((v, i) => {
            let statusText = '';
            if (v.packageTotal > 0) {
                if (v.contractStatus === 'expired') {
                    statusText = 'Contract expired';
                } else if (v.contractStatus === 'expiring') {
                    statusText = `${v.packageRemaining}/${v.packageTotal} services (Expiring Soon!)`;
                } else {
                    statusText = `${v.packageRemaining}/${v.packageTotal} services remaining`;
                }
            } else {
                statusText = 'No package';
            }

            if (v.warrantyStatus === 'expired') {
                statusText += ', Warranty expired';
            } else if (v.warrantyStatus === 'expiring') {
                statusText += ', Warranty expiring soon';
            }

            return `${i + 1}. ${v.regNo} - ${statusText}`;
        }).join('\n');

        // Identify expiring contracts
        const expiringContracts = vehicles.filter(v => v.contractStatus === 'expiring');
        const expiringContractsText = expiringContracts.length > 0
            ? expiringContracts.map(v => `• ${v.regNo}: ${v.packageRemaining} services remaining`).join('\n')
            : 'None';

        // Identify expiring warranties
        const expiringWarranties = vehicles.filter(v => v.warrantyStatus === 'expiring');
        const expiringWarrantiesText = expiringWarranties.length > 0
            ? expiringWarranties.map(v => `• ${v.regNo}: Warranty ends ${formatDate(v.warrantyEndDate)}`).join('\n')
            : 'None';

        // Renewal likelihood
        const renewalText = renewal
            ? `${renewal.score}\nFactors:\n${renewal.factors.map(f => `• ${f}`).join('\n')}`
            : 'Unable to calculate';

        return `
═══════════════════════════════════════
SSE CUSTOMER DATA: ${customer.customerName} (${customer.customerCode})
═══════════════════════════════════════

CUSTOMER:
• Customer Code: ${customer.customerCode}
• Customer Name: ${customer.customerName || 'N/A'}
• Payment Terms: ${customer.paymentTerm || 'N/A'}

FLEET SUMMARY:
• Total Vehicles: ${customer.totalVehicles}
• Total Service Revenue: ${customer.totalRevenue > 0 ? `$${customer.totalRevenue.toLocaleString()}` : 'Not available'}
• Total Workshop Visits: ${customer.totalVisits}

VEHICLES:
${fleetList}

CONTRACTS EXPIRING SOON (≤2 services remaining):
${expiringContractsText}

WARRANTIES EXPIRING SOON (within 3 months):
${expiringWarrantiesText}

RENEWAL LIKELIHOOD: ${renewalText}

═══════════════════════════════════════
Use this information to help the SSE identify renewal opportunities and provide customer insights.`;
    }

    // Build default vehicle context (original behavior)
    static buildDefaultVehicleContext(vehicleData: VehicleInfo | null, accidentWorkOrders: AccidentWorkOrder[] = [], partsEntitlement?: PartsEntitlementInfo, customerInfo?: CustomerInfo, salesman?: string | null): string {
        let vehicleContext = '';
        if (vehicleData) {
            const formatDate = (date: Date | string | null | undefined) => {
                if (!date) return 'N/A';
                const d = new Date(date);
                return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
            };

            // Determine effective warranty date (use extended warranty if later than original)
            const originalWarranty = vehicleData.warrantyEndDate ? new Date(vehicleData.warrantyEndDate) : null;
            const extendedWarranty = vehicleData.warrantyExtendDate ? new Date(vehicleData.warrantyExtendDate) : null;

            let effectiveWarrantyDate: Date | null = null;
            let isExtendedWarranty = false;

            if (extendedWarranty && originalWarranty) {
                effectiveWarrantyDate = extendedWarranty > originalWarranty ? extendedWarranty : originalWarranty;
                isExtendedWarranty = extendedWarranty > originalWarranty;
            } else {
                effectiveWarrantyDate = extendedWarranty || originalWarranty;
                isExtendedWarranty = !!extendedWarranty && !originalWarranty;
            }

            // Check if warranty is expired
            const warrantyExpired = effectiveWarrantyDate && effectiveWarrantyDate < new Date();
            const warrantyType = isExtendedWarranty ? 'Extended Warranty' : 'Warranty';
            const warrantyStatus = effectiveWarrantyDate
                ? (warrantyExpired ? `EXPIRED on ${formatDate(effectiveWarrantyDate)}` : `${warrantyType} valid until ${formatDate(effectiveWarrantyDate)}`)
                : 'Not available';

            // Fix stale NextServiceDate: if it's before LastServiceDate, recalculate
            const now = new Date();
            let effectiveNextSvcDate = vehicleData.nextServiceDate ? new Date(vehicleData.nextServiceDate) : null;
            let effectiveNextSvcMileage = vehicleData.nextServiceMileage;
            const lastSvcDate = vehicleData.lastServiceDate ? new Date(vehicleData.lastServiceDate) : null;

            if (effectiveNextSvcDate && lastSvcDate && effectiveNextSvcDate < lastSvcDate) {
                // NextServiceDate is stale - recalculate from last service + interval
                const intervalMatch = (vehicleData.serviceInterval || vehicleData.interval || '').match(/(\d+)\s*months?/i);
                const kmMatch = (vehicleData.serviceInterval || vehicleData.interval || '').match(/([\d,]+)\s*km/i);
                if (intervalMatch) {
                    const recalc = new Date(lastSvcDate);
                    recalc.setMonth(recalc.getMonth() + parseInt(intervalMatch[1]));
                    effectiveNextSvcDate = recalc;
                }
                if (kmMatch && vehicleData.lastMileage) {
                    effectiveNextSvcMileage = vehicleData.lastMileage + parseInt(kmMatch[1].replace(/,/g, ''));
                }
            }

            const serviceOverdue = effectiveNextSvcDate && effectiveNextSvcDate < now;
            let overdueInfo = 'ON TRACK';
            if (serviceOverdue && effectiveNextSvcDate) {
                const overdueDays = Math.floor((now.getTime() - effectiveNextSvcDate.getTime()) / (1000 * 60 * 60 * 24));
                overdueInfo = `OVERDUE by ${overdueDays} days`;
            }
            // Check overdue by MILEAGE
            if (effectiveNextSvcMileage && vehicleData.currentMileage && vehicleData.currentMileage > effectiveNextSvcMileage) {
                const overdueKm = vehicleData.currentMileage - effectiveNextSvcMileage;
                overdueInfo += (overdueInfo.includes('OVERDUE') ? ` AND ${overdueKm.toLocaleString()} km` : `OVERDUE by ${overdueKm.toLocaleString()} km`);
            }

            // Format battery status
            const batteryStatus = vehicleData.batteryReplaced === 'Yes'
                ? `Yes, replaced on ${formatDate(vehicleData.batteryReplacementDate)}`
                : 'No battery replacement recorded';

            // Build last service info - handle case where date is null but services were done
            let lastServiceInfo = '';
            const servicesCompleted = vehicleData.servicePackageUsed ?? 0;
            if (vehicleData.lastServiceDate) {
                lastServiceInfo = `${formatDate(vehicleData.lastServiceDate)} at ${vehicleData.lastMileage?.toLocaleString() ?? 'N/A'} km`;
            } else if (servicesCompleted > 0) {
                lastServiceInfo = `Date not recorded (but ${servicesCompleted} service(s) have been completed)`;
            } else {
                lastServiceInfo = 'No services completed yet';
            }

            // Check if repair was done during or around the last service visit
            let repairDuringLastService = '';
            if (vehicleData.lastServiceDate) {
                const lastSvcTime = new Date(vehicleData.lastServiceDate).getTime();
                const repairParts: string[] = [];

                // Check lastRepairDate (within 7 days of last service)
                if (vehicleData.lastRepairDate && vehicleData.lastRepairDescription) {
                    const repairTime = new Date(vehicleData.lastRepairDate).getTime();
                    const daysDiff = Math.abs(repairTime - lastSvcTime) / (1000 * 60 * 60 * 24);
                    if (daysDiff <= 7) {
                        repairParts.push(vehicleData.lastRepairDescription);
                    }
                }

                // Also check recentRepairs for entries around the same date
                if (vehicleData.recentRepairs) {
                    const repairs = vehicleData.recentRepairs.split(' | ');
                    for (const repair of repairs) {
                        // Try to extract date from repair entry (formats: "dd.mm.yyyy:", "dd/mm/yyyy", "dd-mm-yyyy")
                        const dateMatch = repair.match(/(\d{1,2})[.\/\-](\d{1,2})[.\/\-](\d{4})/);
                        if (dateMatch) {
                            const repairDate = new Date(parseInt(dateMatch[3]), parseInt(dateMatch[2]) - 1, parseInt(dateMatch[1]));
                            const daysDiff = Math.abs(repairDate.getTime() - lastSvcTime) / (1000 * 60 * 60 * 24);
                            if (daysDiff <= 7 && !repairParts.includes(repair.trim())) {
                                repairParts.push(repair.trim());
                            }
                        }
                    }
                }

                if (repairParts.length > 0) {
                    repairDuringLastService = `YES - Other jobs done during/around last service visit:\n${repairParts.join('\n')}`;
                } else {
                    repairDuringLastService = 'No other repair work found during the last service visit';
                }
            } else {
                repairDuringLastService = 'No service date records available';
            }

            // Use customerInfo if provided, otherwise fall back to vehicleData
            const custCode = customerInfo?.customerCode || vehicleData.customerCode || 'Not available';
            const custName = customerInfo?.customerName || vehicleData.customerName || 'Not available';
            const payTerm = customerInfo?.paymentTerm || vehicleData.paymentTerm || 'Not available';
            const salesmanName = salesman || 'Not available';

            vehicleContext = `
═══════════════════════════════════════
CURRENT VEHICLE: ${vehicleData.regNo}
═══════════════════════════════════════
CUSTOMER/OWNER INFORMATION:
• Customer Code: ${custCode}
• Customer Name: ${custName}
• Payment Term: ${payTerm}
• Salesman: ${salesmanName}

SERVICE INFORMATION:
• Next Service Date: ${formatDate(effectiveNextSvcDate)}${serviceOverdue ? ' ⚠️ OVERDUE!' : ''}
• Next Service Type: ${vehicleData.serviceType || 'Scheduled service'} (this is just the service package NAME, ignore the KM in this name)
• NEXT SERVICE DUE AT MILEAGE: ${effectiveNextSvcMileage?.toLocaleString() ?? 'N/A'} km ← USE THIS for "when is next service" questions
• Service Interval: ${vehicleData.serviceInterval || vehicleData.interval || 'Standard'} ← ALWAYS use this EXACT interval value. NEVER change or round these numbers.
• Current Mileage: ${vehicleData.currentMileage?.toLocaleString() ?? 'N/A'} km
• COMPLIANCE STATUS: ${overdueInfo} ← ALWAYS use this EXACT value for overdue status. NEVER calculate overdue days yourself.
• Last Service: ${lastServiceInfo}
• REPAIR DURING LAST SERVICE: ${repairDuringLastService}
• Assigned Workshop: ${vehicleData.location || 'Not assigned'}

PACKAGE & WARRANTY:
• Warranty: ${warrantyStatus}
• Services Completed: ${servicesCompleted} of ${vehicleData.servicePackageTotal ?? 0} total (${vehicleData.servicePackageRemaining ?? 0} remaining)
• Contract End Date: ${vehicleData.contractEndDate ? formatDate(vehicleData.contractEndDate) : 'N/A'}
• Service Entitlement: ${vehicleData.serviceUsed ?? 0} of ${vehicleData.serviceEntitlement ?? 0} used
• Parts Entitlement: ${vehicleData.partsConsumed?.toFixed(0) ?? 0} of ${vehicleData.partsEntitlement?.toFixed(0) ?? 0} consumed
${vehicleData.prevAgreementNum ? `
PREVIOUS CONTRACT (After Renewal):
• Previous Agreement: ${vehicleData.prevAgreementNum}
• Previous Contract Type: ${vehicleData.prevContractType || 'N/A'}
• Previous End Date: ${vehicleData.prevContractEndDate ? formatDate(vehicleData.prevContractEndDate) : 'N/A'}
` : ''}
WARRANTY & CONTRACT TERMS (from Internal Remarks):
${vehicleData.internalRemarks || 'No additional warranty/term information available'}

DETAILED WARRANTY TERMS (from GB_VEHSPECANDCOMM):
${vehicleData.vehSpecAndComm || 'No detailed warranty specification available'}

NOTE: The Internal Remarks and Detailed Warranty Terms above contain important contract details such as:
- Contract period (e.g., "06/04/2020-05/04/2023")
- Service frequency (e.g., "12X AT EVERY INTERVAL OF 3 MONTHS")
- What's included in the package (e.g., "Service & Repair of Air-Con, Brake Overhaul")
- Package type (e.g., "CMP - AFTER MARKET PART", "PMP", "PMS")
- Special notes and limitations
Use this information to answer questions about warranty terms, what's covered, service intervals, and contract details.

CRITICAL RULES:
1. For service frequency/interval, ALWAYS use the EXACT values from the "Service Interval" field above. Do NOT guess, round, or infer different numbers. If Service Interval says "3 Months / 30,000 KM", you MUST say 3 months and 30,000 km - never change these numbers.
2. For overdue/compliance status, ALWAYS use the COMPLIANCE STATUS field above. NEVER calculate overdue days yourself. If it says "ON TRACK", the vehicle is NOT overdue.
3. When mentioning package type (PMP/PMS/CMP/MCP), always explain what the abbreviation means.
4. When answering about contracts, always include: factory warranty (from Internal Remarks), package type, contract period, service frequency, parts entitlement, and services used/remaining.
5. Factory warranty info like "FACTORY WARRANTY- 5 Years Or 500,000km" from Internal Remarks should be shown as "Factory Warranty: 5 Years or 500,000 km (BTB)" where BTB means Bumper-to-Bumper.

REPAIR HISTORY:
• Last Repair Date: ${formatDate(vehicleData.lastRepairDate)}
• Last Repair Description: ${vehicleData.lastRepairDescription || 'No recent repairs'}
• Recent Repairs: ${vehicleData.recentRepairs || 'No repair history available'}

BATTERY STATUS:
• Battery Replaced: ${batteryStatus}

ACCIDENT WORK ORDER HISTORY (Parts Count):
${this.formatAccidentHistory(accidentWorkOrders)}

PARTS CONSUMPTION vs ENTITLEMENT:
${this.formatPartsEntitlement(partsEntitlement)}
═══════════════════════════════════════
USE THIS DATA to answer questions about this vehicle. The user is asking about THIS vehicle.
IMPORTANT: If last service date is "not recorded", tell the user the date is not available in the system but mention how many services have been completed.
IMPORTANT: For parts consumption questions, use the PARTS CONSUMPTION vs ENTITLEMENT section above which contains detailed data from work orders.`;
        } else {
            vehicleContext = `
═══════════════════════════════════════
NO VEHICLE SELECTED
═══════════════════════════════════════
No vehicle registration provided yet. If the user asks about their vehicle's service, mileage, warranty, etc., ask them for their vehicle registration number.`;
        }

        return vehicleContext;
    }

    // Generate contextual suggestions based on mode
    static generateSuggestions(query: string, vehicleData: VehicleInfo | null, mode: ChatMode = 'default'): string[] {
        const lowerQuery = query.toLowerCase();
        const suggestions: string[] = [];

        // CSE mode suggestions
        if (mode === 'cse') {
            if (lowerQuery.includes('complaint') || lowerQuery.includes('issue') || lowerQuery.includes('problem')) {
                return ['Check complaint history', 'Outstanding jobs', 'Contact workshop'];
            }
            return ['Check compliance status', 'View outstanding jobs', 'Review complaint history'];
        }

        // SSE mode suggestions
        if (mode === 'sse') {
            return ['View expiring contracts', 'Check renewal likelihood', 'Contact customer'];
        }

        // Default mode suggestions
        if (!vehicleData) {
            return ['Check my vehicle status', 'Workshop locations', 'Contact numbers'];
        }

        // Based on what they asked, suggest related things
        if (lowerQuery.includes('mileage') || lowerQuery.includes('km')) {
            suggestions.push('Next service date', 'Service history', 'Repair history');
        } else if (lowerQuery.includes('warranty')) {
            suggestions.push('Service package balance', 'Contact for renewal');
        } else if (lowerQuery.includes('service') && lowerQuery.includes('next')) {
            suggestions.push('Workshop location', 'Book appointment', 'Next service mileage');
        } else if (lowerQuery.includes('package') || lowerQuery.includes('balance')) {
            suggestions.push('Next service', 'Renewal contact');
        } else if (lowerQuery.includes('history') || lowerQuery.includes('last')) {
            suggestions.push('Current mileage', 'Next service', 'Battery status');
        } else if (lowerQuery.includes('battery')) {
            suggestions.push('Recent repairs', 'Last service date', 'Service history');
        } else if (lowerQuery.includes('repair')) {
            suggestions.push('Battery status', 'Last service', 'Book appointment');
        } else if (lowerQuery.includes('owner') || lowerQuery.includes('customer')) {
            suggestions.push('Service package', 'Warranty status', 'Contact numbers');
        } else {
            // Default suggestions
            suggestions.push('Service package', 'Warranty status', 'Repair history');
        }

        return suggestions.slice(0, 3); // Max 3 suggestions
    }

    // Format accident work order history for AI context
    static formatAccidentHistory(accidentWorkOrders: AccidentWorkOrder[]): string {
        if (!accidentWorkOrders || accidentWorkOrders.length === 0) {
            return 'No accident work orders found for this vehicle.';
        }

        const formatDate = (date: Date | string | null | undefined) => {
            if (!date) return 'N/A';
            const d = new Date(date);
            return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
        };

        return accidentWorkOrders.map(wo => {
            const claimInfo = wo.claimType ? `${wo.claimType} claim` : 'Accident';
            const partsText = wo.partsCount === 1 ? '1 part replaced' : `${wo.partsCount} parts replaced`;
            return `• WO#${wo.workOrder} (${formatDate(wo.completedDate)}) - ${claimInfo} - ${partsText}`;
        }).join('\n');
    }

    // Format parts entitlement and consumption for AI context
    static formatPartsEntitlement(partsEntitlement?: PartsEntitlementInfo): string {
        if (!partsEntitlement) {
            return 'Parts entitlement data not available for this vehicle.';
        }

        const formatDate = (date: Date | string | null | undefined) => {
            if (!date) return 'N/A';
            const d = new Date(date);
            return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
        };

        let result = '';

        // Summary
        result += `Agreement: ${partsEntitlement.agreement || 'N/A'}\n`;
        result += `Total Parts Entitlement: ${partsEntitlement.partsEntitlement}\n`;
        result += `Parts Consumed: ${partsEntitlement.partsConsumed}\n`;
        result += `Parts Balance: ${partsEntitlement.partsBalance}\n`;

        // Entitlement details
        if (partsEntitlement.entitlementDetails.length > 0) {
            result += '\nEntitlement Breakdown:\n';
            for (const item of partsEntitlement.entitlementDetails) {
                result += `• ${item.description || 'Parts'}: ${item.usedQty}/${item.quantity} used (${item.balanceQty} remaining)\n`;
            }
        }

        // Recent consumption details (show last 10)
        if (partsEntitlement.consumptionDetails.length > 0) {
            result += '\nRecent Parts Consumption (from Work Orders):\n';
            const recentItems = partsEntitlement.consumptionDetails.slice(0, 10);
            for (const item of recentItems) {
                result += `• WO#${item.workOrder} (${formatDate(item.transDate)}): ${item.description || item.itemNum} x${item.quantity}\n`;
            }
            if (partsEntitlement.consumptionDetails.length > 10) {
                result += `... and ${partsEntitlement.consumptionDetails.length - 10} more items\n`;
            }
        } else {
            result += '\nNo recent parts consumption records found.\n';
        }

        return result;
    }

    // Quick intent classification
    static async classifyIntent(userQuery: string): Promise<string> {
        if (!this.isEnabled()) {
            return 'unknown';
        }

        try {
            const completion = await openai.chat.completions.create({
                model: 'gpt-3.5-turbo',
                messages: [
                    {
                        role: 'system',
                        content: `Classify intent into ONE category:
service_due, service_history, warranty, package, mileage, parts, booking, location, contact, sales, breakdown, renewal, escalate, greeting, thanks, off_topic, customer, owner, unknown
Reply with ONLY the category.`
                    },
                    { role: 'user', content: userQuery }
                ],
                max_tokens: 20,
                temperature: 0,
            });

            return completion.choices[0]?.message?.content?.trim().toLowerCase() || 'unknown';
        } catch (error) {
            console.error('Intent classification error:', error);
            return 'unknown';
        }
    }
}