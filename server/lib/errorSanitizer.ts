const SENSITIVE_PATTERN =
  /password|secret|token|service_role|gemini_api_key|bearer\s+[a-z0-9\-_.]+|postgres(?:ql)?:\/\//i;

const INTERNAL_PG_ERROR_PREFIXES = ['42', '22', '08', 'XX', '58'];

export function sanitizePublicErrorMessage(
  error: { code?: string; message?: string } | null | undefined,
  fallback: string
): string {
  if (!error) return fallback;
  const code = typeof error.code === 'string' ? error.code : '';
  const message = typeof error.message === 'string' ? error.message.trim() : '';

  if (!message) return fallback;
  if (SENSITIVE_PATTERN.test(message)) {
    return fallback;
  }

  // Allow user-facing PL/pgSQL RAISE EXCEPTION messages (P0001) and explicit PGRST/auth validation text
  if (code && INTERNAL_PG_ERROR_PREFIXES.some((prefix) => code.startsWith(prefix))) {
    return fallback;
  }

  if (/\b(relation|column|constraint|pg_catalog|schema cache|syntax error)\b/i.test(message)) {
    return fallback;
  }

  return message.slice(0, 300);
}
