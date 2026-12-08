'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  CameraOff,
  Check,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { broadcastWalletChange, useWallet } from '@/components/WalletProvider';
import { apiFetch } from '@/lib/apiClient';
import { CATEGORIES, EXERCISES, multipliedReward, type ExerciseId } from '@/lib/constants';
import { ExerciseStateMachine, SKELETON_EDGES, type PosePoint } from '@/lib/poseBiomechanics';
import type { EarnResult, RepTelemetry } from '@/lib/types';

const REP_RING_RADIUS = 52;
const REP_RING_CIRC = 2 * Math.PI * REP_RING_RADIUS; // 326.73
const DEFAULT_MODEL_URL =
  process.env.NEXT_PUBLIC_POSE_MODEL_URL ||
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

function playRepTone() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(988, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    window.setTimeout(() => void ctx.close(), 250);
  } catch {
    // Web Audio disabled or blocked
  }
}

function drawPoseOverlay(
  canvas: HTMLCanvasElement,
  landmarks: PosePoint[],
  angleVertices: [PosePoint, PosePoint, PosePoint] | null,
  metricLabel: string,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Mirror horizontally to match selfie camera preview
  const px = (p: PosePoint) => (1 - p.x) * w;
  const py = (p: PosePoint) => p.y * h;

  // Neon Electric Mint (#10B981) skeletal wireframe
  ctx.save();
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = '#10B981';
  ctx.shadowBlur = 8;

  for (const [aIdx, bIdx] of SKELETON_EDGES) {
    const a = landmarks[aIdx];
    const b = landmarks[bIdx];
    if (!a || !b) continue;
    if ((a.visibility ?? 1) < 0.35 || (b.visibility ?? 1) < 0.35) continue;
    ctx.beginPath();
    ctx.moveTo(px(a), py(a));
    ctx.lineTo(px(b), py(b));
    ctx.stroke();
  }
  ctx.restore();

  // Joint angle arc & readout badge
  if (angleVertices) {
    const [a, b, c] = angleVertices;
    const bx = px(b);
    const by = py(b);
    const startAng = Math.atan2(py(a) - by, px(a) - bx);
    const endAng = Math.atan2(py(c) - by, px(c) - bx);

    ctx.save();
    ctx.strokeStyle = '#6FFBBE';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(bx, by, 38, startAng, endAng, false);
    ctx.stroke();
    ctx.setLineDash([]);

    // Pill label next to active vertex
    const pillX = Math.min(w - 80, Math.max(16, bx + 22));
    const pillY = Math.min(h - 44, Math.max(16, by - 16));
    ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, 68, 30, 15);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#6FFBBE';
    ctx.font = '700 14px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(metricLabel, pillX + 34, pillY + 15);
    ctx.restore();
  }

  // Joint nodes
  ctx.save();
  ctx.fillStyle = '#6FFBBE';
  ctx.strokeStyle = '#090D16';
  ctx.lineWidth = 2;
  for (let i = 0; i < landmarks.length; i++) {
    if (i > 0 && i < 11) continue; // skip facial sub-landmarks for cleaner skeletal look
    const p = landmarks[i];
    if (!p || (p.visibility ?? 1) < 0.35) continue;
    ctx.beginPath();
    ctx.arc(px(p), py(p), i === 0 ? 7 : 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function WorkoutCounterInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { wallet, refresh } = useWallet();

  const rawEx = searchParams.get('exercise');
  const initialEx: ExerciseId =
    rawEx === 'pushup' || rawEx === 'jumping_jack' || rawEx === 'squat' ? rawEx : 'squat';

  const [exercise, setExercise] = useState<ExerciseId>(initialEx);
  const [reps, setReps] = useState<RepTelemetry[]>([]);
  const [metricLabel, setMetricLabel] = useState<string>('--°');
  const [coachCue, setCoachCue] = useState<string>('Initializing local MediaPipe PoseLandmarker...');
  const [audioOn, setAudioOn] = useState(true);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [completedResult, setCompletedResult] = useState<EarnResult | null>(null);
  const [submitErr, setSubmitErr] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioOnRef = useRef(true);
  const startTimeRef = useRef<number>(0);
  const sessionIdRef = useRef<string>(`wk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const submittedRef = useRef(false);

  useEffect(() => {
    audioOnRef.current = audioOn;
  }, [audioOn]);

  const spec = EXERCISES[exercise];
  const projectedReward = multipliedReward(CATEGORIES.workout.baseReward, wallet.streak.multiplier);

  const submitWorkout = useCallback(
    async (completedReps: RepTelemetry[]) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      setSubmitErr(null);
      try {
        const durationMs = Math.max(1000, performance.now() - startTimeRef.current);
        const res = await apiFetch<EarnResult>('/api/verify/workout', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sessionIdRef.current,
            exercise,
            reps: completedReps,
            durationMs,
          }),
        });
        setCompletedResult(res);
        await refresh();
        broadcastWalletChange();
      } catch (e) {
        submittedRef.current = false;
        setSubmitErr(e instanceof Error ? e.message : 'Workout telemetry verification failed.');
      } finally {
        setSubmitting(false);
      }
    },
    [exercise, refresh],
  );

  // Boot camera + MediaPipe PoseLandmarker (100% client-side WASM/WebGL)
  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let landmarker: { detectForVideo: (v: HTMLVideoElement, t: number) => { landmarks: PosePoint[][] }; close: () => void } | null = null;

    const machine = new ExerciseStateMachine(exercise);
    const recorded: RepTelemetry[] = [];
    setReps([]);
    submittedRef.current = false;
    sessionIdRef.current = `wk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setCompletedResult(null);
    setSubmitErr(null);

    async function boot() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Camera API is unavailable in this browser.');
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        setCameraDenied(false);
        setCameraError(null);

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        const visionModule = await import('@mediapipe/tasks-vision');
        const fileset = await visionModule.FilesetResolver.forVisionTasks('/mediapipe/wasm');
        if (cancelled) return;

        try {
          landmarker = await visionModule.PoseLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: DEFAULT_MODEL_URL, delegate: 'GPU' },
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: 0.5,
            minPosePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
        } catch {
          // Automatic CPU WASM fallback if WebGL delegate isn't supported
          landmarker = await visionModule.PoseLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: DEFAULT_MODEL_URL, delegate: 'CPU' },
            runningMode: 'VIDEO',
            numPoses: 1,
          });
        }

        if (cancelled) {
          landmarker.close();
          return;
        }

        setModelReady(true);
        startTimeRef.current = performance.now();
        setCoachCue(`Step into frame to begin ${EXERCISES[exercise].targetReps} ${EXERCISES[exercise].label}`);

        let lastVideoTime = -1;
        const loop = () => {
          if (cancelled) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && landmarker && video.readyState >= 2) {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth || 1280;
              canvas.height = video.videoHeight || 720;
            }
            if (video.currentTime !== lastVideoTime) {
              lastVideoTime = video.currentTime;
              const nowMs = performance.now();
              const res = landmarker.detectForVideo(video, nowMs);
              const pose = res.landmarks?.[0];
              if (pose && pose.length > 0) {
                const snap = machine.update(pose, nowMs - startTimeRef.current);
                setMetricLabel(snap.primaryMetricLabel);
                setCoachCue(snap.coachCue);
                drawPoseOverlay(canvas, pose, snap.angleVertices, snap.primaryMetricLabel);

                if (snap.repCompleted && recorded.length < EXERCISES[exercise].targetReps) {
                  recorded.push(snap.repCompleted);
                  const snapshotList = [...recorded];
                  setReps(snapshotList);
                  if (audioOnRef.current) playRepTone();
                  if (snapshotList.length >= EXERCISES[exercise].targetReps) {
                    void submitWorkout(snapshotList);
                    return;
                  }
                }
              } else {
                const ctx = canvas.getContext('2d');
                ctx?.clearRect(0, 0, canvas.width, canvas.height);
              }
            }
          }
          rafId = window.requestAnimationFrame(loop);
        };
        rafId = window.requestAnimationFrame(loop);
      } catch (err) {
        if (cancelled) return;
        const domErr = err as { name?: string; message?: string };
        if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
          setCameraDenied(true);
          setCoachCue('Camera permission denied — switch to Tab-Locked Focus below');
        } else {
          setCameraError(domErr?.message || 'Unable to start camera or pose model.');
        }
      }
    }

    void boot();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (landmarker) {
        try {
          landmarker.close();
        } catch {
          // ignore
        }
      }
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [exercise, submitWorkout]);

  const progressRatio = Math.min(1, reps.length / spec.targetReps);
  const dashOffset = REP_RING_CIRC * (1 - progressRatio);

  return (
    <main className="min-h-screen p-gutter-md flex flex-col">
      {/* Edge-to-Edge Camera Viewfinder Container */}
      <div className="relative flex-1 min-h-[760px] w-full rounded-xl overflow-hidden border border-outline-variant bg-surface-container">
        {/* Minimalist Dark Geometric Viewfinder Backdrop */}
        <div className="absolute inset-0 bg-surface" aria-hidden="true">
          <svg className="w-full h-full opacity-35" viewBox="0 0 1280 760" preserveAspectRatio="xMidYMid slice">
            <defs>
              <pattern id="cam-grid" width="64" height="64" patternUnits="userSpaceOnUse">
                <path d="M 64 0 L 0 0 0 64" fill="none" stroke="#1F2937" strokeWidth="1" />
              </pattern>
              <radialGradient id="cam-glow" cx="50%" cy="52%" r="48%">
                <stop offset="0%" stopColor="#121E18" stopOpacity="0.9" />
                <stop offset="100%" stopColor="#090D16" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="1280" height="760" fill="url(#cam-grid)" />
            <rect width="1280" height="760" fill="url(#cam-glow)" />
            <path
              d="M 180 140 L 180 100 L 220 100 M 1100 140 L 1100 100 L 1060 100 M 180 620 L 180 660 L 220 660 M 1100 620 L 1100 660 L 1060 660"
              fill="none"
              stroke="#434751"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </div>

        {/* Live mirrored webcam feed + Neon Mint skeleton overlay canvas */}
        <video
          ref={videoRef}
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover -scale-x-100"
        />
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full object-cover pointer-events-none" />

        {/* Top Left: Exit + Frosted Glass Privacy Badge + Exercise Switcher */}
        <div className="absolute top-gutter-lg left-gutter-lg z-10 flex flex-wrap items-center gap-gutter-sm pr-40">
          <Link
            href="/earn"
            aria-label="Exit workout"
            className="w-10 h-10 rounded-full bg-surface-container/80 backdrop-blur-md border border-outline-variant flex items-center justify-center text-on-surface hover:bg-surface-container transition-colors duration-state-change"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </Link>

          <div className="inline-flex items-center gap-gutter-sm px-gutter-md py-2 rounded-full bg-surface-container/80 backdrop-blur-md border border-outline-variant">
            <span className={`w-2 h-2 rounded-full ${modelReady ? 'bg-primary' : 'bg-secondary animate-pulse'}`} aria-hidden="true" />
            <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
            <span className="font-label text-label-sm text-on-surface">
              Local AI • Camera Never Leaves Device
            </span>
          </div>

          <div className="hidden md:inline-flex items-center gap-1 bg-surface-container/80 backdrop-blur-md border border-outline-variant rounded-full p-1">
            {(['squat', 'pushup', 'jumping_jack'] as const).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setExercise(id)}
                className={
                  exercise === id
                    ? 'px-3 py-1 rounded-full bg-primary-container border border-primary text-on-primary-container font-label text-label-sm'
                    : 'px-3 py-1 rounded-full text-on-surface-muted hover:text-on-surface font-label text-label-sm'
                }
              >
                {EXERCISES[id].targetReps} {EXERCISES[id].label}
              </button>
            ))}
          </div>
        </div>

        {/* Top Right: Floating Glassmorphic Rep Counter */}
        <div className="absolute top-gutter-lg right-gutter-lg z-10 bg-surface-container/80 backdrop-blur-md border border-primary/50 rounded-xl p-gutter-md flex flex-col items-center gap-1">
          <div className="relative w-32 h-32 flex items-center justify-center">
            <svg className="w-32 h-32 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r={REP_RING_RADIUS} fill="none" stroke="#181B25" strokeWidth="8" />
              <circle
                cx="60"
                cy="60"
                r={REP_RING_RADIUS}
                fill="none"
                stroke="#10B981"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={REP_RING_CIRC.toFixed(2)}
                strokeDashoffset={dashOffset.toFixed(2)}
                className="transition-all duration-state-change"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-mono-lg text-on-surface tabular-nums">
                {reps.length} / {spec.targetReps}
              </span>
              <span className="font-label text-label-sm text-primary">{spec.short}</span>
            </div>
          </div>
          <span className="font-mono text-mono-sm text-on-primary-container tabular-nums">
            Joint: {metricLabel} • +{projectedReward}m
          </span>
        </div>

        {/* Graceful Fallback Banner if Camera Permission Denied (NotAllowedError) */}
        {(cameraDenied || cameraError) && (
          <div className="absolute inset-0 z-20 flex items-center justify-center p-gutter-lg bg-surface/80 backdrop-blur-md">
            <div
              role="alert"
              className="max-w-md w-full bg-surface-container border border-secondary rounded-xl p-gutter-xl flex flex-col items-center text-center gap-gutter-md shadow-2xl"
            >
              <span className="w-14 h-14 rounded-full bg-secondary-container border border-secondary flex items-center justify-center text-secondary">
                <CameraOff className="w-7 h-7" aria-hidden="true" />
              </span>
              <div className="flex flex-col gap-gutter-xs">
                <h1 className="font-headline text-headline-md text-on-surface">
                  {cameraDenied ? 'Camera Permission Denied' : 'Camera Unavailable'}
                </h1>
                <p className="font-body text-body-md text-on-surface-muted">
                  {cameraDenied
                    ? 'Edge Pose Workout needs local camera access to count reps on-device (no video ever leaves your browser). You can enable camera access or switch to a Tab-Locked Focus sprint in 1 click.'
                    : cameraError}
                </p>
              </div>
              <Link
                href="/earn/focus"
                className="w-full py-3.5 px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-lg inline-flex items-center justify-center gap-gutter-sm hover:opacity-90 transition-opacity"
              >
                <LockKeyhole className="w-4 h-4" aria-hidden="true" />
                <span>Switch to 25-Min Tab-Locked Focus</span>
              </Link>
              <Link href="/earn" className="font-label text-label-sm text-on-surface-muted hover:text-on-surface">
                Back to Proof of Effort Hub
              </Link>
            </div>
          </div>
        )}

        {/* Workout Completed Celebration Overlay */}
        {(completedResult || submitting || submitErr) && (
          <div className="absolute inset-0 z-20 flex items-center justify-center p-gutter-lg bg-surface/80 backdrop-blur-md">
            <div className="max-w-md w-full bg-surface-container border border-primary rounded-xl p-gutter-xl flex flex-col items-center text-center gap-gutter-md shadow-2xl animate-surface-in">
              {submitting ? (
                <>
                  <LoaderCircle className="w-10 h-10 text-primary animate-spin" />
                  <h2 className="font-headline text-headline-md text-on-surface">
                    Verifying Kinematic Cadence...
                  </h2>
                </>
              ) : submitErr ? (
                <>
                  <h2 className="font-headline text-headline-md text-error">Verification Rejected</h2>
                  <p className="font-body text-body-md text-on-surface-muted">{submitErr}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitErr(null);
                      setReps([]);
                    }}
                    className="w-full py-3 rounded-full bg-primary text-on-primary font-label text-label-lg"
                  >
                    Try Set Again
                  </button>
                </>
              ) : (
                completedResult && (
                  <>
                    <span className="w-14 h-14 rounded-full bg-primary-container border border-primary flex items-center justify-center text-primary">
                      <Check className="w-7 h-7" />
                    </span>
                    <div className="flex flex-col gap-1">
                      <h2 className="font-headline text-headline-md text-on-surface">
                        +{completedResult.credited}m Added to Time Wallet!
                      </h2>
                      <p className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                        {spec.targetReps} {spec.label} verified • Balance: {completedResult.balance}m
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => router.push('/dashboard')}
                      className="w-full py-3.5 rounded-full bg-primary text-on-primary font-label text-label-lg hover:opacity-90"
                    >
                      Return to Wallet Dashboard
                    </button>
                  </>
                )
              )}
            </div>
          </div>
        )}

        {/* Bottom: Dynamic Form-Coach Pill Banner */}
        <div className="absolute bottom-gutter-lg inset-x-gutter-lg z-10 flex justify-center">
          <div className="inline-flex items-center gap-gutter-md px-gutter-lg py-3 rounded-full bg-surface-container/85 backdrop-blur-md border border-primary/60 shadow-lg max-w-full">
            <span className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center shrink-0">
              <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
            </span>
            <span className="font-title text-title-md text-on-surface truncate">{coachCue}</span>
            <button
              type="button"
              onClick={() => setAudioOn((v) => !v)}
              aria-label="Toggle audio cue"
              aria-pressed={audioOn}
              className="w-9 h-9 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center text-primary hover:bg-primary-container transition-colors duration-state-change shrink-0"
            >
              {audioOn ? (
                <Volume2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <VolumeX className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function WorkoutPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-surface" />}>
      <WorkoutCounterInner />
    </Suspense>
  );
}
