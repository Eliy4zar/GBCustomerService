import { useState, useRef, useEffect } from 'react';
import Head from 'next/head';
import { Send, User, Bot, Car, Sparkles } from 'lucide-react';
import styles from '../styles/Chat.module.css';

interface Message {
    sender: 'user' | 'bot';
    text: string;
    suggestions?: string[];
}

interface ConversationMessage {
    role: 'user' | 'assistant';
    content: string;
}

function renderMessageText(text: string) {
    // Match URLs or Singapore phone numbers (4 digits + space + 4 digits)
    const combinedRegex = /(https?:\/\/[^\s]+|\b\d{4}\s\d{4}\b)/g;
    const parts = text.split(combinedRegex);
    return parts.map((part, i) => {
        if (/^https?:\/\//.test(part)) {
            return (
                <a key={i} href={part} target="_blank" rel="noopener noreferrer" style={{ color: '#2563eb', textDecoration: 'underline', wordBreak: 'break-all' }}>
                    {part}
                </a>
            );
        }
        if (/^\d{4}\s\d{4}$/.test(part)) {
            const tel = part.replace(/\s/g, '');
            return (
                <a key={i} href={`tel:+65${tel}`} style={{ color: '#2563eb', textDecoration: 'underline' }}>
                    {part}
                </a>
            );
        }
        return <span key={i}>{part}</span>;
    });
}

export default function Home() {
    const [messages, setMessages] = useState<Message[]>([
        {
            text: "Hello! I'm your intelligent Vehicle Service Assistant. How can I help you today?\n\nYou can ask me about:\nVehicle service schedules & history\nWarranty status & contract terms\nService package balance\nCompliance status & outstanding jobs\nFleet analysis & renewal likelihood\nWorkshop locations & contacts\n\nJust provide your vehicle registration number (e.g., XE1234Y) to get started!",
            sender: 'bot',
            suggestions: ['Check my vehicle', 'Workshop locations', 'Contact numbers']
        }
    ]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [currentVehicleReg, setCurrentVehicleReg] = useState<string | null>(null);
    const [customerCode, setCustomerCode] = useState<string | null>(null);

    // Use refs for immediate access (React state updates are async)
    const vehicleRegRef = useRef<string | null>(null);
    const customerCodeRef = useRef<string | null>(null);
    const conversationHistoryRef = useRef<ConversationMessage[]>([]);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const sendMessage = async (messageText?: string) => {
        const textToSend = messageText || input;
        if (!textToSend.trim()) return;

        const userMessageContent = textToSend.trim();
        setInput('');
        setMessages(prev => [...prev, { text: userMessageContent, sender: 'user' }]);
        setIsLoading(true);

        // Add user message to conversation history
        conversationHistoryRef.current.push({
            role: 'user',
            content: userMessageContent
        });

        try {
            const regNoToSend = vehicleRegRef.current;
            const customerCodeToSend = customerCodeRef.current;

            console.log('Sending request with regNo:', regNoToSend);
            console.log('CustomerCode:', customerCodeToSend);
            console.log('Conversation history:', conversationHistoryRef.current.length, 'messages');

            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    query: userMessageContent,
                    regNo: regNoToSend,
                    customerCode: customerCodeToSend,
                    history: conversationHistoryRef.current.slice(-10) // Last 10 messages for context
                }),
            });
            const data = await res.json();

            console.log('Received response with vehicleReg:', data.vehicleReg);
            console.log('CustomerCode:', data.customerCode);
            console.log('Suggestions:', data.suggestions);

            // Update context if API returns a vehicleReg
            if (data.vehicleReg) {
                console.log('Storing vehicleReg:', data.vehicleReg);
                vehicleRegRef.current = data.vehicleReg;
                setCurrentVehicleReg(data.vehicleReg);
            }

            // Update customer code if returned
            if (data.customerCode) {
                console.log('Storing customerCode:', data.customerCode);
                customerCodeRef.current = data.customerCode;
                setCustomerCode(data.customerCode);
            }

            // Add assistant message to conversation history
            conversationHistoryRef.current.push({
                role: 'assistant',
                content: data.message
            });

            // Keep only last 20 messages in history to prevent memory issues
            if (conversationHistoryRef.current.length > 20) {
                conversationHistoryRef.current = conversationHistoryRef.current.slice(-20);
            }

            setMessages(prev => [...prev, {
                text: data.message,
                sender: 'bot',
                suggestions: data.suggestions
            }]);
        } catch (error) {
            setMessages(prev => [...prev, {
                text: "Sorry, something went wrong. Please try again or call our hotline at 6864 0698.",
                sender: 'bot'
            }]);
        } finally {
            setIsLoading(false);
        }
    };

    const handleFormSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        sendMessage();
    };

    const handleSuggestionClick = (suggestion: string) => {
        sendMessage(suggestion);
    };

    return (
        <div className={styles.container}>
            <Head>
                <title>Vehicle Service Assistant</title>
            </Head>

            <div className={styles.chatWindow}>
                {/* Header */}
                <div className={styles.header}>
                    <div className={styles.headerIcon}>
                        <Car size={24} />
                    </div>
                    <div className={styles.title}>
                        <h1>Service Assistant</h1>
                        <p>
                            Goldbell Customer Service
                            {currentVehicleReg && <span className={styles.vehicleBadge}>{currentVehicleReg}</span>}
                            {customerCode && <span className={styles.vehicleBadge} style={{ backgroundColor: '#7c3aed' }}>{customerCode}</span>}
                        </p>
                    </div>
                </div>

                {/* Chat Area */}
                <div className={styles.messages}>
                    {messages.map((msg, idx) => (
                        <div key={idx} className={`${styles.messageRow} ${msg.sender === 'user' ? styles.user : styles.bot}`}>
                            <div className={styles.messageBubble}>
                                <div className={`${styles.avatar} ${msg.sender === 'user' ? styles.user : styles.bot}`}>
                                    {msg.sender === 'user' ? <User size={16} /> : <Bot size={16} />}
                                </div>
                                <div className={styles.messageContent}>
                                    <div className={styles.text}>
                                        {renderMessageText(msg.text)}
                                    </div>
                                    {/* Suggestion chips */}
                                    {msg.sender === 'bot' && msg.suggestions && msg.suggestions.length > 0 && idx === messages.length - 1 && (
                                        <div className={styles.suggestions}>
                                            {msg.suggestions.map((suggestion, sIdx) => (
                                                <button
                                                    key={sIdx}
                                                    className={styles.suggestionChip}
                                                    onClick={() => handleSuggestionClick(suggestion)}
                                                    disabled={isLoading}
                                                >
                                                    <Sparkles size={12} />
                                                    {suggestion}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    ))}
                    {isLoading && (
                        <div className={`${styles.messageRow} ${styles.bot}`}>
                            <div className={styles.messageBubble}>
                                <div className={`${styles.avatar} ${styles.bot}`}>
                                    <Bot size={16} />
                                </div>
                                <div className={styles.text}>
                                    <span className={styles.thinking}>One moment, we are checking....</span>
                                </div>
                            </div>
                        </div>
                    )}
                    <div ref={messagesEndRef} />
                </div>

                {/* Input Area */}
                <form onSubmit={handleFormSubmit} className={styles.inputArea}>
                    <input
                        type="text"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="Ask about your vehicle service..."
                        className={styles.inputField}
                    />
                    <button
                        type="submit"
                        disabled={isLoading}
                        className={styles.sendBtn}
                    >
                        <Send size={20} />
                    </button>
                </form>
            </div>
        </div>
    );
}
