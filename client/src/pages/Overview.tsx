import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, PackageX, Star, ClipboardCheck, Bug, ShieldAlert, ArrowRight } from "lucide-react";
import { PageHeader, Tile, Kpi, Pill, Stars, Loading, ErrorBox, AiNote } from "@/components/bits";
import { ratingWord, timeAgo, useApp } from "@/lib/app";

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
      <PageHeader title="National hospital overview" desc="Real-time transparency across Kenya's Level 5 and county referral hospitals: supplies, quality assessments, patient ratings and AI disease alerts. Updates appear automatically as hospitals record them." />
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
