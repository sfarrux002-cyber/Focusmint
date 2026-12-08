import 'server-only';
import { randomUUID } from 'node:crypto';
import { SPEND, type SpendPlatform } from '../constants';
import type { SpendSession } from '../types';
import { keys, kv } from './kv';
import { store } from './store';

export const PLATFORM_LABEL: Record<SpendPlatform, string> = {
  youtube: 'YouTube Distraction-Free Portal',
  instagram: 'Instagram Companion Session',
  tiktok: 'TikTok Companion Session',
};

const SESSION_TTL_SECS = 4 * 60 * 60;

export function remainingMs(s: SpendSession, now = Date.now()) {
  return Math.max(0, s.expiresAt - now);
}

/** Whole minutes that were reserved but not consumed. */
export function refundableMins(s: SpendSession, at: number) {
  return Math.floor(remainingMs(s, at) / 60_000);
}

export async function getSpendSession(userId: string) {
  return kv().get<SpendSession>(keys.spend(userId));
}

export async function startSpendSession(userId: string, platform: SpendPlatform, requestedMins: number, label?: string) {
  const { debited, balance } = await store().spend(userId, {
    mins: requestedMins,
    category: platform,
    description: PLATFORM_LABEL[platform],
    metadata: { label },
  });
  if (debited <= 0) return { session: null, balance };
  const now = Date.now();
  const session: SpendSession = {
    id: randomUUID(),
    userId,
    platform,
    reservedMins: debited,
    startedAt: now,
    expiresAt: now + debited * 60_000,
    lastHeartbeatAt: now,
    label,
  };
  await kv().set(keys.spend(userId), session, { ex: SESSION_TTL_SECS });
  return { session, balance };
}

/** Close a session and refund unused whole minutes measured at `at` (server wall clock). */
export async function settleSpendSession(userId: string, session: SpendSession, at: number, reason: 'stopped' | 'stale') {
  await kv().del(keys.spend(userId));
  const mins = refundableMins(session, at);
  if (mins <= 0) {
    const core = await store().getWalletCore(userId);
    return { refunded: 0, balance: core.balanceMins };
  }
  const { credited, balance } = await store().refund(userId, {
    mins,
    category: session.platform,
    description: reason === 'stopped' ? `Stop & Save • ${PLATFORM_LABEL[session.platform]}` : `Auto-refund • ${PLATFORM_LABEL[session.platform]}`,
    metadata: { sessionId: session.id, reason },
  });
  return { refunded: credited, balance };
}

/**
 * If the user closed the tab mid-session, heartbeats stop. Settle such sessions,
 * refunding minutes from the last heartbeat onward so nobody loses time unfairly.
 */
export async function settleIfStale(userId: string) {
  const s = await getSpendSession(userId);
  if (!s) return null;
  const now = Date.now();
  if (now >= s.expiresAt) {
    await kv().del(keys.spend(userId));
    return null;
  }
  if (now - s.lastHeartbeatAt > SPEND.staleAfterMs) {
    await settleSpendSession(userId, s, s.lastHeartbeatAt, 'stale');
    return null;
  }
  return s;
}
