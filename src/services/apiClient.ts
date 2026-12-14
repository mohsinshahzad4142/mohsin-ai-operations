export async function authorizedApiFetch<T>(params: {
  path: string;
  accessToken: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}): Promise<T> {
  const response = await fetch(params.path, {
    method: params.method ?? 'GET',
    signal: params.signal,
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      ...(params.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(params.body !== undefined ? { body: JSON.stringify(params.body) } : {}),
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload.message === 'string' && payload.message
        ? payload.message
        : `Request failed with status ${response.status}.`;
    throw new Error(message);
  }

  return payload as T;
}
