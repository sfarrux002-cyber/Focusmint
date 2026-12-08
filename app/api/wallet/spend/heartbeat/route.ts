import { ApiError, json, readJson, route } from '@/lib/server/http';
import { keys, kv } from '@/lib/server/kv';
import { getSpendSession, remainingMs, settleSpendSession } from '@/lib/server/spend';
import { store } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

interface HeartbeatBody {
  sessionId?: string;
  action?: 'tick' | 'stop';
}

export const POST = route(async ({ user, req }) => {
  const body = await readJson<HeartbeatBody>(req, 8_000);
  const action = body.action === 'stop' ? 'stop' : 'tick';
  const session = await getSpendSession(user.id);
  const now = Date.now();

  if (!session || (body.sessionId && session.id !== body.sessionId)) {
    if (action === 'stop') {
      const core = await store().getWalletCore(user.id);
      return json({ active: false, expired: false, refunded: 0, balance: core.balanceMins, remainingMs: 0, serverNow: now });
    }
    throw new ApiError(404, 'spend_not_found', 'No active spend session.');
  }

  // Session naturally hit 00:00
  if (now >= session.expiresAt) {
    await kv().del(keys.spend(user.id));
    const core = await store().getWalletCore(user.id);
    return json({
      active: false,
      expired: true,
      refunded: 0,
      balance: core.balanceMins,
      remainingMs: 0,
      serverNow: now,
    });
  }

  if (action === 'stop') {
    const { refunded, balance } = await settleSpendSession(user.id, session, now, 'stopped');
    return json({
      active: false,
      expired: false,
      refunded,
      balance,
      remainingMs: 0,
      serverNow: now,
    });
  }

  const updated = { ...session, lastHeartbeatAt: now };
  await kv().set(keys.spend(user.id), updated, { ex: 4 * 60 * 60 });
  const core = await store().getWalletCore(user.id);

  return json({
    active: true,
    expired: false,
    refunded: 0,
    balance: core.balanceMins,
    session: { ...updated, remainingMs: remainingMs(updated, now) },
    remainingMs: remainingMs(updated, now),
    serverNow: now,
  });
});
