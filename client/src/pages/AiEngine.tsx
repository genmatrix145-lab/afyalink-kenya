import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ComposedChart, Line, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, BarChart, Bar, Legend, ReferenceLine } from "recharts";
import { BrainCircuit, Activity, Target, Gauge as GaugeIcon, EyeOff, CheckCircle2, XCircle } from "lucide-react";
import { PageHeader, Tile, Kpi, Pill, Loading, ErrorBox, AiNote, selectCls } from "@/components/bits";
import { CountUp } from "@/components/viz";
import { Button } from "@/components/ui/button";
import { apiJson, queryClient } from "@/lib/queryClient";
import { useApp, timeAgo } from "@/lib/app";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const MODEL_TONE = (s: string) => (s === "Healthy" ? "good" : s === "Monitor" ? "warn" : "bad") as any;

export default function AiEngine() {
  const { data: preds, isLoading, error } = useQuery<any[]>({ queryKey: ["/api/ai/predictions"] });
  const { data: val } = useQuery<any>({ queryKey: ["/api/ai/validation"] });
  const { data: perf } = useQuery<any>({ queryKey: ["/api/ai/performance"] });
  const [sel, setSel] = useState<string>("");
  useEffect(() => { if (preds?.length && !sel) setSel(preds[0].county + "|" + preds[0].disease); }, [preds, sel]);
  const cur = preds?.find((p) => p.county + "|" + p.disease === sel);
  const chart = useMemo(() => !cur ? [] : [
    ...cur.history.map((h: any) => ({ day: h.day.slice(5), actual: h.count })),
    ...cur.forecast.map((f: any, i: number) => ({ day: f.day.slice(5), mean: f.mean, range: [f.lo, f.hi], ...(i === 0 ? {} : {}) })),
  ], [cur]);
  if (error) return <ErrorBox error={error} />;
  if (isLoading || !preds) return <Loading rows={8} />;
  const alerts = preds.filter((p) => p.level !== "Normal");
  const healthy = perf?.models.filter((m: any) => m.status === "Healthy").length ?? 0;
  const det = val?.detection;
  return (
    <div className="space-y-4">
      <PageHeader title="AI surveillance engine" desc="Disease prediction, outbreak detection, validation against what actually happened, and continuous model performance monitoring. The engine reads aggregated or pseudonymous data only, through a logged privacy gateway." />
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi testid="kpi-ai-alerts" label="Active outbreak alerts" value={<CountUp value={alerts.filter((a) => a.level === "Alert").length} />} tone="bad" icon={<Activity className="w-4 h-4" />} hint={`${alerts.filter((a) => a.level === "Watch").length} on watch`} />
        <Kpi testid="kpi-ai-series" label="Series forecast" value={<CountUp value={preds.length} />} icon={<BrainCircuit className="w-4 h-4" />} hint="County × disease, 14 days ahead" />
        <Kpi testid="kpi-ai-recall" label="Outbreak recall" value={det?.recall != null ? `${det.recall}%` : "—"} tone="good" icon={<Target className="w-4 h-4" />} hint={det?.medianDaysToDetect != null ? `Detected in ${det.medianDaysToDetect} days (median)` : "Backtest"} />
        <Kpi testid="kpi-ai-precision" label="Alert precision" value={det?.precision != null ? `${det.precision}%` : "—"} tone={det?.precision < 50 ? "warn" : "good"} hint="Unreviewed alerts count as false" />
        <Kpi testid="kpi-ai-coverage" label="Forecast interval coverage" value={val ? `${val.forecastOverall.coverage}%` : "—"} icon={<GaugeIcon className="w-4 h-4" />} hint={val ? `MAE ${val.forecastOverall.mae} vs naive ${val.forecastOverall.naiveMae}` : ""} />
        <Kpi testid="kpi-ai-models" label="Models healthy" value={perf ? `${healthy}/${perf.models.length}` : "—"} tone={perf && healthy === perf.models.length ? "good" : "warn"} icon={<CheckCircle2 className="w-4 h-4" />} />
      </div>

      <div className="grid xl:grid-cols-[1fr_380px] gap-4">
        <Tile title="Disease prediction" subtitle="Last 28 days of reported cases and the 14-day forecast with an 80% prediction band" actions={
          <select aria-label="Series" data-testid="select-series" className={selectCls} value={sel} onChange={(e) => setSel(e.target.value)}>
            {preds.map((p) => <option key={p.county + p.disease} value={p.county + "|" + p.disease}>{p.disease} — {p.county} ({p.level})</option>)}
          </select>
        }>
          {cur && <>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chart} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                  <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} interval={5} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip formatter={(v: any, n: any) => [Array.isArray(v) ? `${v[0]}–${v[1]}` : v, n === "range" ? "80% band" : n === "mean" ? "Forecast" : "Reported"]} />
                  <Area dataKey="range" stroke="none" fill="#20808D" fillOpacity={0.18} isAnimationActive />
                  <Line dataKey="actual" stroke="#13343B" strokeWidth={2} dot={false} />
                  <Line dataKey="mean" stroke="#20808D" strokeWidth={2} strokeDasharray="5 4" dot={false} />
                  <ReferenceLine x={cur.history[cur.history.length - 1].day.slice(5)} stroke="hsl(var(--muted-foreground))" strokeDasharray="3 3" label={{ value: "today", fontSize: 10, position: "top" }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="grid sm:grid-cols-4 gap-2 text-sm">
              <div className="border border-border rounded-md p-2.5 bg-secondary"><div className="text-xs text-muted-foreground">Risk score</div><div className="font-semibold tnum">{cur.risk}/100</div></div>
              <div className="border border-border rounded-md p-2.5 bg-secondary"><div className="text-xs text-muted-foreground">Last 7 days</div><div className="font-semibold tnum">{cur.last7} cases</div></div>
              <div className="border border-border rounded-md p-2.5 bg-secondary"><div className="text-xs text-muted-foreground">Next 14 days</div><div className="font-semibold tnum">~{cur.next14} cases</div></div>
              <div className="border border-border rounded-md p-2.5 bg-secondary"><div className="text-xs text-muted-foreground">Change vs last 14</div><div className={cn("font-semibold tnum", cur.change > 0 && "text-[#8F3A27]")}>{cur.change > 0 ? "+" : ""}{cur.change}%</div></div>
            </div>
            <AiNote>{cur.why}</AiNote>
          </>}
        </Tile>
        <Tile title="Risk ranking" subtitle="Highest predicted risk first — click to chart">
          <ul className="flex flex-col gap-1 max-h-[430px] overflow-y-auto" data-testid="list-risk">
            {preds.slice(0, 18).map((p) => (
              <li key={p.county + p.disease}>
                <button onClick={() => setSel(p.county + "|" + p.disease)} className={cn("w-full text-left rounded-md px-2 py-1.5 hover:bg-muted", sel === p.county + "|" + p.disease && "bg-accent")}>
                  <div className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate">{p.disease} · {p.county}</span><Pill>{p.level}</Pill></div>
                  <div className="h-1.5 rounded bg-muted mt-1 overflow-hidden"><div className="h-full rounded" style={{ width: `${p.risk}%`, background: p.risk >= 70 ? "#B5533C" : p.risk >= 40 ? "#B27632" : "#20808D", transition: "width .6s" }} /></div>
                </button>
              </li>
            ))}
          </ul>
        </Tile>
      </div>

      <AlertReview alerts={alerts} reviews={val?.reviews || []} />

      {val && <div className="grid lg:grid-cols-2 gap-4">
        <Tile title="Validation: forecast accuracy" subtitle={val.method}>
          <div className="overflow-x-auto -mx-4 px-4">
            <table className="w-full text-sm min-w-[440px]" data-testid="table-forecast-validation">
              <thead className="text-left text-xs text-muted-foreground border-b border-border"><tr><th className="py-2 font-medium">Disease</th><th className="font-medium text-right">Model error</th><th className="font-medium text-right">Naive error</th><th className="font-medium text-right">Skill</th><th className="font-medium text-right">Band coverage</th></tr></thead>
              <tbody className="tnum">{val.forecast.map((f: any) => <tr key={f.disease} className="border-b border-border/60"><td className="py-1.5">{f.disease}</td><td className="text-right">{f.mae}</td><td className="text-right">{f.naiveMae}</td><td className={cn("text-right", f.skill < 0 ? "text-[#8F3A27]" : "text-[#145861]")}>{f.skill}%</td><td className="text-right">{f.coverage}%</td></tr>)}</tbody>
            </table>
          </div>
          <div className="h-[180px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={val.weekly} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="week" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} />
                <Tooltip /><Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="mae" name="AfyaLink model" fill="#20808D" radius={[3, 3, 0, 0]} />
                <Bar dataKey="naiveMae" name="Naive baseline" fill="#B9B7AE" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Tile>
        <Tile title="Validation: outbreak detection" subtitle="Last 21 days of alerts compared with confirmed outbreaks">
          <div className="grid grid-cols-2 gap-2 max-w-sm" role="table" aria-label="Confusion matrix">
            {[["True alerts", det.tp, "good"], ["False alarms", det.fp, "warn"], ["Missed outbreaks", det.fn, "bad"], ["Correctly quiet", det.tn, "neutral"]].map(([l, v, t]) => (
              <div key={l} className={cn("rounded-md border p-3 text-center", t === "good" && "bg-[#E9F3F3] border-[#C5DFE1]", t === "warn" && "bg-[#F7EEDF] border-[#E9D5B3]", t === "bad" && "bg-[#F6E6E1] border-[#E8C7BD]", t === "neutral" && "bg-secondary border-border")}><div className="text-2xl font-semibold tnum">{v}</div><div className="text-xs">{l}</div></div>
            ))}
          </div>
          <div className="text-sm grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[["Recall", det.recall], ["Precision", det.precision], ["F1", det.f1], ["Specificity", det.specificity]].map(([k, v]) => <div key={k as string}><div className="text-xs text-muted-foreground">{k}</div><div className="font-semibold tnum">{v ?? "—"}%</div></div>)}
          </div>
          <AiNote>Precision is low by design here: alerts nobody has reviewed yet are counted as false alarms. Confirming or dismissing alerts above feeds straight into these numbers.</AiNote>
        </Tile>
      </div>}

      {perf && <div className="grid gap-4">
        <Tile title="Model registry and performance monitoring" subtitle="Each model has a metric, a pass threshold and a drift check; status updates on every run">
          <div className="overflow-x-auto -mx-4 px-4">
            <table className="w-full text-sm min-w-[720px]" data-testid="table-models">
              <thead className="text-left text-xs text-muted-foreground border-b border-border"><tr><th className="py-2 font-medium">Model</th><th className="font-medium">Current metric</th><th className="font-medium">Threshold</th><th className="font-medium">Drift</th><th className="font-medium text-right">Runs</th><th className="font-medium">Status</th></tr></thead>
              <tbody>{perf.models.map((m: any) => <tr key={m.name} className="border-b border-border/60 align-top"><td className="py-2"><b className="font-medium">{m.name}</b> <span className="text-xs text-muted-foreground">v{m.version}</span><div className="text-xs text-muted-foreground">{m.task}</div></td><td className="text-xs">{m.metric}</td><td className="text-xs">{m.threshold}</td><td className="text-xs">{m.drift}</td><td className="text-right text-xs tnum">{m.calls ?? 0}{m.avgMs ? <span className="block text-muted-foreground">{m.avgMs} ms</span> : null}</td><td><Pill tone={MODEL_TONE(m.status)}>{m.status}</Pill></td></tr>)}</tbody>
            </table>
          </div>
        </Tile>
        <Tile title={<span className="flex items-center gap-2"><EyeOff className="w-4 h-4 text-primary" />Privacy gateway log</span>} subtitle="What each model read, why, and whether identities were exposed">
          <ul className="grid md:grid-cols-2 xl:grid-cols-3 gap-1.5 max-h-[420px] overflow-y-auto" data-testid="list-ai-access">
            {perf.access.map((a: any) => (
              <li key={a.id} className="border border-border rounded-md p-2 text-xs">
                <div className="flex items-center justify-between gap-2"><b className="font-medium text-sm">{a.model}</b><span className="text-muted-foreground">{timeAgo(a.ts)}</span></div>
                <div>{a.purpose} · {a.records} records · fields: <span className="font-mono">{a.fields}</span></div>
                <div className="flex gap-1.5 mt-1"><Pill tone={a.identifiers ? "bad" : "good"}>{a.identifiers ? `${a.identifiers} identifiers` : "No identities"}</Pill>{a.pseudonymised ? <Pill tone="info">Pseudonymised</Pill> : null}</div>
              </li>
            ))}
          </ul>
        </Tile>
      </div>}
    </div>
  );
}

function AlertReview({ alerts, reviews }: { alerts: any[]; reviews: any[] }) {
  const { user } = useApp();
  const { toast } = useToast();
  const canReview = (county: string) => user?.role === "officer" && (!user.county || user.county === county);
  const m = useMutation({
    mutationFn: (b: any) => apiJson("POST", "/api/ai/review", b),
    onSuccess: (_r, b: any) => { toast({ title: `Alert ${b.decision}`, description: `${b.disease} in ${b.county}. Validation metrics updated.` }); queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/ai") }); },
    onError: (e: any) => toast({ title: "Not allowed", description: e.message, variant: "destructive" }),
  });
  const reviewed = (a: any) => reviews.find((r) => r.county === a.county && r.disease === a.disease);
  return (
    <Tile title="Outbreak alerts — human validation" subtitle="AI raises the alert; a county or national health officer confirms or dismisses it. Decisions are audit-logged and update the validation metrics.">
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-2" data-testid="list-alert-review">
        {alerts.map((a) => { const r = reviewed(a); return (
          <div key={a.county + a.disease} className="border border-border rounded-md p-3 text-sm flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2"><b className="font-medium">{a.disease} · {a.county}</b><Pill>{a.level}</Pill></div>
            <div className="text-xs text-muted-foreground">{a.last7} cases this week · risk {a.risk}/100 · ~{a.next14} expected in 14 days</div>
            {r ? <div className="text-xs flex items-center gap-1">{r.decision === "confirmed" ? <CheckCircle2 className="w-3.5 h-3.5 text-[#1B707B]" /> : <XCircle className="w-3.5 h-3.5 text-muted-foreground" />}{r.decision === "confirmed" ? "Confirmed" : "Dismissed"} by {r.reviewer}</div>
              : canReview(a.county) ? <div className="flex gap-1.5"><Button size="sm" onClick={() => m.mutate({ county: a.county, disease: a.disease, decision: "confirmed" })} data-testid={`button-confirm-${a.county}-${a.disease}`.replace(/\s/g, "")}>Confirm</Button><Button size="sm" variant="outline" onClick={() => m.mutate({ county: a.county, disease: a.disease, decision: "dismissed" })}>Dismiss</Button></div>
              : <div className="text-xs text-muted-foreground">Awaiting review by a health officer{user?.role === "officer" && user.county ? ` (${a.county} County)` : ""}.</div>}
          </div>
        ); })}
      </div>
    </Tile>
  );
}
