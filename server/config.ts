import 'dotenv/config';

export interface ServerRuntimeConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  appUrl: string;
  hasGeminiApiKey: boolean;
  geminiModel: string;
  geminiTimeoutMs: number;
  geminiMaxRetries: number;
  aiRateLimitPerMinute: number;
  documentStorageBucket: string;
  maxPdfUploadBytes: number;
  maxPdfPages: number;
  maxAiConcurrentJobs: number;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseConfigured: boolean;
  hasServiceRoleKey: boolean;
}

function isPlaceholder(value: string, placeholders: string[]): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return placeholders.includes(trimmed);
}

function clampInteger(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

export function getServerConfig(): ServerRuntimeConfig {
  const port = Number(process.env.PORT ?? 3000) || 3000;
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const geminiKey = process.env.GEMINI_API_KEY ?? '';
  const geminiModel = (process.env.GEMINI_MODEL ?? 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';
  const geminiTimeoutMs = clampInteger(process.env.GEMINI_TIMEOUT_MS, 45000, 5000, 90000);
  const geminiMaxRetries = clampInteger(process.env.GEMINI_MAX_RETRIES, 2, 0, 3);
  const aiRateLimitPerMinute = clampInteger(process.env.AI_RATE_LIMIT_PER_MINUTE, 20, 1, 120);
  const documentStorageBucket =
    (process.env.DOCUMENT_STORAGE_BUCKET ?? 'business-documents').trim() || 'business-documents';
  const maxPdfUploadBytes = clampInteger(
    process.env.MAX_PDF_UPLOAD_BYTES,
    10 * 1024 * 1024,
    1024 * 1024,
    25 * 1024 * 1024
  );
  const maxPdfPages = clampInteger(process.env.MAX_PDF_PAGES, 40, 1, 100);
  const maxAiConcurrentJobs = clampInteger(process.env.MAX_AI_CONCURRENT_JOBS, 2, 1, 8);

  const rawSupabaseUrl =
    process.env.VITE_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const rawSupabaseAnonKey =
    process.env.VITE_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  const supabaseUrl = isPlaceholder(rawSupabaseUrl, ['https://your-project-ref.supabase.co'])
    ? ''
    : rawSupabaseUrl.trim();
  const supabaseAnonKey = isPlaceholder(rawSupabaseAnonKey, ['your-supabase-anon-key'])
    ? ''
    : rawSupabaseAnonKey.trim();

  return {
    port,
    nodeEnv,
    isProduction: nodeEnv === 'production',
    appUrl: process.env.APP_URL ?? `http://localhost:${port}`,
    hasGeminiApiKey: Boolean(geminiKey.trim() && geminiKey.trim() !== 'MY_GEMINI_API_KEY'),
    geminiModel,
    geminiTimeoutMs,
    geminiMaxRetries,
    aiRateLimitPerMinute,
    documentStorageBucket,
    maxPdfUploadBytes,
    maxPdfPages,
    maxAiConcurrentJobs,
    supabaseUrl,
    supabaseAnonKey,
    supabaseConfigured: Boolean(supabaseUrl && supabaseAnonKey),
    hasServiceRoleKey: Boolean(serviceRoleKey.trim()),
  };
}
