import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { TOKEN_KEY, api, getToken, setSessionEndedHandler, setToken } from "./api";
import type { SchoolType } from "./types";

export type Role =
  | "SUPER_ADMIN"
  | "SCHOOL_ADMIN"
  | "PRINCIPAL"
  | "DEPUTY_PRINCIPAL"
  | "DIRECTOR_OF_STUDIES"
  | "HOD"
  | "EXAM_OFFICER"
  | "REGISTRAR"
  | "BURSAR"
  | "TEACHER";

const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Platform administrator",
  SCHOOL_ADMIN: "School administrator",
  PRINCIPAL: "Principal",
  DEPUTY_PRINCIPAL: "Deputy principal",
  DIRECTOR_OF_STUDIES: "Director of studies",
  REGISTRAR: "Registrar",
  BURSAR: "Bursar",
  HOD: "Head of department",
  EXAM_OFFICER: "Examination officer",
  TEACHER: "Teacher",
};

export const roleLabel = (role: Role): string => ROLE_LABELS[role] ?? role;

export interface User {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  schoolId: string | null;
  mustChangePassword?: boolean;
  school?: { name: string; curriculum: "KCSE_844" | "CBC_CBE"; schoolType?: SchoolType; disabledModules?: string[]; accountType?: "SCHOOL" | "INDEPENDENT_TEACHER" } | null;
}

interface AuthState {
  user: User | null;
  loading: boolean;
  /** Why the last session ended, such as a suspended school. Shown on the sign-in page. */
  notice: string | null;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  /** Signs in with a token the server just issued, such as after accepting an invitation. */
  startSession: (token: string, user: User) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSessionEndedHandler((message) => {
      setToken(null);
      setUser(null);
      setNotice(message);
    });
    return () => setSessionEndedHandler(null);
  }, []);

  // Every tab in this browser shares one saved sign-in. If another tab signs in as someone else (or signs out),
  // reload this one so it never keeps showing one person's screens while sending another person's requests.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === TOKEN_KEY || e.key === null) window.location.reload();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const refresh = useCallback(async () => {
    const r = await api<{ user: User }>("/auth/me");
    setUser(r.user);
  }, []);

  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    api<{ user: User }>("/auth/me")
      .then((r) => setUser(r.user))
      .catch((e: unknown) => {
        setToken(null);
        if (e instanceof Error && (e as { code?: string }).code === "SCHOOL_SUSPENDED") setNotice(e.message);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ token: string; user: User }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setToken(r.token);
    setNotice(null);
    setUser(r.user);
  }, []);

  const startSession = useCallback((token: string, next: User) => {
    setToken(token);
    setNotice(null);
    setUser(next);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    setNotice(null);
  }, []);

  return <AuthContext.Provider value={{ user, loading, notice, refresh, login, logout, startSession }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
