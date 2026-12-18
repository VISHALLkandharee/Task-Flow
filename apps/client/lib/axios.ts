import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '@/store/authStore';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1',
  withCredentials: true, // sends cookies automatically
  headers: {
    'Content-Type': 'application/json',
  },
});

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/google', '/auth/logout'];

// Pages that work without a session: a failed refresh there must not redirect.
const PUBLIC_PATH_PREFIXES = ['/login', '/register', '/invite'];

const isPublicPath = (pathname: string) =>
  pathname === '/' || PUBLIC_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));

// One refresh at a time: when several requests get a 401 together, they all
// wait for the same refresh call instead of each starting their own.
let refreshPromise: Promise<void> | null = null;

const refreshSession = (): Promise<void> => {
  if (!refreshPromise) {
    refreshPromise = api
      .post('/auth/refresh')
      .then(() => undefined)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
};

/**
 * The session is gone. Clear local auth state first: the store's logout also
 * removes the `user_session_active` cookie that middleware.ts checks. Without
 * that, middleware would bounce /login back to /dashboard in a loop.
 */
const endSession = () => {
  useAuthStore.getState().logout();
  if (typeof window !== 'undefined' && !isPublicPath(window.location.pathname)) {
    window.location.href = '/login';
  }
};

// Response interceptor — handle token expiry globally
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetriableConfig | undefined;
    // Exact path match: /auth/logout-all needs a normal refresh-and-retry, so
    // it must not be mistaken for /auth/logout
    const requestPath = original?.url?.split('?')[0] ?? '';
    const isAuthRequest = AUTH_ENDPOINTS.some((path) => requestPath.endsWith(path));

    if (error.response?.status === 401 && original && !original._retry && !isAuthRequest) {
      original._retry = true;
      try {
        await refreshSession();
        return api(original); // retry original request with the new cookie
      } catch {
        endSession();
      }
    }

    return Promise.reject(error);
  }
);

export default api;
