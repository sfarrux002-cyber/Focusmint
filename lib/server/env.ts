import 'server-only';

/** Runtime service detection. Each integration independently falls back to an in-memory/demo implementation. */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  redisUrl: process.env.UPSTASH_REDIS_REST_URL ?? '',
  redisToken: process.env.UPSTASH_REDIS_REST_TOKEN ?? '',
  geminiKey: process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || '',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
  focusDurationSecs: clampInt(process.env.FOCUS_DURATION_SECONDS, 25 * 60, 30, 3 * 60 * 60),
};

export const hasSupabase = Boolean(env.supabaseUrl && env.supabaseAnonKey && env.supabaseServiceKey);
export const hasRedis = Boolean(env.redisUrl && env.redisToken);
export const hasGemini = Boolean(env.geminiKey);

export function services() {
  return {
    database: hasSupabase ? ('supabase' as const) : ('memory' as const),
    cache: hasRedis ? ('upstash' as const) : ('memory' as const),
    ai: hasGemini ? ('gemini' as const) : ('demo' as const),
  };
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number) {
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
