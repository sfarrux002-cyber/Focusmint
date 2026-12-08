'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BadgeCheck, Check, CircleX, LoaderCircle } from 'lucide-react';
import type { ReadingInitResponse, ReadingSubmitResponse } from '@/lib/types';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;
const TIMER_RADIUS = 24;
const TIMER_CIRC = 2 * Math.PI * TIMER_RADIUS; // 150.8

interface QuizModalProps {
  quiz: ReadingInitResponse;
  submitting: boolean;
  result: ReadingSubmitResponse | null;
  submitError: string | null;
  onSubmitAll: (answers: number[], durationsMs: number[]) => void;
  onClose: () => void;
}

export function ReadingQuizModal({
  quiz,
  submitting,
  result,
  submitError,
  onSubmitAll,
  onClose,
}: QuizModalProps) {
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(quiz.secondsPerQuestion);

  const answersRef = useRef<number[]>([]);
  const durationsRef = useRef<number[]>([]);
  const questionStartRef = useRef<number>(Date.now());
  const submittedRef = useRef(false);

  const advance = useCallback(
    (choice: number) => {
      if (submittedRef.current) return;
      const elapsed = Date.now() - questionStartRef.current;
      const nextAnswers = [...answersRef.current, choice];
      const nextDurations = [...durationsRef.current, elapsed];
      answersRef.current = nextAnswers;
      durationsRef.current = nextDurations;

      if (nextAnswers.length >= quiz.questions.length) {
        submittedRef.current = true;
        onSubmitAll(nextAnswers, nextDurations);
      } else {
        questionStartRef.current = Date.now();
        setStep(nextAnswers.length);
        setSelected(null);
        setSecondsLeft(quiz.secondsPerQuestion);
      }
    },
    [onSubmitAll, quiz.questions.length, quiz.secondsPerQuestion],
  );

  // Strict 45-second per-question countdown
  useEffect(() => {
    if (result || submitting) return;
    questionStartRef.current = Date.now();
    const interval = window.setInterval(() => {
      const elapsedSecs = Math.floor((Date.now() - questionStartRef.current) / 1000);
      const rem = Math.max(0, quiz.secondsPerQuestion - elapsedSecs);
      setSecondsLeft(rem);
      if (rem <= 0) {
        window.clearInterval(interval);
        advance(-1);
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [step, result, submitting, quiz.secondsPerQuestion, advance]);

  const currentQ = quiz.questions[step];
  const progressRatio = secondsLeft / quiz.secondsPerQuestion;
  const dashOffset = TIMER_CIRC * (1 - progressRatio);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-page-margin overflow-y-auto">
      <div aria-hidden="true" className="fixed inset-0 bg-surface/80 backdrop-blur-md" />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="quiz-question-prompt"
        className="relative z-10 w-full max-w-xl bg-surface-container border border-outline-variant rounded-xl p-gutter-xl flex flex-col gap-gutter-lg shadow-2xl animate-surface-in"
      >
        {result ? (
          /* Final Score Verdict Screen */
          <div className="flex flex-col gap-gutter-lg">
            <div className="flex items-center gap-gutter-md">
              <span
                className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${
                  result.passed
                    ? 'bg-primary-container border border-primary text-primary'
                    : 'bg-error-container border border-error text-error'
                }`}
              >
                {result.passed ? <Check className="w-6 h-6" /> : <CircleX className="w-6 h-6" />}
              </span>
              <div>
                <h1 id="quiz-question-prompt" className="font-headline text-headline-md text-on-surface">
                  {result.passed
                    ? `Comprehension Verified! +${result.credited}m Unlocked`
                    : `Score ${result.score}/${result.total} — 2/3 Required`}
                </h1>
                <p className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                  {result.passed
                    ? `Score ${result.score}/${result.total} • New wallet balance: ${result.balance}m`
                    : '10-minute quiz cooldown activated before re-scanning'}
                </p>
              </div>
            </div>

            <ul className="flex flex-col gap-gutter-sm">
              {quiz.questions.map((q, idx) => {
                const userAns = answersRef.current[idx] ?? -1;
                const correctIdx = result.correctIndexes[idx];
                const isCorrect = userAns === correctIdx;
                return (
                  <li
                    key={idx}
                    className={`rounded-md p-gutter-md border ${
                      isCorrect
                        ? 'bg-primary-container/25 border-primary/50'
                        : 'bg-surface-container-high border-outline-variant'
                    } flex flex-col gap-1`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-mono-sm text-on-surface">
                        Q{idx + 1}: {isCorrect ? 'Correct' : userAns === -1 ? 'Timed out' : 'Incorrect'}
                      </span>
                      <span className="font-mono text-mono-sm text-primary">
                        Answer: {OPTION_LETTERS[correctIdx]}
                      </span>
                    </div>
                    <p className="font-body text-body-md text-on-surface-muted">{result.explanations[idx]}</p>
                  </li>
                );
              })}
            </ul>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-3.5 rounded-full bg-primary text-on-primary font-label text-label-lg hover:opacity-90 transition-opacity"
            >
              {result.passed ? 'Return to Wallet Dashboard' : 'Back to Proof of Knowledge'}
            </button>
          </div>
        ) : (
          /* Active 3-Question Quiz Flow */
          <>
            <header className="flex flex-wrap items-center justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-sm">
                {/* 3-Question Step Indicators */}
                <div className="flex items-center gap-gutter-sm" aria-label={`Question ${step + 1} of ${quiz.questions.length}`}>
                  {quiz.questions.map((_, i) => {
                    const completed = i < step;
                    const active = i === step;
                    return (
                      <div key={i} className="flex items-center gap-gutter-sm">
                        {completed ? (
                          <span className="w-7 h-7 rounded-full bg-primary text-on-primary flex items-center justify-center font-mono text-mono-sm">
                            <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                          </span>
                        ) : active ? (
                          <span className="w-7 h-7 rounded-full bg-primary-container border-2 border-primary text-on-primary-container flex items-center justify-center font-mono text-mono-sm tabular-nums">
                            {i + 1}
                          </span>
                        ) : (
                          <span className="w-7 h-7 rounded-full bg-surface-container-high border border-outline-variant text-on-surface-muted flex items-center justify-center font-mono text-mono-sm tabular-nums">
                            {i + 1}
                          </span>
                        )}
                        {i < quiz.questions.length - 1 && (
                          <span
                            className={`w-6 h-0.5 rounded-full ${i < step ? 'bg-primary' : 'bg-outline-variant'}`}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Verified Source Badge */}
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-tint border border-primary/40 font-label text-label-sm text-on-primary-container w-fit">
                  <BadgeCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                  <span>
                    {quiz.detectedSource === 'digital' ? 'Digital Notes' : 'Book Page'} Verified • {quiz.wordCount} words
                  </span>
                </span>
              </div>

              {/* Circular Countdown Timer (45s in Warm Amber) */}
              <div
                className="relative w-14 h-14 flex items-center justify-center shrink-0"
                aria-label={`${secondsLeft} seconds remaining`}
              >
                <svg className="w-14 h-14 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
                  <circle cx="28" cy="28" r={TIMER_RADIUS} fill="none" stroke="#181B25" strokeWidth="4" />
                  <circle
                    cx="28"
                    cy="28"
                    r={TIMER_RADIUS}
                    fill="none"
                    stroke={secondsLeft <= 10 ? '#FF5449' : '#F59E0B'}
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={TIMER_CIRC.toFixed(1)}
                    strokeDashoffset={dashOffset.toFixed(1)}
                  />
                </svg>
                <span
                  className={`absolute font-mono text-mono-sm tabular-nums ${
                    secondsLeft <= 10 ? 'text-error' : 'text-secondary'
                  }`}
                >
                  {secondsLeft}s
                </span>
              </div>
            </header>

            {/* Question Prompt */}
            <div className="flex flex-col gap-gutter-md">
              <h1 id="quiz-question-prompt" className="font-headline text-headline-md text-on-surface text-balance">
                {currentQ.prompt}
              </h1>

              {/* Four Selectable Answer Cards (A, B, C, D) */}
              <div className="flex flex-col gap-gutter-sm" role="radiogroup" aria-label="Answer choices">
                {currentQ.options.map((opt, idx) => {
                  const isChecked = selected === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      role="radio"
                      aria-checked={isChecked}
                      disabled={submitting}
                      onClick={() => setSelected(idx)}
                      className={
                        isChecked
                          ? 'w-full text-left p-gutter-md rounded-md bg-primary-container/50 border border-primary flex items-start gap-gutter-md transition-colors duration-state-change'
                          : 'w-full text-left p-gutter-md rounded-md bg-surface-container-high border border-outline-variant hover:border-outline flex items-start gap-gutter-md transition-colors duration-state-change'
                      }
                    >
                      <span
                        className={
                          isChecked
                            ? 'w-7 h-7 rounded-sm bg-primary text-on-primary flex items-center justify-center font-mono text-mono-sm shrink-0'
                            : 'w-7 h-7 rounded-sm bg-surface-container border border-outline-variant flex items-center justify-center font-mono text-mono-sm text-on-surface-muted shrink-0'
                        }
                      >
                        {OPTION_LETTERS[idx]}
                      </span>
                      <span className="font-body text-body-md text-on-surface">{opt}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {submitError && (
              <p role="alert" className="rounded-md bg-error-container/60 border border-error px-gutter-md py-2 text-body-md text-on-error-container">
                {submitError}
              </p>
            )}

            {/* Full-Width Submit Answer Button */}
            <footer>
              <button
                type="button"
                disabled={selected === null || submitting}
                onClick={() => {
                  if (selected !== null) advance(selected);
                }}
                className="w-full py-3.5 rounded-full bg-primary text-on-primary font-label text-label-lg inline-flex items-center justify-center gap-2 transition-opacity duration-state-change hover:opacity-90 disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {submitting && <LoaderCircle className="w-4 h-4 animate-spin" />}
                <span>
                  {submitting
                    ? 'Verifying Comprehension...'
                    : step + 1 < quiz.questions.length
                      ? 'Submit Answer'
                      : 'Submit Final Answer'}
                </span>
              </button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
