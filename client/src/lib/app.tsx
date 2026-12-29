import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { API_BASE, apiJson, queryClient, setToken, getToken } from "./queryClient";

export type User = { id: number; name: string; role: "patient" | "doctor" | "nurse" | "admin" | "officer"; hospital_id: number | null; hospital: string; department: string; title: string; county?: string | null };

type Ctx = {
  user: User | null;
  login: (userId: number, pin: string) => Promise<void>;
  logout: () => void;
  hospitalId: number;
  setHospitalId: (id: number) => void;
  live: { connected: boolean; last: number | null; events: number };
  loginOpen: boolean;
  setLoginOpen: (b: boolean) => void;
  onRtc: (fn: ((e: any) => void) | null) => void;
  onMessage: (fn: ((e: any) => void) | null) => void;
};
const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

const TOPIC_KEYS: Record<string, string[]> = {
  inventory: ["/api/inventory", "/api/overview", "/api/redistribution", "/api/funding", "/api/sharing", "/api/command"],
  security: ["/api/security/status", "/api/security/events"],
  ai: ["/api/ai/predictions", "/api/ai/validation", "/api/ai/performance"],
  vitals: ["/api/monitor"],
  queue: ["/api/monitor", "/api/overview"],
  activity: ["/api/activity"],
  services: ["/api/hospitals", "/api/services", "/api/overview"],
  feedback: ["/api/feedback", "/api/overview", "/api/hospitals"],
  assessments: ["/api/assessments", "/api/overview"],
  outbreaks: ["/api/outbreaks", "/api/overview", "/api/ai/predictions", "/api/ai/validation", "/api/command"],
  education: ["/api/education"],
  recovery: ["/api/recovery"],
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [hospitalId, setHospitalId] = useState(1);
  const [live, setLive] = useState({ connected: false, last: null as number | null, events: 0 });
  const [loginOpen, setLoginOpen] = useState(false);
  const rtcRef = useRef<((e: any) => void) | null>(null);
  const msgRef = useRef<((e: any) => void) | null>(null);
  const pending = useRef<Set<string>>(new Set());
  const timer = useRef<any>(null);

  useEffect(() => {
    let es: EventSource | null = null;
    let poll: any = null;
    const flush = () => {
      const keys = Array.from(pending.current); pending.current.clear(); timer.current = null;
      queryClient.invalidateQueries({ predicate: (q) => keys.includes(String(q.queryKey[0])) || keys.some((k) => String(q.queryKey[0]).startsWith(k + "/")) });
    };
    const queue = (topic: string) => {
      (TOPIC_KEYS[topic] || []).forEach((k) => pending.current.add(k));
      if (!timer.current) timer.current = setTimeout(flush, 400);
    };
    const t = getToken();
    es = new EventSource(`${API_BASE}/api/stream${t ? "?token=" + t : ""}`);
    es.addEventListener("hello", () => { setLive((l) => ({ ...l, connected: true })); if (poll) { clearInterval(poll); poll = null; } });
    es.addEventListener("change", (ev: MessageEvent) => {
      try { const d = JSON.parse(ev.data); queue(d.topic); setLive((l) => ({ connected: true, last: Date.now(), events: l.events + 1 })); } catch {}
    });
    es.addEventListener("message", (ev: MessageEvent) => {
      try { const d = JSON.parse(ev.data); queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/messages") || q.queryKey[0] === "/api/contacts" }); msgRef.current?.(d); } catch {}
    });
    es.addEventListener("rtc", (ev: MessageEvent) => { try { rtcRef.current?.(JSON.parse(ev.data)); } catch {} });
    es.onerror = () => {
      setLive((l) => ({ ...l, connected: false }));
      // Fallback: poll every 15 s if the stream drops
      if (!poll) poll = setInterval(() => queryClient.invalidateQueries(), 15000);
    };
    return () => { es?.close(); if (poll) clearInterval(poll); };
  }, [user?.id]);

  const login = async (userId: number, pin: string) => {
    const r = await apiJson("POST", "/api/auth/login", { userId, pin });
    setToken(r.token); setUser(r.user);
    if (r.user.hospital_id) setHospitalId(r.user.hospital_id);
    queryClient.invalidateQueries();
  };
  const logout = () => { apiJson("POST", "/api/auth/logout").catch(() => {}); setToken(null); setUser(null); queryClient.invalidateQueries(); };

  // auto sign-out after 15 min of inactivity (shared/public computers in hospitals)
  useEffect(() => {
    if (!user) return;
    let t: any;
    const reset = () => { clearTimeout(t); t = setTimeout(() => logout(), 15 * 60000); };
    ["click", "keydown", "pointermove"].forEach((e) => window.addEventListener(e, reset));
    reset();
    return () => { clearTimeout(t); ["click", "keydown", "pointermove"].forEach((e) => window.removeEventListener(e, reset)); };
  }, [user?.id]);

  return (
    <AppCtx.Provider value={{ user, login, logout, hospitalId, setHospitalId, live, loginOpen, setLoginOpen, onRtc: (f) => (rtcRef.current = f), onMessage: (f) => (msgRef.current = f) }}>
      {children}
    </AppCtx.Provider>
  );
}

export const fmtKES = (n: number) => "KES " + (n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : String(Math.round(n)));
export const fmtNum = (n: number) => new Intl.NumberFormat("en-KE").format(Math.round(n));
export const timeAgo = (ts: number) => {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return s + "s ago"; if (s < 3600) return Math.round(s / 60) + " min ago"; if (s < 86400) return Math.round(s / 3600) + " h ago"; return Math.round(s / 86400) + " d ago";
};
export const RATING_WORDS = ["", "Poor", "Medium", "Good", "Better", "Excellent"];
export const ratingWord = (r: number | null) => (r ? RATING_WORDS[Math.max(1, Math.min(5, Math.round(r)))] : "No ratings");
