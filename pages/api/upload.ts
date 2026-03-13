import type { NextApiRequest, NextApiResponse } from 'next';
import formidable from 'formidable';
import fs from 'fs';
import path from 'path';
import { FileProcessingService } from '../../services/fileProcessingService';

export const config = {
    api: { bodyParser: false },
};

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads');

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    // Ensure upload dir exists
    if (!fs.existsSync(UPLOAD_DIR)) {
        fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }

    try {
        const form = formidable({
            maxFileSize: 10 * 1024 * 1024,
            uploadDir: UPLOAD_DIR,
            keepExtensions: true,
        });

        const [, files] = await form.parse(req);
        const uploaded = files.file?.[0];

        if (!uploaded) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        // Validate
        const validationError = FileProcessingService.validateFile(
            uploaded.mimetype || '',
            uploaded.size
        );
        if (validationError) {
            // Clean up the temp file
            fs.unlinkSync(uploaded.filepath);
            return res.status(400).json({ error: validationError });
        }

        // Rename to unique timestamped name
        const ext = path.extname(uploaded.originalFilename || 'file');
        const fileId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const newName = `${fileId}${ext}`;
        const newPath = path.join(UPLOAD_DIR, newName);
        fs.renameSync(uploaded.filepath, newPath);

        const fileUrl = `/uploads/${newName}`;

        // Process file content
        const processed = await FileProcessingService.processFile(
            newPath,
            uploaded.mimetype || '',
            uploaded.originalFilename || 'file',
            fileUrl,
            fileId
        );

        return res.status(200).json({
            success: true,
            file: {
                id: processed.id,
                filename: processed.originalName,
                url: processed.url,
                type: processed.category,
                extractedText: processed.extractedText,
                hasImage: processed.hasImage,
            },
        });
    } catch (err: any) {
        console.error('Upload error:', err);
        if (err.code === 1009) {
            return res.status(400).json({ error: 'File exceeds 10MB limit.' });
        }
        return res.status(500).json({ error: 'Upload failed. Please try again.' });
    }
}
