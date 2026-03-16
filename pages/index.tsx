import { useState, useRef, useEffect } from 'react';
import Head from 'next/head';
import { Send, User, Bot, Sparkles, Paperclip, FileText, X, ThumbsUp, ThumbsDown } from 'lucide-react';
import styles from '../styles/Chat.module.css';

interface AttachedFile {
    id: string;
    filename: string;
    url: string;
    type: string;
    extractedText: string | null;
    hasImage: boolean;
}

interface Message {
    sender: 'user' | 'bot';
    text: string;
    messageId?: string;
    suggestions?: string[];
    attachment?: { filename: string; type: string; url: string };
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
                <a key={i} href={part} target="_blank" rel="noopener noreferrer" style={{ color: '#1A1A1A', textDecoration: 'underline', wordBreak: 'break-all' }}>
                    {part}
                </a>
            );
        }
        if (/^\d{4}\s\d{4}$/.test(part)) {
            const tel = part.replace(/\s/g, '');
            return (
                <a key={i} href={`tel:+65${tel}`} style={{ color: '#1A1A1A', textDecoration: 'underline' }}>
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
    const [attachedFile, setAttachedFile] = useState<AttachedFile | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [feedbackGiven, setFeedbackGiven] = useState<Record<string, 'up' | 'down'>>({});
    const [progressStage, setProgressStage] = useState(0);
    const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Use refs for immediate access (React state updates are async)
    const vehicleRegRef = useRef<string | null>(null);
    const customerCodeRef = useRef<string | null>(null);
    const conversationHistoryRef = useRef<ConversationMessage[]>([]);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const progressMessages = [
        'Looking up your information...',
        'Searching our records...',
        'Generating response...',
        'Almost there...',
    ];

    const startProgressTimer = () => {
        setProgressStage(0);
        progressTimerRef.current = setInterval(() => {
            setProgressStage(prev => Math.min(prev + 1, progressMessages.length - 1));
        }, 3000);
    };

    const stopProgressTimer = () => {
        if (progressTimerRef.current) {
            clearInterval(progressTimerRef.current);
            progressTimerRef.current = null;
        }
        setProgressStage(0);
    };

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = ''; // reset input

        setIsUploading(true);
        try {
            const formData = new FormData();
            formData.append('file', file);
            const res = await fetch('/api/upload', { method: 'POST', body: formData });
            const data = await res.json();
            if (!res.ok) {
                setMessages(prev => [...prev, { text: `File upload failed: ${data.error}`, sender: 'bot' }]);
                return;
            }
            setAttachedFile(data.file);
        } catch {
            setMessages(prev => [...prev, { text: 'File upload failed. Please try again.', sender: 'bot' }]);
        } finally {
            setIsUploading(false);
        }
    };

    const sendMessage = async (messageText?: string) => {
        const textToSend = messageText || input;
        if (!textToSend.trim()) return;

        const userMessageContent = textToSend.trim();
        const currentFile = attachedFile;
        setInput('');
        setAttachedFile(null);
        setMessages(prev => [...prev, {
            text: userMessageContent,
            sender: 'user',
            attachment: currentFile ? { filename: currentFile.filename, type: currentFile.type, url: currentFile.url } : undefined,
        }]);
        setIsLoading(true);
        startProgressTimer();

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
                    history: conversationHistoryRef.current.slice(-10),
                    ...(currentFile && { attachedFile: currentFile }),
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
                messageId: `msg-${Date.now()}`,
                suggestions: data.suggestions
            }]);
        } catch (error) {
            setMessages(prev => [...prev, {
                text: "Sorry, something went wrong. Please try again or call our hotline at 6864 0698.",
                sender: 'bot'
            }]);
        } finally {
            stopProgressTimer();
            setIsLoading(false);
        }
    };

    const handleFeedback = async (messageId: string, rating: 'up' | 'down', query: string, response: string) => {
        setFeedbackGiven(prev => ({ ...prev, [messageId]: rating }));
        try {
            await fetch('/api/feedback', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ messageId, rating, query, response }),
            });
        } catch {
            // Feedback is best-effort, don't disrupt UX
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
                    <img src="/goldbell-logo.png" alt="Goldbell" className={styles.headerLogo} />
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
                                        {msg.attachment && (
                                            <div className={styles.attachmentBadge}>
                                                <Paperclip size={10} /> {msg.attachment.filename}
                                            </div>
                                        )}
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
                                    {/* Feedback buttons */}
                                    {msg.sender === 'bot' && msg.messageId && idx > 0 && (
                                        <div className={styles.feedbackRow}>
                                            <button
                                                className={`${styles.feedbackBtn} ${feedbackGiven[msg.messageId] === 'up' ? styles.feedbackActive : ''}`}
                                                onClick={() => handleFeedback(msg.messageId!, 'up', messages[idx - 1]?.text || '', msg.text)}
                                                disabled={!!feedbackGiven[msg.messageId]}
                                                title="Helpful"
                                            >
                                                <ThumbsUp size={14} />
                                            </button>
                                            <button
                                                className={`${styles.feedbackBtn} ${feedbackGiven[msg.messageId] === 'down' ? styles.feedbackActive : ''}`}
                                                onClick={() => handleFeedback(msg.messageId!, 'down', messages[idx - 1]?.text || '', msg.text)}
                                                disabled={!!feedbackGiven[msg.messageId]}
                                                title="Not helpful"
                                            >
                                                <ThumbsDown size={14} />
                                            </button>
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
                                    <span className={styles.thinking}>{progressMessages[progressStage]}</span>
                                </div>
                            </div>
                        </div>
                    )}
                    <div ref={messagesEndRef} />
                </div>

                {/* Input Area */}
                <form onSubmit={handleFormSubmit} className={styles.inputArea}>
                    {attachedFile && (
                        <div className={styles.filePreview}>
                            {attachedFile.hasImage ? (
                                <img src={attachedFile.url} alt="" className={styles.previewThumb} />
                            ) : (
                                <span className={styles.fileIcon}><FileText size={20} /></span>
                            )}
                            <span className={styles.fileName}>{attachedFile.filename}</span>
                            <button type="button" className={styles.removeFile} onClick={() => setAttachedFile(null)}>
                                <X size={14} />
                            </button>
                        </div>
                    )}
                    <div className={styles.inputRow}>
                        <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFileUpload}
                            accept="image/jpeg,image/png,image/webp,application/pdf,.xlsx,.xls,.csv"
                            style={{ display: 'none' }}
                        />
                        <button
                            type="button"
                            className={styles.attachBtn}
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploading || isLoading}
                            title="Attach file"
                        >
                            <Paperclip size={18} />
                        </button>
                        <input
                            type="text"
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            placeholder={isUploading ? 'Uploading file...' : 'Ask about your vehicle service...'}
                            className={styles.inputField}
                            disabled={isUploading}
                        />
                        <button
                            type="submit"
                            disabled={isLoading || isUploading}
                            className={styles.sendBtn}
                        >
                            <Send size={20} />
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
