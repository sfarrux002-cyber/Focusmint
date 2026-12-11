import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { currentUser, type AuthedUser } from './auth';
import { safeTimeZone } from './time';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export function json<T>(data: T, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export interface Ctx {
  user: AuthedUser;
  tz: string;
  req: NextRequest;
}

/** Wrap a route handler with authentication, timezone resolution and uniform error envelopes. */
export function route(handler: (ctx: Ctx) => Promise<Response>) {
  return async (req: NextRequest) => {
    try {
      const user = await currentUser();
      if (!user) throw new ApiError(401, 'unauthenticated', 'Sign in to continue.');
      const tz = safeTimeZone(req.headers.get('x-timezone'));
      return await handler({ user, tz, req });
    } catch (err) {
      if (err instanceof ApiError) {
        return json({ error: { code: err.code, message: err.message, ...err.extra } }, err.status);
      }
      console.error('[focusmint:api]', err);
      const message = err instanceof Error && err.message ? err.message : 'Unexpected internal server error.';
      const details = err instanceof Error ? err.name : String(err);
      return json({ error: { code: 'internal_error', message, details } }, 500);
    }
  };
}

export async function readJson<T>(req: NextRequest, maxBytes = 1_000_000): Promise<T> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > maxBytes) throw new ApiError(413, 'payload_too_large', 'Request body is too large.');
  const text = await req.text();
  if (text.length > maxBytes) throw new ApiError(413, 'payload_too_large', 'Request body is too large.');
  try {
    return JSON.parse(text || '{}') as T;
  } catch {
    throw new ApiError(400, 'invalid_json', 'Malformed JSON body.');
  }
}
