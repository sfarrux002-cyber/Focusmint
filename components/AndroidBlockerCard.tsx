'use client';

import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, Smartphone } from 'lucide-react';
import { AppBlocker, DEFAULT_BLOCKED_APPS, isAndroidNative, type AppBlockerStatus } from '@/lib/native/appBlocker';

export function AndroidBlockerCard({ syncedBalanceMins }: { syncedBalanceMins: number }) {
  const [nativeAndroid, setNativeAndroid] = useState(false);
  const [status, setStatus] = useState<AppBlockerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await AppBlocker.getStatus();
      if (next) setStatus(next);
    } catch {
      // Ignore if bridge not ready yet
    }
  }, []);

  useEffect(() => {
    if (!isAndroidNative()) return;
    setNativeAndroid(true);
    void refreshStatus();

    const onFocus = () => void refreshStatus();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refreshStatus();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshStatus]);

  if (!nativeAndroid) return null;

  const blockedSet = new Set(status?.blockedApps ?? DEFAULT_BLOCKED_APPS.map((a) => a.packageName));

  async function handleRequestPermissions() {
    setBusy(true);
    setErr(null);
    try {
      const next = await AppBlocker.requestPermissions();
      if (next) setStatus(next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to request Android permissions.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleApp(pkg: string) {
    setBusy(true);
    setErr(null);
    try {
      const nextSet = new Set(blockedSet);
      if (nextSet.has(pkg)) {
        nextSet.delete(pkg);
      } else {
        nextSet.add(pkg);
      }
      const next = await AppBlocker.setBlockedApps(Array.from(nextSet));
      if (next) setStatus(next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to update blocked apps.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleMonitoring() {
    setBusy(true);
    setErr(null);
    try {
      const next = status?.monitoring ? await AppBlocker.stopMonitoring() : await AppBlocker.startMonitoring();
      if (next) setStatus(next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not change monitoring state.');
    } finally {
      setBusy(false);
    }
  }

  const permBadges = [
    { label: 'Usage Access', ok: Boolean(status?.usageStats) },
    { label: 'Display Overlay', ok: Boolean(status?.overlay) },
    { label: 'Camera', ok: Boolean(status?.camera) },
    { label: 'Notifications', ok: Boolean(status?.notifications) },
  ];

  return (
    <section
      aria-label="Android App Blocker"
      className="bg-surface-container border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-sm">
          <span className="w-10 h-10 rounded-md bg-primary-container border border-primary flex items-center justify-center text-primary">
            <Smartphone className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-headline text-headline-md text-on-surface">Android App Guard</h2>
            <p className="font-body text-body-md text-on-surface-muted">
              Locks distracting apps when synced balance is 0m (synced: {syncedBalanceMins}m)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          {!status?.allGranted && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRequestPermissions()}
              className="px-gutter-md py-2 rounded-full bg-surface-container-high border border-secondary text-secondary font-label text-label-sm hover:opacity-90 disabled:opacity-50"
            >
              Grant Permissions
            </button>
          )}
          <button
            type="button"
            disabled={busy || !status?.usageStats || !status?.overlay}
            onClick={() => void handleToggleMonitoring()}
            className={`inline-flex items-center gap-1.5 px-gutter-lg py-2 rounded-full font-label text-label-sm transition-opacity disabled:opacity-45 ${
              status?.monitoring
                ? 'bg-secondary text-on-secondary'
                : 'bg-primary text-on-primary'
            }`}
          >
            {status?.monitoring ? (
              <>
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>Guard Active • Stop</span>
              </>
            ) : (
              <>
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                <span>Start App Guard</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-gutter-xs">
        {permBadges.map((p) => (
          <span
            key={p.label}
            className={`px-3 py-1 rounded-full font-mono text-mono-sm border ${
              p.ok
                ? 'bg-primary-container/50 border-primary text-on-primary-container'
                : 'bg-surface-container-high border-outline-variant text-on-surface-muted'
            }`}
          >
            {p.ok ? '✓' : '○'} {p.label}
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-gutter-sm">
        <span className="font-label text-label-sm text-on-surface-muted">Blocked when 0m:</span>
        {DEFAULT_BLOCKED_APPS.map((app) => {
          const active = blockedSet.has(app.packageName);
          return (
            <button
              key={app.packageName}
              type="button"
              disabled={busy}
              onClick={() => void handleToggleApp(app.packageName)}
              className={`px-gutter-md py-1.5 rounded-full font-label text-label-sm border transition-colors ${
                active
                  ? 'bg-secondary-container border-secondary text-on-secondary-container'
                  : 'bg-surface-container-high border-outline-variant text-on-surface-muted'
              }`}
            >
              {active ? 'Locked: ' : '+ '}
              {app.label}
            </button>
          );
        })}
      </div>

      {err && (
        <p role="alert" className="rounded-md bg-error-container/60 border border-error px-gutter-md py-2 text-body-md text-on-error-container">
          {err}
        </p>
      )}
    </section>
  );
}
