// Browser Supabase client for the "event" marketplace.
//
// Auth is Supabase Auth (free tier) with LINK-based email confirmation.
// The Supabase default "Confirm signup" template sends ONLY a confirmation
// link (no 6-digit code — the template cannot send a code without custom
// SMTP), so the app never asks the user for a code: after sign-up the user
// taps the link in the email and returns to the live app, where the
// session is picked up from the URL (see lib/auth.tsx).
//
// The confirmation link points at the project's Site URL
// (https://event-hpqn.onrender.com) and may arrive in either shape the
// link can take: implicit hash (#access_token=...) or PKCE (?code=...).
// detectSessionInUrl handles the hash automatically; the auth module
// handles the PKCE code and token_hash fallbacks explicitly.
//
// Required env vars (set at build/deploy time, never hardcoded):
//   VITE_SUPABASE_URL       — Supabase project URL
//   VITE_SUPABASE_ANON_KEY  — Supabase publishable/anon key (safe in the
//                             browser; RLS + the backend's service-role
//                             client enforce the real rules)

import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  {
    auth: {
      // Implicit flow: the confirmation link carries the tokens in the
      // URL hash, so it works on any device/browser with no stored PKCE
      // verifier. detectSessionInUrl picks the session up automatically.
      flowType: "implicit",
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
    },
  },
);
