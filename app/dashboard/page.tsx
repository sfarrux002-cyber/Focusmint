'use client';

import Link from 'next/link';
import { BookOpen, Dumbbell, LockKeyhole, MonitorPlay, Play, Plus, RotateCcw } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { AndroidBlockerCard } from '@/components/AndroidBlockerCard';
import { useWallet } from '@/components/WalletProvider';
import { formatMultiplier, type TxCategory } from '@/lib/constants';
import type { Transaction } from '@/lib/types';

const RING_RADIUS = 68;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS; // 427.26

function formatRelativeTimestamp(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Today, ${time}`;
  if (isYesterday) return `Yesterday, ${time}`;
  const day = date.toLocaleDateString([], { month: 'short', day: '2-digit' });
  return `${day}, ${time}`;
}

function txBadge(tx: Transaction) {
  if (tx.kind === 'refund') {
    return {
      bg: 'bg-primary-container text-primary',
      icon: <RotateCcw className="w-5 h-5" aria-hidden="true" />,
      subtitle: 'Unused minutes refunded',
    };
  }
  const cat: TxCategory = tx.category;
  if (cat === 'reading') {
    return {
      bg: 'bg-primary-container text-primary',
      icon: <BookOpen className="w-5 h-5" aria-hidden="true" />,
      subtitle: `${formatMultiplier(tx.multiplier)} streak`,
    };
  }
  if (cat === 'workout') {
    return {
      bg: 'bg-primary-container text-primary',
      icon: <Dumbbell className="w-5 h-5" aria-hidden="true" />,
      subtitle: 'On-device AI',
    };
  }
  if (cat === 'focus') {
    return {
      bg: 'bg-primary-container text-primary',
      icon: <LockKeyhole className="w-5 h-5" aria-hidden="true" />,
      subtitle: 'Unbroken',
    };
  }
  return {
    bg: 'bg-secondary-container text-secondary',
    icon: <MonitorPlay className="w-5 h-5" aria-hidden="true" />,
    subtitle: 'Intentional session',
  };
}

export default function DashboardPage() {
  const { wallet } = useWallet();

  const ratio = Math.min(1, Math.max(0, wallet.balanceMins / wallet.capMins));
  const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);

  const categoryCards = [
    {
      key: 'reading' as const,
      label: 'Reading',
      earned: wallet.today.reading,
      cap: wallet.dailyCaps.reading,
      icon: <BookOpen className="w-4 h-4" aria-hidden="true" />,
      href: '/earn/reading',
    },
    {
      key: 'workout' as const,
      label: 'Workout',
      earned: wallet.today.workout,
      cap: wallet.dailyCaps.workout,
      icon: <Dumbbell className="w-4 h-4" aria-hidden="true" />,
      href: '/earn/workout',
    },
    {
      key: 'focus' as const,
      label: 'Focus',
      earned: wallet.today.focus,
      cap: wallet.dailyCaps.focus,
      icon: <LockKeyhole className="w-4 h-4" aria-hidden="true" />,
      href: '/earn/focus',
    },
  ];

  const recentLedger = wallet.transactions.slice(0, 6);

  return (
    <div className="min-h-screen max-w-6xl mx-auto px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
      <AppHeader />

      <main className="flex flex-col gap-gutter-lg">
        {/* Hero Time Wallet Card */}
        <section aria-labelledby="wallet-title">
          <article className="bg-surface-container border border-outline-variant rounded-xl p-gutter-xl flex flex-col md:flex-row items-center justify-between gap-gutter-xl">
            <div className="flex flex-col sm:flex-row items-center gap-gutter-xl">
              {/* Circular Progress Arc */}
              <div className="relative w-44 h-44 flex items-center justify-center shrink-0">
                <svg className="w-44 h-44 -rotate-90" viewBox="0 0 160 160" aria-hidden="true">
                  <circle cx="80" cy="80" r={RING_RADIUS} fill="none" stroke="#181B25" strokeWidth="10" />
                  <circle
                    cx="80"
                    cy="80"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE.toFixed(2)}
                    strokeDashoffset={dashOffset.toFixed(2)}
                    className="transition-all duration-surface-enter"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-mono text-display-lg-mobile md:text-display-lg text-on-surface tabular-nums">
                    {wallet.balanceMins}
                  </span>
                  <span className="font-mono text-mono-sm text-primary tracking-wider">MIN</span>
                </div>
              </div>

              <div className="flex flex-col items-center sm:items-start text-center sm:text-left gap-gutter-sm">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface-muted">
                  <span
                    className={`w-2 h-2 rounded-full ${wallet.activeSpend ? 'bg-secondary animate-pulse' : 'bg-primary'}`}
                    aria-hidden="true"
                  />
                  <span>{wallet.activeSpend ? 'Spend Session Live' : 'Wallet Active'}</span>
                </span>
                <h1 id="wallet-title" className="font-headline text-headline-lg text-on-surface">
                  Time Wallet
                </h1>
                <p className="font-mono text-mono-md text-on-surface-muted tabular-nums">
                  Daily Cap: {wallet.balanceMins} / {wallet.capMins} min
                </p>
              </div>
            </div>

            {/* Two Side-by-Side Pill Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-gutter-md shrink-0">
              <Link
                href="/earn"
                className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-3.5 rounded-full bg-primary text-on-primary font-label text-label-lg transition-opacity duration-state-change hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                <span>Earn Time</span>
              </Link>

              <Link
                href="/spend"
                className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-3.5 rounded-full bg-secondary text-on-secondary font-label text-label-lg transition-opacity duration-state-change hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>{wallet.activeSpend ? 'Resume Spend' : 'Spend Time'}</span>
              </Link>
            </div>
          </article>
        </section>

        {/* 3-Column Daily Category Cap Cards */}
        <section aria-label="Daily Category Caps" className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
          {categoryCards.map((cat) => {
            const pct = Math.min(100, Math.round((cat.earned / cat.cap) * 100));
            return (
              <Link
                key={cat.key}
                href={cat.href}
                className="h-full bg-surface-container border border-outline-variant hover:border-primary/60 rounded-lg p-gutter-lg flex flex-col gap-gutter-md transition-colors duration-state-change"
              >
                <header className="flex items-center justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm">
                    <span className="w-8 h-8 rounded-md bg-primary-container flex items-center justify-center text-primary">
                      {cat.icon}
                    </span>
                    <h2 className="font-title text-title-md text-on-surface">{cat.label}</h2>
                  </div>
                  <span className="font-mono text-mono-md text-primary tabular-nums">
                    {cat.earned} / {cat.cap}m
                  </span>
                </header>
                <div className="w-full h-1.5 bg-surface-container-high rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-surface-enter"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </Link>
            );
          })}
        </section>

        <AndroidBlockerCard
          syncedBalanceMins={
            wallet.activeSpend && wallet.activeSpend.remainingMs > 0
              ? Math.max(wallet.balanceMins, Math.ceil(wallet.activeSpend.remainingMs / 60_000))
              : wallet.balanceMins
          }
        />

        {/* Time Ledger List */}
        <section
          aria-labelledby="ledger-heading"
          className="bg-surface-container border border-outline-variant rounded-lg overflow-hidden"
        >
          <header className="flex items-center justify-between gap-gutter-md px-gutter-lg py-gutter-md border-b border-outline-variant">
            <h2 id="ledger-heading" className="font-headline text-headline-md text-on-surface">
              Time Ledger
            </h2>
            <Link href="/analytics" className="font-label text-label-sm text-primary hover:underline">
              View full ledger
            </Link>
          </header>

          {recentLedger.length === 0 ? (
            <div className="p-gutter-xl text-center text-body-md text-on-surface-muted">
              No transactions yet. Complete your first Proof of Effort to earn screen time!
            </div>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {recentLedger.map((tx) => {
                const badge = txBadge(tx);
                const isPositive = tx.deltaMins > 0;
                return (
                  <li key={tx.id} className="flex items-center justify-between gap-gutter-md px-gutter-lg py-gutter-md">
                    <div className="flex items-center gap-gutter-md min-w-0">
                      <span className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 ${badge.bg}`}>
                        {badge.icon}
                      </span>
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="font-title text-title-md text-on-surface truncate">{tx.description}</span>
                        <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                          {formatRelativeTimestamp(tx.createdAt)} • {badge.subtitle}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`font-mono text-mono-md tabular-nums shrink-0 ${
                        isPositive ? 'text-primary' : 'text-secondary'
                      }`}
                    >
                      {isPositive ? `+${tx.deltaMins}m` : `${tx.deltaMins}m`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
