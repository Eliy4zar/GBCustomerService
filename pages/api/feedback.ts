import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'fs';
import path from 'path';
import { handleCors } from '../../lib/cors';
import { rateLimit } from '../../lib/rateLimit';

const DATA_DIR = path.join(process.cwd(), 'data');
const FEEDBACK_FILE = path.join(DATA_DIR, 'feedback.json');

interface FeedbackEntry {
    messageId: string;
    rating: 'up' | 'down';
    query: string;
    response: string;
    timestamp: string;
}

function readFeedback(): FeedbackEntry[] {
    try {
        if (fs.existsSync(FEEDBACK_FILE)) {
            return JSON.parse(fs.readFileSync(FEEDBACK_FILE, 'utf-8'));
        }
    } catch {
        // Corrupted file, start fresh
    }
    return [];
}

function writeFeedback(entries: FeedbackEntry[]) {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(FEEDBACK_FILE, JSON.stringify(entries, null, 2));
}

export default function handler(req: NextApiRequest, res: NextApiResponse) {
    if (handleCors(req, res)) return;

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    if (rateLimit(req, res)) return;

    const { messageId, rating, query, response } = req.body;

    if (!messageId || !rating || !['up', 'down'].includes(rating)) {
        return res.status(400).json({ error: 'Invalid feedback data' });
    }

    const entry: FeedbackEntry = {
        messageId,
        rating,
        query: String(query || '').slice(0, 500),
        response: String(response || '').slice(0, 1000),
        timestamp: new Date().toISOString(),
    };

    const feedback = readFeedback();
    // Replace existing feedback for same messageId, or append
    const existingIdx = feedback.findIndex(f => f.messageId === messageId);
    if (existingIdx >= 0) {
        feedback[existingIdx] = entry;
    } else {
        feedback.push(entry);
    }
    writeFeedback(feedback);

    return res.status(200).json({ success: true });
}
