import 'server-only';
import { CATEGORIES, WALLET_CAP_MINS, type EarnCategory } from '../constants';
import type { WalletSnapshot } from '../types';
import type { AuthedUser } from './auth';
import { services } from './env';
import { remainingMs, settleIfStale } from './spend';
import { store } from './store';
import { addDays, localDate } from './time';

export async function buildSnapshot(user: AuthedUser, tz: string, historyDays = 30): Promise<WalletSnapshot> {
  const active = await settleIfStale(user.id);
  const s = store();
  const since = new Date(Date.now() - historyDays * 86_400_000).toISOString();
  const [core, transactions] = await Promise.all([s.getWalletCore(user.id), s.listTransactions(user.id, since, 500)]);

  const today = localDate(tz);
  const totals: Record<EarnCategory, number> = { reading: 0, workout: 0, focus: 0 };
  for (const t of transactions) {
    if (t.kind !== 'earn') continue;
    if (!(t.category in totals)) continue;
    if (localDate(tz, new Date(t.createdAt)) !== today) continue;
    totals[t.category as EarnCategory] += t.deltaMins;
  }

  // A streak is only "live" if the user was active today or yesterday.
  const streakAlive =
    core.streak.lastActiveDate === today || core.streak.lastActiveDate === addDays(today, -1);
  const streak = streakAlive ? core.streak : { days: 0, multiplier: 1, lastActiveDate: core.streak.lastActiveDate };

  return {
    mode: user.demo ? 'demo' : 'live',
    userId: user.id,
    balanceMins: core.balanceMins,
    capMins: WALLET_CAP_MINS,
    streak,
    today: totals,
    dailyCaps: {
      reading: CATEGORIES.reading.dailyCap,
      workout: CATEGORIES.workout.dailyCap,
      focus: CATEGORIES.focus.dailyCap,
    },
    transactions,
    activeSpend: active ? { ...active, remainingMs: remainingMs(active) } : null,
    serverNow: Date.now(),
    services: services(),
  };
}
