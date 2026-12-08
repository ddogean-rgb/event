// React auth module for the "event" marketplace (Supabase Auth).
//
// Replaces the prototype's auth entirely: no SHA-256 password hashing in
// app code, no never-expiring session tokens, no token in localStorage, and
// no demo 6-digit code. Supabase Auth owns credentials and sessions; this
// module only mirrors the Supabase session into React state and talks to the
// backend actions (registerUser / login / verifyEmail /
// resendVerificationCode / logout) through the action client from ../api.
//
// An OTP code is NEVER displayed, stored, or logged here — it is passed
// straight to the backend verifyEmail action and nowhere else.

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
  signUp(
    email: string,
    password: string,
    name: string,
  ): Promise<{ needsVerification: boolean }>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  verifyOtp(email: string, code: string): Promise<void>;
  resendOtp(email: string): Promise<{ retryAfterSeconds: number }>;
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

interface VerifyEmailResult {
  user?: unknown;
  session?: BackendSession | null;
}

interface ResendCodeResult {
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

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  // Timestamp (ms) of the last OTP email sent (sign-up or resend), used for
  // the 60-second client-side resend cooldown.
  const lastOtpSentAtRef = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        setLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setLoading(false);
      });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      name: string,
    ): Promise<{ needsVerification: boolean }> => {
      // Supabase creates the Auth user and sends the real 6-digit OTP email.
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { name } },
      });
      if (error) throw error;
      if (!data.user) {
        throw new Error("Não foi possível criar a conta. Tente novamente.");
      }
      // An OTP email was just sent, so the resend cooldown starts now.
      lastOtpSentAtRef.current = Date.now();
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

  const verifyOtp = useCallback(
    async (email: string, code: string): Promise<void> => {
      // The code goes to the backend only. It is never displayed, stored,
      // or logged. The backend verifies it server-side (5-attempt cap) and
      // may return a fresh session.
      const result = await callAction<VerifyEmailResult>("verifyEmail", {
        email,
        code,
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
      // No session was returned (e.g. the user was already signed in, or
      // verified from another device): refresh the current session so
      // email_confirmed_at is up to date in the client state.
      await supabase.auth.refreshSession().catch(() => undefined);
      const { data } = await supabase.auth.getSession();
      setSession(data.session);
    },
    [],
  );

  const resendOtp = useCallback(
    async (email: string): Promise<{ retryAfterSeconds: number }> => {
      const lastSentAt = lastOtpSentAtRef.current;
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
      const result = await callAction<ResendCodeResult>(
        "resendVerificationCode",
        { email },
      );
      lastOtpSentAtRef.current = Date.now();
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
      signUp,
      signIn,
      signOut,
      verifyOtp,
      resendOtp,
    }),
    [
      user,
      authSession,
      loading,
      signUp,
      signIn,
      signOut,
      verifyOtp,
      resendOtp,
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
