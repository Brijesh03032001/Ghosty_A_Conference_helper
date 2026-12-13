// Confirms the caller is a signed-in Ghosty user before any AI money is spent.
//
// The app's publishable key ships inside the app, so anyone could call these
// functions with it. Only a real user session (an access token issued by
// Supabase Auth) is accepted. The token is checked by asking Supabase Auth
// directly, which works with both legacy and new JWT signing keys.

import { HttpError } from './http.ts';

export interface AuthedUser {
  id: string;
  email: string | null;
}

export async function requireUser(request: Request): Promise<AuthedUser> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  if (!supabaseUrl) {
    throw new HttpError(500, 'config', 'SUPABASE_URL is not available to the function.');
  }

  const authorization = request.headers.get('authorization') ?? '';
  const token = authorization.replace(/^Bearer\s+/i, '').trim();
  // The app's publishable key is not a user session.
  if (!token || token.startsWith('sb_')) {
    throw new HttpError(401, 'not_signed_in', 'Sign in to use Ghosty AI.');
  }

  // supabase-js sends the project's publishable key as `apikey`.
  const apiKey = request.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '';

  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: apiKey }
  });

  if (!response.ok) {
    throw new HttpError(401, 'not_signed_in', 'Your session has expired. Sign in again.');
  }

  const user = (await response.json()) as { id?: string; email?: string | null };
  if (!user.id) {
    throw new HttpError(401, 'not_signed_in', 'Sign in to use Ghosty AI.');
  }
  return { id: user.id, email: user.email ?? null };
}
