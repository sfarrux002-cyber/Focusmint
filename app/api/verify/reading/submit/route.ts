import { CATEGORIES, READING } from '@/lib/constants';
import type { ReadingSubmitResponse } from '@/lib/types';
import { ApiError, json, readJson, route } from '@/lib/server/http';
import { keys, kv } from '@/lib/server/kv';
import { store } from '@/lib/server/store';
import type { StoredQuiz } from '../init/route';

export const dynamic = 'force-dynamic';

interface SubmitBody {
  taskId?: string;
  /** Answer index 0..3, or -1 if timed out */
  answers?: number[];
  /** Per-question elapsed ms reported by client */
  durationsMs?: number[];
}

export const POST = route(async ({ user, tz, req }) => {
  const body = await readJson<SubmitBody>(req, 32_000);
  const taskId = String(body.taskId ?? '');
  if (!taskId) throw new ApiError(400, 'missing_task', 'Missing quiz taskId.');

  const quiz = await kv().get<StoredQuiz>(keys.quiz(taskId));
  if (!quiz || quiz.userId !== user.id) {
    throw new ApiError(404, 'quiz_expired', 'This quiz session expired or was already submitted.');
  }
  // Single-use quiz token: delete immediately to prevent answer replay.
  await kv().del(keys.quiz(taskId));

  const answers = Array.isArray(body.answers) ? body.answers : [];
  if (answers.length !== READING.questionCount) {
    throw new ApiError(400, 'invalid_answers', `Expected ${READING.questionCount} answers.`);
  }

  // Server wall-clock check: total elapsed time cannot exceed 3 * 45s + 20s network grace.
  const maxWallMs = READING.questionCount * READING.secondsPerQuestion * 1000 + 20_000;
  const wallElapsed = Date.now() - quiz.issuedAt;
  const timedOutAll = wallElapsed > maxWallMs;

  const durations = Array.isArray(body.durationsMs) ? body.durationsMs : [];
  let score = 0;
  quiz.questions.forEach((q, i) => {
    const ans = Math.trunc(Number(answers[i]));
    const dur = Number(durations[i] ?? 0);
    const perQuestionTimeout = Number.isFinite(dur) && dur > (READING.secondsPerQuestion + 3) * 1000;
    if (!timedOutAll && !perQuestionTimeout && ans === q.correctIndex) {
      score += 1;
    }
  });

  const s = store();
  const correctIndexes = quiz.questions.map((q) => q.correctIndex);
  const explanations = quiz.questions.map((q) => q.explanation);

  if (score >= READING.passScore) {
    try {
      const earned = await s.earn(user.id, {
        taskId: quiz.taskId,
        category: 'reading',
        baseReward: CATEGORIES.reading.baseReward,
        sourceMultiplier: quiz.sourceMultiplier,
        dailyCap: CATEGORIES.reading.dailyCap,
        description: `${CATEGORIES.reading.ledgerTitle} • ${quiz.title}`,
        tz,
        metadata: { score, wordCount: quiz.wordCount },
      });
      const res: ReadingSubmitResponse = {
        passed: true,
        score,
        total: READING.questionCount,
        correctIndexes,
        explanations,
        credited: earned.credited,
        balance: earned.balance,
        cooldownUntil: null,
      };
      return json(res);
    } catch (err) {
      if (err instanceof Error && err.message === 'duplicate_content') {
        throw new ApiError(409, 'duplicate_content', 'Minutes were already claimed for these pages.');
      }
      throw err;
    }
  }

  // Failed (< 2/3): apply 10-minute reading quiz cooldown.
  const cooldownUntil = Date.now() + READING.failCooldownSecs * 1000;
  await kv().set(keys.readingCooldown(user.id), cooldownUntil, { ex: READING.failCooldownSecs });
  await s.finishTask(user.id, quiz.taskId, 'failed', { score, wallElapsed });
  const core = await s.getWalletCore(user.id);

  const res: ReadingSubmitResponse = {
    passed: false,
    score,
    total: READING.questionCount,
    correctIndexes,
    explanations,
    credited: 0,
    balance: core.balanceMins,
    cooldownUntil,
  };
  return json(res);
});
