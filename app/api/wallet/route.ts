import { json, route } from '@/lib/server/http';
import { buildSnapshot } from '@/lib/server/wallet';

export const dynamic = 'force-dynamic';

export const GET = route(async ({ user, tz }) => {
  const snapshot = await buildSnapshot(user, tz);
  return json(snapshot);
});
