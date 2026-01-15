import OpenAI from 'openai';
import { VehicleInfo, AccidentWorkOrder } from './vehicleService';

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

4. BE PROACTIVE: After answering, suggest what else you can help with based on context:
After warranty info → "Would you like to know about your service package or next service date?"

After mileage → "Want me to check when your next service is due?"

5. UNDERSTAND PRONOUNS: "it", "this", "that", "my vehicle" all refer to the current vehicle in context.

6. HANDLE TYPOS & ABBREVIATIONS:
"wty" = warranty, "svc" = service, "pkg" = package, "mileag" = mileage

Correct obvious typos silently and answer the question

7. BE CONVERSATIONAL: Don't be robotic. Use natural language. It's okay to say "Sure!" or "Great question!"

8. FORMATTING RULES - VERY IMPORTANT:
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

9. SMART RESPONSES:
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

Contract Period: 06/04/2020 - 05/04/2023

Service Frequency: 12X at every interval of 3 months

Package Type: CMP - After Market Part

What's Included:
- Service & Repair of Air-Con
- Brake Overhaul (Front & Rear) - Limited 2 changes per contract
- Clutch Overhaul - Limited 2 changes per contract
- Flywheel Assy - Limited 1 change per contract
- Radiator Assy - Limited 1 change per contract

Would you like to know more about your service schedule or package balance?"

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
        accidentWorkOrders: AccidentWorkOrder[] = []
    ): Promise<AIResponse> {
        if (!this.isEnabled()) {
            throw new Error('OpenAI API key not configured');
        }

        // Build rich vehicle context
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

            // Check if service is overdue
            const serviceOverdue = vehicleData.nextServiceDate && new Date(vehicleData.nextServiceDate) < new Date();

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

            // Check if repair was done on the same date as last service
            let repairDuringLastService = '';
            if (vehicleData.lastServiceDate && vehicleData.lastRepairDate) {
                const lastServiceDateStr = formatDate(vehicleData.lastServiceDate);
                const lastRepairDateStr = formatDate(vehicleData.lastRepairDate);
                if (lastServiceDateStr === lastRepairDateStr && vehicleData.lastRepairDescription) {
                    repairDuringLastService = `YES - Repair done on same date: ${vehicleData.lastRepairDescription}`;
                } else {
                    repairDuringLastService = 'No repair work was done during the last service visit';
                }
            } else {
                repairDuringLastService = 'No repair records found for the last service date';
            }

            vehicleContext = `
═══════════════════════════════════════
CURRENT VEHICLE: ${vehicleData.regNo}
═══════════════════════════════════════
CUSTOMER/OWNER INFORMATION:
• Customer Code: ${vehicleData.customerCode || 'Not available'}
• Customer Name: ${vehicleData.customerName || 'Not available'}
• Payment Term: ${vehicleData.paymentTerm || 'Not available'}

SERVICE INFORMATION:
• Next Service Date: ${formatDate(vehicleData.nextServiceDate)}${serviceOverdue ? ' ⚠️ OVERDUE!' : ''}
• Next Service Type: ${vehicleData.serviceType || 'Scheduled service'} (this is just the service package NAME, ignore the KM in this name)
• NEXT SERVICE DUE AT MILEAGE: ${vehicleData.nextServiceMileage?.toLocaleString() ?? 'N/A'} km ← USE THIS for "when is next service" questions
• Service Interval: ${vehicleData.serviceInterval || vehicleData.interval || 'Standard'}
• Current Mileage: ${vehicleData.currentMileage?.toLocaleString() ?? 'N/A'} km
• Last Service: ${lastServiceInfo}
• REPAIR DURING LAST SERVICE: ${repairDuringLastService}
• Assigned Workshop: ${vehicleData.location || 'Not assigned'}

PACKAGE & WARRANTY:
• Warranty: ${warrantyStatus}
• Services Completed: ${servicesCompleted} of ${vehicleData.servicePackageTotal ?? 0} total (${vehicleData.servicePackageRemaining ?? 0} remaining)

WARRANTY & CONTRACT TERMS (from Internal Remarks):
${vehicleData.internalRemarks || 'No additional warranty/term information available'}

NOTE: The Internal Remarks above contain important contract details such as:
- Contract period (e.g., "06/04/2020-05/04/2023")
- Service frequency (e.g., "12X AT EVERY INTERVAL OF 3 MONTHS")
- What's included in the package (e.g., "Service & Repair of Air-Con, Brake Overhaul")
- Package type (e.g., "CMP - AFTER MARKET PART", "PMP", "PMS")
- Special notes and limitations
Use this information to answer questions about warranty terms, what's covered, service intervals, and contract details.

REPAIR HISTORY:
• Last Repair Date: ${formatDate(vehicleData.lastRepairDate)}
• Last Repair Description: ${vehicleData.lastRepairDescription || 'No recent repairs'}
• Recent Repairs: ${vehicleData.recentRepairs || 'No repair history available'}

BATTERY STATUS:
• Battery Replaced: ${batteryStatus}

ACCIDENT WORK ORDER HISTORY (Parts Count):
${this.formatAccidentHistory(accidentWorkOrders)}
═══════════════════════════════════════
USE THIS DATA to answer questions about this vehicle. The user is asking about THIS vehicle.
IMPORTANT: If last service date is "not recorded", tell the user the date is not available in the system but mention how many services have been completed.`;
        } else {
            vehicleContext = `
═══════════════════════════════════════
NO VEHICLE SELECTED
═══════════════════════════════════════
No vehicle registration provided yet. If the user asks about their vehicle's service, mileage, warranty, etc., ask them for their vehicle registration number.`;
        }

        // Build messages with conversation history
        const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
            {
                role: 'system',
                content: SYSTEM_PROMPT + vehicleContext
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
            const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
            const isReasoningModel = model.includes('o1') || model.includes('o3');

            const completion = await openai.chat.completions.create({
                model,
                messages,
                ...(isReasoningModel
                    ? { max_completion_tokens: 500 }
                    : { max_tokens: 500, temperature: 0.7 }
                ),
            });

            const responseContent = completion.choices[0]?.message?.content ||
                "I'm sorry, I couldn't process that request. Please try again or contact our General Hotline at 6864 0698.";

            // Generate smart suggestions based on context
            const suggestions = this.generateSuggestions(userQuery, vehicleData);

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

    // Generate contextual suggestions
    static generateSuggestions(query: string, vehicleData: VehicleInfo | null): string[] {
        const lowerQuery = query.toLowerCase();
        const suggestions: string[] = [];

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