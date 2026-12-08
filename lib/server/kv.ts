import 'server-only';
import { Redis } from '@upstash/redis';
import { env, hasRedis } from './env';

/**
 * Minimal key-value contract used for ephemeral, TTL-bound state:
 * quiz answer keys, focus/spend sessions, cooldowns, replay nonces and rate limits.
 * Upstash Redis in production, an in-process Map in demo mode.
 */
export interface KV {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, opts?: { ex?: number; nx?: boolean }): Promise<boolean>;
  del(key: string): Promise<void>;
  ttl(key: string): Promise<number>;
  incr(key: string, exSecs: number): Promise<number>;
}

class MemoryKV implements KV {
  private map = new Map<string, { v: string; exp: number | null }>();

  private live(key: string) {
    const e = this.map.get(key);
    if (!e) return null;
    if (e.exp !== null && e.exp <= Date.now()) {
      this.map.delete(key);
      return null;
    }
    return e;
  }
  async get<T>(key: string) {
    const e = this.live(key);
    return e ? (JSON.parse(e.v) as T) : null;
  }
  async set<T>(key: string, value: T, opts?: { ex?: number; nx?: boolean }) {
    if (opts?.nx && this.live(key)) return false;
    this.map.set(key, { v: JSON.stringify(value), exp: opts?.ex ? Date.now() + opts.ex * 1000 : null });
    return true;
  }
  async del(key: string) {
    this.map.delete(key);
  }
  async ttl(key: string) {
    const e = this.live(key);
    if (!e) return -2;
    if (e.exp === null) return -1;
    return Math.ceil((e.exp - Date.now()) / 1000);
  }
  async incr(key: string, exSecs: number) {
    const e = this.live(key);
    const next = (e ? Number(JSON.parse(e.v)) : 0) + 1;
    this.map.set(key, { v: JSON.stringify(next), exp: e?.exp ?? Date.now() + exSecs * 1000 });
    return next;
  }
}

class UpstashKV implements KV {
  constructor(private redis: Redis) {}
  async get<T>(key: string) {
    return (await this.redis.get<T>(key)) ?? null;
  }
  async set<T>(key: string, value: T, opts?: { ex?: number; nx?: boolean }) {
    let res: unknown;
    if (opts?.nx && opts.ex) res = await this.redis.set(key, value, { nx: true, ex: opts.ex });
    else if (opts?.nx) res = await this.redis.set(key, value, { nx: true });
    else if (opts?.ex) res = await this.redis.set(key, value, { ex: opts.ex });
    else res = await this.redis.set(key, value);
    return res === 'OK' || res === true;
  }
  async del(key: string) {
    await this.redis.del(key);
  }
  async ttl(key: string) {
    return this.redis.ttl(key);
  }
  async incr(key: string, exSecs: number) {
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, exSecs);
    return n;
  }
}

const g = globalThis as unknown as { __fmKV?: KV };

export function kv(): KV {
  if (!g.__fmKV) {
    g.__fmKV = hasRedis
      ? new UpstashKV(new Redis({ url: env.redisUrl, token: env.redisToken }))
      : new MemoryKV();
  }
  return g.__fmKV;
}

export const keys = {
  quiz: (taskId: string) => `fm:quiz:${taskId}`,
  readingCooldown: (uid: string) => `fm:cooldown:reading:${uid}`,
  focus: (uid: string) => `fm:focus:${uid}`,
  spend: (uid: string) => `fm:spend:${uid}`,
  workoutNonce: (uid: string, sid: string) => `fm:workout:nonce:${uid}:${sid}`,
  rate: (bucket: string, uid: string) => `fm:rate:${bucket}:${uid}`,
};

/** Fixed-window rate limiter. Returns true when the call is allowed. */
export async function rateLimit(bucket: string, uid: string, limit: number, windowSecs: number) {
  const n = await kv().incr(keys.rate(bucket, uid), windowSecs);
  return n <= limit;
}
