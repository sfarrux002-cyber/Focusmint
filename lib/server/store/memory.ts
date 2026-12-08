import 'server-only';
import { randomUUID } from 'node:crypto';
import { WALLET_CAP_MINS, streakMultiplier, type EarnCategory, type TxCategory, type TxKind } from '../../constants';
import type { EarnResult, Transaction } from '../../types';
import { addDays, localDate } from '../time';
import type { CreateTaskInput, EarnInput, LedgerInput, Store, WalletCore } from './types';

interface MemTask {
  id: string;
  userId: string;
  category: EarnCategory;
  status: 'pending' | 'passed' | 'failed' | 'forfeited' | 'expired';
  baseReward: number;
  sourceMultiplier: number;
  contentHash: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  completedAt: string | null;
  rewardMins: number | null;
}

interface MemUser {
  balance: number;
  streakDays: number;
  longestDays: number;
  lastActiveDate: string | null;
  multiplier: number;
  txs: Transaction[];
  tasks: MemTask[];
}

const g = globalThis as unknown as { __fmMemDB?: Map<string, MemUser> };
const db = (g.__fmMemDB ??= new Map<string, MemUser>());

/** Seed a believable week of history so every screen is populated on first run. */
function seedUser(): MemUser {
  const now = Date.now();
  const MIN = 60_000;
  const DAY = 86_400_000;
  type Seed = [offsetMs: number, kind: TxKind, category: TxCategory, delta: number, mult: number, description: string];
  const seeds: Seed[] = [
    [18 * MIN, 'earn', 'reading', 25, 1.25, 'Proof of Knowledge • Thinking in Systems'],
    [64 * MIN, 'spend', 'youtube', -15, 1, 'YouTube Distraction-Free Portal'],
    [131 * MIN, 'earn', 'workout', 12, 1.25, 'Edge Pose Workout • 20 Squats'],
    [178 * MIN, 'earn', 'focus', 18, 1.25, 'Tab-Locked Focus • Deep Work Sprint'],
  ];
  // Six prior days of activity: [reading, workout, focus, spent]
  const history: [number, number, number, number][] = [
    [25, 12, 18, 32],
    [25, 12, 18, 48],
    [25, 0, 18, 42],
    [25, 12, 18, 45],
    [25, 0, 18, 25],
    [25, 12, 18, 38],
  ];
  history.forEach(([r, w, f, s], i) => {
    const base = (i + 1) * DAY;
    if (r) seeds.push([base + 30 * MIN, 'earn', 'reading', r, 1.25, 'Proof of Knowledge • Reading']);
    if (w) seeds.push([base + 95 * MIN, 'earn', 'workout', w, 1.25, 'Edge Pose Workout • 20 Squats']);
    if (f) seeds.push([base + 160 * MIN, 'earn', 'focus', f, 1.25, 'Tab-Locked Focus • Deep Work']);
    if (s) seeds.push([base + 240 * MIN, 'spend', i % 2 ? 'instagram' : 'youtube', -s, 1, i % 2 ? 'Instagram Companion Session' : 'YouTube Distraction-Free Portal']);
  });

  const balance = 55;
  const chronological = seeds.sort((a, b) => b[0] - a[0]); // oldest first
  const total = chronological.reduce((acc, s) => acc + s[3], 0);
  let running = Math.max(0, balance - total);
  const txs: Transaction[] = chronological.map(([offset, kind, category, delta, mult, description]) => {
    running = Math.min(WALLET_CAP_MINS, Math.max(0, running + delta));
    return {
      id: randomUUID(),
      kind,
      category,
      deltaMins: delta,
      multiplier: mult,
      balanceAfter: running,
      description,
      createdAt: new Date(now - offset).toISOString(),
    };
  });

  return {
    balance,
    streakDays: 7,
    longestDays: 12,
    lastActiveDate: localDate('UTC', now),
    multiplier: streakMultiplier(7),
    txs: txs.reverse(), // newest first
    tasks: [],
  };
}

function user(userId: string): MemUser {
  let u = db.get(userId);
  if (!u) {
    u = seedUser();
    db.set(userId, u);
  }
  return u;
}

function pushTx(u: MemUser, kind: TxKind, category: TxCategory, delta: number, mult: number, description: string) {
  u.balance = Math.min(WALLET_CAP_MINS, Math.max(0, u.balance + delta));
  u.txs.unshift({
    id: randomUUID(),
    kind,
    category,
    deltaMins: delta,
    multiplier: mult,
    balanceAfter: u.balance,
    description,
    createdAt: new Date().toISOString(),
  });
  if (u.txs.length > 2000) u.txs.length = 2000;
}

/**
 * Demo store. Node's single-threaded event loop makes each method (which has
 * no awaits between read and write) atomic — the in-memory equivalent of
 * SELECT ... FOR UPDATE.
 */
export const memoryStore: Store = {
  kind: 'memory',

  async getWalletCore(userId): Promise<WalletCore> {
    const u = user(userId);
    return {
      balanceMins: u.balance,
      streak: { days: u.streakDays, multiplier: u.multiplier, lastActiveDate: u.lastActiveDate },
    };
  },

  async listTransactions(userId, sinceIso, limit) {
    return user(userId)
      .txs.filter((t) => t.createdAt >= sinceIso)
      .slice(0, limit);
  },

  async createTask(userId, input: CreateTaskInput) {
    const u = user(userId);
    const id = randomUUID();
    u.tasks.unshift({
      id,
      userId,
      category: input.category,
      status: 'pending',
      baseReward: input.baseReward,
      sourceMultiplier: input.sourceMultiplier ?? 1,
      contentHash: input.contentHash ?? null,
      metadata: input.metadata ?? {},
      createdAt: new Date().toISOString(),
      completedAt: null,
      rewardMins: null,
    });
    if (u.tasks.length > 500) u.tasks.length = 500;
    return id;
  },

  async finishTask(userId, taskId, status, metadata) {
    const t = user(userId).tasks.find((x) => x.id === taskId);
    if (t && t.status === 'pending') {
      t.status = status;
      t.completedAt = new Date().toISOString();
      if (metadata) t.metadata = { ...t.metadata, ...metadata };
    }
  },

  async hasPassedReadingHash(userId, hash) {
    return user(userId).tasks.some((t) => t.category === 'reading' && t.status === 'passed' && t.contentHash === hash);
  },

  async earn(userId, input: EarnInput): Promise<EarnResult> {
    const u = user(userId);
    const today = localDate(input.tz);

    if (input.taskId) {
      const task = u.tasks.find((t) => t.id === input.taskId);
      if (
        task?.category === 'reading' &&
        task.contentHash &&
        u.tasks.some((t) => t.id !== task.id && t.status === 'passed' && t.contentHash === task.contentHash)
      ) {
        throw new Error('duplicate_content');
      }
    }

    let days: number;
    if (u.lastActiveDate === today) days = Math.max(u.streakDays, 1);
    else if (u.lastActiveDate === addDays(today, -1)) days = u.streakDays + 1;
    else days = 1;
    const mult = streakMultiplier(days);
    const reward = Math.floor(input.baseReward * input.sourceMultiplier * mult);

    const earnedToday = u.txs
      .filter((t) => t.kind === 'earn' && t.category === input.category && localDate(input.tz, new Date(t.createdAt)) === today)
      .reduce((acc, t) => acc + t.deltaMins, 0);
    const credit = Math.max(0, Math.min(reward, input.dailyCap - earnedToday, WALLET_CAP_MINS - u.balance));

    u.streakDays = days;
    u.longestDays = Math.max(u.longestDays, days);
    u.lastActiveDate = today;
    u.multiplier = mult;
    if (credit > 0) pushTx(u, 'earn', input.category, credit, mult, input.description);

    if (input.taskId) {
      const t = u.tasks.find((x) => x.id === input.taskId);
      if (t) {
        t.status = 'passed';
        t.rewardMins = credit;
        t.completedAt = new Date().toISOString();
      }
    }
    return { credited: credit, reward, balance: u.balance, streakDays: days, multiplier: mult, capped: credit < reward };
  },

  async spend(userId, input: LedgerInput) {
    const u = user(userId);
    const debit = Math.max(0, Math.min(input.mins, u.balance));
    if (debit > 0) pushTx(u, 'spend', input.category, -debit, 1, input.description);
    return { debited: debit, balance: u.balance };
  },

  async refund(userId, input: LedgerInput) {
    const u = user(userId);
    const credit = Math.max(0, Math.min(input.mins, WALLET_CAP_MINS - u.balance));
    if (credit > 0) pushTx(u, 'refund', input.category, credit, 1, input.description);
    return { credited: credit, balance: u.balance };
  },
};
