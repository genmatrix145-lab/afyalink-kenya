import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Building2, PackageX, Bug, HeartPulse, ShieldCheck, BrainCircuit, Landmark, Users, ArrowRight, Eye, Lock } from "lucide-react";
import { PageHeader, Tile, Kpi, Pill, Loading, ErrorBox, AiNote, Stars } from "@/components/bits";
import { KenyaMap, CountUp } from "@/components/viz";
import { RequireLogin } from "@/components/Shell";
import { timeAgo } from "@/lib/app";
import { cn } from "@/lib/utils";

const RAG: Record<string, string> = { Red: "bad", Amber: "warn", Green: "good" };
const SCOPE_TEXT: Record<string, string> = {
  hospital: "Hospital manager view — your own hospital only.",
  county: "County health officer view — every hospital in your county.",
  national: "Ministry of Health oversight — all connected hospitals nationally.",
};

export default function Command() {
  return (
    <RequireLogin roles={["admin", "officer"]} message="The central monitoring dashboard is for authorised hospital managers, county health officers and Ministry of Health oversight. Try Sarah Mutua (Nakuru manager), Rose Adhiambo (Kisumu county) or James Kiprono (Ministry).">
      <CommandInner />
    </RequireLogin>
  );
}

function CommandInner() {
  const { data: d, isLoading, error } = useQuery<any>({ queryKey: ["/api/command"], refetchInterval: 30000 });
  if (error) return <ErrorBox error={error} />;
  if (isLoading || !d) return <Loading rows={8} />;
  const t = d.totals;
  return (
    <div className="space-y-4">
      <div className="hero-grad rounded-lg text-white overflow-hidden relative">
        <div className="absolute inset-0 hero-grid opacity-60" aria-hidden />
        <div className="relative p-5 flex flex-wrap items-center gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-xs uppercase tracking-wider text-white/70 flex items-center gap-1.5"><Eye className="w-3.5 h-3.5" />Central AfyaLink monitoring · {d.scope.level}</div>
            <h1 className="text-xl font-semibold mt-1" data-testid="text-page-title">{d.scope.label}</h1>
            <p className="text-sm text-white/80 mt-1 max-w-2xl">{SCOPE_TEXT[d.scope.level]} Signed in as {d.user.name}, {d.user.title}. Updated {timeAgo(d.generatedAt)}.</p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center" data-testid="scope-rag">
            {["Red", "Amber", "Green"].map((r) => (
              <div key={r} className="bg-white/10 rounded-md px-3 py-2 min-w-[72px]"><div className="text-2xl font-semibold tnum"><CountUp value={r === "Red" ? t.red : r === "Amber" ? t.amber : t.hospitals - t.red - t.amber} /></div><div className="text-[11px] text-white/75">{r}</div></div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        <Kpi testid="kpi-cmd-hospitals" label="Hospitals in scope" value={<CountUp value={t.hospitals} />} icon={<Building2 className="w-4 h-4" />} />
        <Kpi testid="kpi-cmd-stockouts" label="Stock-outs" value={<CountUp value={t.stockouts} />} tone="bad" icon={<PackageX className="w-4 h-4" />} hint={`${t.critical} under 7 days`} />
        <Kpi testid="kpi-cmd-outbreaks" label="Outbreak alerts" value={<CountUp value={t.outbreakAlerts} />} tone={t.outbreakAlerts ? "bad" : "good"} icon={<Bug className="w-4 h-4" />} hint={`${t.watch} on watch`} />
        <Kpi testid="kpi-cmd-news2" label="High-risk patients" value={<CountUp value={t.highRisk} />} tone={t.highRisk ? "bad" : "good"} icon={<HeartPulse className="w-4 h-4" />} hint="NEWS2 ≥ 7 on IoT monitors" />
        <Kpi testid="kpi-cmd-waiting" label="Patients waiting" value={<CountUp value={t.waiting} />} icon={<Users className="w-4 h-4" />} />
        <Kpi testid="kpi-cmd-funds" label="Funds absorbed" value={t.absorption != null ? <><CountUp value={t.absorption} />%</> : "—"} icon={<Landmark className="w-4 h-4" />} hint="Spent of allocated" />
        <Kpi testid="kpi-cmd-security" label="Threat level" value={d.security.threat} tone={d.security.threat === "Low" ? "good" : d.security.threat === "Guarded" ? "warn" : "bad"} icon={<ShieldCheck className="w-4 h-4" />} hint={`${d.security.blocked} sources blocked`} />
        <Kpi testid="kpi-cmd-models" label="AI models healthy" value={`${d.models.filter((m: any) => m.status === "Healthy").length}/${d.models.length}`} icon={<BrainCircuit className="w-4 h-4" />} hint="Validated continuously" />
      </div>

      <div className="grid xl:grid-cols-[1fr_360px] gap-4">
        <Tile title="Hospital status (RAG)" subtitle="Red: 4+ issues or 6+ stock-outs · Amber: 2–3 issues · Green: on track" source="Live inventory, IoT monitors, assessments, ratings and funding records">
          <div className="overflow-x-auto -mx-4 px-4">
            <table className="w-full text-sm min-w-[820px] [&_td]:px-2 [&_th]:px-2" data-testid="table-command">
              <thead className="text-left text-xs text-muted-foreground border-b border-border"><tr><th className="py-2 font-medium">Hospital</th><th className="font-medium">Status</th><th className="font-medium">Issues</th><th className="font-medium text-right">Stock-outs</th><th className="font-medium text-right">High-risk pts</th><th className="font-medium text-right">Occupancy</th><th className="font-medium">Rating</th><th className="font-medium text-right">Assessment</th><th className="font-medium text-right">Funds used</th></tr></thead>
              <tbody className="tnum">
                {d.hospitals.map((h: any) => (
                  <tr key={h.id} className="border-b border-border/60">
                    <td className="py-2"><Link href={`/hospitals/${h.id}`} className="font-medium hover:underline">{h.short}</Link><div className="text-xs text-muted-foreground">{h.county} · Level {h.level}</div></td>
                    <td><Pill tone={RAG[h.rag] as any}>{h.rag}</Pill></td>
                    <td className="text-xs max-w-[220px]">{h.issues.length ? h.issues.join(" · ") : "None"}</td>
                    <td className="text-right">{h.stockouts}</td>
                    <td className={cn("text-right", h.highRisk && "text-[#8F3A27] font-semibold")}>{h.highRisk}</td>
                    <td className="text-right">{h.occupancy}%</td>
                    <td><Stars value={h.rating} size={12} /></td>
                    <td className="text-right">{h.assessment ?? "—"}%</td>
                    <td className="text-right">{h.absorption ?? "—"}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tile>
        <Tile title="Map" subtitle="Hospitals in your scope, coloured by status">
          <KenyaMap points={d.hospitals.map((h: any) => ({ id: h.id, short: h.short, lat: h.lat, lng: h.lng, tone: h.rag === "Red" ? "bad" : h.rag === "Amber" ? "warn" : "good", size: 6 }))} className="max-h-[360px]" />
        </Tile>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Tile title="Deteriorating patients" subtitle="NEWS2 from IoT monitors · pseudonymous" actions={<Link href="/monitor" className="text-xs text-primary flex items-center gap-1">Live monitor<ArrowRight className="w-3 h-3" /></Link>}>
          {d.deteriorating.length === 0 ? <p className="text-sm text-muted-foreground">No patients above NEWS2 5.</p> : (
            <ul className="divide-y divide-border -my-2" data-testid="list-deteriorating">
              {d.deteriorating.map((p: any) => (
                <li key={p.ref} className="py-2 text-sm flex gap-2 items-start">
                  <Pill tone={p.score >= 7 ? "bad" : "warn"}>NEWS2 {p.score}</Pill>
                  <div className="min-w-0"><div className="font-mono text-xs">{p.ref}</div><div className="text-xs text-muted-foreground">{p.hospital} · {p.ward} · bed {p.bed}</div><div className="text-xs">{p.why}</div></div>
                </li>
              ))}
            </ul>
          )}
          <AiNote><Lock className="w-3 h-3 inline mr-1" />{d.privacy}</AiNote>
        </Tile>
        <Tile title="Outbreak signals in scope" actions={<Link href="/ai" className="text-xs text-primary flex items-center gap-1">AI engine<ArrowRight className="w-3 h-3" /></Link>}>
          {d.outbreaks.length === 0 ? <p className="text-sm text-muted-foreground">No alerts or watches in your scope.</p> : (
            <ul className="flex flex-col gap-2">
              {d.outbreaks.slice(0, 8).map((o: any) => (
                <li key={o.county + o.disease} className="border border-border rounded-md p-2.5 text-sm">
                  <div className="flex items-center justify-between gap-2"><span className="font-medium">{o.disease} · {o.county}</span><Pill>{o.level}</Pill></div>
                  <div className="text-xs text-muted-foreground mt-0.5">{o.last7} cases in 7 days (baseline {o.baseline}) · ~{o.forecast7} expected next week</div>
                </li>
              ))}
            </ul>
          )}
        </Tile>
        <Tile title="Critical activity" subtitle="Warnings and critical events in your scope">
          <ul className="divide-y divide-border -my-2 max-h-[420px] overflow-y-auto" data-testid="list-command-feed">
            {d.feed.map((a: any) => (
              <li key={a.id} className="py-2 text-sm flex gap-2">
                <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${a.severity === "critical" ? "bg-[#B5533C]" : "bg-[#B27632]"}`} aria-hidden />
                <div className="min-w-0"><p className="leading-snug break-words">{a.message}</p><p className="text-xs text-muted-foreground">{a.hospital} · {timeAgo(a.ts)}</p></div>
              </li>
            ))}
          </ul>
        </Tile>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Tile title="AI model health" actions={<Link href="/ai" className="text-xs text-primary flex items-center gap-1">Validation<ArrowRight className="w-3 h-3" /></Link>}>
          <ul className="flex flex-col gap-1.5">{d.models.map((m: any) => <li key={m.name} className="flex items-start justify-between gap-3 text-sm"><span className="min-w-0"><b className="font-medium">{m.name}</b><span className="block text-xs text-muted-foreground">{m.metric}</span></span><Pill tone={m.status === "Healthy" ? "good" : m.status === "Monitor" ? "warn" : "bad"}>{m.status}</Pill></li>)}</ul>
        </Tile>
        <Tile title="Security posture" actions={<Link href="/security" className="text-xs text-primary flex items-center gap-1">Cybersecurity engine<ArrowRight className="w-3 h-3" /></Link>}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            {[["Critical", d.security.events24h.critical], ["High", d.security.events24h.high], ["Failed sign-ins", d.security.failedLogins24h], ["Blocked sources", d.security.blocked]].map(([l, v]) => (
              <div key={l as string} className="border border-border rounded-md p-2.5 bg-secondary"><div className="text-xl font-semibold tnum">{v as number}</div><div className="text-[11px] text-muted-foreground">{l} (24 h)</div></div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Encryption at rest, role-based access and a tamper-evident audit trail protect the records the AI engine reads. This dashboard view was itself logged in the audit trail.</p>
        </Tile>
      </div>
    </div>
  );
}
