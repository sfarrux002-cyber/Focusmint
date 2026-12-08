import type { SpendPlatform } from '@/lib/constants';
import { ApiError, json, readJson, route } from '@/lib/server/http';
import { remainingMs, settleIfStale, settleSpendSession, startSpendSession } from '@/lib/server/spend';

export const dynamic = 'force-dynamic';

const PLATFORMS = new Set<SpendPlatform>(['youtube', 'instagram', 'tiktok']);

interface StartBody {
  platform?: SpendPlatform;
  minutes?: number;
  label?: string;
}

export const POST = route(async ({ user, req }) => {
  const body = await readJson<StartBody>(req, 8_000);
  const platform: SpendPlatform = PLATFORMS.has(body.platform as SpendPlatform) ? (body.platform as SpendPlatform) : 'youtube';
  const requested = Math.trunc(Number(body.minutes ?? 15));
  if (!Number.isFinite(requested) || requested < 1 || requested > 180) {
    throw new ApiError(400, 'invalid_minutes', 'Choose between 1 and 180 minutes.');
  }

  // If another spend session is still open, settle & refund its unused whole minutes first.
  const existing = await settleIfStale(user.id);
  if (existing) {
    await settleSpendSession(user.id, existing, Date.now(), 'stopped');
  }

  const { session, balance } = await startSpendSession(
    user.id,
    platform,
    requested,
    body.label ? String(body.label).slice(0, 100) : undefined,
  );
  if (!session) {
    throw new ApiError(402, 'insufficient_balance', 'Your Time Wallet is at 0m. Complete a quick proof of effort first!', {
      balance: 0,
    });
  }

  return json({
    session: { ...session, remainingMs: remainingMs(session) },
    balance,
    serverNow: Date.now(),
  });
});
