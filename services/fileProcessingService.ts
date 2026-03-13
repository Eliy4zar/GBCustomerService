import fs from 'fs';
import path from 'path';
import OpenAI from 'openai';

const ALLOWED_TYPES: Record<string, string> = {
    'image/jpeg': 'image',
    'image/png': 'image',
    'image/webp': 'image',
    'application/pdf': 'pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'excel',
    'application/vnd.ms-excel': 'excel',
    'text/csv': 'csv',
};

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const TEXT_CAP = 8000;

export interface ProcessedFile {
    id: string;
    originalName: string;
    savedPath: string;
    url: string;
    category: string; // 'image' | 'pdf' | 'excel' | 'csv'
    mimeType: string;
    extractedText: string | null;
    hasImage: boolean;
}

export class FileProcessingService {
    static validateFile(mimetype: string, size: number): string | null {
        if (!ALLOWED_TYPES[mimetype]) {
            return `File type "${mimetype}" is not supported. Allowed: JPEG, PNG, WebP, PDF, XLSX, XLS, CSV.`;
        }
        if (size > MAX_FILE_SIZE) {
            return `File exceeds 10MB limit (${(size / 1024 / 1024).toFixed(1)}MB).`;
        }
        return null;
    }

    static async processFile(filePath: string, mimetype: string, originalName: string, savedUrl: string, fileId: string): Promise<ProcessedFile> {
        const category = ALLOWED_TYPES[mimetype] || 'unknown';
        let extractedText: string | null = null;

        if (category === 'image') {
            extractedText = await this.processImage(filePath);
        } else if (category === 'pdf') {
            extractedText = await this.processPdf(filePath);
        } else if (category === 'excel' || category === 'csv') {
            extractedText = await this.processSpreadsheet(filePath);
        }

        return {
            id: fileId,
            originalName,
            savedPath: filePath,
            url: savedUrl,
            category,
            mimeType: mimetype,
            extractedText,
            hasImage: category === 'image',
        };
    }

    private static async processImage(filePath: string): Promise<string | null> {
        try {
            const openai = new OpenAI();
            const imageBuffer = fs.readFileSync(filePath);
            const base64 = imageBuffer.toString('base64');
            const ext = path.extname(filePath).toLowerCase();
            const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';

            const response = await openai.chat.completions.create({
                model: 'gpt-4o-mini',
                max_tokens: 1000,
                messages: [
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'text',
                                text: 'Describe this image in detail. If it shows a vehicle, describe its condition, any visible damage, make/model if identifiable, and registration plate if visible. If it shows a document, extract key information.',
                            },
                            {
                                type: 'image_url',
                                image_url: { url: `data:${mime};base64,${base64}` },
                            },
                        ],
                    },
                ],
            });

            return response.choices[0]?.message?.content || null;
        } catch (err) {
            console.error('Image processing error:', err);
            return '[Image analysis unavailable]';
        }
    }

    private static async processPdf(filePath: string): Promise<string | null> {
        try {
            const { PDFParse } = await import('pdf-parse');
            const buffer = fs.readFileSync(filePath);
            const parser = new PDFParse({ data: new Uint8Array(buffer) });
            const result = await parser.getText();
            await parser.destroy();
            const text = result.text?.trim() || '';
            return text.length > TEXT_CAP ? text.slice(0, TEXT_CAP) + '\n...[truncated]' : text || null;
        } catch (err) {
            console.error('PDF processing error:', err);
            return '[PDF text extraction failed]';
        }
    }

    private static async processSpreadsheet(filePath: string): Promise<string | null> {
        try {
            const XLSX = await import('xlsx');
            const workbook = XLSX.readFile(filePath);
            const parts: string[] = [];

            for (const sheetName of workbook.SheetNames) {
                const sheet = workbook.Sheets[sheetName];
                const csv = XLSX.utils.sheet_to_csv(sheet);
                parts.push(`--- Sheet: ${sheetName} ---\n${csv}`);
            }

            const combined = parts.join('\n\n');
            return combined.length > TEXT_CAP ? combined.slice(0, TEXT_CAP) + '\n...[truncated]' : combined || null;
        } catch (err) {
            console.error('Spreadsheet processing error:', err);
            return '[Spreadsheet parsing failed]';
        }
    }
}
