import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server Supabase clients, built lazily from env vars only.
 * Missing vars throw a clear error WHEN USED — never at import time, so the
 * server still boots and answers /api/health without Supabase configured.
 */

let anon: SupabaseClient | null = null;
let admin: SupabaseClient | null = null;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} não configurado. Defina ${name} nas variáveis de ambiente do servidor.`,
    );
  }
  return value;
}

export function getSupabaseAnon(): SupabaseClient {
  if (!anon) {
    anon = createClient(
      requireEnv("SUPABASE_URL"),
      requireEnv("SUPABASE_ANON_KEY"),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
  }
  return anon;
}

export function getSupabaseAdmin(): SupabaseClient {
  if (!admin) {
    admin = createClient(
      requireEnv("SUPABASE_URL"),
      requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
  }
  return admin;
}
