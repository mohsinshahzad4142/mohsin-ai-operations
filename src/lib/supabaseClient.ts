import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const PLACEHOLDER_URLS = new Set(['https://your-project-ref.supabase.co']);
const PLACEHOLDER_KEYS = new Set(['your-supabase-anon-key']);

function readEnvValue(primary: unknown, fallback: unknown): string {
  const raw =
    typeof primary === 'string' && primary.trim()
      ? primary.trim()
      : typeof fallback === 'string' && fallback.trim()
        ? fallback.trim()
        : '';
  return raw;
}

const rawUrl = readEnvValue(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.NEXT_PUBLIC_SUPABASE_URL
);
const rawAnonKey = readEnvValue(
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

const supabaseUrl = PLACEHOLDER_URLS.has(rawUrl) ? '' : rawUrl;
const supabaseAnonKey = PLACEHOLDER_KEYS.has(rawAnonKey) ? '' : rawAnonKey;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }

  return cachedClient;
}

export function getSupabaseConfigDiagnostics() {
  return {
    configured: isSupabaseConfigured,
    hasUrl: Boolean(supabaseUrl),
    hasAnonKey: Boolean(supabaseAnonKey),
  };
}
