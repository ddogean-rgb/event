/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base do backend (padrão "/api" = mesma origem em produção). */
  readonly VITE_API_URL?: string;
  /** URL do projeto Supabase (Auth + banco). */
  readonly VITE_SUPABASE_URL: string;
  /** Chave pública/anon do Supabase (segura no navegador). */
  readonly VITE_SUPABASE_ANON_KEY: string;
}
