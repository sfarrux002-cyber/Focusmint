import { CATEGORIES, EXERCISES } from '@/lib/constants';
import type { WorkoutSubmitBody } from '@/lib/types';
import { validateWorkout } from '@/lib/workoutValidation';
import { ApiError, json, readJson, route } from '@/lib/server/http';
import { keys, kv, rateLimit } from '@/lib/server/kv';
import { store } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export const POST = route(async ({ user, tz, req }) => {
  if (!(await rateLimit('workout_submit', user.id, 15, 600))) {
    throw new ApiError(429, 'rate_limited', 'Too many workout submissions. Take a breather!');
  }

  const body = await readJson<WorkoutSubmitBody>(req, 128_000);
  const sessionId = String(body.sessionId ?? '').trim();
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(sessionId)) {
    throw new ApiError(400, 'invalid_session', 'Invalid workout session id.');
  }

  const verdict = validateWorkout(body.exercise, body.reps, body.durationMs);
  if (!verdict.ok) {
    throw new ApiError(422, verdict.code, verdict.message);
  }

  // Prevent replaying the same telemetry payload twice.
  const claimed = await kv().set(keys.workoutNonce(user.id, sessionId), 1, { ex: 86_400, nx: true });
  if (!claimed) {
    throw new ApiError(409, 'duplicate_session', 'This workout session was already credited.');
  }

  const spec = EXERCISES[body.exercise];
  const s = store();
  const taskId = await s.createTask(user.id, {
    category: 'workout',
    baseReward: CATEGORIES.workout.baseReward,
    metadata: {
      exercise: body.exercise,
      reps: body.reps.length,
      durationMs: Math.round(body.durationMs),
    },
  });

  const earned = await s.earn(user.id, {
    taskId,
    category: 'workout',
    baseReward: CATEGORIES.workout.baseReward,
    sourceMultiplier: 1,
    dailyCap: CATEGORIES.workout.dailyCap,
    description: `${CATEGORIES.workout.ledgerTitle} • ${spec.targetReps} ${spec.label}`,
    tz,
    metadata: { exercise: body.exercise, reps: body.reps.length },
  });

  return json(earned);
});
