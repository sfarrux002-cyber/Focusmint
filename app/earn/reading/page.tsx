'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  BadgeCheck,
  Camera,
  CircleCheck,
  CircleX,
  Flame,
  ImagePlus,
  ScanSearch,
  ScanText,
  Sparkles,
  Trash,
} from 'lucide-react';
import { ReadingQuizModal } from '@/components/ReadingQuizModal';
import { broadcastWalletChange, useWallet } from '@/components/WalletProvider';
import { apiFetch, ClientApiError } from '@/lib/apiClient';
import {
  CATEGORIES,
  READING,
  SOURCE_MULTIPLIER,
  formatMultiplier,
  multipliedReward,
  type ReadingSource,
} from '@/lib/constants';
import { analyzePageImage, createSampleBookPageFile, type ImageQualityReport } from '@/lib/imageQuality';
import type { ReadingInitResponse, ReadingSubmitResponse } from '@/lib/types';

interface StagedPage {
  id: string;
  name: string;
  report: ImageQualityReport;
}

function formatClientError(e: unknown, fallback: string): string {
  if (e instanceof ClientApiError) {
    const details =
      typeof e.extra?.details === 'string' && e.extra.details && e.extra.details !== e.message
        ? ` — ${e.extra.details}`
        : '';
    return `HTTP ${e.status} [${e.code}]: ${e.message}${details}`;
  }
  return e instanceof Error ? e.message : fallback;
}

export default function ReadingPage() {
  const router = useRouter();
  const { wallet, refresh } = useWallet();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [source, setSource] = useState<ReadingSource>('physical');
  const [pages, setPages] = useState<StagedPage[]>([]);
  const [analyzingLocal, setAnalyzingLocal] = useState(false);
  const [scanningOcr, setScanningOcr] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [quiz, setQuiz] = useState<ReadingInitResponse | null>(null);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [quizResult, setQuizResult] = useState<ReadingSubmitResponse | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const physicalReward = multipliedReward(CATEGORIES.reading.baseReward, wallet.streak.multiplier, SOURCE_MULTIPLIER.physical);
  const digitalReward = multipliedReward(CATEGORIES.reading.baseReward, wallet.streak.multiplier, SOURCE_MULTIPLIER.digital);

  async function handleFiles(fileList: FileList | File[]) {
    setError(null);
    const incoming = Array.from(fileList).slice(0, READING.maxPages - pages.length);
    if (incoming.length === 0) return;

    setAnalyzingLocal(true);
    try {
      const analyzed: StagedPage[] = [];
      for (const file of incoming) {
        const report = await analyzePageImage(file);
        analyzed.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          report,
        });
      }
      setPages((prev) => [...prev, ...analyzed].slice(0, READING.maxPages));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not inspect image quality.');
    } finally {
      setAnalyzingLocal(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleLoadSamplePage() {
    setError(null);
    setAnalyzingLocal(true);
    try {
      const file = await createSampleBookPageFile(pages.length + 1);
      await handleFiles([file]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create sample page.');
      setAnalyzingLocal(false);
    }
  }

  function removePage(id: string) {
    setPages((prev) => prev.filter((p) => p.id !== id));
    setError(null);
  }

  const allSharp = pages.length > 0 && pages.every((p) => p.report.sharpnessOk);
  const allLit = pages.length > 0 && pages.every((p) => p.report.luminanceOk);
  const allQualityOk = pages.length > 0 && pages.every((p) => p.report.ok);

  async function handleStartQuiz() {
    if (!allQualityOk || scanningOcr) return;
    setError(null);
    setScanningOcr(true);
    setScanProgress(22);

    const ticker = window.setInterval(() => {
      setScanProgress((p) => (p < 88 ? p + 11 : p));
    }, 320);

    try {
      const res = await apiFetch<ReadingInitResponse>('/api/verify/reading/init', {
        method: 'POST',
        body: JSON.stringify({
          source,
          images: pages.map((p) => ({ mimeType: p.report.mimeType, data: p.report.dataUrl })),
        }),
      });
      setScanProgress(100);
      setQuizResult(null);
      setSubmitError(null);
      setQuiz(res);
    } catch (e) {
      setError(formatClientError(e, 'OCR verification failed.'));
    } finally {
      window.clearInterval(ticker);
      setScanningOcr(false);
    }
  }

  async function handleSubmitQuiz(answers: number[], durationsMs: number[]) {
    if (!quiz) return;
    setSubmittingQuiz(true);
    setSubmitError(null);
    try {
      const res = await apiFetch<ReadingSubmitResponse>('/api/verify/reading/submit', {
        method: 'POST',
        body: JSON.stringify({
          taskId: quiz.taskId,
          answers,
          durationsMs,
        }),
      });
      setQuizResult(res);
      await refresh();
      broadcastWalletChange();
    } catch (e) {
      setSubmitError(formatClientError(e, 'Failed to submit quiz answers.'));
    } finally {
      setSubmittingQuiz(false);
    }
  }

  function handleCloseModal() {
    const passed = quizResult?.passed;
    setQuiz(null);
    setQuizResult(null);
    setPages([]);
    if (passed) {
      router.push('/dashboard');
    }
  }

  const avgSharpness =
    pages.length > 0 ? Math.round(pages.reduce((a, p) => a + p.report.sharpnessVariance, 0) / pages.length) : null;
  const avgLum =
    pages.length > 0 ? Math.round(pages.reduce((a, p) => a + p.report.meanLuminance, 0) / pages.length) : null;

  return (
    <div className="min-h-screen max-w-4xl mx-auto px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
      {/* Top Navigation Bar */}
      <header className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-md">
          <Link
            href="/earn"
            aria-label="Back to Task Selection Hub"
            className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-surface-container border border-outline-variant text-on-surface transition-colors duration-state-change hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </Link>
          <div className="flex flex-col">
            <h1 className="font-headline text-headline-lg text-on-surface">Proof of Knowledge</h1>
            <p className="font-body text-body-md text-on-surface-muted">
              Capture 1–3 pages of your book or handwritten notes for on-device quality check &amp; AI OCR
            </p>
          </div>
        </div>

        <span
          role="status"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-primary-container/60 border border-primary text-on-primary-container font-mono text-mono-sm tabular-nums"
        >
          <Flame className="w-4 h-4 text-secondary fill-secondary" aria-hidden="true" />
          <span>
            {wallet.streak.days}d • {formatMultiplier(wallet.streak.multiplier)}
          </span>
        </span>
      </header>

      {/* Main Centered Upload & OCR Card */}
      <main className="flex flex-col gap-gutter-lg">
        <section className="bg-surface-container border border-outline-variant rounded-xl p-gutter-xl flex flex-col gap-gutter-lg">
          {/* Source Type Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <span className="font-label text-label-sm text-on-surface-muted">Source Material</span>
            <div
              className="inline-flex items-center gap-gutter-xs bg-surface-container-high border border-outline-variant rounded-full p-1"
              role="radiogroup"
              aria-label="Source type"
            >
              <button
                type="button"
                role="radio"
                aria-checked={source === 'physical'}
                onClick={() => setSource('physical')}
                className={
                  source === 'physical'
                    ? 'px-gutter-md py-1.5 rounded-full bg-primary text-on-primary font-label text-label-sm transition-colors duration-state-change'
                    : 'px-gutter-md py-1.5 rounded-full text-on-surface-muted hover:text-on-surface font-label text-label-sm transition-colors duration-state-change'
                }
              >
                Physical Book/Notes (+{physicalReward}m)
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={source === 'digital'}
                onClick={() => setSource('digital')}
                className={
                  source === 'digital'
                    ? 'px-gutter-md py-1.5 rounded-full bg-primary text-on-primary font-label text-label-sm transition-colors duration-state-change'
                    : 'px-gutter-md py-1.5 rounded-full text-on-surface-muted hover:text-on-surface font-label text-label-sm transition-colors duration-state-change'
                }
              >
                Digital Notes (-25% • +{digitalReward}m)
              </button>
            </div>
          </div>

          {/* Hidden File Input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            capture="environment"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void handleFiles(e.target.files);
            }}
          />

          {/* Drag & Drop / Camera Capture Zone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files) void handleFiles(e.dataTransfer.files);
            }}
            className="border-2 border-dashed border-outline hover:border-primary rounded-xl bg-surface p-gutter-xl flex flex-col items-center justify-center text-center gap-gutter-md transition-colors duration-state-change"
          >
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={pages.length >= READING.maxPages || analyzingLocal}
              className="w-16 h-16 rounded-full bg-primary-container border border-primary flex items-center justify-center text-primary hover:opacity-90 disabled:opacity-40"
              aria-label="Open camera or choose photo"
            >
              <Camera className="w-7 h-7" aria-hidden="true" />
            </button>

            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-md text-on-surface">Drop 1–3 page photos or open camera</h2>
              <p className="font-body text-body-md text-on-surface-muted">
                Laplacian blur &amp; luminance verified locally • {pages.length} of {READING.maxPages} pages staged
              </p>
            </div>

            {pages.length === 0 && (
              <div className="flex flex-wrap items-center justify-center gap-gutter-sm">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-gutter-lg py-2 rounded-full bg-surface-container-high border border-outline-variant hover:border-primary font-label text-label-sm text-on-surface"
                >
                  Choose Photo / Camera
                </button>
                <button
                  type="button"
                  onClick={() => void handleLoadSamplePage()}
                  className="inline-flex items-center gap-1.5 px-gutter-lg py-2 rounded-full bg-primary-container/60 border border-primary/60 hover:border-primary font-label text-label-sm text-on-primary-container"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  Load Sample Book Page
                </button>
              </div>
            )}

            {/* Staged Page Thumbnails */}
            <div className="grid grid-cols-3 gap-gutter-md w-full max-w-md pt-gutter-xs">
              {pages.map((p, idx) => (
                <div
                  key={p.id}
                  className={`relative aspect-[3/4] rounded-md bg-surface-container border p-gutter-sm flex flex-col justify-between overflow-hidden ${
                    p.report.ok ? 'border-primary/60' : 'border-error'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.report.dataUrl}
                    alt={`Staged page ${idx + 1}`}
                    className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none"
                  />
                  <div className="relative z-10 flex items-center justify-between">
                    <span className="font-mono text-mono-sm text-primary tabular-nums">P.{idx + 1}</span>
                    <div className="flex items-center gap-1">
                      {p.report.ok ? (
                        <CircleCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                      ) : (
                        <CircleX className="w-4 h-4 text-error" aria-hidden="true" />
                      )}
                      <button
                        type="button"
                        onClick={() => removePage(p.id)}
                        aria-label={`Remove page ${idx + 1}`}
                        className="p-0.5 rounded hover:bg-surface/70 text-on-surface-muted hover:text-error"
                      >
                        <Trash className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="relative z-10 flex flex-col items-start text-left">
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                      σ² {p.report.sharpnessVariance}
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                      {p.report.ok
                        ? `Lum ${p.report.meanLuminance}`
                        : !p.report.sharpnessOk
                          ? 'Too blurry'
                          : 'Bad lighting'}
                    </span>
                  </div>
                </div>
              ))}

              {pages.length < READING.maxPages && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={analyzingLocal}
                  className="aspect-[3/4] rounded-md bg-surface-container-high border border-dashed border-outline-variant hover:border-primary p-gutter-sm flex flex-col items-center justify-center gap-gutter-xs text-on-surface-muted hover:text-primary transition-colors duration-state-change"
                >
                  <ImagePlus className="w-6 h-6" aria-hidden="true" />
                  <span className="font-label text-label-sm">
                    {analyzingLocal ? 'Checking...' : `Add Page ${pages.length + 1}`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Client-Side Quality Checklist Pill Bar */}
          <div
            className={`flex flex-wrap items-center justify-center gap-gutter-sm px-gutter-md py-3 rounded-full border ${
              pages.length === 0
                ? 'bg-surface-container-high border-outline-variant'
                : allQualityOk
                  ? 'bg-surface-tint border-primary/40'
                  : 'bg-error-container/50 border-error'
            }`}
          >
            {allQualityOk || pages.length === 0 ? (
              <BadgeCheck className="w-4 h-4 text-primary" aria-hidden="true" />
            ) : (
              <CircleX className="w-4 h-4 text-error" aria-hidden="true" />
            )}
            <span
              className={`font-mono text-mono-sm tabular-nums ${
                pages.length === 0
                  ? 'text-on-surface-muted'
                  : allQualityOk
                    ? 'text-on-primary-container'
                    : 'text-on-error-container'
              }`}
            >
              {pages.length === 0
                ? `Sharpness: Awaiting photo • Luminance: Awaiting photo • Min ${READING.minWords} words`
                : `Sharpness: ${allSharp ? `Optimal (σ²=${avgSharpness})` : `Blurry (σ²=${avgSharpness} < 55)`} • Luminance: ${
                    allLit ? `Good (${avgLum})` : `Out of range (${avgLum})`
                  } • Min ${READING.minWords} words`}
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-error-container/60 border border-error px-gutter-lg py-3 font-body text-body-md text-on-error-container"
            >
              {error}
            </div>
          )}

          {/* Primary CTA + Scanning State Preview */}
          <div className="flex flex-col gap-gutter-md">
            <button
              type="button"
              disabled={!allQualityOk || scanningOcr}
              onClick={() => void handleStartQuiz()}
              className="w-full py-3.5 px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-lg inline-flex items-center justify-center gap-gutter-sm transition-opacity duration-state-change hover:opacity-90 disabled:opacity-45"
            >
              <ScanText className="w-5 h-5" aria-hidden="true" />
              <span>
                {scanningOcr ? 'Extracting Text & Generating Quiz...' : 'Verify Text & Start 3-Question Quiz'}
              </span>
            </button>

            {scanningOcr && (
              <div className="rounded-lg bg-surface-container-high border border-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md">
                <div className="flex items-center gap-gutter-sm">
                  <span className="w-8 h-8 rounded-full bg-primary-container flex items-center justify-center text-primary shrink-0">
                    <ScanSearch className="w-4 h-4 animate-pulse" aria-hidden="true" />
                  </span>
                  <div className="flex flex-col">
                    <span className="font-label text-label-sm text-on-surface">
                      OCR Scan Preview: Extracting key concepts...
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
                      SHA-256 duplicate check • Generating 3 comprehension checks
                    </span>
                  </div>
                </div>
                <span className="font-mono text-mono-sm text-primary tabular-nums shrink-0">{scanProgress}%</span>
              </div>
            )}
          </div>
        </section>
      </main>

      {quiz && (
        <ReadingQuizModal
          quiz={quiz}
          submitting={submittingQuiz}
          result={quizResult}
          submitError={submitError}
          onSubmitAll={handleSubmitQuiz}
          onClose={handleCloseModal}
        />
      )}
    </div>
  );
}
