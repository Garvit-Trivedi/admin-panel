"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { usePathname, useRouter } from "next/navigation";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import { getFriendlyFirebaseError } from "@/lib/firebaseErrors";

export interface AdminProfile {
  uid: string;
  email: string | null;
  name?: string;
  role: "admin";
}

interface AuthContextValue {
  user: User | null;
  adminProfile: AdminProfile | null;
  loading: boolean;
  authError: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const LOGIN_PATH = "/login";

/**
 * Verifies that the signed-in Firebase user has a Firestore profile at `users/{uid}`
 * with `role === "admin"`. Returns the normalized AdminProfile or null if unauthorized.
 */
async function fetchAdminProfile(firebaseUser: User): Promise<AdminProfile | null> {
  const userDocRef = doc(db, "users", firebaseUser.uid);
  const snapshot = await getDoc(userDocRef);

  if (!snapshot.exists()) {
    return null;
  }

  const data = snapshot.data();
  if (data?.role !== "admin") {
    return null;
  }

  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email ?? (typeof data.email === "string" ? data.email : null),
    name: typeof data.name === "string" ? data.name : firebaseUser.displayName ?? undefined,
    role: "admin",
  };
}

const FIREBASE_CONFIG_ERROR =
  "Firebase is not configured. Please check your NEXT_PUBLIC_FIREBASE_* environment variables.";

/**
 * Provides Firebase authentication state and protects all routes except `/login`.
 * Redirects unauthenticated or non-admin users to `/login`.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [authError, setAuthError] = useState<string | null>(
    isFirebaseConfigured ? null : FIREBASE_CONFIG_ERROR
  );

  // Prevents onAuthStateChanged from racing with explicit login() role verification.
  const isSigningInRef = useRef(false);

  const pathname = usePathname();
  const router = useRouter();
  const isLoginRoute = pathname === LOGIN_PATH;

  useEffect(() => {
    if (!isFirebaseConfigured || !auth || !db) {
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      // If login() is actively verifying role, let login() manage state transitions.
      if (isSigningInRef.current) {
        return;
      }

      if (!firebaseUser) {
        setUser(null);
        setAdminProfile(null);
        setLoading(false);
        return;
      }

      try {
        const profile = await fetchAdminProfile(firebaseUser);
        if (!profile) {
          await signOut(auth);
          setUser(null);
          setAdminProfile(null);
          setAuthError("Access denied");
        } else {
          setUser(firebaseUser);
          setAdminProfile(profile);
          setAuthError(null);
        }
      } catch (err) {
        console.error("Failed to verify admin role:", err);
        await signOut(auth).catch(() => undefined);
        setUser(null);
        setAdminProfile(null);
        setAuthError(
          getFriendlyFirebaseError(err, "Unable to verify your admin permissions.")
        );
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // Protect all pages except /login once initial auth resolution finishes.
  useEffect(() => {
    if (loading) return;

    if (!user && !isLoginRoute) {
      router.replace(LOGIN_PATH);
    } else if (user && isLoginRoute) {
      router.replace("/");
    }
  }, [loading, user, isLoginRoute, router]);

  const login = useCallback(
    async (email: string, password: string) => {
      if (!isFirebaseConfigured || !auth || !db) {
        throw new Error(
          "Firebase is not configured. Please check your NEXT_PUBLIC_FIREBASE_* environment variables."
        );
      }

      isSigningInRef.current = true;
      setAuthError(null);

      try {
        const credential = await signInWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );

        let profile: AdminProfile | null = null;
        try {
          profile = await fetchAdminProfile(credential.user);
        } catch (firestoreErr) {
          await signOut(auth).catch(() => undefined);
          throw new Error(
            getFriendlyFirebaseError(
              firestoreErr,
              "Unable to verify your account permissions. Please try again."
            )
          );
        }

        if (!profile) {
          await signOut(auth);
          setUser(null);
          setAdminProfile(null);
          setAuthError("Access denied");
          throw new Error("Access denied");
        }

        setUser(credential.user);
        setAdminProfile(profile);
        setAuthError(null);
        router.replace("/");
      } catch (err) {
        if (err instanceof Error && err.message === "Access denied") {
          throw err;
        }
        throw new Error(
          getFriendlyFirebaseError(err, "Unable to sign in. Please try again.")
        );
      } finally {
        isSigningInRef.current = false;
        setLoading(false);
      }
    },
    [router]
  );

  const logout = useCallback(async () => {
    if (!auth) return;
    try {
      await signOut(auth);
      setUser(null);
      setAdminProfile(null);
      setAuthError(null);
      router.replace(LOGIN_PATH);
    } catch (err) {
      console.error("Failed to sign out:", err);
      setAuthError(getFriendlyFirebaseError(err, "Failed to sign out. Please try again."));
    }
  }, [router]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      adminProfile,
      loading,
      authError,
      login,
      logout,
      clearAuthError,
    }),
    [user, adminProfile, loading, authError, login, logout, clearAuthError]
  );

  // Prevent flashing protected content before auth verification or redirect completes.
  const shouldShowGuardScreen =
    loading || (!user && !isLoginRoute) || (Boolean(user) && isLoginRoute);

  return (
    <AuthContext.Provider value={value}>
      {shouldShowGuardScreen ? (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-sky-600" />
            <p className="text-sm font-medium text-slate-600">
              {loading ? "Verifying admin session..." : "Redirecting..."}
            </p>
          </div>
        </div>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
}

/**
 * Hook to access the current admin authentication state and auth actions.
 */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
