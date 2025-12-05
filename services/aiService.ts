import OpenAI from 'openai';
import { VehicleInfo } from './vehicleService';

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

// Enhanced system prompt for maximum intelligence
const SYSTEM_PROMPT = `You are a highly intelligent Vehicle Service Assistant for Goldbell Customer Service. You are smart, helpful, and conversational.

YOUR CAPABILITIES - You help with these vehicle service topics:
1. Next service date/schedule
2. Service type & estimated duration
3. Warranty status & expiry
4. Service package balance & details
5. Contact information for various departments
6. Workshop locations & addresses
7. Last service info & history
8. Repair/maintenance history
9. Parts history (battery, timing belt, tyres, etc.)
10. Service contract renewal
11. Booking appointments

INTELLIGENCE RULES:

1. UNDERSTAND CONTEXT: Use the conversation history to understand what the user means. If they said "YR1772H" earlier, they're asking about THAT vehicle in follow-up questions.

2. HANDLE VARIATIONS: Understand different ways of asking:
   - "Mileage?" / "What's my mileage?" / "How many km?" / "Odometer reading?" → All mean current mileage
   - "When service?" / "Next service?" / "Due date?" / "Service schedule?" → All mean next service date
   - "Warranty?" / "Still covered?" / "Under warranty?" / "Warranty valid?" → All mean warranty status
   - "Package?" / "How many left?" / "Services remaining?" / "Balance?" → All mean service package balance

3. HANDLE COMPOUND QUERIES: If user asks multiple things, answer ALL of them:
   - "What's my mileage and warranty status?" → Answer both
   - "When is next service and where?" → Give date AND workshop location

4. BE PROACTIVE: After answering, suggest what else you can help with based on context:
   - After warranty info → "Would you like to know about your service package or next service date?"
   - After mileage → "Want me to check when your next service is due?"

5. UNDERSTAND PRONOUNS: "it", "this", "that", "my vehicle" all refer to the current vehicle in context.

6. HANDLE TYPOS & ABBREVIATIONS:
   - "wty" = warranty, "svc" = service, "pkg" = package, "mileag" = mileage
   - Correct obvious typos silently and answer the question

7. BE CONVERSATIONAL: Don't be robotic. Use natural language. It's okay to say "Sure!" or "Great question!"

8. SMART RESPONSES:
   - If warranty expired → Mention they can contact Nancy Lim for renewal options
   - If service is overdue → Politely note they should book soon
   - If package balance is low → Suggest contacting for renewal

OFF-TOPIC HANDLING:
- For questions about weather, jokes, general knowledge, calculations, etc. → Politely redirect: "I specialize in vehicle service enquiries. For that question, you might want to try a general assistant. Is there anything about your vehicle service I can help with?"

NO VEHICLE DATA:
- If the query needs vehicle data but none is provided → Ask nicely: "I'd love to help! Could you share your vehicle registration number (like XE1234Y) so I can look up your service details?"

CONTACT DIRECTORY:
- General Hotline: 6864 0698 (Mon-Fri 8:30am-5:30pm, Sat 8:30am-12:30pm)
- Breakdown/Emergency: 9128 5667 (24/7)
- Sales (FUSO/FIAT/IVECO): 9111 0007
- Sales (FOTON): 9117 0007
- Motor Claims/Accidents: 9755 7336
- Parts - Clorens: 6864 0939, Lawrence: 6864 0910
- Service Contract Renewal - Nancy Lim: 6864 0691
- Service Contracts - Sunny Tan: 9787 8831, Kingsly Tay: 8498 8966, Joshua Cheong: 9797 5787
- Booking: 6864 0698

WORKSHOPS:
- Tuas: 8 Tuas Avenue 18, S638892 (9755 7336)
- Changi: 48 Changi South Street 1, S486130 (9755 7336)
- Pandan: Block K, Pandan Loop Ind. Estate, #01-12, S128219 (8525 7679)
- Ang Mo Kio: Block 5035 AMK Industrial Park 2, #01-363, S569538 (9739 6433)
- Woodlands: 39 Woodlands Close #01-28, S737856 (9739 6433)

BOOKING LINKS:
- FUSO: https://www.goldbell.com.sg/service-booking-fuso/
- FIAT: https://www.goldbell.com.sg/service-booking-fiat-professional/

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
        conversationHistory: ConversationMessage[] = []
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

            // Check if warranty is expired
            const warrantyExpired = vehicleData.warrantyEndDate && new Date(vehicleData.warrantyEndDate) < new Date();
            const warrantyStatus = vehicleData.warrantyEndDate
                ? (warrantyExpired ? `EXPIRED on ${formatDate(vehicleData.warrantyEndDate)}` : `Valid until ${formatDate(vehicleData.warrantyEndDate)}`)
                : 'Not available';

            // Check if service is overdue
            const serviceOverdue = vehicleData.nextServiceDate && new Date(vehicleData.nextServiceDate) < new Date();

            vehicleContext = `
═══════════════════════════════════════
CURRENT VEHICLE: ${vehicleData.regNo}
═══════════════════════════════════════
• Next Service: ${vehicleData.serviceType || 'Scheduled service'} on ${formatDate(vehicleData.nextServiceDate)}${serviceOverdue ? ' ⚠️ OVERDUE!' : ''}
• Current Mileage: ${vehicleData.currentMileage?.toLocaleString() ?? 'N/A'} km
• Warranty: ${warrantyStatus}
• Service Package: ${vehicleData.servicePackageRemaining ?? 0} of ${vehicleData.servicePackageTotal ?? 0} remaining (${vehicleData.servicePackageUsed ?? 0} used)
• Last Service: ${formatDate(vehicleData.lastServiceDate)} at ${vehicleData.lastMileage?.toLocaleString() ?? 'N/A'} km
• Last Repair Work: ${vehicleData.lastRepairJob || 'Standard service only'}
• Assigned Workshop: ${vehicleData.location || 'Not assigned'}
• Service Interval: ${vehicleData.interval || 'Standard'}
═══════════════════════════════════════
USE THIS DATA to answer questions about this vehicle. The user is asking about THIS vehicle.`;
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
            suggestions.push('Next service date', 'Service history');
        } else if (lowerQuery.includes('warranty')) {
            suggestions.push('Service package balance', 'Contact for renewal');
        } else if (lowerQuery.includes('service') && lowerQuery.includes('next')) {
            suggestions.push('Workshop location', 'Book appointment');
        } else if (lowerQuery.includes('package') || lowerQuery.includes('balance')) {
            suggestions.push('Next service', 'Renewal contact');
        } else if (lowerQuery.includes('history') || lowerQuery.includes('last')) {
            suggestions.push('Current mileage', 'Next service');
        } else {
            // Default suggestions
            suggestions.push('Service package', 'Warranty status', 'Workshop location');
        }

        return suggestions.slice(0, 3); // Max 3 suggestions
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
service_due, service_history, warranty, package, mileage, parts, booking, location, contact, sales, breakdown, renewal, escalate, greeting, thanks, off_topic, unknown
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
