const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8788";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem("hai_token");
}

export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) sessionStorage.setItem("hai_token", token);
  else sessionStorage.removeItem("hai_token");
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  const token = getToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(`${API}${path}`, { ...init, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || body.reason || `request_failed_${response.status}`);
  }
  return body as T;
}

export { API };
