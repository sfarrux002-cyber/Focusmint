'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { CATEGORIES, WALLET_CAP_MINS } from '@/lib/constants';
import { apiFetch } from '@/lib/apiClient';
import { AppBlocker } from '@/lib/native/appBlocker';
import type { WalletSnapshot } from '@/lib/types';

interface WalletContextValue {
  wallet: WalletSnapshot;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<WalletSnapshot | null>;
}

const DEFAULT_SNAPSHOT: WalletSnapshot = {
  mode: 'demo',
  userId: 'demo-user',
  balanceMins: 55,
  capMins: WALLET_CAP_MINS,
  streak: { days: 7, multiplier: 1.25, lastActiveDate: null },
  today: { reading: 25, workout: 12, focus: 18 },
  dailyCaps: {
    reading: CATEGORIES.reading.dailyCap,
    workout: CATEGORIES.workout.dailyCap,
    focus: CATEGORIES.focus.dailyCap,
  },
  transactions: [],
  activeSpend: null,
  serverNow: Date.now(),
  services: { database: 'memory', cache: 'memory', ai: 'demo' },
};

const WalletContext = createContext<WalletContextValue>({
  wallet: DEFAULT_SNAPSHOT,
  loading: true,
  error: null,
  refresh: async () => null,
});

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [wallet, setWallet] = useState<WalletSnapshot>(DEFAULT_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const snap = await apiFetch<WalletSnapshot>('/api/wallet');
      setWallet(snap);
      setError(null);
      const effectiveMins =
        snap.activeSpend && snap.activeSpend.remainingMs > 0
          ? Math.max(snap.balanceMins, Math.ceil(snap.activeSpend.remainingMs / 60_000))
          : snap.balanceMins;
      void AppBlocker.syncBalance(effectiveMins);
      return snap;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to sync wallet');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Expose native Android AppBlocker bridge for direct console/dashboard testing when running in Capacitor
  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as Window & { FocusMintAppBlocker?: typeof AppBlocker }).FocusMintAppBlocker = AppBlocker;
  }, []);

  // Listen for cross-tab wallet updates via BroadcastChannel
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    const ch = new BroadcastChannel('focusmint_wallet_sync');
    ch.onmessage = (ev) => {
      if (ev.data?.type === 'WALLET_CHANGED') {
        void refresh();
      }
    };
    return () => ch.close();
  }, [refresh]);

  return <WalletContext.Provider value={{ wallet, loading, error, refresh }}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  return useContext(WalletContext);
}

export function broadcastWalletChange() {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
  try {
    const ch = new BroadcastChannel('focusmint_wallet_sync');
    ch.postMessage({ type: 'WALLET_CHANGED', at: Date.now() });
    ch.close();
  } catch {
    // non-fatal
  }
}
