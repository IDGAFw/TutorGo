import { useEffect, useState, useSyncExternalStore } from 'react';

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

export type Role = 'student' | 'tutor' | 'admin';
export type User = { id: string; email: string; role: Role; fullName: string };
type Session = { user: User; accessToken: string; refreshToken: string };

const STORAGE_KEY = 'tutorgo.session';

// ---- session store (localStorage + subscription for React) -------------------------------------
// NOTE: tokens in localStorage are exposed to XSS; acceptable for the MVP, see docs/07-architecture.md (security notes).
let session: Session | null = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Session | null;
  } catch {
    return null;
  }
})();
const listeners = new Set<() => void>();

function setSession(next: Session | null) {
  session = next;
  if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  else localStorage.removeItem(STORAGE_KEY);
  listeners.forEach((l) => l());
}

export function useSession(): Session | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => session,
  );
}

// ---- HTTP client ---------------------------------------------------------------------------------
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const errorMessage = (body: unknown, status: number) => {
  const m = (body as { message?: string | string[] } | null)?.message;
  if (Array.isArray(m)) return m.join('; ');
  return m ?? `Ошибка ${status}`;
};

let refreshing: Promise<boolean> | null = null;
async function refreshTokens(): Promise<boolean> {
  if (!session) return false;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session!.refreshToken }),
      });
      if (!res.ok) throw new Error('refresh failed');
      const t = await res.json();
      setSession({ ...session!, accessToken: t.accessToken, refreshToken: t.refreshToken });
      return true;
    } catch {
      setSession(null);
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function raw(path: string, init: RequestInit & { json?: unknown } = {}, retry = true): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    init.body = JSON.stringify(init.json);
  }
  if (session) headers.set('Authorization', `Bearer ${session.accessToken}`);
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (res.status === 401 && retry && session && (await refreshTokens())) return raw(path, init, false);
  return res;
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const res = await raw(path, init);
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, errorMessage(body, res.status));
  return body as T;
}

/** Downloads a protected file (verification document) with the bearer token and opens it. */
export async function openProtectedFile(path: string) {
  const res = await raw(path);
  if (!res.ok) throw new ApiError(res.status, 'Файл недоступен');
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank', 'noopener');
}

// ---- auth actions ------------------------------------------------------------------------------
export async function login(email: string, password: string) {
  const r = await api<{ accessToken: string; refreshToken: string; user: User }>('/auth/login', { method: 'POST', json: { email, password } });
  setSession({ user: r.user, accessToken: r.accessToken, refreshToken: r.refreshToken });
  return r.user;
}

export async function register(input: { email: string; password: string; fullName: string; role: 'student' | 'tutor' }) {
  await api('/auth/register', { method: 'POST', json: input });
  return login(input.email, input.password);
}

export async function logout() {
  const s = session;
  setSession(null);
  if (s) await fetch(`${BASE}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: s.refreshToken }) }).catch(() => undefined);
}

// ---- data loading hook -------------------------------------------------------------------------
export function useApi<T>(path: string | null, reloadKey = 0) {
  const key = path === null ? null : `${path}#${reloadKey}`;
  const [state, setState] = useState<{ key: string | null; data?: T; error?: string }>({ key: null });
  useEffect(() => {
    if (key === null || path === null) return;
    let cancelled = false;
    api<T>(path)
      .then((data) => !cancelled && setState({ key, data }))
      .catch((e: Error) => !cancelled && setState({ key, error: e.message }));
    return () => {
      cancelled = true;
    };
  }, [key, path]);
  const ready = state.key === key;
  return { data: ready ? state.data : undefined, error: ready ? state.error : undefined, loading: key !== null && !ready };
}

// ---- shared types & formatters -----------------------------------------------------------------
export type Subject = { id: number; slug: string; nameRu: string };
export type TutorCard = {
  id: string; fullName: string; bio: string; experienceYears: number; price: number; currency: string; city: string | null;
  formats: ('online' | 'offline')[]; isVerified: boolean; rating: number; reviewCount: number;
  subjects: { slug: string; nameRu: string; level: string; price: number }[];
};
export type Booking = {
  id: string; studentId: string; tutorId: string; subjectId: number; startsAt: string; endsAt: string; durationMinutes: number;
  format: string; priceAmount: number; currency: string; status: 'pending' | 'confirmed' | 'cancelled' | 'completed';
  tutorAcceptedAt: string | null; expiresAt: string | null; cancelReason: string | null; meetingUrl: string | null;
  studentName?: string; tutorName?: string; subjectName?: string;
};

export const money = (n: number) => `${n.toLocaleString('ru-RU')} ₸`;
export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', { timeZone: 'Asia/Almaty', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
