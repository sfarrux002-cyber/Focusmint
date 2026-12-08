import { CATEGORIES, FOCUS } from '@/lib/constants';
import { ApiError, json, readJson, route } from '@/lib/server/http';
import { keys, kv } from '@/lib/server/kv';
import { store } from '@/lib/server/store';
import type { ActiveFocusSession } from '../start/route';

export const dynamic = 'force-dynamic';

interface CompleteBody {
  taskId?: string;
  outcome?: 'complete' | 'forfeit';
  forfeitReason?: string;
  maxHiddenMs?: number;
  confirmedChecks?: number;
}

export const POST = route(async ({ user, tz, req }) => {
  const body = await readJson<CompleteBody>(req, 16_000);
  const session = await kv().get<ActiveFocusSession>(keys.focus(user.id));
  if (!session || (body.taskId && body.taskId !== session.taskId)) {
    throw new ApiError(404, 'focus_not_found', 'No active focus session found.');
  }
  await kv().del(keys.focus(user.id));

  const s = store();
  if (body.outcome === 'forfeit') {
    await s.finishTask(user.id, session.taskId, 'forfeited', {
      reason: String(body.forfeitReason ?? 'tab_hidden').slice(0, 80),
      elapsedMs: Date.now() - session.startedAt,
    });
    const core = await s.getWalletCore(user.id);
    return json({ forfeited: true, credited: 0, balance: core.balanceMins });
  }

  // Server wall-clock check: allow 3s early tolerance for clock skew, max +15m stale limit.
  const wallElapsedMs = Date.now() - session.startedAt;
  const requiredMs = session.durationSecs * 1000 - 3000;
  if (wallElapsedMs < requiredMs) {
    await s.finishTask(user.id, session.taskId, 'failed', { reason: 'premature_complete', wallElapsedMs });
    throw new ApiError(422, 'premature_complete', 'Focus timer has not elapsed on the server clock yet.');
  }

  const maxHiddenMs = Number(body.maxHiddenMs ?? 0);
  if (!Number.isFinite(maxHiddenMs) || maxHiddenMs > FOCUS.maxHiddenMs) {
    await s.finishTask(user.id, session.taskId, 'forfeited', { reason: 'tab_hidden_exceeded', maxHiddenMs });
    throw new ApiError(422, 'tab_forfeited', 'Session forfeited because the tab was hidden for more than 3 seconds.');
  }

  const confirmed = Math.trunc(Number(body.confirmedChecks ?? 0));
  if (confirmed < session.requiredChecks) {
    await s.finishTask(user.id, session.taskId, 'forfeited', {
      reason: 'missed_presence_check',
      confirmed,
      required: session.requiredChecks,
    });
    throw new ApiError(422, 'presence_forfeited', 'Session forfeited due to missed anti-idle presence check.');
  }

  const earned = await s.earn(user.id, {
    taskId: session.taskId,
    category: 'focus',
    baseReward: CATEGORIES.focus.baseReward,
    sourceMultiplier: 1,
    dailyCap: CATEGORIES.focus.dailyCap,
    description: `${CATEGORIES.focus.ledgerTitle} • Deep Work Sprint`,
    tz,
    metadata: { durationSecs: session.durationSecs, confirmedChecks: confirmed },
  });

  return json({ forfeited: false, ...earned });
});
