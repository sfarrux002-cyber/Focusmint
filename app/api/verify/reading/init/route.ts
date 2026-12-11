import { CATEGORIES, READING, SOURCE_MULTIPLIER, multipliedReward, type ReadingSource } from '@/lib/constants';
import type { ReadingInitResponse } from '@/lib/types';
import { hasGemini } from '@/lib/server/env';
import { analyzeReading, type ImagePart, type QuizQuestion } from '@/lib/server/gemini';
import { ApiError, json, readJson, route } from '@/lib/server/http';
import { keys, kv, rateLimit } from '@/lib/server/kv';
import { store } from '@/lib/server/store';
import { contentHash, countWords } from '@/lib/server/text';

export const dynamic = 'force-dynamic';

export interface StoredQuiz {
  userId: string;
  taskId: string;
  title: string;
  wordCount: number;
  contentHash: string;
  sourceMultiplier: number;
  questions: QuizQuestion[];
  issuedAt: number;
}

interface InitBody {
  images?: { mimeType?: string; data?: string }[];
  source?: ReadingSource;
}

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 4_500_000;

export const POST = route(async ({ user, req }) => {
  if (!(await rateLimit('reading_init', user.id, 10, 600))) {
    throw new ApiError(429, 'rate_limited', 'Too many OCR scans. Please wait a few minutes.');
  }

  const cooldownUntil = await kv().get<number>(keys.readingCooldown(user.id));
  if (cooldownUntil && cooldownUntil > Date.now()) {
    const secsLeft = Math.ceil((cooldownUntil - Date.now()) / 1000);
    throw new ApiError(429, 'quiz_cooldown', `Quiz cooldown active. Try again in ${Math.ceil(secsLeft / 60)}m.`, {
      cooldownUntil,
      secondsRemaining: secsLeft,
    });
  }

  const body = await readJson<InitBody>(req, 12_000_000);
  const rawImages = Array.isArray(body.images) ? body.images : [];
  if (rawImages.length === 0 || rawImages.length > READING.maxPages) {
    throw new ApiError(400, 'invalid_images', `Attach 1–${READING.maxPages} page photos.`);
  }

  const images: ImagePart[] = rawImages.map((img, idx) => {
    const mimeType = String(img?.mimeType ?? '');
    const raw = String(img?.data ?? '');
    const data = raw.includes(',') ? raw.split(',')[1] ?? '' : raw;
    if (!ALLOWED_MIMES.has(mimeType)) {
      throw new ApiError(400, 'invalid_mime', `Page ${idx + 1}: unsupported image type.`);
    }
    const approxBytes = Math.floor((data.length * 3) / 4);
    if (approxBytes < 200 || approxBytes > MAX_IMAGE_BYTES) {
      throw new ApiError(400, 'invalid_size', `Page ${idx + 1}: image size out of bounds.`);
    }
    return { mimeType, data };
  });

  const geminiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || '';
  if (!geminiKey) {
    throw new ApiError(
      500,
      'missing_gemini_api_key',
      'GEMINI_API_KEY is missing on the server. Set GEMINI_API_KEY in your environment variables.',
    );
  }

  const declaredSource: ReadingSource = body.source === 'digital' ? 'digital' : 'physical';
  let analysis;
  try {
    analysis = await analyzeReading(images);
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : String(err);
    throw new ApiError(502, 'gemini_api_error', `Gemini OCR/quiz generation failed: ${message}`, {
      details: message,
    });
  }

  if (!analysis.isReadingMaterial) {
    throw new ApiError(422, 'not_reading_material', analysis.rejectionReason || 'No readable passage detected in the photo(s).');
  }

  const wordCount = countWords(analysis.extractedText);
  if (wordCount < READING.minWords) {
    throw new ApiError(
      422,
      'too_few_words',
      `Detected ${wordCount} words — at least ${READING.minWords} readable words are required.`,
      { wordCount, minWords: READING.minWords },
    );
  }

  if (analysis.questions.length < READING.questionCount) {
    throw new ApiError(502, 'quiz_generation_failed', 'Could not generate 3 comprehension questions from this passage.');
  }

  const hash = contentHash(analysis.extractedText);
  const s = store();
  if (await s.hasPassedReadingHash(user.id, hash)) {
    throw new ApiError(409, 'duplicate_content', 'You already earned minutes from these exact pages. Scan a new passage!');
  }

  // Enforce digital 0.75x penalty if either user selected digital OR Gemini detected a screen capture.
  const effectiveSource: ReadingSource =
    declaredSource === 'digital' || analysis.detectedSource === 'digital_screen' ? 'digital' : 'physical';
  const sourceMultiplier = SOURCE_MULTIPLIER[effectiveSource];

  const core = await s.getWalletCore(user.id);
  const taskId = await s.createTask(user.id, {
    category: 'reading',
    baseReward: CATEGORIES.reading.baseReward,
    sourceMultiplier,
    contentHash: hash,
    metadata: {
      title: analysis.title,
      wordCount,
      detectedSource: analysis.detectedSource,
      effectiveSource,
      pages: images.length,
    },
  });

  const issuedAt = Date.now();
  const stored: StoredQuiz = {
    userId: user.id,
    taskId,
    title: analysis.title,
    wordCount,
    contentHash: hash,
    sourceMultiplier,
    questions: analysis.questions,
    issuedAt,
  };
  await kv().set(keys.quiz(taskId), stored, { ex: READING.quizTtlSecs });

  const payload: ReadingInitResponse = {
    taskId,
    title: analysis.title,
    wordCount,
    detectedSource: effectiveSource,
    sourceMultiplier,
    projectedReward: multipliedReward(CATEGORIES.reading.baseReward, core.streak.multiplier, sourceMultiplier),
    questions: analysis.questions.map((q) => ({ prompt: q.prompt, options: q.options })),
    secondsPerQuestion: READING.secondsPerQuestion,
    issuedAt,
    demo: !hasGemini,
  };
  return json(payload);
});
