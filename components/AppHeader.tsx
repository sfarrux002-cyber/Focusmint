'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Flame } from 'lucide-react';
import { useWallet } from '@/components/WalletProvider';
import { formatMultiplier } from '@/lib/constants';

export function AppHeader() {
  const pathname = usePathname();
  const { wallet } = useWallet();

  const isDashboard = pathname === '/dashboard';
  const isAnalytics = pathname === '/analytics';

  return (
    <header className="flex items-center justify-between gap-gutter-md py-gutter-xs">
      <div className="flex items-center gap-gutter-lg">
        <Link
          href="/dashboard"
          className="flex items-center gap-gutter-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
        >
          <span className="w-9 h-9 rounded-md bg-primary-container border border-primary flex items-center justify-center shrink-0">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="8" stroke="#10B981" strokeWidth="2.2" />
              <path
                d="M12 7.5V12L15 14"
                stroke="#6FFBBE"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="font-headline text-headline-md text-on-surface">FocusMint</span>
        </Link>

        <nav
          aria-label="Primary"
          className="flex items-center gap-gutter-xs bg-surface-container border border-outline-variant rounded-full p-1"
        >
          <Link
            href="/dashboard"
            aria-current={isDashboard ? 'page' : undefined}
            className={
              isDashboard
                ? 'px-gutter-md py-1.5 rounded-full bg-surface-container-high text-on-surface font-label text-label-sm'
                : 'px-gutter-md py-1.5 rounded-full text-on-surface-muted hover:text-on-surface font-label text-label-sm transition-colors duration-state-change'
            }
          >
            Dashboard
          </Link>
          <Link
            href="/analytics"
            aria-current={isAnalytics ? 'page' : undefined}
            className={
              isAnalytics
                ? 'px-gutter-md py-1.5 rounded-full bg-surface-container-high text-on-surface font-label text-label-sm'
                : 'px-gutter-md py-1.5 rounded-full text-on-surface-muted hover:text-on-surface font-label text-label-sm transition-colors duration-state-change'
            }
          >
            Analytics
          </Link>
        </nav>
      </div>

      <div className="flex items-center gap-gutter-sm sm:gap-gutter-md">
        {wallet.mode === 'demo' && (
          <span
            title="Running with automatic in-memory fallback store"
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant font-mono text-mono-sm text-on-surface-muted"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-primary" aria-hidden="true" />
            Demo Store
          </span>
        )}

        {/* Glowing Streak Pill Badge */}
        <span
          role="status"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-primary-container/60 border border-primary text-on-primary-container font-mono text-mono-sm tabular-nums shadow-sm"
        >
          <Flame className="w-4 h-4 text-secondary fill-secondary" aria-hidden="true" />
          <span>
            {wallet.streak.days}d • {formatMultiplier(wallet.streak.multiplier)}
          </span>
        </span>

        {/* Profile Avatar */}
        <Link
          href={wallet.mode === 'live' ? '/auth' : '/analytics'}
          aria-label="Account profile"
          title={wallet.mode === 'live' ? 'Account & Session' : 'Analytics & Profile'}
          className="w-10 h-10 rounded-full bg-surface-container border border-outline-variant flex items-center justify-center overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="8.5" r="3.5" stroke="#10B981" strokeWidth="1.8" />
            <path
              d="M5.5 19.5C6.8 16.2 9.2 14.5 12 14.5C14.8 14.5 17.2 16.2 18.5 19.5"
              stroke="#6FFBBE"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </Link>
      </div>
    </header>
  );
}
