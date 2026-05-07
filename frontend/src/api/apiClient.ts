import axios, {
  AxiosInstance,
  AxiosRequestConfig,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from "axios";

// ---------------------------------------------------------------------------
// Token getter — set by AuthProvider on mount so interceptors can access
// the current access token without violating the Rules of Hooks.
// ---------------------------------------------------------------------------
let _getAccessToken: (() => string | null) | null = null;
let _refreshTokens: (() => Promise<void>) | null = null;

/**
 * Called by AuthProvider on mount (and whenever the token changes) to wire
 * the current access token into the request interceptor.
 */
export function setAuthTokenGetter(fn: () => string | null): void {
  _getAccessToken = fn;
}

/**
 * Called by AuthProvider on mount to wire the refresh function into the
 * response interceptor.
 */
export function setRefreshTokensCallback(fn: () => Promise<void>): void {
  _refreshTokens = fn;
}

// ---------------------------------------------------------------------------
// Axios instance
// ---------------------------------------------------------------------------
const apiClient: AxiosInstance = axios.create({
  baseURL: (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "",
  headers: {
    "Content-Type": "application/json",
  },
});

// ---------------------------------------------------------------------------
// Request interceptor — inject Authorization header
// ---------------------------------------------------------------------------
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig): InternalAxiosRequestConfig => {
    const token = _getAccessToken?.() ?? null;
    if (token) {
      config.headers = config.headers ?? {};
      config.headers["Authorization"] = `Bearer ${token}`;
    }
    return config;
  },
  (error: unknown) => Promise.reject(error)
);

// ---------------------------------------------------------------------------
// Response interceptor — handle 401 with one token-refresh retry
// ---------------------------------------------------------------------------

// Track whether a refresh is already in progress to avoid concurrent retries
let isRefreshing = false;

apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error)) {
      return Promise.reject(error);
    }

    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _retried?: boolean;
    };

    if (error.response?.status === 401 && !originalRequest._retried) {
      if (isRefreshing) {
        // Another refresh is already in progress — redirect to sign-in
        window.location.href = "/signin";
        return Promise.reject(error);
      }

      originalRequest._retried = true;
      isRefreshing = true;

      try {
        if (_refreshTokens) {
          await _refreshTokens();
        }

        // Retry the original request with the new token
        const newToken = _getAccessToken?.() ?? null;
        if (newToken && originalRequest.headers) {
          originalRequest.headers["Authorization"] = `Bearer ${newToken}`;
        }

        return apiClient(originalRequest);
      } catch {
        // Refresh failed — redirect to sign-in
        window.location.href = "/signin";
        return Promise.reject(error);
      } finally {
        isRefreshing = false;
      }
    }

    // Second 401 (after retry) — redirect to sign-in
    if (error.response?.status === 401 && originalRequest._retried) {
      window.location.href = "/signin";
    }

    return Promise.reject(error);
  }
);

// ---------------------------------------------------------------------------
// Typed helper functions
// ---------------------------------------------------------------------------
export async function apiGet<T>(
  url: string,
  config?: AxiosRequestConfig
): Promise<T> {
  const response = await apiClient.get<T>(url, config);
  return response.data;
}

export async function apiPost<T>(
  url: string,
  data?: unknown,
  config?: AxiosRequestConfig
): Promise<T> {
  const response = await apiClient.post<T>(url, data, config);
  return response.data;
}

export async function apiPut<T>(
  url: string,
  data?: unknown,
  config?: AxiosRequestConfig
): Promise<T> {
  const response = await apiClient.put<T>(url, data, config);
  return response.data;
}

export async function apiDelete<T>(
  url: string,
  config?: AxiosRequestConfig
): Promise<T> {
  const response = await apiClient.delete<T>(url, config);
  return response.data;
}

export default apiClient;
