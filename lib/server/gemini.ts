import 'server-only';
import { GoogleGenAI, Type } from '@google/genai';
import { READING } from '../constants';
import { env, hasGemini } from './env';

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
function ai() {
  if (!client) client = new GoogleGenAI({ apiKey: env.geminiKey });
  return client;
}

export async function analyzeReading(images: ImagePart[]): Promise<ReadingAnalysis> {
  if (!hasGemini) return demoAnalysis();

  const response = await ai().models.generateContent({
    model: env.geminiModel,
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
  if (!raw) throw new Error('gemini_empty_response');
  const parsed = JSON.parse(raw) as ReadingAnalysis;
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

/** Deterministic fallback so the full flow is testable without a Gemini key. */
function demoAnalysis(): ReadingAnalysis {
  const passage = `A system is an interconnected set of elements that is coherently organized in a way that achieves something.
A stock is the foundation of any system: it is the memory of the history of changing flows within the system. Stocks change over
time through the actions of flows. Inflows fill a stock and outflows drain it. When a stock grows, the growth itself can feed
back to increase the inflow even further. This is a reinforcing feedback loop: each increase in the stock compounds future
inflows in the same direction, which is why populations, savings accounts and rumours can grow exponentially. Balancing
feedback loops do the opposite. They are goal-seeking structures that oppose whatever direction of change is imposed on the
system, pushing the stock toward a target level, as a thermostat does with room temperature. Because information about the
stock takes time to arrive and decisions take time to act, balancing loops with delays commonly overshoot and oscillate around
their goals. Understanding which loop dominates at a given moment explains much of a system's behaviour over time, and the
leverage points that change that dominance are often counter-intuitive and far from the visible symptoms of a problem.`;
  return {
    isReadingMaterial: true,
    rejectionReason: '',
    detectedSource: 'physical_book',
    title: 'Thinking in Systems (demo passage)',
    extractedText: `${passage} [demo:${Date.now()}]`,
    questions: [
      {
        prompt: 'According to the passage, why do reinforcing loops accelerate system behaviour over time?',
        options: [
          'They introduce external delays that dampen any initial oscillation.',
          'Each increase in the stock compounds future inflows in the same direction.',
          'They cap resource consumption automatically once a threshold is met.',
          'They eliminate outflows completely during periods of high demand.',
        ],
        correctIndex: 1,
        explanation: 'The text says growth feeds back to increase inflow further, compounding in the same direction.',
      },
      {
        prompt: 'What causes balancing loops to overshoot and oscillate around their goals?',
        options: [
          'Their inflows are always larger than their outflows.',
          'They have no target level to seek.',
          'Delays in information and in acting on decisions.',
          'Reinforcing loops cancel them out completely.',
        ],
        correctIndex: 2,
        explanation: 'The passage attributes oscillation to delays in information arriving and decisions taking effect.',
      },
      {
        prompt: 'How does the passage describe a stock?',
        options: [
          'The memory of the history of changing flows within the system.',
          'A leverage point that is always close to visible symptoms.',
          'A temporary flow that disappears when inflows stop.',
          'A goal-seeking structure that opposes change.',
        ],
        correctIndex: 0,
        explanation: 'A stock is called “the memory of the history of changing flows within the system”.',
      },
    ],
  };
}
