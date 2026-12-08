'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, CircleX, Info, LockKeyhole, Pointer } from 'lucide-react';
import { broadcastWalletChange, useWallet } from '@/components/WalletProvider';
import { apiFetch } from '@/lib/apiClient';
import { CATEGORIES, FOCUS, multipliedReward } from '@/lib/constants';
import type { EarnResult } from '@/lib/types';

const RING_RADIUS = 124;
const RING_CIRC = 2 * Math.PI * RING_RADIUS; // 779.11

interface FocusStartResponse {
  taskId: string;
  startedAt: number;
  durationSecs: number;
  maxHiddenMs: number;
  presenceWindowMs: number;
  requiredChecks: number;
  projectedReward: number;
}

function formatMMSS(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function FocusTimerPage() {
  const router = useRouter();
  const { wallet, refresh } = useWallet();

  const [session, setSession] = useState<FocusStartResponse | null>(null);
  const [remainingSecs, setRemainingSecs] = useState<number>(FOCUS.defaultDurationSecs);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [presenceDueAt, setPresenceDueAt] = useState<number | null>(null);
  const [presenceCountdown, setPresenceCountdown] = useState<number>(15);
  const [confirmedChecks, setConfirmedChecks] = useState<number>(0);

  const [forfeitedReason, setForfeitedReason] = useState<string | null>(null);
  const [completedResult, setCompletedResult] = useState<EarnResult | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const clientStartMsRef = useRef<number>(0);
  const hiddenSinceRef = useRef<number | null>(null);
  const maxHiddenMsRef = useRef<number>(0);
  const hiddenTimeoutRef = useRef<number | null>(null);
  const triggeredMilestonesRef = useRef<Set<number>>(new Set());
  const confirmedChecksRef = useRef<number>(0);
  const settledRef = useRef<boolean>(false);
  const sessionRef = useRef<FocusStartResponse | null>(null);

  const projectedReward =
    session?.projectedReward ?? multipliedReward(CATEGORIES.focus.baseReward, wallet.streak.multiplier);

  const forfeitSession = useCallback(async (reason: string) => {
    if (settledRef.current) return;
    settledRef.current = true;
    setForfeitedReason(reason);
    setPresenceDueAt(null);
    const active = sessionRef.current;
    if (!active) return;
    try {
      await apiFetch('/api/verify/focus/complete', {
        method: 'POST',
        body: JSON.stringify({
          taskId: active.taskId,
          outcome: 'forfeit',
          forfeitReason: reason,
        }),
      });
    } catch {
      // ignore cleanup failures
    }
  }, []);

  const completeSession = useCallback(async () => {
    if (settledRef.current) return;
    const active = sessionRef.current;
    if (!active) return;
    settledRef.current = true;
    try {
      const res = await apiFetch<EarnResult & { forfeited: boolean }>('/api/verify/focus/complete', {
        method: 'POST',
        body: JSON.stringify({
          taskId: active.taskId,
          outcome: 'complete',
          maxHiddenMs: Math.round(maxHiddenMsRef.current),
          confirmedChecks: confirmedChecksRef.current,
        }),
      });
      setCompletedResult(res);
      await refresh();
      broadcastWalletChange();
    } catch (e) {
      setForfeitedReason(e instanceof Error ? e.message : 'Focus completion verification failed.');
    }
  }, [refresh]);

  const startFreshSession = useCallback(async () => {
    settledRef.current = false;
    maxHiddenMsRef.current = 0;
    hiddenSinceRef.current = null;
    triggeredMilestonesRef.current = new Set();
    confirmedChecksRef.current = 0;
    setConfirmedChecks(0);
    setPresenceDueAt(null);
    setForfeitedReason(null);
    setCompletedResult(null);
    setBootError(null);

    try {
      const res = await apiFetch<FocusStartResponse>('/api/verify/focus/start', {
        method: 'POST',
      });
      sessionRef.current = res;
      clientStartMsRef.current = Date.now();
      setSession(res);
      setRemainingSecs(res.durationSecs);
    } catch (e) {
      setBootError(e instanceof Error ? e.message : 'Unable to start focus session.');
    }
  }, []);

  useEffect(() => {
    void startFreshSession();
  }, [startFreshSession]);

  // Screen Wake Lock API (navigator.wakeLock)
  useEffect(() => {
    if (!session || forfeitedReason || completedResult) return;
    let sentinel: WakeLockSentinel | null = null;
    let active = true;

    async function acquireWakeLock() {
      try {
        if ('wakeLock' in navigator && navigator.wakeLock) {
          sentinel = await navigator.wakeLock.request('screen');
          if (active) setWakeLockActive(true);
          sentinel.addEventListener('release', () => {
            if (active) setWakeLockActive(false);
          });
        }
      } catch {
        if (active) setWakeLockActive(false);
      }
    }
    void acquireWakeLock();

    return () => {
      active = false;
      if (sentinel) void sentinel.release().catch(() => undefined);
    };
  }, [session, forfeitedReason, completedResult]);

  // Page Visibility API: forfeit immediately if hidden > 3,000 ms
  useEffect(() => {
    if (!session || forfeitedReason || completedResult) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        hiddenSinceRef.current = performance.now();
        hiddenTimeoutRef.current = window.setTimeout(() => {
          maxHiddenMsRef.current = FOCUS.maxHiddenMs + 100;
          void forfeitSession('Tab remained hidden or minimized for longer than 3 seconds.');
        }, FOCUS.maxHiddenMs);
      } else {
        if (hiddenTimeoutRef.current !== null) {
          window.clearTimeout(hiddenTimeoutRef.current);
          hiddenTimeoutRef.current = null;
        }
        if (hiddenSinceRef.current !== null) {
          const hiddenDuration = performance.now() - hiddenSinceRef.current;
          hiddenSinceRef.current = null;
          maxHiddenMsRef.current = Math.max(maxHiddenMsRef.current, hiddenDuration);
          if (hiddenDuration > FOCUS.maxHiddenMs) {
            void forfeitSession('Tab remained hidden or minimized for longer than 3 seconds.');
          }
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (hiddenTimeoutRef.current !== null) window.clearTimeout(hiddenTimeoutRef.current);
    };
  }, [session, forfeitedReason, completedResult, forfeitSession]);

  // Main countdown ticker + every-5-minute anti-idle micro-check trigger
  useEffect(() => {
    if (!session || forfeitedReason || completedResult) return;

    const interval = window.setInterval(() => {
      const now = Date.now();
      const elapsedSecs = (now - clientStartMsRef.current) / 1000;
      const rem = Math.max(0, session.durationSecs - elapsedSecs);
      setRemainingSecs(rem);

      // Trigger presence check at every 300s milestone (5m, 10m, 15m, 20m)
      const milestone = Math.floor(elapsedSecs / 300);
      if (
        milestone >= 1 &&
        milestone <= session.requiredChecks &&
        !triggeredMilestonesRef.current.has(milestone) &&
        rem > 20
      ) {
        triggeredMilestonesRef.current.add(milestone);
        setPresenceDueAt(now + FOCUS.presenceWindowMs);
        setPresenceCountdown(15);
      }

      if (rem <= 0) {
        window.clearInterval(interval);
        void completeSession();
      }
    }, 250);

    return () => window.clearInterval(interval);
  }, [session, forfeitedReason, completedResult, completeSession]);

  // 15-second anti-idle micro-check toast countdown
  useEffect(() => {
    if (!presenceDueAt || forfeitedReason || completedResult) return;
    const interval = window.setInterval(() => {
      const msLeft = presenceDueAt - Date.now();
      setPresenceCountdown(Math.max(0, Math.ceil(msLeft / 1000)));
      if (msLeft <= 0) {
        window.clearInterval(interval);
        void forfeitSession('Missed the 15-second anti-idle Focus Check.');
      }
    }, 200);
    return () => window.clearInterval(interval);
  }, [presenceDueAt, forfeitedReason, completedResult, forfeitSession]);

  function handleConfirmPresence() {
    if (!presenceDueAt) return;
    confirmedChecksRef.current += 1;
    setConfirmedChecks(confirmedChecksRef.current);
    setPresenceDueAt(null);
  }

  const totalSecs = session?.durationSecs ?? FOCUS.defaultDurationSecs;
  const fractionRemaining = Math.min(1, Math.max(0, remainingSecs / totalSecs));
  const dashOffset = RING_CIRC * (1 - fractionRemaining);

  return (
    <div className="min-h-screen max-w-4xl mx-auto px-page-margin py-gutter-lg flex flex-col justify-between gap-gutter-lg">
      {/* Top Status Bar */}
      <header className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="inline-flex items-center gap-gutter-sm px-gutter-md py-2 rounded-full bg-primary-container/70 border border-primary">
          <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse" aria-hidden="true" />
          <span className="font-label text-label-sm text-on-primary-container">
            Tab Lock Active • {wakeLockActive ? 'Screen Wake Lock Enabled' : 'Wake Lock Standby'}
          </span>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface-container border border-outline-variant font-mono text-mono-sm text-primary tabular-nums">
          <LockKeyhole className="w-4 h-4" aria-hidden="true" />
          <span>Reward: +{projectedReward}m</span>
        </span>
      </header>

      {/* Strict Warning Banner */}
      <div
        role="alert"
        className="rounded-lg bg-secondary-container/60 border border-secondary px-gutter-lg py-3 flex items-center justify-center gap-gutter-sm text-center"
      >
        <Info className="w-4 h-4 text-secondary shrink-0" aria-hidden="true" />
        <span className="font-label text-label-sm text-on-secondary-container tabular-nums">
          Switching tabs for &gt;3s will forfeit this +{projectedReward}m session
        </span>
      </div>

      {/* Central Circular SVG Countdown Ring */}
      <main className="flex-1 flex flex-col items-center justify-center gap-gutter-xl py-gutter-lg">
        {bootError ? (
          <div className="max-w-md w-full bg-surface-container border border-error rounded-xl p-gutter-xl text-center flex flex-col gap-gutter-md">
            <p className="font-body text-body-md text-on-error-container">{bootError}</p>
            <button
              type="button"
              onClick={() => void startFreshSession()}
              className="py-3 rounded-full bg-primary text-on-primary font-label text-label-lg"
            >
              Retry Focus Session
            </button>
          </div>
        ) : forfeitedReason ? (
          <div className="max-w-md w-full bg-surface-container border border-error rounded-xl p-gutter-xl text-center flex flex-col items-center gap-gutter-md animate-surface-in">
            <span className="w-14 h-14 rounded-full bg-error-container border border-error flex items-center justify-center text-error">
              <CircleX className="w-7 h-7" />
            </span>
            <h1 className="font-headline text-headline-md text-on-surface">Focus Session Forfeited</h1>
            <p className="font-body text-body-md text-on-surface-muted">{forfeitedReason}</p>
            <div className="flex flex-wrap items-center justify-center gap-gutter-sm w-full pt-1">
              <button
                type="button"
                onClick={() => void startFreshSession()}
                className="flex-1 py-3 px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-lg hover:opacity-90"
              >
                Restart 25:00 Sprint
              </button>
              <Link
                href="/earn"
                className="py-3 px-gutter-lg rounded-full bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-sm"
              >
                Back to Hub
              </Link>
            </div>
          </div>
        ) : completedResult ? (
          <div className="max-w-md w-full bg-surface-container border border-primary rounded-xl p-gutter-xl text-center flex flex-col items-center gap-gutter-md animate-surface-in">
            <span className="w-14 h-14 rounded-full bg-primary-container border border-primary flex items-center justify-center text-primary">
              <Check className="w-7 h-7" />
            </span>
            <h1 className="font-headline text-headline-md text-on-surface">
              Deep Work Complete! +{completedResult.credited}m Earned
            </h1>
            <p className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
              New wallet balance: {completedResult.balance}m • {confirmedChecks} presence check(s) confirmed
            </p>
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="w-full py-3.5 rounded-full bg-primary text-on-primary font-label text-label-lg hover:opacity-90"
            >
              Return to Wallet Dashboard
            </button>
          </div>
        ) : (
          <>
            <div className="relative w-72 h-72 flex items-center justify-center">
              <svg className="w-72 h-72 -rotate-90" viewBox="0 0 280 280" aria-hidden="true">
                <circle cx="140" cy="140" r={RING_RADIUS} fill="none" stroke="#181B25" strokeWidth="12" />
                <circle
                  cx="140"
                  cy="140"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRC.toFixed(2)}
                  strokeDashoffset={dashOffset.toFixed(2)}
                  className="transition-all duration-state-change"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center gap-gutter-xs">
                <span className="font-label text-label-sm text-on-surface-muted uppercase tracking-wider">
                  Deep Work
                </span>
                <span className="font-mono text-display-lg-mobile md:text-display-lg text-on-surface tabular-nums">
                  {formatMMSS(remainingSecs)}
                </span>
                <span className="font-mono text-mono-md text-on-surface-muted tabular-nums">
                  / {formatMMSS(totalSecs)}
                </span>
              </div>
            </div>

            {/* Anti-Idle Micro-Check Toast (triggers every 5 minutes, 15s window) */}
            {presenceDueAt ? (
              <div
                role="status"
                className="w-full max-w-lg rounded-xl bg-surface-container border border-secondary p-gutter-md flex flex-wrap items-center justify-between gap-gutter-md shadow-lg animate-surface-in"
              >
                <div className="flex items-center gap-gutter-sm">
                  <span className="w-9 h-9 rounded-full bg-secondary-container border border-secondary flex items-center justify-center text-secondary shrink-0">
                    <Pointer className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="font-body text-body-md text-on-surface tabular-nums">
                    Focus Check: Tap within {presenceCountdown}s to confirm presence
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmPresence}
                  className="px-gutter-md py-2 rounded-full bg-secondary text-on-secondary font-label text-label-sm transition-opacity duration-state-change hover:opacity-90"
                >
                  I&apos;m Here
                </button>
              </div>
            ) : (
              <div className="w-full max-w-lg rounded-xl bg-surface-container/60 border border-outline-variant px-gutter-lg py-3 flex items-center justify-between gap-gutter-md">
                <span className="font-body text-body-md text-on-surface-muted">
                  Anti-idle Focus Check appears every 5 minutes
                </span>
                <span className="font-mono text-mono-sm text-primary tabular-nums">
                  {confirmedChecks}/{session?.requiredChecks ?? 4} checks
                </span>
              </div>
            )}
          </>
        )}
      </main>

      {/* Footer: Muted Abandon Session Button */}
      <footer className="flex justify-center pb-gutter-sm">
        <button
          type="button"
          onClick={async () => {
            if (!settledRef.current) {
              await forfeitSession('Abandoned by user');
            }
            router.push('/earn');
          }}
          className="px-gutter-lg py-2.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-muted hover:text-error hover:border-error font-label text-label-sm transition-colors duration-state-change"
        >
          Abandon Session
        </button>
      </footer>
    </div>
  );
}
