'use client';

import { useMemo, useState } from 'react';
import { AppHeader } from '@/components/AppHeader';
import { useWallet } from '@/components/WalletProvider';
import { formatMultiplier } from '@/lib/constants';
import type { Transaction } from '@/lib/types';

type FilterTab = 'all' | 'earned' | 'spent';

const DONUT_RADIUS = 46;
const DONUT_CIRC = 2 * Math.PI * DONUT_RADIUS; // 289.03

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatTableDate(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString([], { month: 'short', day: '2-digit' });
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${day}, ${time}`;
}

export default function AnalyticsPage() {
  const { wallet } = useWallet();
  const [filter, setFilter] = useState<FilterTab>('all');

  const stats = useMemo(() => {
    const now = new Date();
    const days: { key: string; label: string; earned: number; spent: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      days.push({
        key: dayKey(d),
        label: d.toLocaleDateString('en-US', { weekday: 'short' }),
        earned: 0,
        spent: 0,
      });
    }
    const byKey = new Map(days.map((d) => [d.key, d]));

    let reading = 0;
    let workout = 0;
    let focus = 0;
    let totalSpent7d = 0;

    for (const tx of wallet.transactions) {
      const bucket = byKey.get(dayKey(new Date(tx.createdAt)));
      if (!bucket) continue;

      if (tx.kind === 'earn') {
        bucket.earned += tx.deltaMins;
        if (tx.category === 'reading') reading += tx.deltaMins;
        else if (tx.category === 'workout') workout += tx.deltaMins;
        else if (tx.category === 'focus') focus += tx.deltaMins;
      } else if (tx.kind === 'spend') {
        const amt = Math.abs(tx.deltaMins);
        bucket.spent += amt;
        totalSpent7d += amt;
      } else if (tx.kind === 'refund') {
        bucket.spent = Math.max(0, bucket.spent - tx.deltaMins);
        totalSpent7d = Math.max(0, totalSpent7d - tx.deltaMins);
      }
    }

    const totalEarned7d = reading + workout + focus;
    const maxDay = Math.max(60, ...days.map((d) => Math.max(d.earned, d.spent)));
    const ratio = totalSpent7d > 0 ? totalEarned7d / totalSpent7d : totalEarned7d > 0 ? totalEarned7d : 1;

    const denom = Math.max(1, totalEarned7d);
    const rLen = (reading / denom) * DONUT_CIRC;
    const wLen = (workout / denom) * DONUT_CIRC;
    const fLen = (focus / denom) * DONUT_CIRC;

    return {
      days,
      maxDay,
      totalEarned7d,
      totalSpent7d,
      ratio,
      reading,
      workout,
      focus,
      readingPct: totalEarned7d ? Math.round((reading / totalEarned7d) * 100) : 0,
      workoutPct: totalEarned7d ? Math.round((workout / totalEarned7d) * 100) : 0,
      focusPct: totalEarned7d ? Math.max(0, 100 - Math.round((reading / totalEarned7d) * 100) - Math.round((workout / totalEarned7d) * 100)) : 0,
      rLen,
      wLen,
      fLen,
    };
  }, [wallet.transactions]);

  const filteredTxs = useMemo(() => {
    return wallet.transactions.filter((tx: Transaction) => {
      if (filter === 'all') return true;
      if (filter === 'earned') return tx.deltaMins > 0;
      return tx.deltaMins < 0;
    });
  }, [wallet.transactions, filter]);

  return (
    <div className="min-h-screen max-w-6xl mx-auto px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
      <AppHeader />

      <main className="flex flex-col gap-gutter-lg">
        {/* Top Three KPI Metric Cards */}
        <section aria-label="Weekly KPIs" className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
          <article className="h-full bg-surface-container border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-sm">
            <span className="font-label text-label-sm text-on-surface-muted">Total Earned This Week</span>
            <div className="flex items-baseline justify-between gap-gutter-sm">
              <span className="font-mono text-display-lg-mobile text-on-surface tabular-nums">
                {stats.totalEarned7d}m
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-mono text-mono-sm tabular-nums">
                {stats.totalEarned7d >= stats.totalSpent7d ? `+${stats.totalEarned7d - stats.totalSpent7d}m net` : `${stats.totalEarned7d - stats.totalSpent7d}m`}
              </span>
            </div>
          </article>

          <article className="h-full bg-surface-container border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-sm">
            <span className="font-label text-label-sm text-on-surface-muted">Earned vs. Spent Ratio</span>
            <div className="flex items-baseline justify-between gap-gutter-sm">
              <span className="font-mono text-display-lg-mobile text-primary tabular-nums">
                {stats.ratio.toFixed(1)}x
              </span>
              <span className="font-label text-label-sm text-on-surface-muted">
                {stats.ratio >= 1 ? 'Net surplus' : 'Net deficit'}
              </span>
            </div>
          </article>

          <article className="h-full bg-surface-container border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-sm">
            <span className="font-label text-label-sm text-on-surface-muted">Active Streak</span>
            <div className="flex items-baseline justify-between gap-gutter-sm">
              <span className="font-mono text-display-lg-mobile text-secondary tabular-nums">
                {wallet.streak.days} {wallet.streak.days === 1 ? 'Day' : 'Days'}
              </span>
              <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                {formatMultiplier(wallet.streak.multiplier)} boost
              </span>
            </div>
          </article>
        </section>

        {/* Middle Section: 7-Day Grouped Bar Chart + Effort Breakdown Donut Chart */}
        <section aria-label="Weekly effort charts" className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md items-stretch">
          {/* 7-Day Grouped Bar Chart */}
          <article className="lg:col-span-8 bg-surface-container border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-lg">
            <header className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <h1 className="font-headline text-headline-md text-on-surface">7-Day Minutes Earned vs. Spent</h1>
              <div className="flex items-center gap-gutter-md">
                <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface-muted">
                  <span className="w-2.5 h-2.5 rounded-sm bg-primary" aria-hidden="true" />
                  <span>Minutes Earned</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface-muted">
                  <span className="w-2.5 h-2.5 rounded-sm bg-secondary" aria-hidden="true" />
                  <span>Minutes Spent</span>
                </span>
              </div>
            </header>

            <div className="grid grid-cols-7 gap-gutter-sm items-end h-52 pt-gutter-md border-b border-outline-variant pb-gutter-sm">
              {stats.days.map((day) => {
                const earnedHeightPct = Math.round((day.earned / stats.maxDay) * 100);
                const spentHeightPct = Math.round((day.spent / stats.maxDay) * 100);
                return (
                  <div key={day.key} className="flex flex-col items-center gap-gutter-xs h-full justify-end">
                    <div className="flex items-end gap-1 h-40">
                      <div
                        className="w-3.5 bg-primary rounded-t-sm transition-all duration-surface-enter"
                        style={{ height: `${Math.max(day.earned > 0 ? 6 : 2, earnedHeightPct)}%` }}
                        title={`${day.label} Earned: ${day.earned}m`}
                      />
                      <div
                        className="w-3.5 bg-secondary rounded-t-sm transition-all duration-surface-enter"
                        style={{ height: `${Math.max(day.spent > 0 ? 6 : 2, spentHeightPct)}%` }}
                        title={`${day.label} Spent: ${day.spent}m`}
                      />
                    </div>
                    <span className="font-mono text-mono-sm text-on-surface-muted">{day.label}</span>
                  </div>
                );
              })}
            </div>
          </article>

          {/* Donut Chart: Effort Breakdown */}
          <article className="lg:col-span-4 bg-surface-container border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md">
            <h2 className="font-headline text-headline-md text-on-surface">Effort Breakdown</h2>

            <div className="flex items-center justify-center py-gutter-xs">
              <div className="relative w-40 h-40 flex items-center justify-center">
                <svg className="w-40 h-40 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                  <circle cx="60" cy="60" r={DONUT_RADIUS} fill="none" stroke="#181B25" strokeWidth="14" />
                  {stats.totalEarned7d > 0 && (
                    <>
                      <circle
                        cx="60"
                        cy="60"
                        r={DONUT_RADIUS}
                        fill="none"
                        stroke="#10B981"
                        strokeWidth="14"
                        strokeDasharray={`${stats.rLen.toFixed(2)} ${DONUT_CIRC.toFixed(2)}`}
                        strokeDashoffset="0"
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r={DONUT_RADIUS}
                        fill="none"
                        stroke="#6FFBBE"
                        strokeWidth="14"
                        strokeDasharray={`${stats.wLen.toFixed(2)} ${DONUT_CIRC.toFixed(2)}`}
                        strokeDashoffset={(-stats.rLen).toFixed(2)}
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r={DONUT_RADIUS}
                        fill="none"
                        stroke="#F59E0B"
                        strokeWidth="14"
                        strokeDasharray={`${stats.fLen.toFixed(2)} ${DONUT_CIRC.toFixed(2)}`}
                        strokeDashoffset={(-(stats.rLen + stats.wLen)).toFixed(2)}
                      />
                    </>
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono text-mono-lg text-on-surface tabular-nums">{stats.totalEarned7d}m</span>
                  <span className="font-label text-label-sm text-on-surface-muted">Earned</span>
                </div>
              </div>
            </div>

            <ul className="flex flex-col gap-gutter-xs">
              <li className="flex items-center justify-between font-body text-body-md">
                <span className="inline-flex items-center gap-gutter-sm text-on-surface">
                  <span className="w-2.5 h-2.5 rounded-full bg-primary" aria-hidden="true" />
                  <span>Reading</span>
                </span>
                <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                  {stats.readingPct}% • {stats.reading}m
                </span>
              </li>
              <li className="flex items-center justify-between font-body text-body-md">
                <span className="inline-flex items-center gap-gutter-sm text-on-surface">
                  <span className="w-2.5 h-2.5 rounded-full bg-on-primary-container" aria-hidden="true" />
                  <span>Workout</span>
                </span>
                <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                  {stats.workoutPct}% • {stats.workout}m
                </span>
              </li>
              <li className="flex items-center justify-between font-body text-body-md">
                <span className="inline-flex items-center gap-gutter-sm text-on-surface">
                  <span className="w-2.5 h-2.5 rounded-full bg-secondary" aria-hidden="true" />
                  <span>Focus</span>
                </span>
                <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                  {stats.focusPct}% • {stats.focus}m
                </span>
              </li>
            </ul>
          </article>
        </section>

        {/* Filterable Transaction Table */}
        <section
          aria-labelledby="tx-table-title"
          className="bg-surface-container border border-outline-variant rounded-lg overflow-hidden"
        >
          <header className="flex flex-wrap items-center justify-between gap-gutter-md px-gutter-lg py-gutter-md border-b border-outline-variant">
            <h2 id="tx-table-title" className="font-headline text-headline-md text-on-surface">
              Transaction History
            </h2>
            <div
              className="flex items-center gap-gutter-xs bg-surface-container-high border border-outline-variant rounded-full p-1"
              role="tablist"
              aria-label="Filter transactions"
            >
              {(['all', 'earned', 'spent'] as const).map((tab) => {
                const selected = filter === tab;
                const label = tab === 'all' ? 'All' : tab === 'earned' ? 'Earned' : 'Spent';
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setFilter(tab)}
                    className={
                      selected
                        ? 'px-gutter-md py-1 rounded-full bg-primary text-on-primary font-label text-label-sm'
                        : 'px-gutter-md py-1 rounded-full text-on-surface-muted hover:text-on-surface font-label text-label-sm'
                    }
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </header>

          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-high border-b border-outline-variant">
                <tr>
                  <th scope="col" className="px-gutter-lg py-3 font-label text-label-sm text-on-surface-muted">
                    Date
                  </th>
                  <th scope="col" className="px-gutter-lg py-3 font-label text-label-sm text-on-surface-muted">
                    Activity Type
                  </th>
                  <th scope="col" className="px-gutter-lg py-3 font-label text-label-sm text-on-surface-muted">
                    Multiplier Applied
                  </th>
                  <th
                    scope="col"
                    className="px-gutter-lg py-3 font-label text-label-sm text-on-surface-muted text-right"
                  >
                    Net Delta
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {filteredTxs.map((tx) => {
                  const positive = tx.deltaMins > 0;
                  return (
                    <tr key={tx.id}>
                      <td className="px-gutter-lg py-3.5 font-mono text-mono-sm text-on-surface-muted tabular-nums whitespace-nowrap">
                        {formatTableDate(tx.createdAt)}
                      </td>
                      <td className="px-gutter-lg py-3.5 font-body text-body-md text-on-surface">{tx.description}</td>
                      <td className="px-gutter-lg py-3.5 font-mono text-mono-sm text-on-surface-muted tabular-nums">
                        {tx.multiplier.toFixed(2)}x
                      </td>
                      <td
                        className={`px-gutter-lg py-3.5 font-mono text-mono-md tabular-nums text-right ${
                          positive ? 'text-primary' : 'text-secondary'
                        }`}
                      >
                        {positive ? `+${tx.deltaMins}m` : `${tx.deltaMins}m`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
