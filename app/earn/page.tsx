'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Camera,
  ChevronRight,
  LockKeyhole,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { useWallet } from '@/components/WalletProvider';
import {
  CATEGORIES,
  EXERCISES,
  formatMultiplier,
  multipliedReward,
  type ExerciseId,
} from '@/lib/constants';

const EXERCISE_ORDER: ExerciseId[] = ['squat', 'pushup', 'jumping_jack'];

export default function EarnHubPage() {
  const router = useRouter();
  const { wallet } = useWallet();
  const [selectedExercise, setSelectedExercise] = useState<ExerciseId>('squat');

  const mult = wallet.streak.multiplier;
  const readingReward = multipliedReward(CATEGORIES.reading.baseReward, mult);
  const workoutReward = multipliedReward(CATEGORIES.workout.baseReward, mult);
  const focusReward = multipliedReward(CATEGORIES.focus.baseReward, mult);

  return (
    <div className="min-h-screen max-w-4xl mx-auto px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
      {/* Top Navigation Bar */}
      <header className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-md">
          <Link
            href="/dashboard"
            aria-label="Back to Dashboard"
            className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-surface-container border border-outline-variant text-on-surface transition-colors duration-state-change hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </Link>
          <h1 className="font-headline text-headline-lg text-on-surface">Choose Your Proof of Effort</h1>
        </div>

        <span
          role="status"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-primary-container/60 border border-primary text-on-primary-container font-mono text-mono-sm tabular-nums"
        >
          <Zap className="w-4 h-4 text-secondary fill-secondary" aria-hidden="true" />
          <span>{formatMultiplier(mult)} Streak Boost</span>
        </span>
      </header>

      {/* Stacked Interactive Proof Cards */}
      <main className="flex flex-col gap-gutter-md">
        {/* Card 1: Proof of Knowledge */}
        <Link
          href="/earn/reading"
          className="bg-surface-container border border-outline-variant rounded-xl p-gutter-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-gutter-lg transition-colors duration-state-change hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <div className="flex items-start gap-gutter-md">
            <div className="w-12 h-12 rounded-lg bg-primary-container border border-primary/40 flex items-center justify-center text-primary shrink-0">
              <Camera className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <div className="flex items-center gap-gutter-sm flex-wrap">
                <h2 className="font-headline text-headline-md text-on-surface">Proof of Knowledge</h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-high border border-outline-variant font-label text-label-sm text-on-surface-muted">
                  <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>AI Quiz</span>
                </span>
              </div>
              <p className="font-body text-body-md text-on-surface-muted max-w-prose">
                Snap a photo of your book or notes and pass a 3-question AI comprehension quiz
              </p>
            </div>
          </div>

          <div className="flex items-center gap-gutter-md self-end sm:self-center shrink-0">
            <span className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-primary-container text-on-primary-container border border-primary font-mono text-mono-md tabular-nums">
              +{readingReward}m
            </span>
            <ChevronRight className="w-5 h-5 text-on-surface-muted" aria-hidden="true" />
          </div>
        </Link>

        {/* Card 2: Edge Pose Workout */}
        <article className="bg-surface-container border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md transition-colors duration-state-change hover:border-primary">
          <div
            role="button"
            tabIndex={0}
            onClick={() => router.push(`/earn/workout?exercise=${selectedExercise}`)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                router.push(`/earn/workout?exercise=${selectedExercise}`);
              }
            }}
            className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-gutter-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
          >
            <div className="flex items-start gap-gutter-md">
              <div className="w-12 h-12 rounded-lg bg-primary-container border border-primary/40 flex items-center justify-center text-primary shrink-0">
                <Activity className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="flex flex-col gap-gutter-xs">
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <h2 className="font-headline text-headline-md text-on-surface">Edge Pose Workout</h2>
                  <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-surface-tint border border-primary/40 font-label text-label-sm text-on-primary-container">
                    <ShieldCheck className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                    <span>On-Device AI • No Video Uploaded</span>
                  </span>
                </div>
                <p className="font-body text-body-md text-on-surface-muted">
                  Real-time skeletal rep verification running 100% locally in your browser.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-gutter-md self-end sm:self-center shrink-0">
              <span className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-primary-container text-on-primary-container border border-primary font-mono text-mono-md tabular-nums">
                +{workoutReward}m
              </span>
              <ChevronRight className="w-5 h-5 text-on-surface-muted" aria-hidden="true" />
            </div>
          </div>

          {/* Selectable Exercise Sub-pills */}
          <div
            className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs pl-0 sm:pl-16"
            role="group"
            aria-label="Select workout exercise"
          >
            {EXERCISE_ORDER.map((id) => {
              const ex = EXERCISES[id];
              const active = selectedExercise === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedExercise(id)}
                  onDoubleClick={() => router.push(`/earn/workout?exercise=${id}`)}
                  aria-pressed={active}
                  className={
                    active
                      ? 'px-4 py-2 rounded-full bg-primary-container border border-primary text-on-primary-container font-label text-label-sm transition-colors duration-state-change'
                      : 'px-4 py-2 rounded-full bg-surface-container-high border border-outline-variant text-on-surface-muted hover:text-on-surface font-label text-label-sm transition-colors duration-state-change'
                  }
                >
                  {ex.targetReps} {ex.label}
                </button>
              );
            })}
            <Link
              href={`/earn/workout?exercise=${selectedExercise}`}
              className="ml-auto px-4 py-2 rounded-full bg-primary text-on-primary font-label text-label-sm hover:opacity-90 transition-opacity"
            >
              Start {EXERCISES[selectedExercise].label} →
            </Link>
          </div>
        </article>

        {/* Card 3: Tab-Locked Focus */}
        <Link
          href="/earn/focus"
          className="bg-surface-container border border-outline-variant rounded-xl p-gutter-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-gutter-lg transition-colors duration-state-change hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <div className="flex items-start gap-gutter-md">
            <div className="w-12 h-12 rounded-lg bg-primary-container border border-primary/40 flex items-center justify-center text-primary shrink-0">
              <LockKeyhole className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-md text-on-surface">Tab-Locked Focus</h2>
              <p className="font-body text-body-md text-on-surface-muted max-w-prose">
                25 minutes of uninterrupted deep work. Switching tabs resets progress.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-gutter-md self-end sm:self-center shrink-0">
            <span className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-primary-container text-on-primary-container border border-primary font-mono text-mono-md tabular-nums">
              +{focusReward}m
            </span>
            <ChevronRight className="w-5 h-5 text-on-surface-muted" aria-hidden="true" />
          </div>
        </Link>
      </main>
    </div>
  );
}
