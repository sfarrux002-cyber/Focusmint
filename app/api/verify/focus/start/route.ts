import { CATEGORIES, FOCUS, multipliedReward } from '@/lib/constants';
import { env } from '@/lib/server/env';
import { json, route } from '@/lib/server/http';
import { keys, kv } from '@/lib/server/kv';
import { store } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export interface ActiveFocusSession {
  taskId: string;
  userId: string;
  startedAt: number;
  durationSecs: number;
  requiredChecks: number;
}

export const POST = route(async ({ user }) => {
  const s = store();
  // If a prior focus session was dangling, forfeit it cleanly before starting a fresh one.
  const prev = await kv().get<ActiveFocusSession>(keys.focus(user.id));
  if (prev) {
    await kv().del(keys.focus(user.id));
    await s.finishTask(user.id, prev.taskId, 'forfeited', { reason: 'superseded' });
  }

  const durationSecs = env.focusDurationSecs;
  // Trigger a presence check every 5 minutes across the session (0 for sub-5-min dev overrides).
  const requiredChecks = Math.max(0, Math.floor((durationSecs - 30) / 300));

  const taskId = await s.createTask(user.id, {
    category: 'focus',
    baseReward: CATEGORIES.focus.baseReward,
    metadata: { durationSecs, requiredChecks },
  });

  const startedAt = Date.now();
  const session: ActiveFocusSession = {
    taskId,
    userId: user.id,
    startedAt,
    durationSecs,
    requiredChecks,
  };
  await kv().set(keys.focus(user.id), session, { ex: durationSecs + 900 });

  const core = await s.getWalletCore(user.id);
  return json({
    taskId,
    startedAt,
    durationSecs,
    maxHiddenMs: FOCUS.maxHiddenMs,
    presenceWindowMs: FOCUS.presenceWindowMs,
    requiredChecks,
    projectedReward: multipliedReward(CATEGORIES.focus.baseReward, core.streak.multiplier),
  });
});
