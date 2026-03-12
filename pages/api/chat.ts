import type { NextApiRequest, NextApiResponse } from 'next';
import { VehicleService, AccidentWorkOrder, PartsEntitlementInfo, CustomerInfo } from '../../services/vehicleService';
import { AIService, ModeContext } from '../../services/aiService';
import { DynamicQueryService } from '../../services/dynamicQueryService';
import { CacheService } from '../../services/cacheService';
import { AgenticService } from '../../services/agenticService';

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
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    const { query, regNo, customerCode: inputCustomerCode, history } = req.body;
    const conversationHistory: ConversationMessage[] = history || [];
    console.log('=== Chat API Request ===');
    console.log('Query:', query);
    console.log('RegNo from context:', regNo);
    console.log('CustomerCode from context:', inputCustomerCode);
    console.log('Conversation history length:', conversationHistory.length);

    if (!query) {
        return res.status(400).json({ message: 'Query is required' });
    }

    // CACHE: Check if we have a cached response for this query
    // Skip stale AI-powered cache entries — direct handlers now provide consistent responses
    const cachedResponse = CacheService.get(query, regNo || null);
    if (cachedResponse && !cachedResponse.aiPowered) {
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

    // ============ DIRECT HANDLERS (before AI/Agentic for consistent responses) ============
    // Intent Keywords Mapping
    const intents = {
        summary: ['info', 'summary', 'detail', 'everything', 'all', 'full', 'tell me', 'show me', 'what do you have', 'what do you know'],
        serviceDue: ['due', 'when is', 'next service', 'upcoming', 'schedule', 'calendar'],
        serviceType: ['kind', 'type', 'duration', 'long', 'length', 'how long', 'what service'],
        warranty: ['warranty', 'wty', 'guarantee', 'coverage', 'expire', 'validity', 'under warranty'],
        package: ['package', 'pkg', 'balance', 'remaining', 'count', 'left', 'how many'],
        booking: ['book', 'booking', 'appointment', 'schedule service', 'make appointment'],
        sales: ['sales', 'buy', 'purchase', 'fuso', 'fiat', 'iveco', 'foton'],
        breakdown: ['breakdown', 'broke down', 'stuck', 'emergency', 'urgent', 'roadside'],
        accident: ['accident', 'claim', 'crash', 'collision', 'damage', 'insurance', 'motor claim'],
        partsEnquiry: ['spare part', 'parts enquiry', 'parts department', 'buy part', 'order part', 'component price'],
        renewal: ['renewal', 'renew'],
        serviceContract: ['service contract', 'under contract', 'any contract', 'has contract', 'maintenance contract', 'service agreement', 'contract enquiry', 'contract quotation', 'contract pricing', 'contract price', 'contract', 'entitlement'],
        quotation: ['quotation', 'quote', 'pricing'],
        contact: ['contact us', 'contact number', 'contact info', 'phone', 'phone number', 'hotline', 'help line', 'helpline', 'support line'],
        location: ['location', 'loc', 'where', 'workshop', 'place', 'address', 'site'],
        lastService: ['last service', 'last time', 'previous', 'history', 'past service', 'had last', 'did last', 'done last', 'recent service', 'serviced'],
        mileage: ['mileage', 'odo', 'odometer', 'reading', 'km', 'distance'],
        battery: ['battery', 'batt', 'accumulator'],
        timingBelt: ['timing belt', 'cam belt'],
        tyre: ['tyre', 'tire', 'tyres', 'tires', 'wheel'],
        interval: ['interval', 'freq', 'frequency', 'how often'],
        repairs: ['repair', 'repairs', 'repair history', 'recent repairs', 'what repairs', 'any repairs'],
        nextMileage: ['next mileage', 'service mileage', 'what mileage', 'km for service']
    };

    const checkIntent = (q: string, keywords: string[]) => keywords.some(k => q.includes(k));
    const isAskingAboutPast = (q: string) => {
        const pastIndicators = ['last', 'previous', 'past', 'history', 'had', 'did', 'was', 'changed', 'replaced', 'done'];
        return pastIndicators.some(p => q.includes(p));
    };
    const workshopNames = ['tuas', 'changi', 'pandan', 'ang mo kio', 'amk', 'woodlands'];
    const mentionsWorkshop = workshopNames.some(w => lowerQuery.includes(w));
    const formatDate = (date: Date | null | undefined) => date ? new Date(date).toLocaleDateString() : 'N/A';
    const formatWarrantyDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

    // Helper to return direct response with caching
    const respondDirect = (msg: string, vehReg?: string, suggestions?: string[]) => {
        const response: ResponseData = { message: msg, vehicleReg: vehReg, aiPowered: false, suggestions };
        CacheService.set(query, vehicleReg, response, CacheService.getTTLForQuery(query));
        return res.status(200).json(response);
    };

    // --- CONTACT HANDLERS (no vehicle needed) ---

    // Booking / Appointment
    if (checkIntent(lowerQuery, intents.booking)) {
        return respondDirect("To book a service appointment:\n\nBooking Hotline: 6864 0698\n\nOnline Booking:\n\nFUSO: https://www.goldbell.com.sg/service-booking-fuso/\n\nFIAT: https://www.goldbell.com.sg/service-booking-fiat-professional/",
            vehicleReg || undefined, ['Service package', 'Warranty status', 'Workshop locations']);
    }

    // Sales Enquiries (but not "salesman" queries - those need AI)
    const isSalesmanQuery = /salesm|sales\s*(person|rep|consultant)/i.test(lowerQuery);
    if (checkIntent(lowerQuery, intents.sales) && !isSalesmanQuery) {
        if (lowerQuery.includes('foton')) {
            return respondDirect("For FOTON Sales enquiries, please call 9117 0007.");
        }
        return respondDirect("For FUSO/FIAT/IVECO Sales enquiries, please call 9111 0007.\nFor FOTON Sales, please call 9117 0007.");
    }

    // Breakdown Assistance
    if (checkIntent(lowerQuery, intents.breakdown)) {
        return respondDirect("For urgent breakdown assistance, please call 9128 5667. This line is for priority assistance.");
    }

    // Accident / Motor Claims
    if (checkIntent(lowerQuery, intents.accident)) {
        return respondDirect("For motor claims and accident repairs, please call 9755 7336.");
    }

    // Parts Department
    if (checkIntent(lowerQuery, intents.partsEnquiry)) {
        return respondDirect("Parts Department:\n• Clorens: 6864 0939\n• Lawrence: 6864 0910");
    }

    // Service Contract Renewal
    if (checkIntent(lowerQuery, intents.renewal)) {
        return respondDirect("For service contract renewal, please contact Nancy Lim (SSE) at 6864 0691.");
    }

    // Service Package Quotation
    if (checkIntent(lowerQuery, intents.quotation)) {
        return respondDirect(`To get a service package quotation, you can contact:\n\n• General Hotline: 6864 0698 (Call Centre)\n\nLocation-Specific Contacts:\n• Tuas Branch: Kristy - 6864 0686\n• Changi Branch: Justin Yin Seng Wen - 6592 8870`);
    }

    // General Contact
    if (checkIntent(lowerQuery, intents.contact)) {
        return respondDirect("General Hotline: 6864 0698\n\nFor specific enquiries:\n• Breakdown: 9128 5667\n• Sales: 9111 0007\n• Motor Claims: 9755 7336\n• Parts: 6864 0939");
    }

    // Location / Workshop
    if (checkIntent(lowerQuery, intents.location) || mentionsWorkshop) {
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
                return respondDirect(address);
            }
        }
        return respondDirect("Our Workshop Locations:\n• Tuas: 8 Tuas Avenue 18, S638892 (Tel: 9755 7336)\n• Changi: 48 Changi South Street 1, S486130 (Tel: 9755 7336)\n• Pandan: Block K, Pandan Loop Ind. Estate, #01-12, S128219 (Tel: 8525 7679)\n• Ang Mo Kio: Block 5035 AMK Industrial Park 2, #01-363, S569538 (Tel: 9739 6433)\n• Woodlands: 39 Woodlands Close #01-28, S737856 (Tel: 9739 6433)");
    }

    // --- VEHICLE-DEPENDENT HANDLERS ---

    // Fetch vehicle data once for all handlers below
    let vehicle: any = null;
    const effectiveVehicleReg = vehicleReg || regNo || null;

    if (effectiveVehicleReg) {
        try {
            vehicle = await VehicleService.getVehicleDetails(effectiveVehicleReg);
        } catch (err) {
            console.error('Error fetching vehicle:', err);
        }
    }

    // Handle when user just provides a vehicle registration number
    if (queryIsJustVehicleReg && vehicle) {
        const batteryStatus = vehicle.batteryReplaced === 'Yes'
            ? `Yes (${formatDate(vehicle.batteryReplacementDate)})`
            : 'No';
        return respondDirect(`I found vehicle ${vehicle.regNo}. Here's a quick summary:\n\n• Next Service Date: ${formatDate(vehicle.nextServiceDate)}\n• Next Service Due At: ${vehicle.nextServiceMileage?.toLocaleString() ?? 'N/A'} km\n• Current Mileage: ${vehicle.currentMileage?.toLocaleString() ?? 'N/A'} km\n• Service Package: ${vehicle.servicePackageRemaining ?? 'N/A'} of ${vehicle.servicePackageTotal ?? 'N/A'} remaining\n• Last Service: ${formatDate(vehicle.lastServiceDate)}\n• Last Repair: ${vehicle.lastRepairDate ? formatDate(vehicle.lastRepairDate) : 'None recorded'}\n• Battery Replaced: ${batteryStatus}\n• Workshop: ${vehicle.location || 'Not assigned'}\n\nWhat would you like to know? You can ask about warranty, mileage, repairs, battery, or contacts.`,
            vehicle.regNo);
    }

    // If we have a vehicle, run all vehicle-dependent handlers
    if (vehicle) {
        // WARRANTY
        if (checkIntent(lowerQuery, intents.warranty)) {
            const now = new Date();
            const originalDate = vehicle.warrantyEndDate ? new Date(vehicle.warrantyEndDate) : null;
            const extendedDate = vehicle.warrantyExtendDate ? new Date(vehicle.warrantyExtendDate) : null;

            const detailKeywords = ['detail', 'type', 'mileage', 'km', 'term', 'condition', 'what is covered', 'what\'s covered', 'include', 'list'];
            const wantsDetails = detailKeywords.some((k: string) => lowerQuery.includes(k));

            let responseMessage = '';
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
                responseMessage = `Warranty date information is not available for vehicle ${vehicle.regNo}.`;
            }

            if (wantsDetails && vehicle.internalRemarks) {
                responseMessage += `\n\n**Warranty Details:**\n${vehicle.internalRemarks}`;
            }

            return respondDirect(responseMessage, vehicle.regNo,
                wantsDetails ? ['Warranty status', 'Service package balance', 'Contact support']
                             : ['Warranty details', 'Service package balance', 'Next service date']);
        }

        // SERVICE CONTRACT
        if (checkIntent(lowerQuery, intents.serviceContract)) {
            const contractEndDate = vehicle.contractEndDate ? new Date(vehicle.contractEndDate) : null;
            const now = new Date();
            let responseMessage = '';
            const hasServicePackage = vehicle.servicePackageTotal > 0;

            const packageTypeMatch = vehicle.serviceType?.match(/^(PMP|PMS|CMP|MCP|ECVPMP|ECVPMS|ECVCMP|ECVMCP)/i);
            const packageType = packageTypeMatch ? packageTypeMatch[1].toUpperCase() : null;
            const packageTypeLabels: Record<string, string> = {
                'PMP': 'Preventive Maintenance Package', 'PMS': 'Preventive Maintenance Service',
                'CMP': 'Comprehensive Maintenance Package', 'MCP': 'Maintenance & Component Package',
                'ECVPMP': 'Preventive Maintenance Package', 'ECVPMS': 'Preventive Maintenance Service',
                'ECVCMP': 'Comprehensive Maintenance Package', 'ECVMCP': 'Maintenance & Component Package',
            };

            const remarks = vehicle.internalRemarks || '';
            const factoryWarrantyMatch = remarks.match(/FACTORY WARRANTY[- ]*(\d+\s*Years?\s*(?:Or|or)\s*[\d,]+\s*km)/i);
            const factoryWarranty = factoryWarrantyMatch ? factoryWarrantyMatch[1] : null;
            const commenceMatch = remarks.match(/COMMENCE\s+FROM\s+(\d{2}\/\d{2}\/\d{4})\s*TO\s*(\d{2}\/\d{2}\/\d{4})/i);
            const dashDateMatch = !commenceMatch ? remarks.match(/(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})/) : null;
            const contractPeriod = commenceMatch ? `${commenceMatch[1]} to ${commenceMatch[2]}` : dashDateMatch ? `${dashDateMatch[1]} to ${dashDateMatch[2]}` : null;
            const endMileageMatch = remarks.match(/(?:END\s*(?:MILEAGE|KM)|(?:UP\s*TO|UNTIL|MAX(?:IMUM)?)\s*[\d,]+\s*km)/i);
            const endKmMatch = remarks.match(/([\d,]+)\s*km/i);
            const endMileage = endMileageMatch && endKmMatch ? endKmMatch[1] : null;

            // Fetch salesman code
            let salesmanCode: string | null = null;
            try {
                salesmanCode = await VehicleService.getSalesman(vehicle.regNo);
            } catch (err) {
                console.error('Error fetching salesman:', err);
            }

            if (contractEndDate && hasServicePackage) {
                const isExpired = contractEndDate < now;
                const formattedEndDate = contractEndDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                responseMessage = isExpired
                    ? `Your vehicle ${vehicle.regNo} had a service contract that expired on ${formattedEndDate}.`
                    : `Yes, your vehicle ${vehicle.regNo} is under a service contract until ${formattedEndDate}.`;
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

            if (packageType) responseMessage += `\n\nPackage Type: ${packageType} (${packageTypeLabels[packageType] || packageType})`;
            if (contractPeriod) responseMessage += `\n\nContract Period: ${contractPeriod}`;
            if (contractEndDate) responseMessage += `\n\nContract End Date: ${contractEndDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
            if (endMileage) responseMessage += `\n\nEnd Mileage: ${endMileage} km`;
            if (factoryWarranty) responseMessage += `\n\nFactory Warranty: ${factoryWarranty}`;
            if (vehicle.interval && vehicle.servicePackageTotal) responseMessage += `\n\nService Frequency: ${vehicle.servicePackageTotal} services at every interval of ${vehicle.interval}`;
            if (hasServicePackage) responseMessage += `\n\nPM Service Count: ${vehicle.servicePackageUsed} of ${vehicle.servicePackageTotal} completed (${vehicle.servicePackageRemaining} remaining)`;
            if (vehicle.partsEntitlement != null && vehicle.partsEntitlement > 0) responseMessage += `\n\nParts Entitlement: ${vehicle.partsConsumed?.toFixed(0) ?? 0} of ${vehicle.partsEntitlement.toFixed(0)} consumed`;
            if (salesmanCode) responseMessage += `\n\nSales Person Code: ${salesmanCode}`;

            return respondDirect(responseMessage, vehicle.regNo, ['Warranty status', 'Service history', 'Contact support']);
        }

        // SUMMARY / MORE INFO (skip if asking about workshop)
        if (checkIntent(lowerQuery, intents.summary) && !mentionsWorkshop) {
            const now = new Date();
            const origW = vehicle.warrantyEndDate ? new Date(vehicle.warrantyEndDate) : null;
            const extW = vehicle.warrantyExtendDate ? new Date(vehicle.warrantyExtendDate) : null;
            let warrantyStatus = 'N/A';
            if (origW) {
                const isExp = origW < now;
                warrantyStatus = `${formatDate(origW)} ${isExp ? '(Expired)' : '(Active)'}`;
                if (extW) {
                    const extExp = extW < now;
                    warrantyStatus += `\n• Extended Warranty: ${formatDate(extW)} ${extExp ? '(Expired)' : '(Active)'}`;
                }
            } else if (extW) {
                const extExp = extW < now;
                warrantyStatus = `Extended: ${formatDate(extW)} ${extExp ? '(Expired)' : '(Active)'}`;
            }
            const batteryStatus = vehicle.batteryReplaced === 'Yes' ? `Yes (${formatDate(vehicle.batteryReplacementDate)})` : 'No';

            return respondDirect(`Here's what I know about vehicle ${vehicle.regNo}:\n\nSERVICE INFO:\n• Next Service: ${vehicle.serviceType || 'N/A'} on ${formatDate(vehicle.nextServiceDate)}\n• Next Service Mileage: ${vehicle.nextServiceMileage?.toLocaleString() ?? 'N/A'} km\n• Current Mileage: ${vehicle.currentMileage?.toLocaleString() ?? 'N/A'} km\n• Service Interval: ${vehicle.serviceInterval || vehicle.interval || 'Standard'}\n• Workshop: ${vehicle.location || 'Not assigned'}\n\nPACKAGE & WARRANTY:\n• Warranty: ${warrantyStatus}\n• Service Package: ${vehicle.servicePackageRemaining ?? 'N/A'} of ${vehicle.servicePackageTotal ?? 'N/A'} remaining\n\nREPAIR HISTORY:\n• Last Service: ${formatDate(vehicle.lastServiceDate)} at ${vehicle.lastMileage?.toLocaleString() ?? 'N/A'} km\n• Last Repair: ${vehicle.lastRepairDate ? formatDate(vehicle.lastRepairDate) + ' - ' + (vehicle.lastRepairDescription?.substring(0, 50) || 'N/A') : 'None recorded'}\n• Battery Replaced: ${batteryStatus}\n\nNeed more details? Ask about warranty, repairs, battery, or contact info.`,
                vehicle.regNo);
        }

        // SERVICE DUE
        if (checkIntent(lowerQuery, intents.serviceDue)) {
            return respondDirect(`Your vehicle ${vehicle.regNo} is due for ${vehicle.serviceType || 'service'} on ${vehicle.nextServiceDate ? new Date(vehicle.nextServiceDate).toLocaleDateString() : 'N/A'}.`,
                vehicle.regNo, ['Service package balance', 'Workshop location', 'Book appointment']);
        }

        // SERVICE TYPE/DURATION (skip if asking about past)
        if (checkIntent(lowerQuery, intents.serviceType) && !isAskingAboutPast(lowerQuery)) {
            return respondDirect(`The next service is ${vehicle.serviceType}. It typically takes about 4-6 hours.`, vehicle.regNo);
        }

        // PAST SERVICE - SPECIFIC PARTS (tyre, battery, belt, etc.)
        const specificParts = ['tyre', 'tire', 'battery', 'belt', 'oil', 'brake', 'filter'];
        const asksAboutSpecificPart = specificParts.some(p => lowerQuery.includes(p));
        if (isAskingAboutPast(lowerQuery) && asksAboutSpecificPart) {
            let partName = 'Part';
            if (lowerQuery.includes('tyre') || lowerQuery.includes('tire')) partName = 'Tyre';
            else if (lowerQuery.includes('battery')) partName = 'Battery';
            else if (lowerQuery.includes('belt')) partName = 'Timing Belt';
            else if (lowerQuery.includes('oil')) partName = 'Oil';
            else if (lowerQuery.includes('brake')) partName = 'Brake';
            else if (lowerQuery.includes('filter')) partName = 'Filter';
            const history = await VehicleService.getPartHistory(vehicle.regNo, partName);
            return respondDirect(history || `No history found for '${partName}' replacement for vehicle ${vehicle.regNo}. For parts enquiries, contact Parts Department: Clorens 6864 0939 or Lawrence 6864 0910.`,
                vehicle.regNo);
        }

        // PAST SERVICE - GENERIC
        if (isAskingAboutPast(lowerQuery) && (lowerQuery.includes('service') || lowerQuery.includes('servic'))) {
            if (!vehicle.lastServiceDate) {
                return respondDirect(`No service history found for your vehicle ${vehicle.regNo}.`, vehicle.regNo);
            }
            return respondDirect(`Your last service was completed on ${formatDate(vehicle.lastServiceDate)} at ${vehicle.lastMileage ?? 'N/A'} km. Repair work: ${vehicle.lastRepairJob || 'No additional repairs'}.`,
                vehicle.regNo);
        }

        // SERVICE PACKAGE
        if (checkIntent(lowerQuery, intents.package)) {
            return respondDirect(`Your service package includes ${vehicle.servicePackageTotal} services. You have completed ${vehicle.servicePackageUsed} services and have ${vehicle.servicePackageRemaining} services remaining.`,
                vehicle.regNo, ['Next service date', 'Warranty status', 'Service contract']);
        }

        // LAST SERVICE
        if (checkIntent(lowerQuery, intents.lastService)) {
            if (!vehicle.lastServiceDate) {
                return respondDirect(`No service history found for your vehicle ${vehicle.regNo}.`, vehicle.regNo);
            }
            return respondDirect(`Your last service was completed on ${formatDate(vehicle.lastServiceDate)} at ${vehicle.lastMileage ?? 'N/A'} km. Repair work: ${vehicle.lastRepairJob || 'No additional repairs'}.`,
                vehicle.regNo);
        }

        // MILEAGE
        if (checkIntent(lowerQuery, intents.mileage)) {
            return respondDirect(vehicle.currentMileage != null
                ? `The current mileage for your vehicle ${vehicle.regNo} is ${vehicle.currentMileage} km.`
                : `Mileage information is not available for your vehicle ${vehicle.regNo}.`,
                vehicle.regNo);
        }

        // BATTERY
        if (checkIntent(lowerQuery, intents.battery)) {
            const history = await VehicleService.getPartHistory(vehicle.regNo, 'Battery');
            return respondDirect(history || `No history found for 'Battery' replacement for vehicle ${vehicle.regNo}.`, vehicle.regNo);
        }

        // TIMING BELT
        if (checkIntent(lowerQuery, intents.timingBelt)) {
            const history = await VehicleService.getPartHistory(vehicle.regNo, 'Timing Belt');
            return respondDirect(history || `No history found for 'Timing Belt' replacement for vehicle ${vehicle.regNo}.`, vehicle.regNo);
        }

        // TYRE
        if (checkIntent(lowerQuery, intents.tyre)) {
            const history = await VehicleService.getPartHistory(vehicle.regNo, 'Tyre');
            return respondDirect(history || `No history found for 'Tyre' replacement for vehicle ${vehicle.regNo}. For tyre enquiries, contact Parts Department: Clorens 6864 0939 or Lawrence 6864 0910.`,
                vehicle.regNo);
        }

        // INTERVAL
        if (checkIntent(lowerQuery, intents.interval)) {
            return respondDirect(`The service interval for your vehicle is ${vehicle.serviceInterval || vehicle.interval || 'standard'}.`, vehicle.regNo);
        }

        // REPAIRS / REPAIR HISTORY
        if (checkIntent(lowerQuery, intents.repairs)) {
            if (vehicle.recentRepairs) {
                const repairs = vehicle.recentRepairs.split(' | ').map((r: string) => `• ${r}`).join('\n');
                return respondDirect(`Recent repairs for vehicle ${vehicle.regNo}:\n\n${repairs}`, vehicle.regNo);
            } else if (vehicle.lastRepairDate) {
                return respondDirect(`Last repair for vehicle ${vehicle.regNo}:\n• Date: ${formatDate(vehicle.lastRepairDate)}\n• Details: ${vehicle.lastRepairDescription || 'N/A'}`, vehicle.regNo);
            }
            return respondDirect(`No repair history found for vehicle ${vehicle.regNo}.`, vehicle.regNo);
        }

        // NEXT SERVICE MILEAGE
        if (checkIntent(lowerQuery, intents.nextMileage)) {
            if (vehicle.nextServiceMileage) {
                return respondDirect(`Your vehicle ${vehicle.regNo} is due for service at ${vehicle.nextServiceMileage.toLocaleString()} km.\nCurrent mileage: ${vehicle.currentMileage?.toLocaleString() ?? 'N/A'} km`,
                    vehicle.regNo);
            }
            return respondDirect(`Next service mileage information is not available for vehicle ${vehicle.regNo}.`, vehicle.regNo);
        }
    }
    // ============ END DIRECT HANDLERS ============

    // ============ AGENTIC MODE (AI fallback for unmatched queries) ============
    // When USE_AGENTIC is true, let the AI decide what tools to call
    if (USE_AGENTIC && useAI) {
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

    // If no vehicle reg and not a contact query, ask for vehicle reg or use AI
    if (!vehicleReg && !isContactQuery) {
        if (useAI) {
            try {
                const aiResponse = await AIService.generateResponse(query, null, conversationHistory);
                return res.status(200).json({
                    message: aiResponse.message,
                    aiPowered: true,
                    suggestions: aiResponse.suggestions
                });
            } catch (aiError: any) {
                console.error('AI service failed:', aiError.message);
            }
        }
        return res.status(200).json({ message: "Please provide your vehicle registration number (e.g., XE1234Y), or I can help you with workshop locations, booking appointments, or general enquiries." });
    }

    // ============ AI FALLBACK (for queries not matched by direct handlers) ============
    // Fetch additional data for AI context
    try {
        let accidentWorkOrders: AccidentWorkOrder[] = [];
        let partsEntitlement: PartsEntitlementInfo | null = null;
        let customerInfo: CustomerInfo | null = null;
        let salesman: string | null = null;

        if (vehicleReg && vehicle) {
            accidentWorkOrders = await VehicleService.getAccidentWorkOrders(vehicleReg);

            const partsKeywords = ['parts consumption', 'parts entitlement', 'parts used', 'parts balance', 'how many parts', 'parts count'];
            if (partsKeywords.some(k => lowerQuery.includes(k))) {
                partsEntitlement = await VehicleService.getPartsEntitlementAndConsumption(vehicleReg);
            }

            const customerKeywords = ['company', 'customer', 'owner', 'who owns', 'belong to', 'registered to', 'pluspcustomer'];
            if (customerKeywords.some(k => lowerQuery.includes(k))) {
                customerInfo = await VehicleService.getCustomerInfo(vehicleReg);
            }

            const salesmanKeywords = ['salesman', 'sales man', 'sales person', 'salesperson', 'sales rep', 'who sold', 'sales consultant'];
            if (salesmanKeywords.some(k => lowerQuery.includes(k))) {
                salesman = await VehicleService.getSalesman(vehicleReg);
            }
        }

        if (useAI) {
            const modeContext: ModeContext = {};
            if (partsEntitlement) modeContext.partsEntitlement = partsEntitlement;
            if (customerInfo) modeContext.customerInfo = customerInfo;
            if (salesman) modeContext.salesman = salesman;
            const aiResponse = await AIService.generateResponse(query, vehicle, conversationHistory, accidentWorkOrders, 'default', modeContext);
            const responseData: ResponseData = {
                message: aiResponse.message,
                vehicleReg: vehicle?.regNo,
                aiPowered: true,
                suggestions: aiResponse.suggestions
            };
            CacheService.set(query, vehicleReg, responseData, CacheService.getTTLForQuery(query));
            return res.status(200).json(responseData);
        }

        // Final fallback (no AI)
        if (vehicle) {
            return respondDirect(`I couldn't understand that query for vehicle ${vehicle.regNo}. Try asking about:\n• Next service date\n• Warranty status\n• Service package balance\n• Current mileage\n• Last service history\n\nOr type "escalate" to speak with our team.`, vehicle.regNo);
        }
        return respondDirect("I'm not sure how to help with that. Here's what I can assist with:\n• Vehicle service info (provide registration number)\n• Workshop locations\n• Booking appointments\n• Sales & parts enquiries\n• Breakdown assistance\n\nOr type \"live agent\" to speak with someone.");

    } catch (error: any) {
        console.error('Chat API Error:', error);
        return res.status(500).json({
            message: `Sorry, something went wrong. Error: ${error.message || 'Unknown error'}. Please check your database connection.`
        });
    }
}

