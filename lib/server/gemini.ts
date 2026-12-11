import 'server-only';
import { GoogleGenAI, Type } from '@google/genai';
import { READING } from '../constants';
import { env } from './env';

export interface QuizQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface ReadingAnalysis {
  isReadingMaterial: boolean;
  rejectionReason: string;
  detectedSource: 'physical_book' | 'handwritten_notes' | 'digital_screen' | 'printed_document' | 'other';
  title: string;
  extractedText: string;
  questions: QuizQuestion[];
}

export interface ImagePart {
  mimeType: string;
  data: string; // base64 (no data: prefix)
}

/** Structured Output schema — Gemini is constrained to return exactly this JSON shape. */
const responseSchema = {
  type: Type.OBJECT,
  properties: {
    isReadingMaterial: {
      type: Type.BOOLEAN,
      description: 'True only if the images show pages of prose text (book, notes, article) that a person could have read.',
    },
    rejectionReason: {
      type: Type.STRING,
      description: 'If isReadingMaterial is false, a short user-facing reason. Otherwise an empty string.',
    },
    detectedSource: {
      type: Type.STRING,
      enum: ['physical_book', 'handwritten_notes', 'digital_screen', 'printed_document', 'other'],
      description: 'digital_screen if the photo shows a monitor, phone, tablet or e-reader screen (moire, pixels, bezels, UI chrome).',
    },
    title: { type: Type.STRING, description: 'Best-guess book/article/topic title, max 60 chars.' },
    extractedText: {
      type: Type.STRING,
      description: 'Verbatim OCR transcription of all readable body text across every page, in reading order. No commentary.',
    },
    questions: {
      type: Type.ARRAY,
      minItems: String(READING.questionCount),
      maxItems: String(READING.questionCount),
      items: {
        type: Type.OBJECT,
        properties: {
          prompt: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            minItems: '4',
            maxItems: '4',
          },
          correctIndex: { type: Type.INTEGER, minimum: 0, maximum: 3 },
          explanation: { type: Type.STRING, description: 'One sentence citing the passage.' },
        },
        required: ['prompt', 'options', 'correctIndex', 'explanation'],
        propertyOrdering: ['prompt', 'options', 'correctIndex', 'explanation'],
      },
    },
  },
  required: ['isReadingMaterial', 'rejectionReason', 'detectedSource', 'title', 'extractedText', 'questions'],
  propertyOrdering: ['isReadingMaterial', 'rejectionReason', 'detectedSource', 'title', 'extractedText', 'questions'],
};

const SYSTEM_INSTRUCTION = `You are FocusMint's "Proof of Knowledge" verifier.
1. Transcribe (OCR) every page image verbatim into extractedText.
2. Decide whether the images genuinely show reading material; reject blank pages, covers only, screenshots of quizzes, or non-text photos.
3. Classify the capture medium in detectedSource.
4. Write exactly ${READING.questionCount} multiple-choice comprehension questions that can ONLY be answered by someone who actually read this specific text:
   - test understanding of ideas, causes, comparisons or arguments — never trivial word-matching, page numbers or formatting;
   - 4 plausible options each, exactly one correct; vary the position of the correct answer;
   - questions must be answerable within 45 seconds.
Respond with JSON only.`;

let client: GoogleGenAI | null = null;
let clientKey = '';
function ai(apiKey: string) {
  if (!client || clientKey !== apiKey) {
    client = new GoogleGenAI({ apiKey });
    clientKey = apiKey;
  }
  return client;
}

function stripMarkdownFences(raw: string): string {
  let text = raw.trim();
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced?.[1]) {
    text = fenced[1].trim();
  } else {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  return text;
}

function parseGeminiJson(raw: string): ReadingAnalysis {
  const cleaned = stripMarkdownFences(raw);
  try {
    return JSON.parse(cleaned) as ReadingAnalysis;
  } catch (firstErr) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as ReadingAnalysis;
      } catch {
        // fall through to throw descriptive error
      }
    }
    const reason = firstErr instanceof Error ? firstErr.message : 'Invalid JSON syntax';
    throw new Error(`Gemini returned malformed JSON (${reason}).`);
  }
}

export async function analyzeReading(images: ImagePart[]): Promise<ReadingAnalysis> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || env.geminiKey;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing on the server.');
  }

  const model = process.env.GEMINI_MODEL?.trim() || env.geminiModel || 'gemini-2.5-flash';

  const response = await ai(apiKey).models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          { text: `Analyse these ${images.length} page photo(s) and produce the quiz.` },
          ...images.map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.data } })),
        ],
      },
    ],
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema,
      temperature: 0.4,
      maxOutputTokens: 8192,
    },
  });

  const raw = response.text;
  if (!raw || !raw.trim()) {
    throw new Error('Gemini returned an empty response.');
  }
  const parsed = parseGeminiJson(raw);
  return sanitize(parsed);
}

function sanitize(a: ReadingAnalysis): ReadingAnalysis {
  const questions = (a.questions ?? [])
    .filter((q) => q && typeof q.prompt === 'string' && Array.isArray(q.options) && q.options.length === 4)
    .slice(0, READING.questionCount)
    .map((q) => ({
      prompt: q.prompt.trim().slice(0, 400),
      options: q.options.map((o) => String(o).trim().slice(0, 240)),
      correctIndex: Math.min(3, Math.max(0, Math.trunc(Number(q.correctIndex)))),
      explanation: String(q.explanation ?? '').slice(0, 400),
    }));
  return {
    isReadingMaterial: Boolean(a.isReadingMaterial),
    rejectionReason: String(a.rejectionReason ?? ''),
    detectedSource: a.detectedSource ?? 'other',
    title: String(a.title ?? 'Untitled reading').slice(0, 60),
    extractedText: String(a.extractedText ?? ''),
    questions,
  };
}
