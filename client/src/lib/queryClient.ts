import { QueryClient, QueryFunction } from "@tanstack/react-query";

export const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";

// Session token lives only in memory (never in localStorage/cookies) – cleared on reload/logout.
let token: string | null = null;
export const setToken = (t: string | null) => { token = t; };
export const getToken = () => token;

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    let text = (await res.text()) || res.statusText;
    try { text = JSON.parse(text).message || text; } catch {}
    throw new Error(text);
  }
}
const headers = (json: boolean) => {
  const h: Record<string, string> = {};
  if (json) h["Content-Type"] = "application/json";
  if (token) h["Authorization"] = "Bearer " + token;
  return h;
};

export async function apiRequest(method: string, url: string, data?: unknown): Promise<Response> {
  const res = await fetch(`${API_BASE}${url}`, { method, headers: headers(!!data), body: data ? JSON.stringify(data) : undefined });
  await throwIfResNotOk(res);
  return res;
}
export const apiJson = async <T = any,>(method: string, url: string, data?: unknown): Promise<T> => (await apiRequest(method, url, data)).json();

export const mediaUrl = (id: string) => `${API_BASE}/api/media/${id}`;

export const getQueryFn: <T>(options: { on401: "returnNull" | "throw" }) => QueryFunction<T> =
  ({ on401 }) => async ({ queryKey }) => {
    const [path, params] = queryKey as [string, Record<string, any> | undefined];
    const qs = params ? "?" + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString() : "";
    const res = await fetch(`${API_BASE}${path}${qs}`, { headers: headers(false) });
    if (on401 === "returnNull" && res.status === 401) return null;
    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { queryFn: getQueryFn({ on401: "throw" }), refetchInterval: false, refetchOnWindowFocus: false, staleTime: Infinity, retry: false },
    mutations: { retry: false },
  },
});
