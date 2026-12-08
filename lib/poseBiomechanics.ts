import { EXERCISES, POSE_THRESHOLDS, type ExerciseId } from '@/lib/constants';
import type { RepTelemetry } from '@/lib/types';

export interface PosePoint {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

/** MediaPipe 33-landmark indices */
export const LM = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

export const SKELETON_EDGES: [number, number][] = [
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.LEFT_KNEE, LM.LEFT_ANKLE],
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  [LM.RIGHT_KNEE, LM.RIGHT_ANKLE],
];

/** Angle ABC (at vertex B) in degrees [0..180]. */
export function jointAngleDeg(a: PosePoint, b: PosePoint, c: PosePoint): number {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const dot = abx * cbx + aby * cby;
  const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
  if (mag < 1e-6) return 180;
  const cos = Math.min(1, Math.max(-1, dot / mag));
  return (Math.acos(cos) * 180) / Math.PI;
}

function visible(p: PosePoint | undefined, min = 0.45): p is PosePoint {
  return Boolean(p && (p.visibility === undefined || p.visibility >= min));
}

export interface BiomechSnapshot {
  primaryMetricLabel: string;
  angleVertices: [PosePoint, PosePoint, PosePoint] | null;
  angleValue: number | null;
  coachCue: string;
  inBottomPhase: boolean;
  repCompleted: RepTelemetry | null;
}

export class ExerciseStateMachine {
  private phase: 'top' | 'bottom' = 'top';
  private extremePeak: number | null = null;
  private minPlank = 180;
  private lastRepMs = 0;

  constructor(public readonly exercise: ExerciseId) {}

  reset() {
    this.phase = 'top';
    this.extremePeak = null;
    this.minPlank = 180;
    this.lastRepMs = 0;
  }

  update(landmarks: PosePoint[], elapsedMs: number): BiomechSnapshot {
    if (this.exercise === 'squat') return this.updateSquat(landmarks, elapsedMs);
    if (this.exercise === 'pushup') return this.updatePushup(landmarks, elapsedMs);
    return this.updateJumpingJack(landmarks, elapsedMs);
  }

  private updateSquat(lm: PosePoint[], elapsedMs: number): BiomechSnapshot {
    const lOk = visible(lm[LM.LEFT_HIP]) && visible(lm[LM.LEFT_KNEE]) && visible(lm[LM.LEFT_ANKLE]);
    const rOk = visible(lm[LM.RIGHT_HIP]) && visible(lm[LM.RIGHT_KNEE]) && visible(lm[LM.RIGHT_ANKLE]);

    if (!lOk && !rOk) {
      return {
        primaryMetricLabel: '--°',
        angleVertices: null,
        angleValue: null,
        coachCue: 'Step back so hips, knees & ankles are visible',
        inBottomPhase: this.phase === 'bottom',
        repCompleted: null,
      };
    }

    // Pick whichever side has higher aggregate visibility (or average if both clear)
    const lVis = (lm[LM.LEFT_HIP]?.visibility ?? 0) + (lm[LM.LEFT_KNEE]?.visibility ?? 0) + (lm[LM.LEFT_ANKLE]?.visibility ?? 0);
    const rVis = (lm[LM.RIGHT_HIP]?.visibility ?? 0) + (lm[LM.RIGHT_KNEE]?.visibility ?? 0) + (lm[LM.RIGHT_ANKLE]?.visibility ?? 0);
    const useRight = rOk && (!lOk || rVis >= lVis);

    const hip = lm[useRight ? LM.RIGHT_HIP : LM.LEFT_HIP];
    const knee = lm[useRight ? LM.RIGHT_KNEE : LM.LEFT_KNEE];
    const ankle = lm[useRight ? LM.RIGHT_ANKLE : LM.LEFT_ANKLE];
    const angle = jointAngleDeg(hip, knee, ankle);

    const th = POSE_THRESHOLDS.squat;
    let repCompleted: RepTelemetry | null = null;
    let cue = 'Lower hips until knee angle drops below 95°';

    if (angle < th.bottomKneeMax) {
      this.phase = 'bottom';
      this.extremePeak = this.extremePeak === null ? angle : Math.min(this.extremePeak, angle);
      cue = 'Great depth! Extend hips to complete rep';
    } else if (this.phase === 'bottom') {
      this.extremePeak = this.extremePeak === null ? angle : Math.min(this.extremePeak, angle);
      if (angle > th.topKneeMin) {
        const gap = elapsedMs - this.lastRepMs;
        if (gap >= EXERCISES.squat.minRepIntervalMs && this.extremePeak < th.bottomKneeMax) {
          repCompleted = {
            t: Math.round(elapsedMs),
            peak: Number(this.extremePeak.toFixed(1)),
            top: Number(angle.toFixed(1)),
          };
          this.lastRepMs = elapsedMs;
          cue = 'Rep locked in! Descend for next squat';
        } else {
          cue = 'Controlled tempo — avoid bouncing';
        }
        this.phase = 'top';
        this.extremePeak = null;
      } else {
        cue = 'Drive all the way up (>160° knee extension)';
      }
    }

    return {
      primaryMetricLabel: `${Math.round(angle)}°`,
      angleVertices: [hip, knee, ankle],
      angleValue: angle,
      coachCue: cue,
      inBottomPhase: this.phase === 'bottom',
      repCompleted,
    };
  }

  private updatePushup(lm: PosePoint[], elapsedMs: number): BiomechSnapshot {
    const lOk =
      visible(lm[LM.LEFT_SHOULDER]) &&
      visible(lm[LM.LEFT_ELBOW]) &&
      visible(lm[LM.LEFT_WRIST]) &&
      visible(lm[LM.LEFT_HIP]) &&
      visible(lm[LM.LEFT_ANKLE], 0.35);
    const rOk =
      visible(lm[LM.RIGHT_SHOULDER]) &&
      visible(lm[LM.RIGHT_ELBOW]) &&
      visible(lm[LM.RIGHT_WRIST]) &&
      visible(lm[LM.RIGHT_HIP]) &&
      visible(lm[LM.RIGHT_ANKLE], 0.35);

    if (!lOk && !rOk) {
      return {
        primaryMetricLabel: '--°',
        angleVertices: null,
        angleValue: null,
        coachCue: 'Frame full side profile (shoulders to ankles)',
        inBottomPhase: this.phase === 'bottom',
        repCompleted: null,
      };
    }

    const lVis = (lm[LM.LEFT_SHOULDER]?.visibility ?? 0) + (lm[LM.LEFT_ELBOW]?.visibility ?? 0);
    const rVis = (lm[LM.RIGHT_SHOULDER]?.visibility ?? 0) + (lm[LM.RIGHT_ELBOW]?.visibility ?? 0);
    const useRight = rOk && (!lOk || rVis >= lVis);

    const shoulder = lm[useRight ? LM.RIGHT_SHOULDER : LM.LEFT_SHOULDER];
    const elbow = lm[useRight ? LM.RIGHT_ELBOW : LM.LEFT_ELBOW];
    const wrist = lm[useRight ? LM.RIGHT_WRIST : LM.LEFT_WRIST];
    const hip = lm[useRight ? LM.RIGHT_HIP : LM.LEFT_HIP];
    const ankle = lm[useRight ? LM.RIGHT_ANKLE : LM.LEFT_ANKLE];

    const elbowAngle = jointAngleDeg(shoulder, elbow, wrist);
    const plankAngle = jointAngleDeg(shoulder, hip, ankle);
    const th = POSE_THRESHOLDS.pushup;

    let repCompleted: RepTelemetry | null = null;
    let cue = plankAngle <= th.plankMin ? 'Brace core — keep torso plank > 155°' : 'Lower chest until elbows bend < 90°';

    if (elbowAngle < th.bottomElbowMax && plankAngle > th.plankMin) {
      this.phase = 'bottom';
      this.extremePeak = this.extremePeak === null ? elbowAngle : Math.min(this.extremePeak, elbowAngle);
      this.minPlank = Math.min(this.minPlank, plankAngle);
      cue = 'Solid depth! Press up to full lockout (>160°)';
    } else if (this.phase === 'bottom') {
      this.minPlank = Math.min(this.minPlank, plankAngle);
      if (elbowAngle > th.topElbowMin) {
        const gap = elapsedMs - this.lastRepMs;
        const plankValid = Math.max(plankAngle, this.minPlank) > th.plankMin;
        if (gap >= EXERCISES.pushup.minRepIntervalMs && this.extremePeak !== null && plankValid) {
          repCompleted = {
            t: Math.round(elapsedMs),
            peak: Number(this.extremePeak.toFixed(1)),
            top: Number(elbowAngle.toFixed(1)),
            plank: Number(Math.max(plankAngle, this.minPlank).toFixed(1)),
          };
          this.lastRepMs = elapsedMs;
          cue = 'Clean push-up! Maintain rigid plank';
        } else {
          cue = plankValid ? 'Steady cadence — control the descent' : 'Keep hips aligned with shoulders & ankles';
        }
        this.phase = 'top';
        this.extremePeak = null;
        this.minPlank = 180;
      } else {
        cue = 'Press all the way up to lock elbows';
      }
    }

    return {
      primaryMetricLabel: `${Math.round(elbowAngle)}°`,
      angleVertices: [shoulder, elbow, wrist],
      angleValue: elbowAngle,
      coachCue: cue,
      inBottomPhase: this.phase === 'bottom',
      repCompleted,
    };
  }

  private updateJumpingJack(lm: PosePoint[], elapsedMs: number): BiomechSnapshot {
    const nose = lm[LM.NOSE];
    const ls = lm[LM.LEFT_SHOULDER];
    const rs = lm[LM.RIGHT_SHOULDER];
    const lw = lm[LM.LEFT_WRIST];
    const rw = lm[LM.RIGHT_WRIST];
    const la = lm[LM.LEFT_ANKLE];
    const ra = lm[LM.RIGHT_ANKLE];

    const allVis = visible(nose) && visible(ls) && visible(rs) && visible(lw) && visible(rw) && visible(la, 0.35) && visible(ra, 0.35);
    if (!allVis) {
      return {
        primaryMetricLabel: '--x',
        angleVertices: null,
        angleValue: null,
        coachCue: 'Step back so full body (hands to ankles) fits in frame',
        inBottomPhase: this.phase === 'bottom',
        repCompleted: null,
      };
    }

    const shoulderWidth = Math.max(0.04, Math.hypot(ls.x - rs.x, ls.y - rs.y));
    const ankleSpread = Math.hypot(la.x - ra.x, la.y - ra.y);
    const spreadRatio = ankleSpread / shoulderWidth;
    // Normalized y increases downward: wrist above nose means wrist.y < nose.y
    const wristsAboveNose = lw.y < nose.y && rw.y < nose.y;
    const wristsDown = lw.y > ls.y && rw.y > rs.y;

    const th = POSE_THRESHOLDS.jumping_jack;
    let repCompleted: RepTelemetry | null = null;
    let cue = 'Jump wide (>1.6x stance) & clap hands above head';

    if (wristsAboveNose && spreadRatio > th.spreadRatioMin) {
      this.phase = 'bottom'; // "open" peak phase
      this.extremePeak = this.extremePeak === null ? spreadRatio : Math.max(this.extremePeak, spreadRatio);
      cue = 'Peak reached! Bring feet together & arms down';
    } else if (this.phase === 'bottom') {
      this.extremePeak = this.extremePeak === null ? spreadRatio : Math.max(this.extremePeak, spreadRatio);
      if (wristsDown && spreadRatio < th.closedRatioMax) {
        const gap = elapsedMs - this.lastRepMs;
        if (gap >= EXERCISES.jumping_jack.minRepIntervalMs && this.extremePeak !== null) {
          repCompleted = {
            t: Math.round(elapsedMs),
            peak: Number(this.extremePeak.toFixed(2)),
            top: Number(spreadRatio.toFixed(2)),
          };
          this.lastRepMs = elapsedMs;
          cue = 'Rep counted! Keep the rhythm going';
        }
        this.phase = 'top';
        this.extremePeak = null;
      } else {
        cue = 'Return feet together & lower hands to sides';
      }
    }

    return {
      primaryMetricLabel: `${spreadRatio.toFixed(1)}x`,
      angleVertices: [ls, nose, rs],
      angleValue: null,
      coachCue: cue,
      inBottomPhase: this.phase === 'bottom',
      repCompleted,
    };
  }
}
