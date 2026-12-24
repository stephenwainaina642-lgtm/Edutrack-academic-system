export const TOKEN_KEY = "edutrack.token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable */
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

let onSessionEnded: ((message: string | null) => void) | null = null;

/** Called when the server says the session is over (expired, deactivated or school suspended). */
export function setSessionEndedHandler(fn: ((message: string | null) => void) | null) {
  onSessionEnded = fn;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = body.error ?? `Request failed (${res.status})`;
    const ended = token && path !== "/auth/change-password" && (res.status === 401 || body.code === "SCHOOL_SUSPENDED");
    if (ended) onSessionEnded?.(res.status === 401 ? null : message);
    throw new ApiError(message, res.status, body.code);
  }
  return body as T;
}
