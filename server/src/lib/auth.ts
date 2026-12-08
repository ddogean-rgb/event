/**
 * Server-side auth helpers for the "event" marketplace.
 *
 * Framework-agnostic: every function takes the raw `Request` (usable from
 * Hono or any other handler) and never imports files owned by other
 * builders. The Supabase service-role client is created lazily from env
 * vars only — never hardcoded secrets — and throws a clear error WHEN USED
 * if the vars are missing, so the server still boots without Supabase
 * configured.
 *
 * Env vars (server):
 *   SUPABASE_URL               — Supabase project URL
 *   SUPABASE_SERVICE_ROLE_KEY  — Supabase service-role (secret) key. NEVER
 *                                expose it to the client; it bypasses RLS.
 *
 * Errors: `requireAuth` throws a `Response` with status 401 and
 * `requireVerifiedEmail` throws a `Response` with status 403 (chosen
 * pattern — see each function). Callers should let the Response propagate
 * as the HTTP response, or catch it (`catch (err) { if (err instanceof
 * Response) return err; throw err; }`). A thrown Response is JSON:
 * `{ "error": "<message>" }` with `Content-Type: application/json`.
 *
 * Tokens are NEVER logged here.
 *
 * ---------------------------------------------------------------------------
 * SUPABASE DASHBOARD SETTINGS — ALREADY CONFIGURED AND VERIFIED (checked
 * 2026-12-08 on the live project "ddogean@gmail.com's Project", org
 * "event-app", us-west-2, Free Plan). No dashboard changes are needed from
 * this task, and none were made.
 *
 *   Authentication > Sign In / Providers > Email:
 *     - Email provider ENABLED, "Allow new users to sign up" ON, and
 *       "Confirm email" ON — verified. Sign-ups must confirm their email
 *       before the account is treated as verified; the client reads
 *       verification from `email_confirmed_at`.
 *     - No custom SMTP is configured — emails use Supabase's default
 *       sender and templates. That is acceptable for launch. Do NOT
 *       configure custom SMTP.
 *
 *   Check items for the owner to confirm in the dashboard (not changes
 *   made by this task):
 *     - Authentication > Email Templates > Confirm signup: the template
 *       must send the 6-digit code, using the `{{ .Token }}` placeholder
 *       (NOT the magic-link `{{ .ConfirmationURL }}`). The code is sent
 *       by Supabase Auth by email only — it is never returned to,
 *       displayed by, stored in, or logged by the app.
 *     - Authentication > Email > OTP expiry: 900 seconds (15 minutes),
 *       matching the backend's verification window.
 *
 *   Rate limits (in addition to the dashboard's built-in limits):
 *     - Supabase's built-in rate limits apply on top of the backend's
 *       own limits. The backend's `verifyEmail` / `resendVerificationCode`
 *       actions enforce a 5-attempt cap per code and a 60 s resend
 *       cooldown (HTTP 429); the client (`client/src/lib/auth.tsx`)
 *       additionally enforces a 60 s client-side resend cooldown.
 * ---------------------------------------------------------------------------
 */

import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
}

// Lazily-created service-role client (module singleton). Created on first
// use, not at import time.
let serviceClient: SupabaseClient | null = null;

function getServiceClient(): SupabaseClient {
  if (serviceClient) return serviceClient;
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error(
      "Supabase não configurado no servidor. Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nas variáveis de ambiente.",
    );
  }
  serviceClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return serviceClient;
}

function readBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return token;
}

function jsonResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Validate the `Authorization: Bearer <jwt>` header against Supabase Auth.
 *
 * Returns `{ id, email, emailVerified }` when the JWT is valid, or `null`
 * when the header is absent, malformed, expired, or invalid.
 * `emailVerified` is true when `email_confirmed_at` is non-null.
 * The token itself is never logged.
 */
export async function getAuthUser(
  request: Request,
): Promise<AuthUser | null> {
  const token = readBearerToken(request);
  if (!token) return null;
  const { data, error } = await getServiceClient().auth.getUser(token);
  if (error || !data.user) return null;
  return {
    id: data.user.id,
    email: data.user.email ?? "",
    emailVerified: data.user.email_confirmed_at != null,
  };
}

/**
 * Same as `getAuthUser`, but throws a `Response` with status 401 when the
 * request is unauthenticated. Pattern: throw the Response (see the header
 * comment for how callers handle it).
 */
export async function requireAuth(request: Request): Promise<AuthUser> {
  const user = await getAuthUser(request);
  if (!user) {
    throw jsonResponse(401, "Não autenticado. Faça login para continuar.");
  }
  return user;
}

/**
 * Throws a `Response` with status 403 when the user's email is not
 * verified. Call AFTER `requireAuth` / `getAuthUser`. Pattern: throw the
 * Response (see the header comment for how callers handle it).
 */
export function requireVerifiedEmail(user: {
  emailVerified: boolean;
}): void {
  if (!user.emailVerified) {
    throw jsonResponse(403, "Confirme seu e-mail para continuar.");
  }
}
