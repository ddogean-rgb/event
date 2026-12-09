// React auth module for the "event" marketplace (Supabase Auth).
//
// Replaces the prototype's auth entirely: no SHA-256 password hashing in
// app code, no never-expiring session tokens, no token in localStorage, and
// no demo 6-digit code. Supabase Auth owns credentials and sessions; this
// module only mirrors the Supabase session into React state and talks to the
// backend actions (registerUser / login / resendVerificationEmail / logout)
// through the action client from ../api.
//
// Email confirmation is LINK-based (the Supabase default "Confirm signup"
// template sends only a confirmation link — no 6-digit code exists). After
// sign-up the user taps the link in the email and returns to the live app;
// this module picks the session up from the URL in all three shapes the
// link can arrive in:
//   - implicit hash  (#access_token=...) — handled automatically by
//     detectSessionInUrl in the Supabase client;
//   - PKCE code      (?code=...)         — exchangeCodeForSession here;
//   - token hash     (?token_hash=...)   — verifyOtp({ token_hash }) here.
// The "Já confirmei" button (refreshVerification) re-reads the session for
// users who confirmed in another tab or device.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { Session, User as SupabaseUser } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { callAction } from "../api";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  emailVerified: boolean;
}

export interface AuthSession {
  accessToken: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  session: AuthSession | null;
  loading: boolean;
  /** Set when the user returned via a confirmation link that failed
   *  (expired or already used). Shown on the verification screen. */
  confirmationError: string | null;
  signUp(
    email: string,
    password: string,
    name: string,
  ): Promise<{ needsVerification: boolean }>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** Re-reads the Supabase session (e.g. after the user tapped the
   *  confirmation link in another tab/device). Returns true when the
   *  email is now verified. */
  refreshVerification(): Promise<boolean>;
  /** Resends the confirmation LINK email (60 s cooldown, shared with
   *  the backend). */
  resendConfirmationEmail(email: string): Promise<{ retryAfterSeconds: number }>;
}

// Shapes returned by the backend actions. The session may use either
// snake_case (Supabase REST shape) or camelCase keys; both are accepted.
interface BackendSession {
  access_token?: string;
  refresh_token?: string;
  accessToken?: string;
  refreshToken?: string;
}

interface LoginResult {
  user?: unknown;
  session?: BackendSession | null;
}

interface ResendEmailResult {
  retryAfterSeconds?: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const RESEND_COOLDOWN_MS = 60_000;

function toAuthUser(u: SupabaseUser): AuthUser {
  const metadata = u.user_metadata as Record<string, unknown> | undefined;
  const rawName = metadata?.["name"];
  return {
    id: u.id,
    email: u.email ?? "",
    name: typeof rawName === "string" && rawName.trim() ? rawName : null,
    // email_confirmed_at is non-null once the user confirmed their email.
    emailVerified: u.email_confirmed_at != null,
  };
}

function sessionTokens(
  session: BackendSession | null | undefined,
): { accessToken: string; refreshToken: string } | null {
  const accessToken = session?.access_token ?? session?.accessToken;
  const refreshToken = session?.refresh_token ?? session?.refreshToken;
  if (!accessToken || !refreshToken) return null;
  return { accessToken, refreshToken };
}

/**
 * Handle a Supabase email-confirmation link the user just followed back
 * into the app. The link can arrive in three shapes; the implicit hash
 * (#access_token=...) is already handled automatically by
 * detectSessionInUrl in the Supabase client, so only the other two are
 * handled here:
 *   - PKCE code (?code=...) — exchange it for a session;
 *   - token hash (?token_hash=...&type=signup) — verify it directly.
 * On success the session is stored by the client (onAuthStateChange
 * fires). On failure returns a Portuguese message for the verification
 * screen. Always strips the auth params from the URL afterwards so a
 * token/code is never left sitting in the address bar or shared by copy.
 * Returns null when the URL carries no confirmation link at all.
 */
async function handleConfirmationLinkInUrl(): Promise<string | null> {
  const url = new URL(window.location.href);
  const params = url.searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  const linkError = params.get("error_description") ?? params.get("error");
  let failure: string | null = null;
  try {
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) failure = error.message;
    } else if (tokenHash) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: (type as "signup" | "email") ?? "signup",
      });
      if (error) failure = error.message;
    } else if (linkError) {
      failure = linkError;
    } else {
      // No link params: the implicit hash (if any) was already handled
      // by detectSessionInUrl; nothing to do here.
      return null;
    }
  } catch (err) {
    failure = err instanceof Error ? err.message : "Link inválido.";
  } finally {
    // Strip the auth params from the URL in all cases.
    if (code || tokenHash || linkError || url.hash.includes("access_token")) {
      window.history.replaceState(null, "", url.pathname);
    }
  }
  if (!failure) return null;
  if (/expired/i.test(failure)) {
    return "O link de confirmação expirou ou já foi usado. Peça um novo e-mail de confirmação abaixo.";
  }
  return "Não foi possível confirmar pelo link. Peça um novo e-mail de confirmação abaixo.";
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  // Set when the user arrived via a confirmation link that failed
  // (expired or already used). Cleared on the next attempt.
  const [confirmationError, setConfirmationError] = useState<string | null>(
    null,
  );
  // Timestamp (ms) of the last confirmation-link email sent (sign-up or
  // resend), used for the 60-second client-side resend cooldown.
  const lastEmailSentAtRef = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      // The user may have just returned via the confirmation link in the
      // email. Handle the shapes the link can arrive in BEFORE reading
      // the session; the implicit hash (#access_token=...) is already
      // picked up automatically by detectSessionInUrl.
      const linkFailure = await handleConfirmationLinkInUrl().catch(
        () => null,
      );
      if (!mounted) return;
      if (linkFailure) setConfirmationError(linkFailure);
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      setSession(data.session);
      setLoading(false);
    };
    void init();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
    // Runs once on mount: the confirmation link is a one-time arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      name: string,
    ): Promise<{ needsVerification: boolean }> => {
      // Supabase creates the Auth user and sends the confirmation LINK
      // email (default template — no code exists). The link points at
      // the project's Site URL (the live app) and brings the user back
      // here, where the session is picked up from the URL.
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { name } },
      });
      if (error) throw error;
      if (!data.user) {
        throw new Error("Não foi possível criar a conta. Tente novamente.");
      }
      // A confirmation-link email was just sent, so the resend cooldown
      // starts now.
      lastEmailSentAtRef.current = Date.now();
      // Sync the app user row in the backend. Best-effort: the Supabase Auth
      // account already exists, so failing sign-up here would leave the user
      // unable to retry (Supabase would reject a duplicate sign-up). The
      // backend login action upserts the app row on first sign-in, so the row
      // is still created. `supabaseUserId` lets the backend link the app row
      // to this Supabase Auth user; registerUser must accept it and must NOT
      // issue its own code or send its own email (Supabase already did).
      try {
        await callAction("registerUser", {
          name,
          email,
          supabaseUserId: data.user.id,
        });
      } catch (err) {
        console.warn(
          "[auth] registerUser sync failed; the app user row will be synced on first sign-in.",
          err,
        );
      }
      // With email confirmation enabled Supabase returns no session until
      // the user verifies, so a null session means verification is pending.
      return { needsVerification: data.session == null };
    },
    [],
  );

  const signIn = useCallback(
    async (email: string, password: string): Promise<void> => {
      // Preferred path: the backend `login` action signs in server-side
      // (supabase.auth.signInWithPassword) and returns { user, session }.
      // Establish that session on the client.
      try {
        const result = await callAction<LoginResult>("login", {
          email,
          password,
        });
        const tokens = sessionTokens(result?.session);
        if (tokens) {
          const { error } = await supabase.auth.setSession({
            access_token: tokens.accessToken,
            refresh_token: tokens.refreshToken,
          });
          if (error) throw error;
          return;
        }
        // The backend answered but without a usable session: fall through
        // to the direct client sign-in below.
      } catch {
        // Backend `login` action not present/unreachable yet: fall back to
        // signing in directly against Supabase Auth. A wrong-password error
        // from the backend surfaces again from this call, so the user still
        // sees the right error. (Remove this fallback once the backend login
        // action is live and verified, so all sign-ins go through the
        // backend and the app user row is always synced.)
      }
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw error;
    },
    [],
  );

  const signOut = useCallback(async (): Promise<void> => {
    try {
      await supabase.auth.signOut();
    } finally {
      // Best-effort: the Supabase session is already cleared above.
      // The backend `logout` takes no token argument (auth is by JWT).
      try {
        await callAction("logout", {});
      } catch {
        // Ignore: signing out locally is what matters.
      }
    }
  }, []);

  // "Já confirmei": re-reads the Supabase session. The user may have
  // tapped the confirmation link in another tab or on another device;
  // Supabase syncs the session across tabs of the same browser, and a
  // refresh also picks up a session confirmed elsewhere. Returns true
  // when the email is now verified.
  const refreshVerification = useCallback(async (): Promise<boolean> => {
    setConfirmationError(null);
    await supabase.auth.refreshSession().catch(() => undefined);
    const { data } = await supabase.auth.getSession();
    setSession(data.session);
    return data.session?.user?.email_confirmed_at != null;
  }, []);

  const resendConfirmationEmail = useCallback(
    async (email: string): Promise<{ retryAfterSeconds: number }> => {
      const lastSentAt = lastEmailSentAtRef.current;
      if (lastSentAt != null) {
        const elapsedMs = Date.now() - lastSentAt;
        if (elapsedMs < RESEND_COOLDOWN_MS) {
          return {
            retryAfterSeconds: Math.ceil(
              (RESEND_COOLDOWN_MS - elapsedMs) / 1000,
            ),
          };
        }
      }
      // Throws with the backend's message when the backend enforces its own
      // 60 s cooldown (HTTP 429) — the message is surfaced as-is.
      const result = await callAction<ResendEmailResult>(
        "resendVerificationEmail",
        { email },
      );
      lastEmailSentAtRef.current = Date.now();
      const retryAfter = result?.retryAfterSeconds;
      return {
        retryAfterSeconds:
          typeof retryAfter === "number" && retryAfter > 0
            ? retryAfter
            : RESEND_COOLDOWN_MS / 1000,
      };
    },
    [],
  );

  const user = useMemo(
    () => (session?.user ? toAuthUser(session.user) : null),
    [session],
  );
  const authSession = useMemo<AuthSession | null>(
    () => (session ? { accessToken: session.access_token } : null),
    [session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session: authSession,
      loading,
      confirmationError,
      signUp,
      signIn,
      signOut,
      refreshVerification,
      resendConfirmationEmail,
    }),
    [
      user,
      authSession,
      loading,
      confirmationError,
      signUp,
      signIn,
      signOut,
      refreshVerification,
      resendConfirmationEmail,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth deve ser usado dentro de <AuthProvider>.");
  }
  return ctx;
}
