import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, PackageX, Star, ClipboardCheck, Bug, ShieldAlert, ArrowRight } from "lucide-react";
import { PageHeader, Tile, Kpi, Pill, Stars, Loading, ErrorBox, AiNote } from "@/components/bits";
import { ratingWord, timeAgo, useApp } from "@/lib/app";
import { CountUp } from "@/components/viz";
import { Stethoscope, ArrowLeftRight, Radar as RadarIcon } from "lucide-react";

function Hero() {
  const { data } = useQuery<any>({ queryKey: ["/api/overview"] });
  const { data: sh } = useQuery<any>({ queryKey: ["/api/sharing"] });
  const chips: [string, number | undefined][] = [["hospitals connected live", data?.hospitals.length], ["outbreak alerts under watch", data?.totals.outbreakAlerts], ["shortages matched to a safe supplier", sh?.stats.matched]];
  return (
    <section className="hero-grad rounded-lg text-white overflow-hidden relative mb-4" aria-labelledby="hero-title">
      <div className="absolute inset-0 hero-grid opacity-50" aria-hidden />
      <svg className="absolute right-0 top-0 h-full opacity-[.14] hidden md:block" viewBox="0 0 400 200" preserveAspectRatio="none" aria-hidden><path d="M0 120 L120 120 L140 70 L165 170 L190 40 L215 140 L235 120 L400 120" stroke="#fff" strokeWidth="4" fill="none" /></svg>
      <div className="relative p-5 sm:p-7">
        <div className="text-xs uppercase tracking-wider text-white/70">National hospital overview</div>
        <h1 id="hero-title" className="text-2xl sm:text-3xl font-semibold mt-1 max-w-2xl leading-tight" data-testid="text-page-title">Every Level 5 and county hospital — transparent, connected and safer.</h1>
        <p className="text-sm text-white/80 mt-2 max-w-2xl">Live stock, services, quality assessments, patient ratings and AI disease alerts across Kenya. Updates appear the moment a hospital records them.</p>
        <div className="flex flex-wrap gap-2 mt-4">
          {chips.map(([l, v]) => <div key={l} className="bg-white/10 border border-white/15 rounded-md px-3 py-1.5 text-sm"><b className="tnum text-base mr-1">{v == null ? "…" : <CountUp value={v} />}</b><span className="text-white/80">{l}</span></div>)}
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <Link href="/triage" className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-white text-[#13343B] text-sm font-medium hover:bg-white/90" data-testid="link-hero-triage"><Stethoscope className="w-4 h-4" />Check symptoms</Link>
          <Link href="/sharing" className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-white/10 border border-white/25 text-sm font-medium hover:bg-white/20" data-testid="link-hero-sharing"><ArrowLeftRight className="w-4 h-4" />Medicine sharing</Link>
          <Link href="/command" className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-white/10 border border-white/25 text-sm font-medium hover:bg-white/20" data-testid="link-hero-command"><RadarIcon className="w-4 h-4" />Central monitoring</Link>
        </div>
      </div>
    </section>
  );
}

export function ActivityFeed({ hospitalId, limit = 14 }: { hospitalId?: number; limit?: number }) {
  const { data, isLoading } = useQuery<any[]>({ queryKey: ["/api/activity", hospitalId ? { hospitalId } : undefined] });
  if (isLoading) return <Loading rows={5} />;
  return (
    <ul className="divide-y divide-border -my-2" aria-live="polite" data-testid="list-activity">
      {data?.slice(0, limit).map((a) => (
        <li key={a.id} className="py-2 flex gap-2.5 text-sm flash">
          <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${a.severity === "critical" ? "bg-[#B5533C]" : a.severity === "warning" ? "bg-[#B27632]" : "bg-[#20808D]"}`} aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="leading-snug break-words">{a.message}</p>
            <p className="text-xs text-muted-foreground">{!hospitalId && a.hospital + " · "}{a.actor} · {timeAgo(a.ts)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Overview() {
  const { data, isLoading, error } = useQuery<any>({ queryKey: ["/api/overview"] });
  const { setHospitalId } = useApp();
  return (
    <div>
      <Hero />
      {error && <ErrorBox error={error} />}
      {isLoading || !data ? <Loading rows={6} /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
            <Kpi testid="kpi-stockouts" label="Medicine stock-outs" value={data.totals.stockouts} tone="bad" icon={<PackageX className="w-4 h-4" />} hint={`${data.totals.critical} more under 7 days`} />
            <Kpi testid="kpi-outbreaks" label="Outbreak alerts" value={data.totals.outbreakAlerts} tone="bad" icon={<Bug className="w-4 h-4" />} hint={`${data.totals.watch} on watch`} />
            <Kpi testid="kpi-rating" label="Avg patient rating" value={data.totals.avgRating.toFixed(1)} icon={<Star className="w-4 h-4" />} hint={ratingWord(data.totals.avgRating) + " · out of 5"} />
            <Kpi testid="kpi-assessment" label="Avg MoH assessment" value={data.totals.avgAssessment + "%"} tone={data.totals.avgAssessment < 60 ? "warn" : "good"} icon={<ClipboardCheck className="w-4 h-4" />} hint="Latest KQMH-based score" />
            <Kpi testid="kpi-anomalies" label="Usage anomalies" value={data.totals.anomalies} tone="warn" icon={<ShieldAlert className="w-4 h-4" />} hint="AI-flagged dispensing spikes" />
            <Kpi testid="kpi-hospitals" label="Hospitals connected" value={data.hospitals.length} icon={<AlertTriangle className="w-4 h-4" />} hint={`${data.hospitals.filter((h: any) => h.rural).length} rural / ASAL`} />
          </div>

          <div className="grid lg:grid-cols-3 gap-4">
            <Tile className="lg:col-span-2" title="Hospital scorecard" subtitle="Click a hospital for its full profile" source="Stock status from live inventory · ratings from patient feedback · scores from MoH assessments">
              <div className="overflow-x-auto -mx-4 px-4">
                <table className="w-full text-sm min-w-[680px]">
                  <thead className="text-left text-xs text-muted-foreground border-b border-border">
                    <tr><th className="py-2 pr-2 font-medium">Hospital</th><th className="font-medium">Rating</th><th className="font-medium">Assessment</th><th className="font-medium">Stock-outs</th><th className="font-medium">Equipment down</th><th className="font-medium">Bed occupancy</th><th className="font-medium">Waiting</th></tr>
                  </thead>
                  <tbody className="tnum">
                    {data.hospitals.map((h: any) => (
                      <tr key={h.id} className="border-b border-border last:border-0 hover:bg-secondary" data-testid={`row-hospital-${h.id}`}>
                        <td className="py-2 pr-2"><Link href={`/hospitals/${h.id}`} onClick={() => setHospitalId(h.id)} className="font-medium hover:text-primary">{h.short}</Link><div className="text-xs text-muted-foreground">{h.county} · Level {h.level}{h.rural ? " · rural" : ""}</div></td>
                        <td><div className="flex items-center gap-1.5"><Stars value={h.rating} size={12} /><span>{h.rating?.toFixed(1)}</span></div><div className="text-xs text-muted-foreground">{ratingWord(h.rating)}</div></td>
                        <td><Pill tone={h.assessment >= 75 ? "good" : h.assessment >= 60 ? "warn" : "bad"}>{h.assessment}%</Pill></td>
                        <td>{h.stockouts > 0 ? <Pill tone="bad">{h.stockouts} out</Pill> : <Pill tone="good">None</Pill>}{h.critical > 0 && <span className="text-xs text-muted-foreground ml-1">+{h.critical} critical</span>}</td>
                        <td>{h.equipmentDown}</td>
                        <td><div className="flex items-center gap-2"><div className="w-14 h-1.5 bg-muted rounded"><div className="h-1.5 rounded bg-[#20808D]" style={{ width: h.occupancy + "%" }} /></div>{h.occupancy}%</div></td>
                        <td>{h.waiting}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Tile>
            <Tile title="Live activity across hospitals" subtitle="Every recorded action, as it happens">
              <ActivityFeed limit={12} />
            </Tile>
          </div>

          <Tile title="AI disease early-warning" subtitle="Counties where cases are above their 4-week baseline" actions={<Link href="/surveillance" className="text-sm text-primary inline-flex items-center gap-1" data-testid="link-surveillance">Open surveillance <ArrowRight className="w-4 h-4" /></Link>}>
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {data.alerts.map((a: any) => (
                <div key={a.county + a.disease} className="border border-border rounded-md p-3 bg-secondary" data-testid={`card-alert-${a.county}-${a.disease}`}>
                  <div className="flex items-center justify-between gap-2"><div className="font-medium">{a.disease} · {a.county}</div><Pill>{a.level}</Pill></div>
                  <div className="text-sm mt-1 tnum">{a.last7} cases this week · {a.growth > 0 ? "+" : ""}{a.growth}%/day</div>
                  <p className="text-xs text-muted-foreground mt-1">{a.why}</p>
                </div>
              ))}
            </div>
            <AiNote>Alerts support public-health officers; they are confirmed through IDSR investigation before any public declaration.</AiNote>
          </Tile>
        </div>
      )}
    </div>
  );
}
