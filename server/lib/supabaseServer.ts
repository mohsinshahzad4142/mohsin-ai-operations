import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getServerConfig } from '../config.ts';

export function createUserScopedSupabaseClient(accessToken: string): SupabaseClient | null {
  const config = getServerConfig();
  if (!config.supabaseConfigured) {
    return null;
  }

  return createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export function createAnonSupabaseClient(): SupabaseClient | null {
  const config = getServerConfig();
  if (!config.supabaseConfigured) {
    return null;
  }

  return createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
