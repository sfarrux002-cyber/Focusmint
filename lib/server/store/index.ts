import 'server-only';
import { hasSupabase } from '../env';
import { memoryStore } from './memory';
import { supabaseStore } from './supabase';
import type { Store } from './types';

export function store(): Store {
  return hasSupabase ? supabaseStore : memoryStore;
}

export type { Store } from './types';
