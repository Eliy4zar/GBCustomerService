import type { NextApiRequest, NextApiResponse } from 'next';
import { VehicleService, AccidentWorkOrder, PartsEntitlementInfo, CustomerInfo } from '../../services/vehicleService';
import { AIService, ModeContext } from '../../services/aiService';
import { DynamicQueryService } from '../../services/dynamicQueryService';
import { CacheService } from '../../services/cacheService';
import { AgenticService } from '../../services/agenticService';
import { rateLimit } from '../../lib/rateLimit';
import { handleCors } from '../../lib/cors';

const USE_AGENTIC = process.env.USE_AGENTIC === 'true';

type ResponseData = {
    message: string;
    vehicleReg?: string;
    customerCode?: string;
    data?: any;
    aiPowered?: boolean;
    suggestions?: string[];
};

interface ConversationMessage {
    role: 'user' | 'assistant';
    content: string;
}

export default async function handler(
    req: NextApiRequest,
    res: NextApiResponse<ResponseData>
) {
    // CORS headers for Maximo widget integration
    if (handleCors(req, res)) return;

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (rateLimit(req, res)) return;

    const { query: rawQuery, regNo, customerCode: inputCustomerCode, history, attachedFile } = req.body;
    const conversationHistory: ConversationMessage[] = history || [];
    console.log('=== Chat API Request ===');
    console.log('Query:', rawQuery);
    console.log('RegNo from context:', regNo);
    console.log('CustomerCode from context:', inputCustomerCode);
    console.log('Conversation history length:', conversationHistory.length);
    if (attachedFile) console.log('Attached file:', attachedFile.filename, attachedFile.type);

    if (!rawQuery) {
        return res.status(400).json({ message: 'Query is required' });
    }

    // Augment query with file context if an attachment was included
    let query = rawQuery;
    if (attachedFile) {
        if (attachedFile.hasImage && attachedFile.extractedText) {
            query = `[User attached an image. Image analysis: ${attachedFile.extractedText}]\n\nUser message: ${rawQuery}`;
        } else if (attachedFile.extractedText) {
            query = `[User attached a ${attachedFile.type} file "${attachedFile.filename}". Extracted content:\n${attachedFile.extractedText}]\n\nUser message: ${rawQuery}`;
        }
    }

    // CACHE: Check if we have a cached response for this query
    const cachedResponse = CacheService.get(query, regNo || null);
    if (cachedResponse) {
        console.log('✓ Returning cached response');
        return res.status(200).json(cachedResponse);
    }

    // Simple intent classification
    const lowerQuery = query.toLowerCase();

    // Check if AI mode is enabled
    const useAI = AIService.isEnabled();

    // ALWAYS try to extract vehicle from query first (user might be asking about a different vehicle)
    // Only fall back to context (regNo) if no vehicle number found in query
    let vehicleReg: string | null = null;

    // Match optional prefix (e.g. 1-) followed by standard format
    // e.g. 1-YN7020B, XE1234Y, GBB8423B
    const match = query.match(/(?:[A-Z0-9]+-)?[A-Z]{1,3}\d{1,4}[A-Z]/i);
    let queryIsJustVehicleReg = false;
    if (match) {
        vehicleReg = match[0].toUpperCase();
        // Check if the query is ONLY a vehicle registration number (with optional whitespace)
        queryIsJustVehicleReg = query.trim().toUpperCase() === vehicleReg;
    } else if (regNo) {
        // Fall back to context if no vehicle in current query
        vehicleReg = regNo;
        console.log('Using regNo from context:', vehicleReg);
    }
    console.log('Final vehicleReg:', vehicleReg);

    // Contact-related keywords that don't require a vehicle registration
    const contactKeywords = [
        'contact', 'quotation', 'quote', 'sales', 'buy', 'fuso', 'fiat', 'iveco', 'foton',
        'breakdown', 'broke down', 'stuck', 'roadside', 'emergency', 'urgent', 'accident', 'claim', 'crash', 'insurance',
        'parts', 'spare', 'service contract', 'contract', 'renewal', 'renew', 'hotline', 'call',
        'book', 'booking', 'appointment', 'schedule',
        'workshop', 'location', 'address', 'where', 'tuas', 'changi', 'pandan', 'ang mo kio', 'amk', 'woodlands'
    ];

    // Escalation keywords - user wants to talk to a human
    const escalationKeywords = [
        'escalate', 'live agent', 'live chat', 'human', 'speak to someone', 'talk to someone',
        'real person', 'agent', 'operator', 'representative', 'help me', 'transfer'
    ];
    const isEscalation = escalationKeywords.some(k => lowerQuery.includes(k));

    // User doesn't have vehicle reg
    const noVehicleKeywords = [
        "don't have", "dont have", "no vehicle", "don't know", "dont know",
        "not sure", "forgot", "forgotten", "can't remember", "cant remember"
    ];
    const userDoesntHaveVehicle = noVehicleKeywords.some(k => lowerQuery.includes(k));

    // Greeting keywords
    const greetingKeywords = ['hi', 'hello', 'hey', 'good morning', 'good afternoon', 'good evening'];
    const isGreeting = greetingKeywords.some(k => lowerQuery === k || lowerQuery.startsWith(k + ' '));

    // Thank you / goodbye
    const closingKeywords = ['thank', 'thanks', 'bye', 'goodbye', 'see you', 'cheers'];
    const isClosing = closingKeywords.some(k => lowerQuery.includes(k));

    const isContactQuery = contactKeywords.some(k => lowerQuery.includes(k));

    // CSE-type query keywords (compliance, outstanding jobs, etc.)
    const cseQueryKeywords = [
        'compliance', 'overdue', 'outstanding', 'pending job', 'pending work',
        'open job', 'complaint history', 'complaints', 'taking in', 'incoming call',
        'vehicle check', 'full summary', 'complete summary', 'cse summary', 'cse'
    ];
    const isCSEQuery = cseQueryKeywords.some(k => lowerQuery.includes(k));

    // SSE-type query keywords (fleet, renewal, all vehicles, etc.)
    const sseQueryKeywords = [
        'fleet', 'all vehicles', 'customer vehicles', 'how many vehicles',
        'renewal', 'renew likelihood', 'expiring contract', 'expiring soon',
        'customer analysis', 'sse', 'contract expir', 'vehicles owned'
    ];
    const isSSEQuery = sseQueryKeywords.some(k => lowerQuery.includes(k));

    // Detect customer code from query (format: Cxxxxxxx)
    let customerCode = inputCustomerCode || null;
    const customerCodeMatch = query.match(/\b(C\d{6,10})\b/i);
    if (customerCodeMatch) {
        customerCode = customerCodeMatch[1].toUpperCase();
    }

    console.log('Is CSE Query:', isCSEQuery);
    console.log('Is SSE Query:', isSSEQuery);

    // Handle escalation first
    if (isEscalation) {
        return res.status(200).json({
            message: "I understand you'd like to speak with someone. Please contact our General Hotline at 6864 0698 during office hours (Mon-Fri 8:30am-5:30pm, Sat 8:30am-12:30pm). For urgent matters, call our Breakdown Hotline at 9128 5667."
        });
    }

    // Handle user saying they don't have vehicle reg
    if (userDoesntHaveVehicle) {
        return res.status(200).json({
            message: "No problem! I can still help you with:\n• Workshop locations and contact numbers\n• Booking a service appointment\n• Sales enquiries (FUSO/FIAT/IVECO/FOTON)\n• Breakdown assistance\n• General enquiries\n\nWhat would you like to know?"
        });
    }

    // Handle greetings
    if (isGreeting && !vehicleReg) {
        return res.status(200).json({
            message: "Hello! Welcome to Goldbell Customer Service. I can help you with:\n• Vehicle service information (provide your registration number)\n• Workshop locations\n• Booking appointments\n• Sales & parts enquiries\n\nHow can I assist you today?"
        });
    }

    // Handle thank you / goodbye
    if (isClosing) {
        return res.status(200).json({
            message: "You're welcome! If you need any further assistance, feel free to ask. Have a great day!"
        });
    }

    // ============ AGENTIC MODE ============
    // Skip agentic for narrow intents that need precise formatting
    const preciseIntentPhrases = [
        'workshop location', 'which workshop', 'where does my vehicle go', 'usually go to',
        'last service', 'last servicing', 'when was the last',
        'service interval', 'how often'
    ];
    const isSimpleIntent = preciseIntentPhrases.some(k => lowerQuery.includes(k));

    // When USE_AGENTIC is true, let the AI decide what tools to call
    if (USE_AGENTIC && useAI && !isSimpleIntent) {
        try {
            const mode = isCSEQuery ? 'cse' : isSSEQuery ? 'sse' : 'default';
            const targetVehicle = vehicleReg || regNo || undefined;
            const targetCustomer = customerCode || undefined;

            // Skip agentic for queries that don't have vehicle or customer context
            // (contact queries, greetings etc. are already handled above)
            if (targetVehicle || targetCustomer) {
                console.log(`[Agentic] mode=${mode}, vehicle=${targetVehicle}, customer=${targetCustomer}`);

                const agenticResult = await AgenticService.runAgenticLoop(
                    query,
                    mode,
                    conversationHistory,
                    targetVehicle,
                    targetCustomer
                );

                const response: ResponseData = {
                    message: agenticResult.message,
                    vehicleReg: targetVehicle || undefined,
                    customerCode: targetCustomer || undefined,
                    aiPowered: true,
                    suggestions: agenticResult.suggestions
                };

                CacheService.set(query, targetVehicle || null, response);
                return res.status(200).json(response);
            }
        } catch (agenticError) {
            console.error('Agentic mode failed, falling back to generative:', agenticError);
            // Fall through to existing generative path
        }
    }

    // ============ CSE QUERY HANDLER ============
    if (isCSEQuery && (vehicleReg || regNo)) {
        const targetVehicle = vehicleReg || regNo;
        console.log('CSE query detected for vehicle:', targetVehicle);

        try {
            // Fetch all CSE-related data
            const [vehicle, cseSummary, compliance, complaints, outstandingJobs, accidentWOs] = await Promise.all([
                VehicleService.getVehicleDetails(targetVehicle!),
                VehicleService.getCSEVehicleSummary(targetVehicle!),
                VehicleService.getServicingCompliance(targetVehicle!),
                VehicleService.getComplaintHistory(targetVehicle!),
                VehicleService.getOutstandingJobs(targetVehicle!),
                VehicleService.getAccidentWorkOrders(targetVehicle!)
            ]);

            if (!vehicle) {
                return res.status(200).json({
                    message: `I couldn't find vehicle ${targetVehicle} in our system. Please verify the registration number.`
                });
            }

            // Build mode context
            const modeContext: ModeContext = {
                cseSummary: cseSummary || undefined,
                compliance: compliance || undefined,
                complaints,
                outstandingJobs
            };

            // Use AI to generate CSE response
            if (useAI) {
                const aiResponse = await AIService.generateResponse(
                    query,
                    vehicle,
                    conversationHistory,
                    accidentWOs,
                    'cse',
                    modeContext
                );

                return res.status(200).json({
                    message: aiResponse.message,
                    vehicleReg: vehicle.regNo,
                    aiPowered: true,
                    suggestions: aiResponse.suggestions
                });
            }

            // Fallback: Generate basic CSE summary without AI
            const formatDate = (date: Date | null | undefined) => {
                if (!date) return 'N/A';
                return new Date(date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
            };

            const cseMessage = `CSE Summary for ${vehicle.regNo} (${formatDate(new Date())})

VEHICLE CHECK:
Customer: ${vehicle.customerName || 'N/A'} (${vehicle.customerCode || 'N/A'})
Current Mileage: ${vehicle.currentMileage?.toLocaleString() ?? 'N/A'} km

WARRANTY:
${cseSummary?.warrantyStatus || 'Status unavailable'}

SERVICE CONTRACT:
Package: ${vehicle.servicePackageRemaining ?? 'N/A'} of ${vehicle.servicePackageTotal ?? 'N/A'} services remaining

COMPLIANCE STATUS:
Last Service: ${formatDate(vehicle.lastServiceDate)} at ${vehicle.lastMileage?.toLocaleString() ?? 'N/A'} km
Next Due: ${formatDate(vehicle.nextServiceDate)} at ${vehicle.nextServiceMileage?.toLocaleString() ?? 'N/A'} km
Status: ${compliance?.complianceStatus || 'Unable to determine'}

OUTSTANDING JOBS: ${outstandingJobs.length > 0 ? outstandingJobs.length + ' pending' : 'None'}

How may I assist the customer today?`;

            return res.status(200).json({
                message: cseMessage,
                vehicleReg: vehicle.regNo,
                aiPowered: false,
                suggestions: ['Check complaint history', 'View outstanding jobs', 'Contact workshop']
            });

        } catch (error: any) {
            console.error('CSE Query Error:', error);
            return res.status(200).json({
                message: `Sorry, there was an error processing your request: ${error.message}. Please try again.`
            });
        }
    }

    // ============ SSE QUERY HANDLER ============
    if (isSSEQuery && (vehicleReg || regNo || customerCode)) {
        console.log('SSE query detected');

        try {
            // Get customer code from vehicle if not provided directly
            let targetCustomerCode = customerCode;
            if (!targetCustomerCode && (vehicleReg || regNo)) {
                targetCustomerCode = await VehicleService.getCustomerByVehicle(vehicleReg || regNo!);
            }

            if (!targetCustomerCode) {
                return res.status(200).json({
                    message: "I couldn't find the customer. Please provide a vehicle registration number or customer code (e.g., C00001234)."
                });
            }

            console.log('SSE Mode for customer:', targetCustomerCode);

            // Fetch all SSE-related data
            const [customerSummary, fleetVehicles] = await Promise.all([
                VehicleService.getCustomerSummary(targetCustomerCode),
                VehicleService.getCustomerVehicles(targetCustomerCode)
            ]);

            if (!customerSummary) {
                return res.status(200).json({
                    message: `I couldn't find customer ${targetCustomerCode} in our system.`
                });
            }

            // Calculate renewal likelihood
            const renewalScore = VehicleService.calculateRenewalLikelihood(fleetVehicles, customerSummary.paymentTerm);

            // Build mode context
            const modeContext: ModeContext = {
                customerSummary,
                fleetVehicles,
                renewalScore
            };

            // Use AI to generate SSE response
            if (useAI) {
                const aiResponse = await AIService.generateResponse(
                    query,
                    null, // No single vehicle in SSE mode
                    conversationHistory,
                    [],
                    'sse',
                    modeContext
                );

                return res.status(200).json({
                    message: aiResponse.message,
                    customerCode: targetCustomerCode,
                    aiPowered: true,
                    suggestions: aiResponse.suggestions
                });
            }

            // Fallback: Generate basic SSE summary without AI
            const fleetList = fleetVehicles.map((v, i) => {
                let status = v.contractStatus === 'active' ? `${v.packageRemaining}/${v.packageTotal} remaining` :
                             v.contractStatus === 'expiring' ? `${v.packageRemaining}/${v.packageTotal} (Expiring!)` :
                             'Contract expired';
                return `${i + 1}. ${v.regNo} - ${status}`;
            }).join('\n');

            const expiringList = fleetVehicles.filter(v => v.contractStatus === 'expiring')
                .map(v => `${v.regNo}: ${v.packageRemaining} services remaining`).join('\n') || 'None';

            const sseMessage = `SSE Analysis for ${customerSummary.customerName} (${customerSummary.customerCode})

CUSTOMER:
Payment Terms: ${customerSummary.paymentTerm || 'N/A'}

FLEET SUMMARY:
Total Vehicles: ${customerSummary.totalVehicles}
Total Workshop Visits: ${customerSummary.totalVisits}

VEHICLES:
${fleetList}

CONTRACTS EXPIRING SOON:
${expiringList}

RENEWAL LIKELIHOOD: ${renewalScore.score}
${renewalScore.factors.map(f => `- ${f}`).join('\n')}

Would you like details on any specific vehicle?`;

            return res.status(200).json({
                message: sseMessage,
                customerCode: targetCustomerCode,
                aiPowered: false,
                suggestions: ['View expiring contracts', 'Check renewal likelihood', 'Vehicle details']
            });

        } catch (error: any) {
            console.error('SSE Query Error:', error);
            return res.status(200).json({
                message: `Sorry, there was an error processing your request: ${error.message}. Please try again.`
            });
        }
    }

    // Handle CSE/SSE queries without vehicle/customer - ask for vehicle info
    if (isCSEQuery && !vehicleReg && !regNo) {
        return res.status(200).json({
            message: "To check compliance, outstanding jobs, or complaint history, please provide the vehicle registration number (e.g., XE1234Y).",
            suggestions: ['Enter vehicle number', 'Workshop contact']
        });
    }

    if (isSSEQuery && !vehicleReg && !regNo && !customerCode) {
        return res.status(200).json({
            message: "To view fleet analysis, all vehicles, or contract status, please provide a vehicle registration number or customer code (e.g., C00001234).",
            suggestions: ['Enter vehicle number', 'Enter customer code']
        });
    }

    // Handle when user just provides a vehicle registration number - show vehicle summary
    if (queryIsJustVehicleReg && vehicleReg) {
        try {
            const vehicle = await VehicleService.getVehicleDetails(vehicleReg);
            if (vehicle) {
                const formatDate = (date: Date | null | undefined) => {
                    if (!date) return 'N/A';
                    return new Date(date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
                };
                const batteryStatus = vehicle.batteryReplaced === 'Yes'
                    ? `Yes (${formatDate(vehicle.batteryReplacementDate)})`
                    : 'No';
                const summary = `I found vehicle ${vehicle.regNo}. Here's a quick summary:

• Next Service Date: ${formatDate(vehicle.nextServiceDate)}
• Next Service Due At: ${vehicle.nextServiceMileage?.toLocaleString() ?? 'N/A'} km
• Current Mileage: ${vehicle.currentMileage?.toLocaleString() ?? 'N/A'} km
• Service Package: ${vehicle.servicePackageRemaining ?? 'N/A'} of ${vehicle.servicePackageTotal ?? 'N/A'} remaining
• Last Service: ${formatDate(vehicle.lastServiceDate)}
• Last Repair: ${vehicle.lastRepairDate ? formatDate(vehicle.lastRepairDate) : 'None recorded'}
• Battery Replaced: ${batteryStatus}
• Workshop: ${vehicle.location || 'Not assigned'}

What would you like to know? You can ask about warranty, mileage, repairs, battery, or contacts.`;
                return res.status(200).json({
                    message: summary,
                    vehicleReg: vehicle.regNo,
                    aiPowered: false
                });
            } else {
                return res.status(200).json({
                    message: `I couldn't find vehicle ${vehicleReg} in our system. Please verify the registration number.`
                });
            }
        } catch (error) {
            console.error('Error looking up vehicle:', error);
        }
    }

    // If AI is enabled and no vehicle reg, let AI handle the query
    // AI will either ask for vehicle reg (for valid queries) or reject off-topic queries
    if (!vehicleReg && !isContactQuery) {
        if (useAI) {
            try {
                console.log('Using AI mode for query without vehicle reg');
                const aiResponse = await AIService.generateResponse(query, null, conversationHistory);
                return res.status(200).json({
                    message: aiResponse.message,
                    aiPowered: true,
                    suggestions: aiResponse.suggestions
                });
            } catch (aiError: any) {
                console.error('AI service failed:', aiError.message);
                // Fall through to default message
            }
        }
        return res.status(200).json({ message: "Please provide your vehicle registration number (e.g., XE1234Y), or I can help you with workshop locations, booking appointments, or general enquiries." });
    }

    // Intent Keywords Mapping
    const intents = {
        summary: ['info', 'summary', 'detail', 'everything', 'all', 'full', 'tell me', 'show me', 'what do you have', 'what do you know'],
        serviceDue: ['due', 'when is', 'next service', 'upcoming', 'schedule', 'calendar'],
        serviceType: ['kind', 'type', 'duration', 'long', 'length', 'how long', 'what service'],
        warranty: ['warranty', 'wty', 'guarantee', 'coverage', 'expire', 'validity'],
        package: ['package', 'pkg', 'balance', 'remaining', 'count', 'left', 'how many'],
        // Contact-related intents (more specific)
        booking: ['book', 'booking', 'appointment', 'schedule service', 'make appointment'],
        sales: ['sales', 'buy', 'purchase', 'fuso', 'fiat', 'iveco', 'foton'],
        breakdown: ['breakdown', 'broke down', 'stuck', 'emergency', 'urgent', 'roadside'],
        accident: ['accident', 'claim', 'crash', 'collision', 'damage', 'insurance', 'motor claim'],
        partsEnquiry: ['part', 'parts', 'spare', 'component'],
        renewal: ['renewal', 'renew'],  // Must be before serviceContract!
        serviceContract: ['service contract', 'contract enquiry', 'contract quotation', 'maintenance contract', 'contract pricing', 'contract price'],
        quotation: ['quotation', 'quote', 'pricing'],
        contact: ['contact', 'phone', 'number', 'call', 'hotline', 'help', 'support'],
        location: ['location', 'loc', 'where', 'workshop', 'place', 'address', 'site'],
        lastService: ['last service', 'last time', 'previous', 'history', 'past service', 'had last', 'did last', 'done last', 'recent service', 'serviced'],
        mileage: ['mileage', 'odo', 'odometer', 'reading', 'km', 'distance'],
        battery: ['battery', 'batt', 'accumulator'],
        timingBelt: ['timing belt', 'cam belt'],
        tyre: ['tyre', 'tire', 'tyres', 'tires', 'wheel'],
        interval: ['interval', 'freq', 'frequency', 'how often'],
        // New repair-related intents
        repairs: ['repair', 'repairs', 'repair history', 'recent repairs', 'what repairs', 'any repairs'],
        nextMileage: ['next mileage', 'service mileage', 'what mileage', 'km for service']
    };

    // Smart intent checker - longer phrases get priority
    const checkIntent = (query: string, keywords: string[]) => {
        return keywords.some(k => query.includes(k));
    };

    // Check if query is about past/history (to override future service queries)
    const isAskingAboutPast = (query: string) => {
        const pastIndicators = ['last', 'previous', 'past', 'history', 'had', 'did', 'was', 'changed', 'replaced', 'done'];
        return pastIndicators.some(p => query.includes(p));
    };

    try {
        let vehicle = null;
        let accidentWorkOrders: AccidentWorkOrder[] = [];
        let partsEntitlement: PartsEntitlementInfo | null = null;
        let customerInfo: CustomerInfo | null = null;
        let salesman: string | null = null;
        if (vehicleReg) {
            console.log(`Searching for vehicle: ${vehicleReg} `);
            vehicle = await VehicleService.getVehicleDetails(vehicleReg);
            if (!vehicle) {
                return res.status(200).json({ message: `I couldn't find vehicle ${vehicleReg} in our system. Please verify the registration number.` });
            }
            // Fetch accident work orders for this vehicle
            accidentWorkOrders = await VehicleService.getAccidentWorkOrders(vehicleReg);
            console.log(`Found ${accidentWorkOrders.length} accident work orders for ${vehicleReg}`);

            // Fetch parts entitlement and consumption data if query is about parts
            const partsKeywords = ['parts consumption', 'parts entitlement', 'parts used', 'parts balance', 'how many parts', 'parts count'];
            if (partsKeywords.some(k => lowerQuery.includes(k))) {
                partsEntitlement = await VehicleService.getPartsEntitlementAndConsumption(vehicleReg);
                console.log(`Fetched parts entitlement for ${vehicleReg}:`, partsEntitlement ? 'found' : 'not found');
            }

            // Fetch customer/company info if query is about company, customer, or owner
            const customerKeywords = ['company', 'customer', 'owner', 'who owns', 'belong to', 'registered to', 'pluspcustomer'];
            if (customerKeywords.some(k => lowerQuery.includes(k))) {
                customerInfo = await VehicleService.getCustomerInfo(vehicleReg);
                console.log(`Fetched customer info for ${vehicleReg}:`, customerInfo ? 'found' : 'not found');
            }

            // Fetch salesman if query is about salesman/sales person
            const salesmanKeywords = ['salesman', 'sales man', 'sales person', 'salesperson', 'sales rep', 'who sold', 'sales consultant'];
            if (salesmanKeywords.some(k => lowerQuery.includes(k))) {
                salesman = await VehicleService.getSalesman(vehicleReg);
                console.log(`Fetched salesman for ${vehicleReg}:`, salesman || 'not found');
            }

            // ============ WARRANTY QUERY HANDLER ============
            const warrantyKeywords = ['warranty', 'wty', 'guarantee', 'coverage', 'under warranty'];
            if (warrantyKeywords.some(k => lowerQuery.includes(k))) {
                const now = new Date();
                const originalDate = vehicle.warrantyEndDate ? new Date(vehicle.warrantyEndDate) : null;
                const extendedDate = vehicle.warrantyExtendDate ? new Date(vehicle.warrantyExtendDate) : null;
                const formatWarrantyDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

                // Check if user is asking for warranty details (type, mileage, terms, etc.)
                const detailKeywords = ['detail', 'type', 'mileage', 'km', 'term', 'condition', 'what is covered', 'what\'s covered', 'include', 'list'];
                const wantsDetails = detailKeywords.some(k => lowerQuery.includes(k));

                let responseMessage = '';

                // Always show warranty dates
                if (originalDate) {
                    const isExpired = originalDate < now;
                    const status = isExpired ? '(Expired)' : '(Active)';
                    responseMessage = `**Warranty End Date:** ${formatWarrantyDate(originalDate)} ${status}`;

                    if (extendedDate) {
                        const extIsExpired = extendedDate < now;
                        const extStatus = extIsExpired ? '(Expired)' : '(Active)';
                        responseMessage += `\n**Extended Warranty End Date:** ${formatWarrantyDate(extendedDate)} ${extStatus}`;
                    }
                } else if (extendedDate) {
                    const extIsExpired = extendedDate < now;
                    const extStatus = extIsExpired ? '(Expired)' : '(Active)';
                    responseMessage = `**Extended Warranty End Date:** ${formatWarrantyDate(extendedDate)} ${extStatus}`;
                } else {
                    responseMessage = `Your vehicle ${vehicle.regNo} does not have a warranty on record. Please contact the General Hotline at 6864 0698 for more information.`;
                }

                // Only show full warranty remarks when user asks for details
                if (wantsDetails && vehicle.internalRemarks) {
                    responseMessage += `\n\n**Warranty Details (Internal Remarks):**\n${vehicle.internalRemarks}`;
                }

                return res.status(200).json({
                    message: responseMessage,
                    vehicleReg: vehicle.regNo,
                    aiPowered: false,
                    suggestions: wantsDetails
                        ? ['Warranty status', 'Service package balance', 'Contact support']
                        : ['Warranty details', 'Service package balance', 'Next service date']
                });
            }
            // ============ END WARRANTY QUERY HANDLER ============

            // ============ SERVICE CONTRACT QUERY HANDLER ============
            const serviceContractKeywords = ['service contract', 'under contract', 'any contract', 'has contract', 'maintenance contract', 'service agreement'];
            if (serviceContractKeywords.some(k => lowerQuery.includes(k))) {
                console.log('Handling service contract query');

                const contractEndDate = vehicle.contractEndDate ? new Date(vehicle.contractEndDate) : null;
                const now = new Date();
                let responseMessage = '';

                const hasServicePackage = vehicle.servicePackageTotal > 0;

                // Extract package type from serviceType (e.g., "MCP SVC - 3 MTH / 30,000KM" → "MCP")
                const packageTypeMatch = vehicle.serviceType?.match(/^(PMP|PMS|CMP|MCP|ECVPMP|ECVPMS|ECVCMP|ECVMCP)/i);
                const packageType = packageTypeMatch ? packageTypeMatch[1].toUpperCase() : null;
                const packageTypeLabels: Record<string, string> = {
                    'PMP': 'Preventive Maintenance Package',
                    'PMS': 'Preventive Maintenance Service',
                    'CMP': 'Comprehensive Maintenance Package',
                    'MCP': 'Maintenance & Component Package',
                    'ECVPMP': 'Preventive Maintenance Package',
                    'ECVPMS': 'Preventive Maintenance Service',
                    'ECVCMP': 'Comprehensive Maintenance Package',
                    'ECVMCP': 'Maintenance & Component Package',
                };

                // Extract contract info from internalRemarks
                const remarks = vehicle.internalRemarks || '';
                // Extract factory warranty (e.g., "FACTORY WARRANTY- 5 Years Or 500,000km")
                const factoryWarrantyMatch = remarks.match(/FACTORY WARRANTY[- ]*(\d+\s*Years?\s*(?:Or|or)\s*[\d,]+\s*km)/i);
                const factoryWarranty = factoryWarrantyMatch ? factoryWarrantyMatch[1] : null;
                // Extract contract period from remarks (e.g., "COMMENCE FROM 01/11/2021 TO 31/10/2028" or "06/04/2020-05/04/2023")
                const commenceMatch = remarks.match(/COMMENCE\s+FROM\s+(\d{2}\/\d{2}\/\d{4})\s*TO\s*(\d{2}\/\d{2}\/\d{4})/i);
                const dashDateMatch = !commenceMatch ? remarks.match(/(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})/) : null;
                const contractPeriod = commenceMatch ? `${commenceMatch[1]} to ${commenceMatch[2]}` : dashDateMatch ? `${dashDateMatch[1]} to ${dashDateMatch[2]}` : null;

                if (contractEndDate && hasServicePackage) {
                    const isExpired = contractEndDate < now;
                    const formattedEndDate = contractEndDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

                    if (isExpired) {
                        responseMessage = `Your vehicle ${vehicle.regNo} had a service contract that expired on ${formattedEndDate}.`;
                    } else {
                        responseMessage = `Yes, your vehicle ${vehicle.regNo} is under a service contract until ${formattedEndDate}.`;
                    }

                } else if (hasServicePackage) {
                    responseMessage = `Your vehicle ${vehicle.regNo} has a service package.`;

                } else if (contractEndDate) {
                    const isExpired = contractEndDate < now;
                    const formattedEndDate = contractEndDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                    responseMessage = isExpired
                        ? `Your vehicle ${vehicle.regNo} had a contract that expired on ${formattedEndDate}.`
                        : `Your vehicle ${vehicle.regNo} has a contract until ${formattedEndDate}.`;

                } else {
                    responseMessage = `No service contract information found for vehicle ${vehicle.regNo}. Please contact the General Hotline at 6864 0698 for more details.`;
                }

                // Add package type
                if (packageType) {
                    const label = packageTypeLabels[packageType] || packageType;
                    responseMessage += `\n\nPackage Type: ${packageType} (${label})`;
                }

                // Add contract period from remarks
                if (contractPeriod) {
                    responseMessage += `\n\nContract Period: ${contractPeriod}`;
                }

                // Add factory warranty
                if (factoryWarranty) {
                    responseMessage += `\n\nFactory Warranty: ${factoryWarranty}`;
                }

                // Add service interval
                if (vehicle.interval) {
                    responseMessage += `\n\nService Frequency: ${vehicle.servicePackageTotal} services at every interval of ${vehicle.interval}`;
                }

                // Add service package details
                if (hasServicePackage) {
                    responseMessage += `\n\nServices Used: ${vehicle.servicePackageUsed} of ${vehicle.servicePackageTotal} (${vehicle.servicePackageRemaining} remaining)`;
                }

                // Add parts entitlement
                if (vehicle.partsEntitlement != null && vehicle.partsEntitlement > 0) {
                    responseMessage += `\n\nParts Entitlement: ${vehicle.partsConsumed?.toFixed(0) ?? 0} of ${vehicle.partsEntitlement.toFixed(0)} consumed`;
                }

                return res.status(200).json({
                    message: responseMessage,
                    vehicleReg: vehicle.regNo,
                    aiPowered: false,
                    suggestions: ['Warranty status', 'Service history', 'Contact support']
                });
            }
            // ============ END SERVICE CONTRACT QUERY HANDLER ============
        }

        // ============ BOOKING (handle before AI to ensure both links always appear) ============
        if (checkIntent(lowerQuery, intents.booking)) {
            return res.status(200).json({
                message: "To book a service appointment:\n\nBooking Hotline: 6864 0698\n\nOnline Booking:\n\nFUSO: https://www.goldbell.com.sg/service-booking-fuso/\n\nFIAT: https://www.goldbell.com.sg/service-booking-fiat-professional/",
                vehicleReg: vehicle?.regNo,
                suggestions: ['Service package', 'Warranty status', 'Workshop locations']
            });
        }

        // ============ PRE-AI INTENT OVERRIDES ============
        // Handle intents that require specific formatting (vehicle reg, hotline, etc.)
        // before the AI block, which may generate responses without these details.
        const preAiWorkshopNames = ['tuas', 'changi', 'pandan', 'ang mo kio', 'amk', 'woodlands'];
        const earlyMentionsWorkshop = preAiWorkshopNames.some(w => lowerQuery.includes(w));
        const fmtDate = (date: Date | null | undefined) => date ? new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : 'N/A';
        const earlyRespond = (msg: string) => res.status(200).json({ message: msg, vehicleReg: vehicle?.regNo, customerCode: vehicle?.customerCode ?? undefined });

        if (vehicle) {
            // Workshop location
            if (checkIntent(lowerQuery, intents.location) || earlyMentionsWorkshop) {
                const workshops: Record<string, string> = {
                    'tuas': 'Tuas: 8 Tuas Avenue 18, S638892 (Tel: 9755 7336)',
                    'changi': 'Changi: 48 Changi South Street 1, S486130 (Tel: 9755 7336)',
                    'pandan': 'Pandan: Block K, Pandan Loop Ind. Estate, #01-12, S128219 (Tel: 8525 7679)',
                    'ang mo kio': 'Ang Mo Kio: Block 5035 Ang Mo Kio Industrial Park 2, #01-363, S569538 (Tel: 9739 6433)',
                    'amk': 'Ang Mo Kio: Block 5035 Ang Mo Kio Industrial Park 2, #01-363, S569538 (Tel: 9739 6433)',
                    'woodlands': 'Woodlands: 39 Woodlands Close #01-28 Mega @ Woodlands, S737856 (Tel: 9739 6433)'
                };
                for (const [key, address] of Object.entries(workshops)) {
                    if (lowerQuery.includes(key)) {
                        return earlyRespond(`${address}\n\nBooking Hotline: 6864 0698`);
                    }
                }
                if (vehicle.location) {
                    const loc = vehicle.location.toLowerCase();
                    const address = workshops[loc] || `${vehicle.location} workshop`;
                    return earlyRespond(`Your vehicle ${vehicle.regNo} usually goes to our ${address}.\n\nBooking Hotline: 6864 0698`);
                }
            }

            // Last service
            if (checkIntent(lowerQuery, intents.lastService)) {
                if (!vehicle.lastServiceDate) {
                    return earlyRespond(`No service history found for your vehicle ${vehicle.regNo}.`);
                }
                return earlyRespond(`Your vehicle ${vehicle.regNo} was last serviced on ${fmtDate(vehicle.lastServiceDate)} at ${vehicle.lastMileage?.toLocaleString() ?? 'N/A'} km. Repair work: ${vehicle.lastRepairJob || 'No additional repairs'}.`);
            }

            // Service interval
            if (checkIntent(lowerQuery, intents.interval)) {
                const intervalInfo = vehicle.interval || vehicle.serviceInterval;
                if (intervalInfo) {
                    return earlyRespond(`The service interval for your vehicle ${vehicle.regNo} is ${intervalInfo}.`);
                }
            }
        }

        // ============ AI MODE ============
        // If AI is enabled, use intelligent query handling
        if (useAI) {
            try {
                console.log('Using AI mode for response generation');

                // OPTIMIZATION: For simple vehicle queries with vehicle context, skip classification
                // and go straight to AI response to avoid extra API calls
                const simpleVehicleKeywords = ['service', 'warranty', 'mileage', 'package', 'last service', 'location', 'contact', 'booking'];
                const isSimpleQuery = simpleVehicleKeywords.some(kw => lowerQuery.includes(kw)) && vehicle;

                // Only classify complex queries that might need database lookups
                const complexIndicators = ['cost', 'price', 'amount', 'spent', 'paid', 'total', 'all services', 'list all', 'show all', 'compare', 'how much', 'work order', 'wo#'];
                const needsClassification = complexIndicators.some(ind => lowerQuery.includes(ind));

                let classification = { type: 'standard', confidence: 0.9 };

                if (needsClassification && !isSimpleQuery) {
                    // Step 1: Classify the query type (only for complex queries)
                    classification = await DynamicQueryService.classifyQuery(query, !!vehicle);
                    console.log('Query classification:', classification);

                    // Step 2: Handle based on classification
                    // Dynamic queries enabled - using only GBVehicleNextService (fast table)
                    const ENABLE_DYNAMIC_QUERIES = true;

                    if (ENABLE_DYNAMIC_QUERIES && classification.type === 'dynamic_db' && classification.confidence > 0.7) {
                        // Try dynamic database querying, but fall back to standard AI if it fails
                        console.log('Attempting dynamic DB query mode');
                        try {
                            const dynamicResponse = await DynamicQueryService.processDynamicQuery(query, vehicleReg);
                            // If dynamic query returned an error message, fall back to standard AI
                            if (!dynamicResponse.includes('encountered an issue') && !dynamicResponse.includes("couldn't")) {
                                return res.status(200).json({
                                    message: dynamicResponse,
                                    vehicleReg: vehicle?.regNo,
                                    aiPowered: true,
                                    suggestions: ['Service history', 'More details', 'Contact support']
                                });
                            }
                            console.log('Dynamic query returned error, falling back to standard AI');
                        } catch (dynError) {
                            console.log('Dynamic query failed, falling back to standard AI:', dynError);
                        }
                    }

                    // Handle off-topic queries
                    if (classification.type === 'off_topic' && classification.confidence > 0.8) {
                        // Politely redirect off-topic queries
                        console.log('Off-topic query detected');
                        return res.status(200).json({
                            message: "I specialize in vehicle service enquiries. For that question, you might want to try a general assistant. Is there anything about your vehicle service I can help with?",
                            vehicleReg: vehicle?.regNo,
                            aiPowered: true,
                            suggestions: ['Check my vehicle', 'Workshop locations', 'Contact numbers']
                        });
                    }
                }

                // Standard/dynamic query - use AI response with vehicle data
                const modeContext: ModeContext = {};
                if (partsEntitlement) modeContext.partsEntitlement = partsEntitlement;
                if (customerInfo) modeContext.customerInfo = customerInfo;
                if (salesman) modeContext.salesman = salesman;
                const aiResponse = await AIService.generateResponse(query, vehicle, conversationHistory, accidentWorkOrders, 'default', modeContext);
                const responseData = {
                    message: aiResponse.message,
                    vehicleReg: vehicle?.regNo,
                    aiPowered: true,
                    suggestions: aiResponse.suggestions
                };
                // Cache the AI response
                CacheService.set(query, vehicleReg, responseData, CacheService.getTTLForQuery(query));
                return res.status(200).json(responseData);
            } catch (aiError: any) {
                console.error('AI service failed, falling back to keyword matching:', aiError.message);
                // Fall through to keyword-based matching
            }
        }
        // ============ END AI MODE ============

        // Helper to return response with vehicleReg for context
        const respond = (msg: string) => {
            const response = { message: msg, vehicleReg: vehicle ? vehicle.regNo : undefined };
            // Cache the response before returning
            CacheService.set(query, vehicleReg, response, CacheService.getTTLForQuery(query));
            return res.status(200).json(response);
        };

        // Helper to format date safely
        const formatDate = (date: Date | null | undefined) => date ? new Date(date).toLocaleDateString() : 'N/A';

        // Check if query mentions a workshop location (to avoid false positive on "info on tuas")
        const workshopNames = ['tuas', 'changi', 'pandan', 'ang mo kio', 'amk', 'woodlands'];
        const mentionsWorkshop = workshopNames.some(w => lowerQuery.includes(w));

        // Helper to get warranty dates (original + extended separately)
        const getWarrantyDates = (vehicle: any) => {
            const originalWarranty = vehicle.warrantyEndDate ? new Date(vehicle.warrantyEndDate) : null;
            const extendedWarranty = vehicle.warrantyExtendDate ? new Date(vehicle.warrantyExtendDate) : null;
            return { originalWarranty, extendedWarranty };
        };

        // 0. Full Summary / More Info (skip if asking about workshop)
        if (checkIntent(lowerQuery, intents.summary) && !mentionsWorkshop) {
            if (!vehicle) return respond("Please provide vehicle reg.");

            const warranty = getWarrantyDates(vehicle);
            const now = new Date();
            let warrantyStatus = 'N/A';
            if (warranty.originalWarranty) {
                const isExpired = warranty.originalWarranty < now;
                warrantyStatus = `${formatDate(warranty.originalWarranty)} ${isExpired ? '(Expired)' : '(Active)'}`;
                if (warranty.extendedWarranty) {
                    const extExpired = warranty.extendedWarranty < now;
                    warrantyStatus += `\n• Extended Warranty: ${formatDate(warranty.extendedWarranty)} ${extExpired ? '(Expired)' : '(Active)'}`;
                }
            } else if (warranty.extendedWarranty) {
                const extExpired = warranty.extendedWarranty < now;
                warrantyStatus = `Extended: ${formatDate(warranty.extendedWarranty)} ${extExpired ? '(Expired)' : '(Active)'}`;
            }
            const batteryStatus = vehicle.batteryReplaced === 'Yes'
                ? `Yes (${formatDate(vehicle.batteryReplacementDate)})`
                : 'No';

            const summary = `Here's what I know about vehicle ${vehicle.regNo}:

SERVICE INFO:
• Next Service: ${vehicle.serviceType || 'N/A'} on ${formatDate(vehicle.nextServiceDate)}
• Next Service Mileage: ${vehicle.nextServiceMileage?.toLocaleString() ?? 'N/A'} km
• Current Mileage: ${vehicle.currentMileage?.toLocaleString() ?? 'N/A'} km
• Service Interval: ${vehicle.serviceInterval || vehicle.interval || 'Standard'}
• Workshop: ${vehicle.location || 'Not assigned'}

PACKAGE & WARRANTY:
• Warranty: ${warrantyStatus}
• Service Package: ${vehicle.servicePackageRemaining ?? 'N/A'} of ${vehicle.servicePackageTotal ?? 'N/A'} remaining

REPAIR HISTORY:
• Last Service: ${formatDate(vehicle.lastServiceDate)} at ${vehicle.lastMileage?.toLocaleString() ?? 'N/A'} km
• Last Repair: ${vehicle.lastRepairDate ? formatDate(vehicle.lastRepairDate) + ' - ' + (vehicle.lastRepairDescription?.substring(0, 50) || 'N/A') : 'None recorded'}
• Battery Replaced: ${batteryStatus}

Need more details? Ask about warranty, repairs, battery, or contact info.`;

            return respond(summary);
        }

        // 1. Service Due
        if (checkIntent(lowerQuery, intents.serviceDue)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            return respond(`Your vehicle ${vehicle.regNo} is due for ${vehicle.serviceType || 'service'} on ${vehicle.nextServiceDate ? new Date(vehicle.nextServiceDate).toLocaleDateString() : 'N/A'}.`);
        }

        // 2. Service Type/Duration (skip if asking about past)
        if (checkIntent(lowerQuery, intents.serviceType) && !isAskingAboutPast(lowerQuery)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            return respond(`The next service is ${vehicle.serviceType}. It typically takes about 4-6 hours.`);
        }

        // 2b. EARLY CHECK for specific parts (tyre, battery, belt) - check BEFORE generic past service
        const specificParts = ['tyre', 'tire', 'battery', 'belt', 'oil', 'brake', 'filter'];
        const asksAboutSpecificPart = specificParts.some(p => lowerQuery.includes(p));

        if (isAskingAboutPast(lowerQuery) && asksAboutSpecificPart) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            // Determine which part they're asking about
            let partName = 'Part';
            if (lowerQuery.includes('tyre') || lowerQuery.includes('tire')) partName = 'Tyre';
            else if (lowerQuery.includes('battery')) partName = 'Battery';
            else if (lowerQuery.includes('belt')) partName = 'Timing Belt';
            else if (lowerQuery.includes('oil')) partName = 'Oil';
            else if (lowerQuery.includes('brake')) partName = 'Brake';
            else if (lowerQuery.includes('filter')) partName = 'Filter';

            const history = await VehicleService.getPartHistory(vehicle.regNo, partName);
            return respond(history || `No history found for '${partName}' replacement for vehicle ${vehicle.regNo}. For parts enquiries, contact Parts Department: Clorens 6864 0939 or Lawrence 6864 0910.`);
        }

        // 2c. EARLY CHECK - If asking about past service/what was done/changed (generic)
        if (isAskingAboutPast(lowerQuery) && (lowerQuery.includes('service') || lowerQuery.includes('servic'))) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            if (!vehicle.lastServiceDate) {
                return respond(`No service history found for your vehicle ${vehicle.regNo}.`);
            }
            return respond(`Your vehicle ${vehicle.regNo} was last serviced on ${formatDate(vehicle.lastServiceDate)} at ${vehicle.lastMileage?.toLocaleString() ?? 'N/A'} km. Repair work: ${vehicle.lastRepairJob || 'No additional repairs'}.`);
        }

        // 3 & 4. Warranty
        if (checkIntent(lowerQuery, intents.warranty)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            const warranty = getWarrantyDates(vehicle);
            if (!warranty.originalWarranty && !warranty.extendedWarranty) {
                return respond(`Warranty information is not available for your vehicle ${vehicle.regNo}. Please contact the General Hotline at 6864 0698.`);
            }
            const now = new Date();
            let warrantyResponse = '';

            if (warranty.originalWarranty) {
                const isExpired = warranty.originalWarranty < now;
                const status = isExpired ? '(Expired)' : '(Active)';
                warrantyResponse = `**Warranty End Date:** ${formatDate(warranty.originalWarranty)} ${status}`;
            }
            if (warranty.extendedWarranty) {
                const extExpired = warranty.extendedWarranty < now;
                const extStatus = extExpired ? '(Expired)' : '(Active)';
                warrantyResponse += `${warrantyResponse ? '\n' : ''}**Extended Warranty End Date:** ${formatDate(warranty.extendedWarranty)} ${extStatus}`;
            }

            if (vehicle.vehSpecAndComm) {
                warrantyResponse += `\n\nWarranty Details:\n${vehicle.vehSpecAndComm}`;
            }

            return respond(warrantyResponse);
        }

        // 5 & 7. Service Package
        if (checkIntent(lowerQuery, intents.package)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            return respond(`Your service package includes ${vehicle.servicePackageTotal} services. You have completed ${vehicle.servicePackageUsed} services and have ${vehicle.servicePackageRemaining} services remaining.`);
        }

        // Booking / Appointment
        if (checkIntent(lowerQuery, intents.booking)) {
            return respond("To book a service appointment:\n• Booking Hotline: 6864 0698\n\nOnline Booking:\n• FUSO: https://www.goldbell.com.sg/service-booking-fuso/\n• FIAT: https://www.goldbell.com.sg/service-booking-fiat-professional/");
        }

        // Sales Enquiries (but not "salesman" or "salesperson" queries - those go to AI)
        const isSalesmanQuery = /salesm|sales\s*(person|rep|consultant)/i.test(lowerQuery);
        if (checkIntent(lowerQuery, intents.sales) && !isSalesmanQuery) {
            if (lowerQuery.includes('foton')) {
                return respond("For FOTON Sales enquiries, please call 9117 0007.");
            }
            return respond("For FUSO/FIAT/IVECO Sales enquiries, please call 9111 0007.\nFor FOTON Sales, please call 9117 0007.");
        }

        // Breakdown Assistance
        if (checkIntent(lowerQuery, intents.breakdown)) {
            return respond("For urgent breakdown assistance, please call 9128 5667. This line is for priority assistance.");
        }

        // Accident / Motor Claims
        if (checkIntent(lowerQuery, intents.accident)) {
            return respond("For motor claims and accident repairs, please call 9755 7336.");
        }

        // Parts Department
        if (checkIntent(lowerQuery, intents.partsEnquiry)) {
            return respond("Parts Department:\n• Clorens: 6864 0939\n• Lawrence: 6864 0910");
        }

        // Service Contract Renewal (MUST be before serviceContract!)
        if (checkIntent(lowerQuery, intents.renewal)) {
            return respond("For service contract renewal, please contact Nancy Lim (SSE) at 6864 0691.");
        }

        // Service Contract (enquiry, quotation, maintenance, pricing)
        if (checkIntent(lowerQuery, intents.serviceContract)) {
            return respond("For service contract enquiries, quotations, or pricing:\n• Sunny Tan: 9787 8831\n• Kingsly Tay: 8498 8966\n• Joshua Cheong: 9797 5787");
        }

        // Service Package Quotation - with location-specific contacts
        if (checkIntent(lowerQuery, intents.quotation)) {
            return respond(`To get a service package quotation, you can contact:

• General Hotline: 6864 0698 (Call Centre)

Location-Specific Contacts:
• Tuas Branch: Kristy - 6864 0686
• Changi Branch: Justin Yin Seng Wen - 6592 8870`);
        }

        // General Contact
        if (checkIntent(lowerQuery, intents.contact)) {
            return respond("General Hotline: 6864 0698\n\nFor specific enquiries:\n• Breakdown: 9128 5667\n• Sales: 9111 0007\n• Motor Claims: 9755 7336\n• Parts: 6864 0939");
        }

        // 8. Location / Workshop - check both intent keywords AND direct workshop name mentions
        if (checkIntent(lowerQuery, intents.location) || mentionsWorkshop) {
            // Workshop addresses
            const workshops: Record<string, string> = {
                'tuas': 'Tuas: 8 Tuas Avenue 18, S638892 (Tel: 9755 7336)',
                'changi': 'Changi: 48 Changi South Street 1, S486130 (Tel: 9755 7336)',
                'pandan': 'Pandan: Block K, Pandan Loop Ind. Estate, #01-12, S128219 (Tel: 8525 7679)',
                'ang mo kio': 'Ang Mo Kio: Block 5035 Ang Mo Kio Industrial Park 2, #01-363, S569538 (Tel: 9739 6433)',
                'amk': 'Ang Mo Kio: Block 5035 Ang Mo Kio Industrial Park 2, #01-363, S569538 (Tel: 9739 6433)',
                'woodlands': 'Woodlands: 39 Woodlands Close #01-28 Mega @ Woodlands, S737856 (Tel: 9739 6433)'
            };

            // Check if asking about specific workshop
            for (const [key, address] of Object.entries(workshops)) {
                if (lowerQuery.includes(key)) {
                    return respond(address);
                }
            }

            // If vehicle context exists, show their assigned workshop
            if (vehicle && vehicle.location) {
                const loc = vehicle.location.toLowerCase();
                const address = workshops[loc] || `${vehicle.location} workshop`;
                return respond(`Your vehicle ${vehicle.regNo} usually goes to our ${address}.\n\nBooking Hotline: 6864 0698`);
            }

            // Show all workshops
            return respond("Our Workshop Locations:\n• Tuas: 8 Tuas Avenue 18, S638892 (Tel: 9755 7336)\n• Changi: 48 Changi South Street 1, S486130 (Tel: 9755 7336)\n• Pandan: Block K, Pandan Loop Ind. Estate, #01-12, S128219 (Tel: 8525 7679)\n• Ang Mo Kio: Block 5035 AMK Industrial Park 2, #01-363, S569538 (Tel: 9739 6433)\n• Woodlands: 39 Woodlands Close #01-28, S737856 (Tel: 9739 6433)");
        }

        // 9 & 10. Last Service
        if (checkIntent(lowerQuery, intents.lastService)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            if (!vehicle.lastServiceDate) {
                return respond(`No service history found for your vehicle ${vehicle.regNo}.`);
            }
            return respond(`Your vehicle ${vehicle.regNo} was last serviced on ${formatDate(vehicle.lastServiceDate)} at ${vehicle.lastMileage?.toLocaleString() ?? 'N/A'} km. Repair work: ${vehicle.lastRepairJob || 'No additional repairs'}.`);
        }

        // New Intent: Current Mileage
        if (checkIntent(lowerQuery, intents.mileage)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            return respond(vehicle.currentMileage != null
                ? `The current mileage for your vehicle ${vehicle.regNo} is ${vehicle.currentMileage} km.`
                : `Mileage information is not available for your vehicle ${vehicle.regNo}.`);
        }

        // 11. Battery
        if (checkIntent(lowerQuery, intents.battery)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            const history = await VehicleService.getPartHistory(vehicle.regNo, 'Battery');
            return respond(history || `No history found for 'Battery' replacement for vehicle ${vehicle.regNo}.`);
        }

        // 12. Timing Belt
        if (checkIntent(lowerQuery, intents.timingBelt)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            const history = await VehicleService.getPartHistory(vehicle.regNo, 'Timing Belt');
            return respond(history || `No history found for 'Timing Belt' replacement for vehicle ${vehicle.regNo}.`);
        }

        // 13. Tyre / Tire
        if (checkIntent(lowerQuery, intents.tyre)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            const history = await VehicleService.getPartHistory(vehicle.regNo, 'Tyre');
            return respond(history || `No history found for 'Tyre' replacement for vehicle ${vehicle.regNo}. For tyre enquiries, contact Parts Department: Clorens 6864 0939 or Lawrence 6864 0910.`);
        }

        // 15. Interval
        if (checkIntent(lowerQuery, intents.interval)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            const intervalInfo = vehicle.interval || vehicle.serviceInterval;
            if (intervalInfo) {
                return respond(`The service interval for your vehicle ${vehicle.regNo} is ${intervalInfo}.`);
            }
            return respond(`Service interval information is not available for vehicle ${vehicle.regNo}. Please contact the General Hotline at 6864 0698.`);
        }

        // 16. Repairs / Repair History
        if (checkIntent(lowerQuery, intents.repairs)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            if (vehicle.recentRepairs) {
                const repairs = vehicle.recentRepairs.split(' | ').map((r: string) => `• ${r}`).join('\n');
                return respond(`Recent repairs for vehicle ${vehicle.regNo}:\n\n${repairs}`);
            } else if (vehicle.lastRepairDate) {
                return respond(`Last repair for vehicle ${vehicle.regNo}:\n• Date: ${formatDate(vehicle.lastRepairDate)}\n• Details: ${vehicle.lastRepairDescription || 'N/A'}`);
            }
            return respond(`No repair history found for vehicle ${vehicle.regNo}.`);
        }

        // 17. Next Service Mileage
        if (checkIntent(lowerQuery, intents.nextMileage)) {
            if (!vehicle) return respond("Please provide vehicle reg.");
            if (vehicle.nextServiceMileage) {
                return respond(`Your vehicle ${vehicle.regNo} is due for service at ${vehicle.nextServiceMileage.toLocaleString()} km.\nCurrent mileage: ${vehicle.currentMileage?.toLocaleString() ?? 'N/A'} km`);
            }
            return respond(`Next service mileage information is not available for vehicle ${vehicle.regNo}.`);
        }

        // Improved fallback with helpful options
        if (vehicle) {
            return respond(`I couldn't understand that query for vehicle ${vehicle.regNo}. Try asking about:\n• Next service date\n• Warranty status\n• Service package balance\n• Current mileage\n• Last service history\n\nOr type "escalate" to speak with our team.`);
        }
        return respond("I'm not sure how to help with that. Here's what I can assist with:\n• Vehicle service info (provide registration number)\n• Workshop locations\n• Booking appointments\n• Sales & parts enquiries\n• Breakdown assistance\n\nOr type \"live agent\" to speak with someone.");

    } catch (error: unknown) {
        console.error('Chat API Error:', error);
        return res.status(500).json({
            message: 'Sorry, something went wrong. Please try again or call our hotline at 6864 0698.'
        });
    }
}
