'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CirclePause,
  ExternalLink,
  Lock,
  MonitorPlay,
  MonitorSmartphone,
  Pause,
  Play,
} from 'lucide-react';
import { broadcastWalletChange, useWallet } from '@/components/WalletProvider';
import { apiFetch } from '@/lib/apiClient';
import { CATEGORIES, SPEND, multipliedReward, type SpendPlatform } from '@/lib/constants';
import type { SpendSession } from '@/lib/types';

const DEFAULT_YT_ID = 'jfKfPfyJRdk'; // lofi study stream (embed-friendly)

const PLATFORM_META: Record<SpendPlatform, { title: string; url: string; badge: string }> = {
  youtube: {
    title: 'YouTube Distraction-Free Portal',
    url: 'https://www.youtube.com',
    badge: 'YouTube Distraction-Free Portal',
  },
  instagram: {
    title: 'Instagram Web Companion Tracker',
    url: 'https://www.instagram.com',
    badge: 'Instagram Companion Session',
  },
  tiktok: {
    title: 'TikTok Web Companion Tracker',
    url: 'https://www.tiktok.com',
    badge: 'TikTok Companion Session',
  },
};

function parseYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace('/', '').slice(0, 11);
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const parts = u.pathname.split('/').filter(Boolean);
    const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts');
    if (embedIdx >= 0 && parts[embedIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
      return parts[embedIdx + 1];
    }
  } catch {
    return null;
  }
  return null;
}

function formatMMSS(ms: number): string {
  const totalSecs = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function SpendPage() {
  const router = useRouter();
  const { wallet, loading, refresh } = useWallet();

  const [platform, setPlatform] = useState<SpendPlatform>('youtube');
  const [selectedPreset, setSelectedPreset] = useState<number>(15);
  const [ytInput, setYtInput] = useState<string>('');
  const [videoId, setVideoId] = useState<string>(DEFAULT_YT_ID);
  const [videoPaused, setVideoPaused] = useState<boolean>(false);

  const [activeSession, setActiveSession] = useState<(SpendSession & { remainingMs: number }) | null>(null);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [serverSkewMs, setServerSkewMs] = useState<number>(0);
  const [expiredModal, setExpiredModal] = useState<boolean>(false);
  const [refundNotice, setRefundNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [err, setErr] = useState<string | null>(null);
  const [companionTabOpen, setCompanionTabOpen] = useState<boolean>(false);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const companionWinRef = useRef<Window | null>(null);
  const broadcastRef = useRef<BroadcastChannel | null>(null);

  const squatReward = multipliedReward(CATEGORIES.workout.baseReward, wallet.streak.multiplier);

  // Hydrate active session from wallet snapshot on load
  useEffect(() => {
    if (loading) return;
    if (wallet.activeSpend) {
      setActiveSession(wallet.activeSpend);
      setPlatform(wallet.activeSpend.platform);
      setServerSkewMs(wallet.serverNow - Date.now());
      setRemainingMs(wallet.activeSpend.remainingMs);
      setExpiredModal(false);
    } else if (!activeSession && wallet.balanceMins <= 0) {
      setExpiredModal(true);
    }
  }, [loading, wallet.activeSpend, wallet.balanceMins, wallet.serverNow, activeSession]);

  // Setup BroadcastChannel for companion-tab tracking (Instagram/TikTok Web + cross-tab Spend sync)
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    const channel = new BroadcastChannel('focusmint_spend_companion');
    broadcastRef.current = channel;
    channel.onmessage = (ev) => {
      if (ev.data?.type === 'SPEND_STOPPED') {
        setActiveSession(null);
        setRemainingMs(0);
        void refresh();
      } else if (ev.data?.type === 'SPEND_EXPIRED') {
        setActiveSession(null);
        setRemainingMs(0);
        setExpiredModal(true);
        void refresh();
      }
    };
    return () => {
      channel.close();
      broadcastRef.current = null;
    };
  }, [refresh]);

  const sendYouTubeCommand = useCallback((func: 'pauseVideo' | 'playVideo') => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args: [] }),
      '*',
    );
  }, []);

  const handleExpired = useCallback(() => {
    setActiveSession(null);
    setRemainingMs(0);
    setExpiredModal(true);
    sendYouTubeCommand('pauseVideo');
    if (companionWinRef.current && !companionWinRef.current.closed) {
      try {
        companionWinRef.current.close();
      } catch {
        // ignore cross-origin close restrictions
      }
      setCompanionTabOpen(false);
    }
    broadcastRef.current?.postMessage({ type: 'SPEND_EXPIRED', at: Date.now() });
    void refresh();
    broadcastWalletChange();
  }, [refresh, sendYouTubeCommand]);

  // Smooth 250ms local countdown aligned with server expiresAt
  useEffect(() => {
    if (!activeSession) return;
    const interval = window.setInterval(() => {
      const serverNowApprox = Date.now() + serverSkewMs;
      const rem = Math.max(0, activeSession.expiresAt - serverNowApprox);
      setRemainingMs(rem);
      broadcastRef.current?.postMessage({
        type: 'SPEND_TICK',
        platform: activeSession.platform,
        remainingMs: rem,
      });

      if (companionWinRef.current && companionWinRef.current.closed) {
        companionWinRef.current = null;
        setCompanionTabOpen(false);
      }

      if (rem <= 0) {
        window.clearInterval(interval);
        void apiFetch('/api/wallet/spend/heartbeat', {
          method: 'POST',
          body: JSON.stringify({ sessionId: activeSession.id, action: 'tick' }),
        }).catch(() => undefined);
        handleExpired();
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [activeSession, serverSkewMs, handleExpired]);

  // 15-second server heartbeat sync
  useEffect(() => {
    if (!activeSession) return;
    const hb = window.setInterval(async () => {
      try {
        const res = await apiFetch<{
          active: boolean;
          expired: boolean;
          remainingMs: number;
          serverNow: number;
        }>('/api/wallet/spend/heartbeat', {
          method: 'POST',
          body: JSON.stringify({ sessionId: activeSession.id, action: 'tick' }),
        });
        setServerSkewMs(res.serverNow - Date.now());
        if (res.expired || !res.active) {
          handleExpired();
        }
      } catch {
        // transient network issue; next heartbeat will reconcile
      }
    }, SPEND.heartbeatMs);
    return () => window.clearInterval(hb);
  }, [activeSession, handleExpired]);

  async function handleStartSession(minsToReserve?: number) {
    setBusy(true);
    setErr(null);
    setRefundNotice(null);
    try {
      const mins = Math.min(wallet.balanceMins, minsToReserve ?? selectedPreset);
      if (mins <= 0) {
        setExpiredModal(true);
        return;
      }
      const res = await apiFetch<{
        session: SpendSession & { remainingMs: number };
        balance: number;
        serverNow: number;
      }>('/api/wallet/spend/start', {
        method: 'POST',
        body: JSON.stringify({
          platform,
          minutes: mins,
          label: PLATFORM_META[platform].badge,
        }),
      });
      setServerSkewMs(res.serverNow - Date.now());
      setActiveSession(res.session);
      setRemainingMs(res.session.remainingMs);
      setExpiredModal(false);
      await refresh();
      broadcastWalletChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not start spend session.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStopAndSave() {
    if (!activeSession || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await apiFetch<{ refunded: number; balance: number }>('/api/wallet/spend/heartbeat', {
        method: 'POST',
        body: JSON.stringify({ sessionId: activeSession.id, action: 'stop' }),
      });
      sendYouTubeCommand('pauseVideo');
      if (companionWinRef.current && !companionWinRef.current.closed) {
        try {
          companionWinRef.current.close();
        } catch {
          // ignore
        }
        setCompanionTabOpen(false);
      }
      setActiveSession(null);
      setRemainingMs(0);
      setRefundNotice(
        res.refunded > 0
          ? `Session paused — refunded +${res.refunded} unused whole minute(s) back to your Time Wallet.`
          : 'Session ended cleanly.',
      );
      broadcastRef.current?.postMessage({ type: 'SPEND_STOPPED', refunded: res.refunded });
      await refresh();
      broadcastWalletChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not stop spend session.');
    } finally {
      setBusy(false);
    }
  }

  function openCompanionWindow(target: SpendPlatform) {
    const win = window.open(PLATFORM_META[target].url, `focusmint_${target}`, 'noopener=no');
    if (win) {
      companionWinRef.current = win;
      setCompanionTabOpen(true);
    }
  }

  const totalSessionMs = activeSession ? activeSession.reservedMins * 60_000 : selectedPreset * 60_000;
  const barPct = activeSession ? Math.min(100, Math.max(0, (remainingMs / totalSessionMs) * 100)) : 0;

  return (
    <div className="min-h-screen max-w-6xl mx-auto px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
      {/* 56px Floating Control Bar */}
      <header className="min-h-14 px-gutter-md py-2 rounded-full bg-surface-container/90 backdrop-blur-md border border-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-sm">
          <Link
            href="/dashboard"
            aria-label="Back to Dashboard"
            className="w-9 h-9 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center text-on-surface hover:border-primary"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondary-container border border-secondary text-on-secondary-container font-label text-label-sm">
            <MonitorPlay className="w-4 h-4 text-secondary" aria-hidden="true" />
            <span>{PLATFORM_META[platform].badge}</span>
          </span>
        </div>

        {/* Tabular Countdown Timer + Shrinking Amber Progress Bar */}
        <div className="flex flex-col items-center gap-1 min-w-36">
          <span className="font-mono text-mono-lg text-secondary tabular-nums leading-none">
            {activeSession ? formatMMSS(remainingMs) : `${wallet.balanceMins}m avail`}
          </span>
          <div className="w-36 h-1 bg-surface-container-high rounded-full overflow-hidden">
            <div
              className="h-full bg-secondary rounded-full transition-all duration-state-change"
              style={{ width: `${activeSession ? barPct : Math.min(100, (wallet.balanceMins / 180) * 100)}%` }}
            />
          </div>
        </div>

        {activeSession ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleStopAndSave()}
            className="inline-flex items-center gap-1.5 px-gutter-md py-2 rounded-full bg-secondary text-on-secondary font-label text-label-sm transition-opacity duration-state-change hover:opacity-90 disabled:opacity-50"
          >
            <CirclePause className="w-4 h-4" aria-hidden="true" />
            <span>Stop &amp; Save Minutes</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy || wallet.balanceMins <= 0}
            onClick={() => void handleStartSession()}
            className="inline-flex items-center gap-1.5 px-gutter-md py-2 rounded-full bg-secondary text-on-secondary font-label text-label-sm transition-opacity duration-state-change hover:opacity-90 disabled:opacity-45"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            <span>Start {Math.min(selectedPreset, Math.max(1, wallet.balanceMins))}m Session</span>
          </button>
        )}
      </header>

      {/* Platform Switcher + Duration Presets Bar */}
      <div className="bg-surface-container border border-outline-variant rounded-xl p-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-gutter-xs" role="tablist" aria-label="Spend platform">
          {(['youtube', 'instagram', 'tiktok'] as const).map((p) => {
            const active = platform === p;
            const label = p === 'youtube' ? 'YouTube Portal' : p === 'instagram' ? 'Instagram Web' : 'TikTok Web';
            return (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={Boolean(activeSession)}
                onClick={() => setPlatform(p)}
                className={
                  active
                    ? 'px-gutter-md py-1.5 rounded-full bg-secondary-container border border-secondary text-on-secondary-container font-label text-label-sm'
                    : 'px-gutter-md py-1.5 rounded-full bg-surface-container-high border border-outline-variant text-on-surface-muted hover:text-on-surface font-label text-label-sm disabled:opacity-50'
                }
              >
                {label}
              </button>
            );
          })}
        </div>

        {!activeSession && (
          <div className="flex items-center gap-gutter-xs">
            <span className="font-label text-label-sm text-on-surface-muted mr-1">Reserve:</span>
            {SPEND.presets.map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setSelectedPreset(mins)}
                className={
                  selectedPreset === mins
                    ? 'px-3 py-1 rounded-full bg-secondary text-on-secondary font-mono text-mono-sm tabular-nums'
                    : 'px-3 py-1 rounded-full bg-surface-container-high border border-outline-variant text-on-surface-muted font-mono text-mono-sm tabular-nums'
                }
              >
                {mins}m
              </button>
            ))}
          </div>
        )}
      </div>

      {refundNotice && (
        <div className="rounded-lg bg-primary-container/50 border border-primary px-gutter-lg py-3 font-body text-body-md text-on-primary-container">
          {refundNotice}
        </div>
      )}
      {err && (
        <div role="alert" className="rounded-lg bg-error-container/60 border border-error px-gutter-lg py-3 font-body text-body-md text-on-error-container">
          {err}
        </div>
      )}

      {/* Main Content: Distraction-Free Video Player / Companion Tracker + Side Expiry Card */}
      <main className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch">
        <section
          aria-label="Distraction-free portal"
          className="lg:col-span-8 bg-surface-container border border-outline-variant rounded-xl overflow-hidden flex flex-col"
        >
          {platform === 'youtube' ? (
            <>
              <div className="relative aspect-video bg-surface-container-high">
                {activeSession ? (
                  <>
                    <iframe
                      ref={iframeRef}
                      title="FocusMint Distraction-Free YouTube Player"
                      src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&enablejsapi=1`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      className="w-full h-full border-0"
                    />
                    <div className="px-gutter-md py-2 bg-surface/90 border-t border-outline-variant flex items-center justify-between gap-gutter-md">
                      <button
                        type="button"
                        onClick={() => {
                          sendYouTubeCommand(videoPaused ? 'playVideo' : 'pauseVideo');
                          setVideoPaused((v) => !v);
                        }}
                        className="inline-flex items-center gap-1.5 text-on-surface hover:text-secondary font-label text-label-sm"
                      >
                        {videoPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                        <span>{videoPaused ? 'Resume Playback' : 'Pause Video'}</span>
                      </button>
                      <span className="font-label text-label-sm text-secondary">
                        Recommended feeds &amp; comments stripped
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="w-full h-full bg-surface flex items-center justify-center relative overflow-hidden p-gutter-lg">
                    <svg
                      className="absolute inset-0 w-full h-full opacity-40"
                      viewBox="0 0 800 450"
                      preserveAspectRatio="xMidYMid slice"
                      aria-hidden="true"
                    >
                      <defs>
                        <radialGradient id="amber-stage" cx="50%" cy="45%" r="50%">
                          <stop offset="0%" stopColor="#472A00" stopOpacity="0.65" />
                          <stop offset="100%" stopColor="#090D16" stopOpacity="0" />
                        </radialGradient>
                      </defs>
                      <rect width="800" height="450" fill="url(#amber-stage)" />
                      <circle cx="400" cy="200" r="110" fill="none" stroke="#1F2937" strokeWidth="1.5" />
                      <circle
                        cx="400"
                        cy="200"
                        r="165"
                        fill="none"
                        stroke="#1F2937"
                        strokeWidth="1"
                        strokeDasharray="6 6"
                      />
                    </svg>
                    <div className="relative z-10 flex flex-col items-center gap-gutter-md text-center">
                      <span className="w-16 h-16 rounded-full bg-secondary-container border border-secondary flex items-center justify-center text-secondary">
                        <MonitorPlay className="w-7 h-7" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-mono-sm text-on-surface-muted">
                        DISTRACTION-FREE STREAM • START SESSION TO UNLOCK PLAYER
                      </span>
                      <button
                        type="button"
                        disabled={busy || wallet.balanceMins <= 0}
                        onClick={() => void handleStartSession()}
                        className="px-gutter-xl py-3 rounded-full bg-secondary text-on-secondary font-label text-label-lg hover:opacity-90 disabled:opacity-45"
                      >
                        Unlock {Math.min(selectedPreset, Math.max(1, wallet.balanceMins))}m YouTube Session
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-gutter-lg flex flex-col gap-gutter-md">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = parseYouTubeVideoId(ytInput);
                    if (parsed) {
                      setVideoId(parsed);
                      setErr(null);
                    } else {
                      setErr('Paste a valid YouTube URL or 11-character video ID.');
                    }
                  }}
                  className="flex flex-col sm:flex-row gap-gutter-sm"
                >
                  <input
                    type="text"
                    value={ytInput}
                    onChange={(e) => setYtInput(e.target.value)}
                    placeholder="Paste YouTube link or video ID (e.g. jfKfPfyJRdk)"
                    className="flex-1 rounded-full bg-surface-container-high border border-outline-variant px-gutter-md py-2 text-body-md text-on-surface focus:outline-none focus:border-secondary"
                  />
                  <button
                    type="submit"
                    className="px-gutter-lg py-2 rounded-full bg-surface-container-high border border-outline-variant hover:border-secondary font-label text-label-sm text-on-surface"
                  >
                    Load Video
                  </button>
                </form>

                <div className="flex flex-col gap-gutter-xs">
                  <h1 className="font-headline text-headline-md text-on-surface">
                    Distraction-Free YouTube IFrame Wrapper
                  </h1>
                  <p className="font-body text-body-md text-on-surface-muted">
                    FocusMint Portal strips algorithmic sidebars, shorts shelves, and comment threads. Unused whole
                    minutes are refunded automatically whenever you click Stop &amp; Save.
                  </p>
                </div>
              </div>
            </>
          ) : (
            /* Companion-Tab Tracker for Instagram / TikTok Web via BroadcastChannel */
            <div className="p-gutter-xl flex-1 flex flex-col justify-between gap-gutter-lg">
              <div className="flex flex-col gap-gutter-md">
                <div className="w-14 h-14 rounded-full bg-secondary-container border border-secondary flex items-center justify-center text-secondary">
                  <MonitorSmartphone className="w-7 h-7" aria-hidden="true" />
                </div>
                <h1 className="font-headline text-headline-md text-on-surface">{PLATFORM_META[platform].title}</h1>
                <p className="font-body text-body-md text-on-surface-muted">
                  Instagram and TikTok block third-party iframes via X-Frame-Options. FocusMint tracks your companion
                  tab in real time via a <code className="font-mono text-mono-sm">BroadcastChannel</code> + 15-second
                  server heartbeat and automatically closes the companion window when your reserved minutes hit 00:00.
                </p>
              </div>

              <div className="rounded-lg bg-surface-container-high border border-outline-variant p-gutter-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-gutter-md">
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-mono-sm text-secondary">
                    {activeSession
                      ? companionTabOpen
                        ? 'COMPANION TAB LINKED • HEARTBEAT SYNCED'
                        : 'SESSION ACTIVE • LAUNCH COMPANION TAB'
                      : 'READY TO RESERVE MINUTES'}
                  </span>
                  <span className="font-body text-body-md text-on-surface-muted">
                    {PLATFORM_META[platform].url}
                  </span>
                </div>

                {activeSession ? (
                  <button
                    type="button"
                    onClick={() => openCompanionWindow(platform)}
                    className="inline-flex items-center gap-2 px-gutter-lg py-2.5 rounded-full bg-secondary text-on-secondary font-label text-label-lg hover:opacity-90"
                  >
                    <span>Open {platform === 'instagram' ? 'Instagram' : 'TikTok'} Tab</span>
                    <ExternalLink className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || wallet.balanceMins <= 0}
                    onClick={async () => {
                      await handleStartSession();
                      openCompanionWindow(platform);
                    }}
                    className="inline-flex items-center gap-2 px-gutter-lg py-2.5 rounded-full bg-secondary text-on-secondary font-label text-label-lg hover:opacity-90 disabled:opacity-45"
                  >
                    <span>Start &amp; Launch Tab</span>
                    <ExternalLink className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Side-by-Side Preview: Wallet Status & Expiry Guard Card */}
        <aside aria-label="Time Wallet session summary" className="lg:col-span-4 flex flex-col gap-gutter-sm">
          <span className="font-label text-label-sm text-on-surface-muted">
            {activeSession ? 'Active Spend Guard' : 'Expiry Lock Preview'}
          </span>
          <div className="flex-1 rounded-xl border border-outline-variant bg-surface-container/80 backdrop-blur-md p-gutter-xl flex flex-col items-center justify-center text-center gap-gutter-lg">
            <div className="w-16 h-16 rounded-full bg-secondary-container border border-secondary flex items-center justify-center text-secondary">
              <Lock className="w-7 h-7" aria-hidden="true" />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <p className="font-mono text-mono-lg text-secondary tabular-nums">
                {activeSession ? `${formatMMSS(remainingMs)} Remaining` : '00:00 — Time’s Up Guard'}
              </p>
              <p className="font-body text-body-md text-on-surface-muted">
                {activeSession
                  ? `15s server heartbeat active. Unused whole minutes (${Math.floor(remainingMs / 60_000)}m) refund immediately on Stop & Save.`
                  : 'When your Warm Amber session hits 00:00, the full-screen frosted lock engages instantly.'}
              </p>
            </div>

            <Link
              href="/earn/workout?exercise=squat"
              className="w-full py-3.5 px-gutter-md rounded-full bg-primary text-on-primary font-label text-label-lg transition-opacity duration-state-change hover:opacity-90 text-center"
            >
              + Earn {squatReward}m with 20 Squats
            </Link>
          </div>
        </aside>
      </main>

      {/* Full-Screen Frosted-Glass `00:00 — Time's Up` Lock Modal */}
      {expiredModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="times-up-heading"
          className="fixed inset-0 z-50 bg-surface/85 backdrop-blur-lg flex items-center justify-center p-page-margin animate-surface-in"
        >
          <div className="max-w-md w-full rounded-xl border border-secondary bg-surface-container/95 p-gutter-xl flex flex-col items-center justify-center text-center gap-gutter-lg shadow-2xl">
            <div className="w-16 h-16 rounded-full bg-secondary-container border border-secondary flex items-center justify-center text-secondary">
              <Lock className="w-8 h-8" aria-hidden="true" />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <h2 id="times-up-heading" className="font-mono text-mono-lg text-secondary tabular-nums">
                00:00 — Time&apos;s Up
              </h2>
              <p className="font-body text-body-md text-on-surface-muted">
                Your Warm Amber session has ended. Complete a quick proof of effort to unlock more time.
              </p>
            </div>

            <button
              type="button"
              onClick={() => router.push('/earn/workout?exercise=squat')}
              className="w-full py-3.5 px-gutter-md rounded-full bg-primary text-on-primary font-label text-label-lg transition-opacity duration-state-change hover:opacity-90"
            >
              + Earn {squatReward}m with 20 Squats
            </button>

            <div className="flex items-center justify-center gap-gutter-md">
              {wallet.balanceMins > 0 && (
                <button
                  type="button"
                  onClick={() => setExpiredModal(false)}
                  className="font-label text-label-sm text-secondary hover:underline"
                >
                  Use remaining {wallet.balanceMins}m in wallet
                </button>
              )}
              <Link href="/dashboard" className="font-label text-label-sm text-on-surface-muted hover:text-on-surface">
                Return to Dashboard
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
