import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// ---------- animated number ----------
export function CountUp({ value, format = (n: number) => Math.round(n).toLocaleString(), ms = 700 }: { value: number; format?: (n: number) => string; ms?: number }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setV(value); from.current = value; return; }
    const start = performance.now(), a = from.current;
    let raf = 0;
    const tick = (t: number) => { const k = Math.min(1, (t - start) / ms); const e = 1 - Math.pow(1 - k, 3); setV(a + (value - a) * e); if (k < 1) raf = requestAnimationFrame(tick); else from.current = value; };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <span className="tnum">{format(v)}</span>;
}

// ---------- schematic Kenya map ----------
// Simplified national outline (lng, lat) — schematic, for orientation only
const OUTLINE: [number, number][] = [[33.95, 0.1], [34.1, 1.2], [34.5, 1.15], [35.0, 1.9], [34.9, 2.5], [34.0, 4.2], [35.3, 5.0], [35.9, 4.6], [36.9, 4.4], [38.1, 3.6], [39.6, 3.5], [40.8, 4.3], [41.9, 3.95], [41.0, 2.8], [41.0, -0.9], [41.6, -1.7], [40.9, -2.3], [40.2, -2.8], [39.6, -4.4], [39.2, -4.7], [37.7, -3.7], [37.6, -3.0], [33.95, -1.0], [34.05, -0.4]];
const W = 360, Hh = 400;
const px = (lng: number) => ((lng - 33.6) / (42.2 - 33.6)) * W;
const py = (lat: number) => ((5.2 - lat) / (5.2 + 4.9)) * Hh;
export type MapPoint = { id: number; short: string; lat: number; lng: number; tone?: "bad" | "warn" | "good" | "muted" | "primary"; label?: string; size?: number };
const TONE: Record<string, string> = { bad: "#B5533C", warn: "#B27632", good: "#1B707B", muted: "#A9A79E", primary: "#20808D" };
export function KenyaMap({ points, routes = [], highlight, onSelect, className, ariaLabel = "Map of connected hospitals in Kenya" }: { points: MapPoint[]; routes?: { from: number; to: number; tone?: string; label?: string }[]; highlight?: number; onSelect?: (id: number) => void; className?: string; ariaLabel?: string }) {
  const P = (id: number) => points.find((p) => p.id === id);
  return (
    <svg viewBox={`-10 -10 ${W + 20} ${Hh + 20}`} className={cn("w-full h-auto", className)} role="img" aria-label={ariaLabel}>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#1B707B" /></marker>
      </defs>
      <polygon points={OUTLINE.map(([lng, lat]) => `${px(lng)},${py(lat)}`).join(" ")} fill="hsl(var(--muted))" stroke="hsl(var(--border))" strokeWidth="1.5" />
      <text x={px(39.3)} y={py(-4.6) + 14} fontSize="9" fill="hsl(var(--muted-foreground))">Indian Ocean</text>
      <text x={px(33.7)} y={py(-0.6)} fontSize="9" fill="hsl(var(--muted-foreground))">L. Victoria</text>
      {routes.map((r, i) => { const a = P(r.from), b = P(r.to); if (!a || !b) return null;
        const x1 = px(a.lng), y1 = py(a.lat), x2 = px(b.lng), y2 = py(b.lat); const mx = (x1 + x2) / 2 - (y2 - y1) * 0.18, my = (y1 + y2) / 2 + (x2 - x1) * 0.18;
        return <g key={i}><path d={`M${x1},${y1} Q${mx},${my} ${x2},${y2}`} fill="none" stroke={r.tone || "#1B707B"} strokeWidth="2.5" strokeDasharray="6 4" markerEnd="url(#arrow)" className="route-dash" />
          {r.label && <text x={mx} y={my - 4} fontSize="10" fontWeight="600" fill={r.tone || "#1B707B"} textAnchor="middle" paintOrder="stroke" stroke="hsl(var(--card))" strokeWidth="3">{r.label}</text>}</g>; })}
      {points.map((p) => { const x = px(p.lng), y = py(p.lat), r = p.size ?? 6, hl = highlight === p.id;
        return (
          <g key={p.id} onClick={() => onSelect?.(p.id)} className={onSelect ? "cursor-pointer" : ""} role={onSelect ? "button" : undefined} aria-label={p.label || p.short}>
            {hl && <circle cx={x} cy={y} r={r + 7} fill={TONE[p.tone || "primary"]} opacity=".18" className="pulse-ring" />}
            <circle cx={x} cy={y} r={r} fill={TONE[p.tone || "primary"]} stroke="#fff" strokeWidth="1.5" />
            <text x={x + r + 3} y={y + 3.5} fontSize="10" fill="hsl(var(--foreground))" paintOrder="stroke" stroke="hsl(var(--card))" strokeWidth="3" fontWeight={hl ? 700 : 500}>{p.short}</text>
          </g>
        ); })}
    </svg>
  );
}

// ---------- decision pipeline ----------
export function Pipeline({ steps, active, done }: { steps: { label: string; icon: any; detail?: ReactNode }[]; active: number; done: boolean }) {
  return (
    <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="How AfyaLink decides">
      {steps.map((s, i) => {
        const state = done || i < active ? "done" : i === active ? "active" : "todo";
        return (
          <li key={i} className={cn("rounded-md border p-2.5 text-xs transition-all duration-300 min-w-0", state === "done" && "bg-[#E9F3F3] border-[#C5DFE1] text-[#145861]", state === "active" && "bg-card border-primary ring-2 ring-primary/30", state === "todo" && "bg-card border-border text-muted-foreground")}>
            <div className="flex items-center gap-1.5 font-semibold">
              <span className={cn("w-5 h-5 rounded-full grid place-items-center text-[10px] shrink-0", state === "todo" ? "bg-muted" : "bg-primary text-primary-foreground")}>{state === "done" ? "✓" : i + 1}</span>
              <s.icon className="w-3.5 h-3.5 shrink-0" aria-hidden />
            </div>
            <div className="mt-1 leading-snug font-medium">{s.label}</div>
            {s.detail && state !== "todo" && <div className="mt-0.5 leading-snug opacity-80 break-words">{s.detail}</div>}
          </li>
        );
      })}
    </ol>
  );
}

// ---------- stacked stock bar: protected reserve | release | remaining ----------
export function StockBar({ usable, reserve, release, committed = 0, unit }: { usable: number; reserve: number; release: number; committed?: number; unit: string }) {
  const total = Math.max(usable, 1);
  const r = Math.min(reserve, usable), c = Math.min(committed, Math.max(0, usable - r)), rel = Math.min(release, Math.max(0, usable - r - c));
  const spare = Math.max(0, usable - r - c - rel);
  const seg = (v: number) => `${(v / total) * 100}%`;
  return (
    <div>
      <div className="flex h-3 rounded overflow-hidden bg-muted" role="img" aria-label={`${r} ${unit} protected for own patients, ${rel} ${unit} to transfer, ${spare} ${unit} remaining spare`}>
        <div style={{ width: seg(r) }} className="bg-[#1B707B]" />
        <div style={{ width: seg(c) }} className="bg-[#7E8FA8]" />
        <div style={{ width: seg(rel) }} className="bg-[#B27632] stripes" />
        <div style={{ width: seg(spare) }} className="bg-[#C5DFE1]" />
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground mt-1.5">
        <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-[#1B707B]" />Protected for own patients {r.toLocaleString()}</span>
        {c > 0 && <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-[#7E8FA8]" />Already promised {c.toLocaleString()}</span>}
        <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-[#B27632]" />This transfer {rel.toLocaleString()}</span>
        <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-[#C5DFE1]" />Spare {spare.toLocaleString()}</span>
      </div>
    </div>
  );
}

export function Gauge({ value, label, tone = "#1B707B" }: { value: number; label: string; tone?: string }) {
  const v = Math.max(0, Math.min(100, value)), R = 34, C = Math.PI * R;
  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 80 46" className="w-24" role="img" aria-label={`${label}: ${Math.round(v)} out of 100`}>
        <path d="M6 40 A34 34 0 0 1 74 40" fill="none" stroke="hsl(var(--muted))" strokeWidth="8" strokeLinecap="round" />
        <path d="M6 40 A34 34 0 0 1 74 40" fill="none" stroke={tone} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(v / 100) * C} ${C}`} style={{ transition: "stroke-dasharray .7s ease" }} />
        <text x="40" y="38" textAnchor="middle" fontSize="15" fontWeight="700" fill="hsl(var(--foreground))">{Math.round(v)}</text>
      </svg>
      <div className="text-[11px] text-muted-foreground -mt-0.5">{label}</div>
    </div>
  );
}
