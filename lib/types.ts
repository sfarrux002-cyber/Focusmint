import type { EarnCategory, ExerciseId, SpendPlatform, TxCategory, TxKind } from './constants';

export interface Transaction {
  id: string;
  kind: TxKind;
  category: TxCategory;
  deltaMins: number;
  multiplier: number;
  balanceAfter: number;
  description: string;
  createdAt: string; // ISO
}

export interface StreakInfo {
  days: number;
  multiplier: number;
  lastActiveDate: string | null;
}

export interface SpendSession {
  id: string;
  userId: string;
  platform: SpendPlatform;
  reservedMins: number;
  startedAt: number; // epoch ms (server clock)
  expiresAt: number; // epoch ms
  lastHeartbeatAt: number;
  label?: string;
}

export interface WalletSnapshot {
  mode: 'demo' | 'live';
  userId: string;
  balanceMins: number;
  capMins: number;
  streak: StreakInfo;
  today: Record<EarnCategory, number>;
  dailyCaps: Record<EarnCategory, number>;
  transactions: Transaction[];
  activeSpend: (SpendSession & { remainingMs: number }) | null;
  serverNow: number;
  services: { database: 'supabase' | 'memory'; cache: 'upstash' | 'memory'; ai: 'gemini' | 'demo' };
}

export interface EarnResult {
  credited: number;
  reward: number;
  balance: number;
  streakDays: number;
  multiplier: number;
  capped: boolean;
}

export interface QuizQuestionPublic {
  prompt: string;
  options: string[];
}

export interface ReadingInitResponse {
  taskId: string;
  title: string;
  wordCount: number;
  detectedSource: 'physical' | 'digital';
  sourceMultiplier: number;
  projectedReward: number;
  questions: QuizQuestionPublic[];
  secondsPerQuestion: number;
  issuedAt: number;
  demo: boolean;
}

export interface ReadingSubmitResponse {
  passed: boolean;
  score: number;
  total: number;
  correctIndexes: number[];
  explanations: string[];
  credited: number;
  balance: number;
  cooldownUntil: number | null;
}

export interface RepTelemetry {
  /** ms since workout start at the moment the rep completed */
  t: number;
  /** extreme joint angle (deg) at the bottom of the rep, or spread ratio for jacks */
  peak: number;
  /** angle (deg) at top of rep / closing ratio for jacks */
  top: number;
  /** torso plank angle for push-ups */
  plank?: number;
}

export interface WorkoutSubmitBody {
  sessionId: string;
  exercise: ExerciseId;
  reps: RepTelemetry[];
  durationMs: number;
}
