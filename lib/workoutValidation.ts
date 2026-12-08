import { EXERCISES, POSE_THRESHOLDS, type ExerciseId } from './constants';
import type { RepTelemetry } from './types';

export type WorkoutVerdict = { ok: true } | { ok: false; code: string; message: string };

const MAX_SESSION_MS = 20 * 60_000;

function stdev(xs: number[]) {
  if (xs.length < 2) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1));
}

/**
 * Server-side kinematic plausibility check for on-device rep telemetry.
 * The camera feed never leaves the device; instead the client submits per-rep
 * timestamps and extreme joint angles which must be physiologically consistent.
 */
export function validateWorkout(exercise: ExerciseId, reps: RepTelemetry[], durationMs: number): WorkoutVerdict {
  const spec = EXERCISES[exercise];
  if (!spec) return { ok: false, code: 'invalid_exercise', message: 'Unknown exercise.' };
  if (!Array.isArray(reps)) return { ok: false, code: 'invalid_payload', message: 'Missing rep telemetry.' };
  if (reps.length < spec.targetReps) {
    return { ok: false, code: 'incomplete', message: `Only ${reps.length}/${spec.targetReps} reps recorded.` };
  }
  if (reps.length > spec.targetReps * 2) return { ok: false, code: 'implausible', message: 'Too many reps reported.' };
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_SESSION_MS) {
    return { ok: false, code: 'implausible', message: 'Session duration out of range.' };
  }

  const intervals: number[] = [];
  let prev = 0;
  for (let i = 0; i < reps.length; i++) {
    const r = reps[i];
    if (!r || !Number.isFinite(r.t) || !Number.isFinite(r.peak) || !Number.isFinite(r.top)) {
      return { ok: false, code: 'invalid_payload', message: `Rep ${i + 1} telemetry is malformed.` };
    }
    const gap = r.t - prev;
    if (gap < spec.minRepIntervalMs) {
      return {
        ok: false,
        code: 'cadence_too_fast',
        message: `Rep ${i + 1} came ${Math.round(gap)}ms after the previous one (min ${spec.minRepIntervalMs}ms).`,
      };
    }
    if (i > 0) intervals.push(gap);
    prev = r.t;

    if (exercise === 'squat') {
      const th = POSE_THRESHOLDS.squat;
      if (r.peak >= th.bottomKneeMax || r.top <= th.topKneeMin) {
        return { ok: false, code: 'range_of_motion', message: `Rep ${i + 1} did not reach full squat depth/extension.` };
      }
    } else if (exercise === 'pushup') {
      const th = POSE_THRESHOLDS.pushup;
      if (r.peak >= th.bottomElbowMax || r.top <= th.topElbowMin) {
        return { ok: false, code: 'range_of_motion', message: `Rep ${i + 1} did not reach full push-up depth/lockout.` };
      }
      if (!Number.isFinite(r.plank) || (r.plank as number) <= th.plankMin) {
        return { ok: false, code: 'form', message: `Rep ${i + 1} broke plank alignment.` };
      }
    } else {
      const th = POSE_THRESHOLDS.jumping_jack;
      if (r.peak <= th.spreadRatioMin || r.top >= th.closedRatioMax) {
        return { ok: false, code: 'range_of_motion', message: `Rep ${i + 1} did not open/close fully.` };
      }
    }
  }
  if (prev > durationMs + 2000) return { ok: false, code: 'implausible', message: 'Rep timestamps exceed session length.' };

  // Humans are not metronomes: perfectly uniform cadence + identical angles indicates scripted telemetry.
  if (intervals.length >= 5) {
    const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    if (stdev(intervals) / mean < 0.015) {
      return { ok: false, code: 'synthetic', message: 'Rep cadence is unnaturally uniform.' };
    }
    if (stdev(reps.map((r) => r.peak)) < 0.05) {
      return { ok: false, code: 'synthetic', message: 'Joint angles are unnaturally identical.' };
    }
  }
  return { ok: true };
}
