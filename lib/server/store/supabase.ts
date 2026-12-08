import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { TxCategory, TxKind } from '../../constants';
import type { EarnResult, Transaction } from '../../types';
import { env } from '../env';
import type { Store } from './types';

let admin: SupabaseClient | null = null;

/** Service-role client — server only. Bypasses RLS; used exclusively after the caller is authenticated. */
export function supabaseAdmin(): SupabaseClient {
  if (!admin) {
    admin = createClient(env.supabaseUrl, env.supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}

function firstRow<T>(data: unknown): T {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('empty_rpc_result');
  return row as T;
}

interface TxRow {
  id: string;
  kind: TxKind;
  category: TxCategory;
  delta_mins: number;
  multiplier: number | string;
  balance_after: number;
  description: string;
  created_at: string;
}

export const supabaseStore: Store = {
  kind: 'supabase',

  async getWalletCore(userId) {
    const sb = supabaseAdmin();
    let { data: userRow } = await sb.from('users').select('wallet_balance_mins').eq('id', userId).maybeSingle();
    if (!userRow) {
      await sb.rpc('fm_ensure_user', { p_user: userId });
      ({ data: userRow } = await sb.from('users').select('wallet_balance_mins').eq('id', userId).maybeSingle());
    }
    const { data: streak } = await sb
      .from('streaks')
      .select('current_days, multiplier, last_active_date')
      .eq('user_id', userId)
      .maybeSingle();
    return {
      balanceMins: userRow?.wallet_balance_mins ?? 0,
      streak: {
        days: streak?.current_days ?? 0,
        multiplier: Number(streak?.multiplier ?? 1),
        lastActiveDate: streak?.last_active_date ?? null,
      },
    };
  },

  async listTransactions(userId, sinceIso, limit) {
    const { data, error } = await supabaseAdmin()
      .from('time_transactions')
      .select('id, kind, category, delta_mins, multiplier, balance_after, description, created_at')
      .eq('user_id', userId)
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return ((data ?? []) as TxRow[]).map(
      (r): Transaction => ({
        id: r.id,
        kind: r.kind,
        category: r.category,
        deltaMins: r.delta_mins,
        multiplier: Number(r.multiplier),
        balanceAfter: r.balance_after,
        description: r.description,
        createdAt: r.created_at,
      }),
    );
  },

  async createTask(userId, input) {
    const sb = supabaseAdmin();
    await sb.rpc('fm_ensure_user', { p_user: userId });
    const { data, error } = await sb
      .from('tasks')
      .insert({
        user_id: userId,
        category: input.category,
        base_reward_mins: input.baseReward,
        source_multiplier: input.sourceMultiplier ?? 1,
        content_hash: input.contentHash ?? null,
        metadata: input.metadata ?? {},
      })
      .select('id')
      .single();
    if (error) throw error;
    return data.id as string;
  },

  async finishTask(userId, taskId, status, metadata) {
    const sb = supabaseAdmin();
    const patch: Record<string, unknown> = { status, completed_at: new Date().toISOString() };
    if (metadata) {
      const { data } = await sb.from('tasks').select('metadata').eq('id', taskId).eq('user_id', userId).maybeSingle();
      patch.metadata = { ...((data?.metadata as Record<string, unknown>) ?? {}), ...metadata };
    }
    await sb.from('tasks').update(patch).eq('id', taskId).eq('user_id', userId).eq('status', 'pending');
  },

  async hasPassedReadingHash(userId, hash) {
    const { count } = await supabaseAdmin()
      .from('tasks')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('category', 'reading')
      .eq('status', 'passed')
      .eq('content_hash', hash);
    return (count ?? 0) > 0;
  },

  async earn(userId, input): Promise<EarnResult> {
    const { data, error } = await supabaseAdmin().rpc('fm_earn', {
      p_user: userId,
      p_task: input.taskId,
      p_category: input.category,
      p_base: input.baseReward,
      p_source_mult: input.sourceMultiplier,
      p_daily_cap: input.dailyCap,
      p_description: input.description,
      p_tz: input.tz,
      p_metadata: input.metadata ?? {},
    });
    if (error) {
      // 23505 = unique_violation on tasks_reading_hash_once_idx (replayed content)
      if (error.code === '23505') throw new Error('duplicate_content');
      throw error;
    }
    const row = firstRow<{ credited: number; reward: number; balance: number; streak_days: number; multiplier: number | string; capped: boolean }>(data);
    return {
      credited: row.credited,
      reward: row.reward,
      balance: row.balance,
      streakDays: row.streak_days,
      multiplier: Number(row.multiplier),
      capped: row.capped,
    };
  },

  async spend(userId, input) {
    const { data, error } = await supabaseAdmin().rpc('fm_spend', {
      p_user: userId,
      p_mins: input.mins,
      p_category: input.category,
      p_description: input.description,
      p_metadata: input.metadata ?? {},
    });
    if (error) throw error;
    const row = firstRow<{ debited: number; balance: number }>(data);
    return { debited: row.debited, balance: row.balance };
  },

  async refund(userId, input) {
    const { data, error } = await supabaseAdmin().rpc('fm_refund', {
      p_user: userId,
      p_mins: input.mins,
      p_category: input.category,
      p_description: input.description,
      p_metadata: input.metadata ?? {},
    });
    if (error) throw error;
    const row = firstRow<{ credited: number; balance: number }>(data);
    return { credited: row.credited, balance: row.balance };
  },
};
