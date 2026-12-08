'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';
import { ArrowLeft, Check, LoaderCircle, LockKeyhole, LogOut } from 'lucide-react';
import { useWallet } from '@/components/WalletProvider';

function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next') || '/dashboard';
  const { wallet, refresh } = useWallet();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const isConfigured = Boolean(supabaseUrl && supabaseAnon);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [busy, setBusy] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(isConfigured);
  const [message, setMessage] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!isConfigured || !supabaseUrl || !supabaseAnon) return;
    let active = true;
    const supabase = createBrowserClient(supabaseUrl, supabaseAnon);
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (!active) return;
        setSignedInEmail(data.user?.email ?? null);
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [isConfigured, supabaseUrl, supabaseAnon]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isConfigured || !supabaseUrl || !supabaseAnon) return;
    setBusy(true);
    setErr(null);
    setMessage(null);
    try {
      const supabase = createBrowserClient(supabaseUrl, supabaseAnon);
      if (mode === 'signin') {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        setSignedInEmail(data.user?.email ?? email);
        await refresh();
        router.push(nextPath);
        router.refresh();
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (data.session) {
          setSignedInEmail(data.user?.email ?? email);
          await refresh();
          router.push(nextPath);
          router.refresh();
        } else {
          setMessage('Account created! Check your inbox to confirm your email, then sign in.');
        }
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    if (!isConfigured || !supabaseUrl || !supabaseAnon) return;
    setBusy(true);
    setErr(null);
    setMessage(null);
    try {
      const supabase = createBrowserClient(supabaseUrl, supabaseAnon);
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setSignedInEmail(null);
      await refresh();
      router.refresh();
      setMessage('Signed out.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Sign out failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen max-w-md mx-auto px-page-margin py-gutter-xl flex flex-col justify-center gap-gutter-lg">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-gutter-sm text-on-surface-muted hover:text-on-surface font-label text-label-sm w-fit"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Dashboard
      </Link>

      <section className="bg-surface-container border border-outline-variant rounded-xl p-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex items-center gap-gutter-sm">
          <span className="w-10 h-10 rounded-md bg-primary-container border border-primary flex items-center justify-center text-primary">
            <LockKeyhole className="w-5 h-5" />
          </span>
          <div>
            <h1 className="font-headline text-headline-md text-on-surface">FocusMint Account</h1>
            <p className="font-body text-body-md text-on-surface-muted">
              {isConfigured ? 'Sign in to sync your Time Wallet with Supabase' : 'Demo mode active — no login required'}
            </p>
          </div>
        </div>

        {!isConfigured ? (
          <div className="rounded-lg bg-surface-tint border border-primary/40 p-gutter-md flex flex-col gap-gutter-sm">
            <p className="font-body text-body-md text-on-primary-container">
              FocusMint is running with its built-in in-memory wallet store because{' '}
              <code className="font-mono text-mono-sm">NEXT_PUBLIC_SUPABASE_URL</code> is not set in{' '}
              <code className="font-mono text-mono-sm">.env.local</code>.
            </p>
            <Link
              href="/dashboard"
              className="mt-1 inline-flex items-center justify-center py-2.5 px-gutter-lg rounded-full bg-primary text-on-primary font-label text-label-lg"
            >
              Continue in Interactive Demo Mode
            </Link>
          </div>
        ) : checkingSession ? (
          <div className="flex items-center gap-2 text-on-surface-muted font-body text-body-md py-4">
            <LoaderCircle className="w-4 h-4 animate-spin" />
            Checking session…
          </div>
        ) : signedInEmail ? (
          <div className="flex flex-col gap-gutter-md">
            <div className="rounded-lg bg-surface-container-high border border-outline-variant p-gutter-md flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-muted">Signed in as</span>
              <span className="font-mono text-mono-md text-on-surface break-all">{signedInEmail}</span>
            </div>
            {wallet.services.database === 'memory' && (
              <p className="rounded-md bg-surface-tint border border-primary/40 px-gutter-md py-2 text-body-md text-on-primary-container">
                Supabase Auth is active, but <code className="font-mono text-mono-sm">SUPABASE_SERVICE_ROLE_KEY</code> is
                missing in <code className="font-mono text-mono-sm">.env.local</code>, so wallet data is still using the
                in-memory demo store.
              </p>
            )}
            {err && (
              <p role="alert" className="rounded-md bg-error-container/60 border border-error px-gutter-md py-2 text-body-md text-on-error-container">
                {err}
              </p>
            )}
            <div className="flex gap-gutter-sm">
              <Link
                href="/dashboard"
                className="flex-1 py-3 rounded-full bg-primary text-on-primary font-label text-label-lg inline-flex items-center justify-center hover:opacity-90"
              >
                Go to Dashboard
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={busy}
                className="px-gutter-lg py-3 rounded-full bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-lg inline-flex items-center justify-center gap-2 hover:border-primary disabled:opacity-50"
              >
                {busy ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
            {wallet.services.database === 'memory' && (
              <p className="rounded-md bg-surface-tint border border-primary/40 px-gutter-md py-2 text-body-md text-on-primary-container">
                Add <code className="font-mono text-mono-sm">SUPABASE_SERVICE_ROLE_KEY</code> to{' '}
                <code className="font-mono text-mono-sm">.env.local</code> to switch the wallet from the in-memory demo
                store to your Supabase database.
              </p>
            )}
            <div className="inline-flex rounded-full bg-surface-container-high border border-outline-variant p-1 self-start">
              <button
                type="button"
                onClick={() => setMode('signin')}
                className={`px-gutter-md py-1 rounded-full font-label text-label-sm ${
                  mode === 'signin' ? 'bg-primary text-on-primary' : 'text-on-surface-muted'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setMode('signup')}
                className={`px-gutter-md py-1 rounded-full font-label text-label-sm ${
                  mode === 'signup' ? 'bg-primary text-on-primary' : 'text-on-surface-muted'
                }`}
              >
                Create Account
              </button>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-muted">Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="rounded-md bg-surface-container-high border border-outline-variant px-gutter-md py-2.5 text-body-md text-on-surface focus:outline-none focus:border-primary"
                placeholder="you@example.com"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-muted">Password</span>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="rounded-md bg-surface-container-high border border-outline-variant px-gutter-md py-2.5 text-body-md text-on-surface focus:outline-none focus:border-primary"
                placeholder="••••••••"
              />
            </label>

            {err && (
              <p role="alert" className="rounded-md bg-error-container/60 border border-error px-gutter-md py-2 text-body-md text-on-error-container">
                {err}
              </p>
            )}
            {message && (
              <p className="rounded-md bg-primary-container/60 border border-primary px-gutter-md py-2 text-body-md text-on-primary-container flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                {message}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-full bg-primary text-on-primary font-label text-label-lg inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50"
            >
              {busy && <LoaderCircle className="w-4 h-4 animate-spin" />}
              {mode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface" />}>
      <AuthForm />
    </Suspense>
  );
}
