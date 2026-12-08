/**
 * FocusMint economy constants — single source of truth shared by
 * client UI (reward previews) and server verification (credit math).
 */

export const WALLET_CAP_MINS = 180;

export type EarnCategory = 'reading' | 'workout' | 'focus';
export type SpendPlatform = 'youtube' | 'instagram' | 'tiktok';
export type TxCategory = EarnCategory | SpendPlatform | 'system';
export type TxKind = 'earn' | 'spend' | 'refund' | 'adjustment';

export const CATEGORIES: Record<
  EarnCategory,
  { label: string; baseReward: number; dailyCap: number; ledgerTitle: string }
> = {
  reading: { label: 'Reading', baseReward: 20, dailyCap: 60, ledgerTitle: 'Proof of Knowledge' },
  workout: { label: 'Workout', baseReward: 10, dailyCap: 30, ledgerTitle: 'Edge Pose Workout' },
  focus: { label: 'Focus', baseReward: 15, dailyCap: 60, ledgerTitle: 'Tab-Locked Focus' },
};

export const SOURCE_MULTIPLIER = { physical: 1.0, digital: 0.75 } as const;
export type ReadingSource = keyof typeof SOURCE_MULTIPLIER;

export type ExerciseId = 'squat' | 'pushup' | 'jumping_jack';

export const EXERCISES: Record<
  ExerciseId,
  { label: string; short: string; targetReps: number; minRepIntervalMs: number }
> = {
  squat: { label: 'Squats', short: 'SQUATS', targetReps: 20, minRepIntervalMs: 900 },
  pushup: { label: 'Push-ups', short: 'PUSH-UPS', targetReps: 15, minRepIntervalMs: 900 },
  jumping_jack: { label: 'Jumping Jacks', short: 'JACKS', targetReps: 40, minRepIntervalMs: 450 },
};

/** Biomechanical thresholds (degrees / ratios) shared by client state machine + server validation. */
export const POSE_THRESHOLDS = {
  squat: { bottomKneeMax: 95, topKneeMin: 160 },
  pushup: { bottomElbowMax: 90, topElbowMin: 160, plankMin: 155 },
  jumping_jack: { spreadRatioMin: 1.6, closedRatioMax: 1.2 },
} as const;

export const READING = {
  minWords: 120,
  maxPages: 3,
  questionCount: 3,
  passScore: 2,
  secondsPerQuestion: 45,
  failCooldownSecs: 10 * 60,
  quizTtlSecs: 15 * 60,
} as const;

export const FOCUS = {
  /** Server may override via FOCUS_DURATION_SECONDS for local testing. */
  defaultDurationSecs: 25 * 60,
  maxHiddenMs: 3000,
  presenceChecks: 4, // every 5 minutes of a 25-minute session (5, 10, 15, 20)
  presenceWindowMs: 15_000,
} as const;

export const SPEND = {
  heartbeatMs: 15_000,
  /** Sessions with no heartbeat for this long are auto-settled (remaining minutes refunded). */
  staleAfterMs: 60_000,
  presets: [5, 15, 30] as const,
} as const;

/** Streak tiers → multiplier. 7 days ⇒ 1.25x (matches design). */
export function streakMultiplier(days: number): number {
  if (days >= 30) return 1.5;
  if (days >= 14) return 1.4;
  if (days >= 7) return 1.25;
  if (days >= 3) return 1.1;
  return 1.0;
}

export function multipliedReward(baseReward: number, streakMult: number, sourceMult = 1): number {
  return Math.floor(baseReward * sourceMult * streakMult);
}

export function formatMultiplier(m: number): string {
  return `${m.toFixed(2).replace(/0$/, '')}x`;
}
