import 'server-only';
import type { EarnCategory, TxCategory } from '../../constants';
import type { EarnResult, StreakInfo, Transaction } from '../../types';

export interface CreateTaskInput {
  category: EarnCategory;
  baseReward: number;
  sourceMultiplier?: number;
  contentHash?: string | null;
  metadata?: Record<string, unknown>;
}

export interface EarnInput {
  taskId: string | null;
  category: EarnCategory;
  baseReward: number;
  sourceMultiplier: number;
  dailyCap: number;
  description: string;
  tz: string;
  metadata?: Record<string, unknown>;
}

export interface LedgerInput {
  mins: number;
  category: TxCategory;
  description: string;
  metadata?: Record<string, unknown>;
}

export interface WalletCore {
  balanceMins: number;
  streak: StreakInfo;
}

/**
 * Persistence contract. Implemented by Supabase (live) and an in-memory
 * store (demo). All balance mutations MUST be atomic per user.
 */
export interface Store {
  readonly kind: 'supabase' | 'memory';
  getWalletCore(userId: string): Promise<WalletCore>;
  listTransactions(userId: string, sinceIso: string, limit: number): Promise<Transaction[]>;
  createTask(userId: string, input: CreateTaskInput): Promise<string>;
  finishTask(userId: string, taskId: string, status: 'failed' | 'forfeited' | 'expired', metadata?: Record<string, unknown>): Promise<void>;
  hasPassedReadingHash(userId: string, hash: string): Promise<boolean>;
  earn(userId: string, input: EarnInput): Promise<EarnResult>;
  spend(userId: string, input: LedgerInput): Promise<{ debited: number; balance: number }>;
  refund(userId: string, input: LedgerInput): Promise<{ credited: number; balance: number }>;
}
