import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { LineChart, Line, ResponsiveContainer, YAxis, XAxis, Tooltip, CartesianGrid } from "recharts";
import { HeartPulse, Wind, Thermometer, Droplets, Gauge, Lock, Radio } from "lucide-react";
import { PageHeader, Tile, Kpi, Pill, Loading, Empty, AiNote, selectCls } from "@/components/bits";
import { HospitalSelect } from "@/components/Shell";
import { ActivityFeed } from "./Overview";
import { useApp, timeAgo } from "@/lib/app";
import { apiJson, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";

const riskTone = (r?: string) => (r === "High" ? "bad" : r === "Medium" ? "warn" : r === "Low-medium" ? "warn" : "good") as any;

export default function Monitor() {
  const { hospitalId, user } = useApp();
  const { data, isLoading } = useQuery<any>({ queryKey: [`/api/monitor/${hospitalId}`] });
  const [sel, setSel] = useState<number | null>(null);
  const [svc, setSvc] = useState("OPD");
  const checkin = useMutation({ mutationFn: () => apiJson("POST", "/api/queue", { hospital_id: hospitalId, service: svc, triage: "Green" }), onSuccess: (r: any) => { setTicket(r.ticket); queryClient.invalidateQueries({ queryKey: [`/api/monitor/${hospitalId}`] }); } });
  const discharge = useMutation({ mutationFn: (id: number) => apiJson("POST", `/api/patients/${id}/discharge`), onSuccess: () => queryClient.invalidateQueries({ queryKey: [`/api/monitor/${hospitalId}`] }) });
  const [ticket, setTicket] = useState<string | null>(null);
  const pats = (data?.patients || []).slice().sort((a: any, b: any) => (b.news?.score ?? 0) - (a.news?.score ?? 0));
  const selected = pats.find((p: any) => p.id === sel) || pats[0];
  const high = pats.filter((p: any) => p.news?.score >= 5).length;
  const waiting = (data?.queue || []).filter((q: any) => q.status === "waiting");

  return (
    <div className="space-y-4">
      <PageHeader title="Live hospital monitor" desc="IoT bedside monitors stream vital signs every 5 seconds. AI computes the NEWS2 early-warning score and alerts the ward before a patient deteriorates." actions={<HospitalSelect />} />
      {isLoading || !data ? <Loading rows={6} /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Patients on IoT monitors" value={pats.length} icon={<Radio className="w-4 h-4" />} hint="Streaming every 5 s" />
            <Kpi label="Early-warning alerts" value={high} tone={high ? "bad" : "good"} hint="NEWS2 score ≥ 5" testid="kpi-news-alerts" />
            <Kpi label="Patients waiting" value={waiting.length} hint="OPD, lab, pharmacy, MCH" />
            <Kpi label="Average wait" value={data.avgWaitMin + " min"} tone={data.avgWaitMin > 90 ? "warn" : undefined} hint="Since registration" />
          </div>
          {data.restricted && (
            <div className="flex gap-2 items-start text-sm bg-card border border-card-border rounded-md p-3"><Lock className="w-4 h-4 mt-0.5 text-primary shrink-0" /><span>Public view: patient names are masked and clinical details are hidden. Clinicians from this hospital and MoH officers see full details after signing in.</span></div>
          )}
          <div className="grid lg:grid-cols-3 gap-4">
            <Tile className="lg:col-span-2" title="Ward monitors" subtitle="Sorted by risk — highest first">
              <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {pats.map((p: any) => (
                  <button key={p.id} onClick={() => setSel(p.id)} data-testid={`card-patient-${p.id}`}
                    className={`text-left border rounded-md p-3 transition-colors ${selected?.id === p.id ? "border-primary bg-accent/40" : "border-border bg-secondary hover:border-primary/60"}`}>
                    <div className="flex justify-between gap-2"><span className="font-medium text-sm truncate">{p.name}</span><Pill tone={riskTone(p.news?.risk)}>NEWS2 {p.news?.score}</Pill></div>
                    <div className="text-xs text-muted-foreground">{p.ward} · Bed {p.bed} · {p.age}{p.sex}</div>
                    {p.last && (
                      <div className="grid grid-cols-5 gap-1 mt-2 text-xs tnum">
                        <span title="Heart rate"><HeartPulse className="w-3 h-3 inline" /> {Math.round(p.last.hr)}</span>
                        <span title="SpO2"><Droplets className="w-3 h-3 inline" /> {Math.round(p.last.spo2)}%</span>
                        <span title="Temperature"><Thermometer className="w-3 h-3 inline" /> {p.last.temp.toFixed(1)}</span>
                        <span title="Respiratory rate"><Wind className="w-3 h-3 inline" /> {Math.round(p.last.rr)}</span>
                        <span title="Systolic BP"><Gauge className="w-3 h-3 inline" /> {Math.round(p.last.sbp)}</span>
                      </div>
                    )}
                    <div className="text-[11px] text-muted-foreground mt-1">{p.deviceId} · {p.last ? timeAgo(p.last.ts) : "no signal"}</div>
                  </button>
                ))}
              </div>
              {!pats.length && <Empty>No admitted patients on monitors.</Empty>}
            </Tile>
            <Tile title={selected ? `${selected.name} · ${selected.bed}` : "Patient detail"} subtitle={selected ? selected.condition : ""}>
              {selected ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2"><Pill tone={riskTone(selected.news?.risk)}>{selected.news?.risk} risk</Pill><span className="text-xs text-muted-foreground">Score {selected.news?.score}</span></div>
                  <AiNote>Why: {selected.news?.why}. {selected.news?.score >= 7 ? "Recommended: emergency review by the rapid-response team and continuous monitoring." : selected.news?.score >= 5 ? "Recommended: urgent review by a clinician within 30 minutes." : "Recommended: continue routine monitoring."}</AiNote>
                  {selected.series?.length ? (
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={selected.series.map((v: any) => ({ t: new Date(v.ts).toLocaleTimeString([], { minute: "2-digit", second: "2-digit" }), hr: Math.round(v.hr), spo2: Math.round(v.spo2), rr: Math.round(v.rr) }))} margin={{ left: -18, right: 6, top: 6 }}>
                          <CartesianGrid stroke="#ECEBE5" vertical={false} />
                          <XAxis dataKey="t" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Line isAnimationActive={false} dataKey="hr" name="Heart rate" stroke="#20808D" dot={false} strokeWidth={2} />
                          <Line isAnimationActive={false} dataKey="spo2" name="SpO₂ %" stroke="#4F6D9A" dot={false} strokeWidth={2} strokeDasharray="4 3" />
                          <Line isAnimationActive={false} dataKey="rr" name="Resp. rate" stroke="#B27632" dot={false} strokeWidth={2} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  ) : <Empty>Vital-sign trends are visible only to this hospital's care team.</Empty>}
                  {user && ["doctor", "nurse", "admin"].includes(user.role) && user.hospital_id === hospitalId && (
                    <Button size="sm" variant="outline" onClick={() => discharge.mutate(selected.id)} data-testid="button-discharge">Discharge patient</Button>
                  )}
                </div>
              ) : <Empty>Select a patient.</Empty>}
            </Tile>
          </div>
          <div className="grid lg:grid-cols-3 gap-4">
            <Tile title="Patient queue" subtitle="Red cases are called first">
              <ul className="divide-y divide-border text-sm max-h-80 overflow-y-auto">
                {data.queue.map((q: any) => (
                  <li key={q.id} className="py-1.5 flex justify-between gap-2"><span className="tnum font-medium">{q.ticket} <span className="font-normal text-muted-foreground">{q.service}</span></span><span className="flex gap-1.5 items-center"><Pill tone={q.triage === "Red" ? "bad" : q.triage === "Yellow" ? "warn" : "good"}>{q.triage}</Pill><span className="text-xs text-muted-foreground w-20 text-right">{q.status === "waiting" ? timeAgo(q.arrived_at) : "served"}</span></span></li>
                ))}
              </ul>
            </Tile>
            <Tile title="Check in online" subtitle="Join the queue before you arrive – reduces crowding">
              <div className="flex gap-2">
                <select aria-label="Service" className={selectCls + " flex-1"} value={svc} onChange={(e) => setSvc(e.target.value)} data-testid="select-checkin-service">{["OPD", "Lab", "Pharmacy", "MCH", "CCC"].map((s) => <option key={s}>{s}</option>)}</select>
                <Button onClick={() => checkin.mutate()} disabled={checkin.isPending} data-testid="button-checkin">Get ticket</Button>
              </div>
              {ticket && <p className="mt-3 text-sm" data-testid="text-ticket">Your ticket is <b className="tnum">{ticket}</b>. Estimated wait about {data.avgWaitMin} minutes. Final triage happens at the desk.</p>}
            </Tile>
            <Tile title="Hospital activity" subtitle="Live log for this hospital"><ActivityFeed hospitalId={hospitalId} limit={8} /></Tile>
          </div>
        </>
      )}
    </div>
  );
}
