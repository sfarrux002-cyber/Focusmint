export class ClientApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-timezone', browserTimeZone());
  if (init.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
    cache: 'no-store',
  });

  const rawText = await res.text().catch(() => '');
  let payload: { error?: { code?: string; message?: string; [k: string]: unknown } } = {};
  if (rawText) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = {};
    }
  }
  if (!res.ok) {
    const err = payload?.error ?? {};
    const fallbackMsg = rawText ? rawText.slice(0, 300) : `Request failed (${res.status})`;
    throw new ClientApiError(res.status, err.code ?? 'http_error', err.message ?? fallbackMsg, err);
  }
  return payload as T;
}
