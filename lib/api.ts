const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8788";
const HI = process.env.NEXT_PUBLIC_HI_URL ?? "http://localhost:8790";
const AI = process.env.NEXT_PUBLIC_AI_URL ?? "http://localhost:8791";
const AUDITOR = process.env.NEXT_PUBLIC_AUDITOR_URL ?? "http://localhost:8792";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem("hai_token");
}

export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) sessionStorage.setItem("hai_token", token);
  else sessionStorage.removeItem("hai_token");
}

async function request<T>(base: string, path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  const token = getToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(`${base}${path}`, { ...init, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || body.reason || `request_failed_${response.status}`);
  }
  return body as T;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  return request<T>(API, path, init);
}

export async function hiApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  return request<T>(HI, path, init);
}

export async function aiApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  return request<T>(AI, path, init);
}

export async function auditorApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  return request<T>(AUDITOR, path, init);
}

export async function health(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${url}/health`);
    return response.ok;
  } catch {
    return false;
  }
}

export { API, HI, AI, AUDITOR };
