import type { ReactNode } from "react";
import { Star, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { RATING_WORDS } from "@/lib/app";

export function PageHeader({ title, desc, actions }: { title: string; desc?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight" data-testid="text-page-title">{title}</h1>
        {desc && <p className="text-sm text-muted-foreground mt-1 max-w-3xl">{desc}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Tile({ title, subtitle, children, actions, className, source }: { title?: ReactNode; subtitle?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; source?: string }) {
  return (
    <section className={cn("bg-card border border-card-border rounded-md p-4 min-w-0 flex flex-col gap-3", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold leading-tight">{title}</h2>}
            {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2 min-w-0 max-w-full sm:shrink-0">{actions}</div>}
        </div>
      )}
      <div className="min-w-0 flex-1">{children}</div>
      {source && <p className="text-xs text-muted-foreground flex items-center gap-1"><Info className="w-3 h-3" />{source}</p>}
    </section>
  );
}

export function Kpi({ label, value, hint, tone, icon, testid }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "bad" | "warn" | "good"; icon?: ReactNode; testid?: string }) {
  return (
    <div className="bg-card border border-card-border rounded-md p-4 min-w-0" data-testid={testid}>
      <div className="flex items-start justify-between text-sm text-muted-foreground gap-2"><span className="leading-snug">{label}</span>{icon}</div>
      <div className={cn("text-[26px] leading-tight font-semibold tnum mt-1", tone === "bad" && "text-[#B5533C]", tone === "warn" && "text-[#B27632]", tone === "good" && "text-[#1B707B]")}>{value}</div>
      {hint && <div className="text-xs text-muted-foreground mt-1">{hint}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  bad: "bg-[#F6E6E1] text-[#8F3A27] border-[#E8C7BD]",
  warn: "bg-[#F7EEDF] text-[#7E5320] border-[#E9D5B3]",
  good: "bg-[#E9F3F3] text-[#145861] border-[#C5DFE1]",
  neutral: "bg-[#F1F0EA] text-[#4A4A43] border-[#DEDDD6]",
  info: "bg-[#E8EDF5] text-[#3A5378] border-[#C9D4E6]",
};
export const statusTone = (s: string): keyof typeof TONES => {
  const k = s.toLowerCase();
  if (["stock-out", "critical", "alert", "high", "not available", "negative", "emergency", "red", "unavailable"].some((x) => k.includes(x))) return "bad";
  if (["low", "watch", "medium", "warning", "urgent", "yellow", "pending", "overstock", "neutral"].some((x) => k.includes(x))) return "warn";
  if (["ok", "normal", "positive", "available", "closed", "green", "routine"].some((x) => k.includes(x))) return "good";
  return "neutral";
};
export function Pill({ children, tone, className, testid }: { children: ReactNode; tone?: keyof typeof TONES; className?: string; testid?: string }) {
  const t = tone || statusTone(String(children));
  return <span data-testid={testid} className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium border whitespace-nowrap", TONES[t], className)}>{children}</span>;
}

export function Stars({ value, size = 14 }: { value: number | null; size?: number }) {
  const v = value || 0;
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${v.toFixed(1)} out of 5 – ${RATING_WORDS[Math.round(v)] || "no rating"}`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} width={size} height={size} className={i <= Math.round(v) ? "fill-[#B58A22] text-[#B58A22]" : "text-[#C9C8C0]"} />)}
    </span>
  );
}

export function RatingPicker({ value, onChange, label, testid }: { value: number; onChange: (v: number) => void; label: string; testid: string }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium mb-1.5">{label}</legend>
      <div className="grid grid-cols-5 gap-1.5" role="radiogroup">
        {[1, 2, 3, 4, 5].map((i) => (
          <button type="button" key={i} role="radio" aria-checked={value === i} data-testid={`${testid}-${i}`} onClick={() => onChange(i)}
            className={cn("border rounded-md py-2 text-xs font-medium flex flex-col items-center gap-1 transition-colors", value === i ? "bg-primary text-primary-foreground border-primary" : "bg-secondary hover:bg-accent border-border")}>
            <span className="flex">{Array.from({ length: i }).map((_, k) => <Star key={k} width={10} height={10} className={value === i ? "fill-white text-white" : "fill-[#B58A22] text-[#B58A22]"} />)}</span>
            {RATING_WORDS[i]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-sm text-muted-foreground border border-dashed border-border rounded-md p-6 text-center">{children}</div>;
}
export function Loading({ rows = 3 }: { rows?: number }) {
  return <div className="space-y-2">{Array.from({ length: rows }).map((_, i) => <div key={i} className="h-10 rounded bg-muted animate-pulse" />)}</div>;
}
export function ErrorBox({ error }: { error: any }) {
  return <div className="text-sm border border-[#E8C7BD] bg-[#F6E6E1] text-[#8F3A27] rounded-md p-3">{String(error?.message || error)}</div>;
}
export function AiNote({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground border-l-2 border-primary pl-2">{children}</p>;
}
export const selectCls = "h-9 rounded-md border border-input bg-card px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring min-w-0";
export const inputCls = "h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
