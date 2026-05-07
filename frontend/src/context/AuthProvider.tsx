import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Amplify } from "aws-amplify";
import {
  signUp as amplifySignUp,
  confirmSignUp as amplifyConfirmSignUp,
  signIn as amplifySignIn,
  signOut as amplifySignOut,
  fetchAuthSession,
} from "aws-amplify/auth";
import { setAuthTokenGetter, setRefreshTokensCallback } from "../api/apiClient";

// ---------------------------------------------------------------------------
// Amplify configuration — driven by Vite env vars
// ---------------------------------------------------------------------------
Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID as string,
      userPoolClientId: import.meta.env.VITE_COGNITO_APP_CLIENT_ID as string,
    },
  },
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface AuthContextValue {
  accessToken: string | null;
  idToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  signUp: (email: string, password: string) => Promise<void>;
  confirmSignUp: (email: string, code: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshTokens: () => Promise<void>;
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------
const AuthContext = createContext<AuthContextValue | null>(null);

// ---------------------------------------------------------------------------
// Helper — decode JWT exp claim without a library
// ---------------------------------------------------------------------------
function getJwtExp(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    const decoded = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return typeof decoded.exp === "number" ? decoded.exp : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);

  // Ref to hold the auto-refresh timer so we can clear it on sign-out
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ------------------------------------------------------------------
  // Schedule automatic token refresh at (exp - 60 s)
  // ------------------------------------------------------------------
  const scheduleRefresh = useCallback((token: string) => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
    }

    const exp = getJwtExp(token);
    if (exp === null) return;

    const nowSeconds = Math.floor(Date.now() / 1000);
    const delayMs = Math.max((exp - nowSeconds - 60) * 1000, 0);

    refreshTimerRef.current = setTimeout(async () => {
      try {
        const session = await fetchAuthSession({ forceRefresh: true });
        const newAccess = session.tokens?.accessToken?.toString() ?? null;
        const newId = session.tokens?.idToken?.toString() ?? null;

        setAccessToken(newAccess);
        setIdToken(newId);

        if (newAccess) {
          scheduleRefresh(newAccess);
        }
      } catch {
        // Refresh failed — clear tokens so ProtectedRoute redirects to /signin
        setAccessToken(null);
        setIdToken(null);
        setRefreshToken(null);
      }
    }, delayMs);
  }, []);

  // ------------------------------------------------------------------
  // Auth methods (declared before effects that reference them)
  // ------------------------------------------------------------------
  const signUp = useCallback(async (email: string, password: string): Promise<void> => {
    await amplifySignUp({
      username: email,
      password,
      options: {
        userAttributes: { email },
      },
    });
  }, []);

  const confirmSignUp = useCallback(
    async (email: string, code: string): Promise<void> => {
      await amplifyConfirmSignUp({ username: email, confirmationCode: code });
    },
    []
  );

  const signIn = useCallback(
    async (email: string, password: string): Promise<void> => {
      // Sign out any existing session before signing in
      try {
        await amplifySignOut();
      } catch {
        // Ignore errors if no session exists
      }

      await amplifySignIn({ username: email, password });

      // Fetch the session immediately after sign-in to get tokens
      const session = await fetchAuthSession();
      const newAccess = session.tokens?.accessToken?.toString() ?? null;
      const newId = session.tokens?.idToken?.toString() ?? null;

      // Amplify v6 does not expose the raw refresh token via fetchAuthSession;
      // we store a sentinel so the rest of the app knows a refresh token exists.
      const newRefresh = session.tokens?.accessToken ? "__amplify_managed__" : null;

      setAccessToken(newAccess);
      setIdToken(newId);
      setRefreshToken(newRefresh);

      if (newAccess) {
        scheduleRefresh(newAccess);
      }
    },
    [scheduleRefresh]
  );

  const signOut = useCallback(async (): Promise<void> => {
    await amplifySignOut();

    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }

    setAccessToken(null);
    setIdToken(null);
    setRefreshToken(null);
  }, []);

  const refreshTokens = useCallback(async (): Promise<void> => {
    const session = await fetchAuthSession({ forceRefresh: true });
    const newAccess = session.tokens?.accessToken?.toString() ?? null;
    const newId = session.tokens?.idToken?.toString() ?? null;

    setAccessToken(newAccess);
    setIdToken(newId);

    if (newAccess) {
      scheduleRefresh(newAccess);
    }
  }, [scheduleRefresh]);

  // ------------------------------------------------------------------
  // Expose the access token getter and refresh callback to ApiClient
  // ------------------------------------------------------------------
  useEffect(() => {
    setAuthTokenGetter(() => accessToken);
  }, [accessToken]);

  useEffect(() => {
    setRefreshTokensCallback(refreshTokens);
  }, [refreshTokens]);

  // ------------------------------------------------------------------
  // Clean up timer on unmount
  // ------------------------------------------------------------------
  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

  // ------------------------------------------------------------------
  // Context value
  // ------------------------------------------------------------------
  const value: AuthContextValue = {
    accessToken,
    idToken,
    refreshToken,
    isAuthenticated: accessToken !== null,
    signUp,
    confirmSignUp,
    signIn,
    signOut,
    refreshTokens,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
