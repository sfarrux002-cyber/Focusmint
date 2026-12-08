import 'server-only';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { env, hasSupabase } from './env';

export const DEMO_COOKIE = 'fm_demo_uid';

export interface AuthedUser {
  id: string;
  email: string | null;
  demo: boolean;
}

/** Cookie-bound Supabase client for Route Handlers / Server Components (Next 15 async cookies). */
export async function supabaseServer() {
  const cookieStore = await cookies();
  return createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component — middleware refreshes the session instead.
        }
      },
    },
  });
}

/**
 * Resolve the calling user.
 *  - Live mode: verified Supabase Auth user (getUser() validates the JWT with Supabase).
 *  - Demo mode: an anonymous per-browser id from the `fm_demo_uid` cookie (set by middleware).
 */
export async function currentUser(): Promise<AuthedUser | null> {
  if (hasSupabase) {
    const sb = await supabaseServer();
    const { data, error } = await sb.auth.getUser();
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email ?? null, demo: false };
  }
  const cookieStore = await cookies();
  const raw = cookieStore.get(DEMO_COOKIE)?.value ?? '';
  const id = /^[a-zA-Z0-9-]{8,64}$/.test(raw) ? `demo-${raw}` : 'demo-user';
  return { id, email: null, demo: true };
}
