// Browser Supabase client for the "event" marketplace.
//
// Auth is Supabase Auth (free tier) with real email OTP. There is no demo
// verification code anywhere in this codebase: Supabase sends the real
// 6-digit code by email and the code is never returned to, displayed by,
// stored in, or logged by the client.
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
);
