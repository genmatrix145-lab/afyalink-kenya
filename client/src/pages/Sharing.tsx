import { Fragment, useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { PackageSearch, Building2, FlaskConical, CalendarCheck, Calculator, Truck, Award, ShieldCheck, CheckCircle2, XCircle, ChevronDown, Search, Thermometer, Clock, MapPin, ArrowRight, Send, PackageCheck, Ban, Snowflake } from "lucide-react";
import { PageHeader, Tile, Kpi, Pill, Loading, ErrorBox, AiNote, Empty, selectCls, inputCls } from "@/components/bits";
import { KenyaMap, Pipeline, StockBar, CountUp, Gauge, type MapPoint } from "@/components/viz";
import { HOSPITAL_OPTIONS } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { useApp, timeAgo } from "@/lib/app";
import { apiJson, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

// approximate coordinates, same as the server's hospital registry
const COORDS: Record<number, [number, number]> = { 1: [-0.2833, 36.0667], 2: [-1.5177, 37.2634], 3: [-0.0917, 34.768], 4: [-4.0547, 39.6636], 5: [0.2827, 34.7519], 6: [-0.531, 37.45], 7: [-0.4532, 39.6461], 8: [-1.0388, 37.0834], 9: [3.1191, 35.5973], 10: [-1.3673, 38.0106] };
const SHORT = Object.fromEntries(HOSPITAL_OPTIONS) as Record<number, string>;
const STEPS = [
  { label: "Identify the shortage", icon: PackageSearch },
  { label: "Search all connected hospitals", icon: Building2 },
  { label: "Match medicine, formulation & strength", icon: FlaskConical },
  { label: "Check unexpired stock (FEFO)", icon: CalendarCheck },
  { label: "Calculate safe release", icon: Calculator },
  { label: "Compare distance, time & storage", icon: Truck },
  { label: "Recommend the best supplier", icon: Award },
  { label: "Protect the supplier's patients", icon: ShieldCheck },
];
const STATUS_TONE = (s: string) => (s === "Eligible" ? "good" : s.startsWith("Protected") ? "info" : s === "Wrong formulation/strength" ? "neutral" : "warn") as any;
const kes = (n: number) => "KES " + (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : Math.round(n).toLocaleString());

export default function Sharing() {
  const { data, isLoading, error } = useQuery<any>({ queryKey: ["/api/sharing"] });
  const [sel, setSel] = useState<number | null>(null);
  const [q, setQ] = useState(""); const [hosp, setHosp] = useState(0); const [sev, setSev] = useState("all");
  const list = useMemo(() => (data?.shortages || []).filter((s: any) => (!hosp || s.hospitalId === hosp) && (sev === "all" || s.severity === sev) && (!q || s.item.toLowerCase().includes(q.toLowerCase()))), [data, q, hosp, sev]);
  useEffect(() => { if (data && sel == null && data.shortages[0]) setSel(data.shortages[0].itemId); }, [data, sel]);
  const st = data?.stats;
  return (
    <div className="space-y-4">
      <PageHeader title="Medicine sharing engine" desc="AfyaLink scans every connected hospital for shortages, finds the same medicine in the same formulation and strength elsewhere, checks unexpired batches, and recommends the safest, fastest supplier. Hard rule: a hospital is never asked to give away stock its own patients need." />
      {error && <ErrorBox error={error} />}
      {isLoading || !st ? <Loading rows={6} /> : (<>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <Kpi testid="kpi-share-shortages" label="Shortages detected" value={<CountUp value={st.shortages} />} tone="bad" hint={`${st.stockouts} complete stock-outs`} />
          <Kpi testid="kpi-share-matched" label="Matched to a safe supplier" value={<CountUp value={st.matched} />} tone="good" hint={`${st.fully} fully covered`} />
          <Kpi testid="kpi-share-units" label="Units that can move" value={<CountUp value={st.unitsPlanned} />} hint={`${kes(st.valuePlanned)} of stock put to use`} />
          <Kpi testid="kpi-share-waste" label="Expiry waste avoided" value={<CountUp value={st.wasteAvoided} />} tone="good" hint="Units that would have expired unused" />
          <Kpi testid="kpi-share-protected" label="Suppliers protected" value={<CountUp value={st.protectedSkips} />} hint={`${st.wrongForm} wrong formulation/strength excluded`} />
          <Kpi testid="kpi-share-violations" label="Safety-rule violations" value={st.violations} tone={st.violations ? "bad" : "good"} icon={<ShieldCheck className="w-4 h-4" />} hint={st.kemsa ? `${st.kemsa} gaps sent to KEMSA instead` : "Self-test passes"} />
        </div>
        <div className="grid xl:grid-cols-[340px_1fr] gap-4 items-start">
          <Tile title="Shortages across hospitals" subtitle="Priority: stock-outs, then life-saving medicines, then lowest cover" className="xl:sticky xl:top-20">
            <div className="flex flex-col gap-2">
              <label className="relative"><Search className="w-4 h-4 absolute left-2.5 top-2.5 text-muted-foreground" aria-hidden /><input aria-label="Search medicine" data-testid="input-share-search" className={cn(inputCls, "pl-8")} placeholder="Search medicine" value={q} onChange={(e) => setQ(e.target.value)} /></label>
              <div className="grid grid-cols-2 gap-2">
                <select aria-label="Hospital" data-testid="select-share-hospital" className={selectCls} value={hosp} onChange={(e) => setHosp(Number(e.target.value))}><option value={0}>All hospitals</option>{HOSPITAL_OPTIONS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
                <select aria-label="Severity" data-testid="select-share-severity" className={selectCls} value={sev} onChange={(e) => setSev(e.target.value)}><option value="all">All levels</option><option>Stock-out</option><option>Critical</option><option>Low</option></select>
              </div>
            </div>
            <ul className="mt-3 flex flex-col gap-1.5 max-h-[560px] overflow-y-auto pr-1" data-testid="list-shortages">
              {list.length === 0 && <Empty>No shortages match these filters.</Empty>}
              {list.map((s: any) => (
                <li key={s.itemId}>
                  <button onClick={() => setSel(s.itemId)} data-testid={`button-shortage-${s.itemId}`} className={cn("w-full text-left rounded-md border p-2.5 transition-colors", sel === s.itemId ? "border-primary bg-accent" : "border-border bg-card hover:bg-muted")}>
                    <div className="flex items-start justify-between gap-2"><span className="text-sm font-medium leading-snug min-w-0 break-words">{s.item}</span><Pill>{s.severity}</Pill></div>
                    <div className="text-xs text-muted-foreground mt-0.5">{s.hospital} · {s.coverDays} days cover · needs {s.need.toLocaleString()} {s.unit}</div>
                    <div className="text-xs mt-1 flex items-center gap-1">{s.plan.length ? <><ArrowRight className="w-3 h-3 text-primary" /><span className="text-[#145861] font-medium">{s.plan.map((p: any) => p.hospital).join(" + ")}</span></> : <span className="text-[#8F3A27] font-medium">Emergency KEMSA order</span>}{s.spec.critical && <Pill tone="info" className="ml-auto">Life-saving</Pill>}</div>
                  </button>
                </li>
              ))}
            </ul>
          </Tile>
          {sel != null ? <Analysis key={sel} itemId={sel} /> : <Empty>Select a shortage.</Empty>}
        </div>
        <Transfers />
        <AiNote>Recommendations are decision support. Pharmacists confirm every transfer, and the safety rule is re-checked automatically at approval and at dispatch because stock may change in between. Data shown is sample data.</AiNote>
      </>)}
    </div>
  );
}

function Analysis({ itemId }: { itemId: number }) {
  const { data: a, isLoading, error } = useQuery<any>({ queryKey: ["/api/sharing/item", itemId], queryFn: () => apiJson("GET", `/api/sharing/item/${itemId}`) });
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { setStep(0); const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches; if (reduce) { setStep(8); return; } const t = setInterval(() => setStep((s) => (s >= 8 ? (clearInterval(t), 8) : s + 1)), 170); return () => clearInterval(t); }, [itemId, a?.itemId]);
  if (error) return <ErrorBox error={error} />;
  if (isLoading || !a) return <Tile><Loading rows={8} /></Tile>;
  const best = a.plan[0];
  const matching = a.candidates.filter((c: any) => c.status !== "Wrong formulation/strength");
  const details = [
    <>{a.hospital}: {a.usable.toLocaleString()} {a.unit} usable, {a.coverDays} days cover</>,
    <>{a.candidates.length} hospitals hold {a.spec.generic}</>,
    <>{matching.length} hold {a.spec.form} {a.spec.strength}</>,
    <>{a.candidates.filter((c: any) => c.usable > 0 && c.status !== "Wrong formulation/strength").length} have unexpired batches</>,
    <>{a.candidates.filter((c: any) => c.eligible).length} can release without risk</>,
    <>{best ? `${best.km} km · ${best.hours} h · ${a.spec.cold ? "cold chain" : "room temp."}` : "—"}</>,
    <>{best ? best.hospital : "KEMSA emergency order"}</>,
    <>{a.candidates.filter((c: any) => c.status.startsWith("Protected")).length} suppliers kept their stock</>,
  ];
  const points: MapPoint[] = Object.entries(COORDS).map(([id, [lat, lng]]) => {
    const n = Number(id); const c = a.candidates.find((x: any) => x.hospitalId === n);
    const inPlan = a.plan.some((p: any) => p.hospitalId === n);
    return { id: n, short: SHORT[n], lat, lng, tone: n === a.hospitalId ? "bad" : inPlan ? "good" : c?.eligible ? "primary" : "muted", size: n === a.hospitalId || inPlan ? 7 : 5 };
  });
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <Tile title={<span className="flex flex-wrap items-center gap-2">{a.item} at {a.hospital} <Pill>{a.severity}</Pill>{a.spec.critical && <Pill tone="info">Life-saving</Pill>}</span>} subtitle={`${a.spec.generic} · ${a.spec.form} · ${a.spec.strength} · ${a.spec.storage}`}>
        <Pipeline steps={STEPS.map((s, i) => ({ ...s, detail: details[i] }))} active={step} done={step >= 8} />
        <div className="grid sm:grid-cols-4 gap-2 mt-3 text-sm">
          <Fact label="Usable stock" value={`${a.usable.toLocaleString()} ${a.unit}`} hint={a.expired ? `${a.expired} expired, quarantined` : "No expired stock"} />
          <Fact label="Daily use" value={`${a.daily} ${a.unit}/day`} hint={a.outbreak.length ? `Raised for ${a.outbreak.join(", ")}` : "14-day and 7-day average, higher of the two"} />
          <Fact label="Runs out" value={a.stockoutDate} hint={a.inbound ? `${a.inbound} ${a.unit} already on the way` : "Nothing inbound"} />
          <Fact label="Needed to bridge" value={`${a.need.toLocaleString()} ${a.unit}`} hint={`${a.leadTime} days to next delivery + 14 days safety`} />
        </div>
      </Tile>

      <div className="grid lg:grid-cols-[1.15fr_1fr] gap-4">
        <Tile title={best ? <span className="flex items-center gap-2"><Award className="w-4 h-4 text-primary" />Best supplier: {best.hospital}</span> : "No safe supplier"} subtitle={best ? `Score ${best.score}/100 · weighs how much of the need is covered, travel time, supplier safety margin and expiry waste avoided` : undefined}>
          <p className="text-sm leading-relaxed" data-testid="text-recommendation">{a.recommendation}</p>
          {a.plan.map((p: any, i: number) => (
            <div key={p.hospitalId} className="mt-3 border border-border rounded-md p-3 bg-secondary rise" style={{ animationDelay: `${i * 80}ms` }}>
              <div className="flex flex-wrap items-center gap-3">
                <Gauge value={p.score} label="Match score" />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="font-semibold">{i === 0 ? "Primary" : "Second"} supplier · {p.hospital} <span className="text-muted-foreground font-normal">({p.county})</span></div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground mt-1">
                    <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{p.km} km by road</span>
                    <span className="flex items-center gap-1"><Clock className="w-3 h-3" />~{p.hours} h</span>
                    <span className="flex items-center gap-1">{a.spec.cold ? <Snowflake className="w-3 h-3" /> : <Thermometer className="w-3 h-3" />}{a.spec.cold ? `Cold box, limit ${a.spec.maxTransitH} h` : "Room temperature"}</span>
                  </div>
                  <div className="text-xs mt-1">Batches: {p.batches.map((b: any) => `${b.batch_no} ×${b.qty} (exp ${b.expiry})`).join(", ")}</div>
                </div>
                <div className="text-right"><div className="text-xl font-semibold tnum">{p.qty.toLocaleString()}</div><div className="text-xs text-muted-foreground">{a.unit} to send</div></div>
              </div>
              <div className="mt-3"><div className="text-xs font-medium mb-1">{p.hospital}'s stock after transfer — keeps {p.afterDays} days for its own patients</div><StockBar usable={p.usable} reserve={p.reserve} release={p.qty} committed={p.committed} unit={a.unit} /></div>
              <RequestBox a={a} p={p} />
            </div>
          ))}
          {a.gap > 0 && <div className="mt-3 text-sm border border-[#E8C7BD] bg-[#F6E6E1] text-[#8F3A27] rounded-md p-3 flex gap-2"><Ban className="w-4 h-4 shrink-0 mt-0.5" /><span><b>{a.gap.toLocaleString()} {a.unit}</b> cannot be supplied by any hospital without risking its own patients. AfyaLink recommends an emergency KEMSA order for this amount.</span></div>}
        </Tile>
        <Tile title="Route and candidates" subtitle="Red: hospital in need · green: recommended supplier · teal: other safe options · grey: excluded">
          <KenyaMap points={points} highlight={a.hospitalId} routes={a.plan.map((p: any) => ({ from: p.hospitalId, to: a.hospitalId, label: `${p.hours} h` }))} className="max-h-[380px]" />
        </Tile>
      </div>

      <Tile title="Every hospital screened" subtitle="Open a row to see each safety check. Excluded hospitals are shown with the exact reason.">
        <div className="overflow-x-auto -mx-4 px-4">
          <table className="w-full text-sm min-w-[820px] [&_td]:px-2 [&_th]:px-2" data-testid="table-candidates">
            <thead className="text-left text-xs text-muted-foreground border-b border-border"><tr><th className="py-2 font-medium">Hospital</th><th className="font-medium">Decision</th><th className="font-medium">Product held</th><th className="font-medium text-right">Unexpired</th><th className="font-medium text-right">Kept for own patients</th><th className="font-medium text-right">Can release</th><th className="font-medium text-right">Travel</th><th className="font-medium text-right">Score</th><th /></tr></thead>
            <tbody className="tnum">
              {a.candidates.map((c: any) => (<Fragment key={c.hospitalId}>
                <tr className={cn("border-b border-border/60 cursor-pointer hover:bg-muted/60", open === c.hospitalId && "bg-muted/60")} onClick={() => setOpen(open === c.hospitalId ? null : c.hospitalId)} data-testid={`row-candidate-${c.hospitalId}`}>
                  <td className="py-2 font-medium">{c.hospital}</td>
                  <td><Pill tone={STATUS_TONE(c.status)}>{c.status}</Pill></td>
                  <td className="text-xs">{c.form} {c.strength}</td>
                  <td className="text-right">{c.usable.toLocaleString()}{c.expired > 0 && <span className="text-xs text-[#8F3A27]"> (+{c.expired} exp.)</span>}</td>
                  <td className="text-right">{c.reserve.toLocaleString()}</td>
                  <td className="text-right font-medium">{c.releasable.toLocaleString()}</td>
                  <td className="text-right whitespace-nowrap">{c.km} km · {c.hours} h</td>
                  <td className="text-right font-semibold">{c.eligible ? c.score : "—"}</td>
                  <td className="text-right"><ChevronDown className={cn("w-4 h-4 inline transition-transform", open === c.hospitalId && "rotate-180")} /></td>
                </tr>
                {open === c.hospitalId && (
                  <tr className="border-b border-border/60"><td colSpan={9} className="py-2">
                    <ul className="grid md:grid-cols-2 gap-2">
                      {c.checks.map((k: any) => (
                        <li key={k.rule} className="flex gap-2 text-xs border border-border rounded-md p-2 bg-card">
                          {k.pass ? <CheckCircle2 className="w-4 h-4 text-[#1B707B] shrink-0" /> : <XCircle className="w-4 h-4 text-[#B5533C] shrink-0" />}
                          <span><b>{k.rule}.</b> {k.detail}</span>
                        </li>
                      ))}
                    </ul>
                  </td></tr>
                )}
              </Fragment>))}
            </tbody>
          </table>
        </div>
      </Tile>
    </div>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="border border-border rounded-md p-2.5 bg-secondary min-w-0"><div className="text-xs text-muted-foreground">{label}</div><div className="font-semibold tnum">{value}</div>{hint && <div className="text-[11px] text-muted-foreground leading-snug">{hint}</div>}</div>;
}

function RequestBox({ a, p }: { a: any; p: any }) {
  const { user, setLoginOpen } = useApp();
  const { toast } = useToast();
  const [qty, setQty] = useState(p.qty);
  const canRequest = user && ["admin", "nurse", "doctor", "officer"].includes(user.role) && (user.hospital_id === a.hospitalId || (user.role === "officer" && (!user.county || user.county === a.county)));
  const m = useMutation({
    mutationFn: () => apiJson("POST", "/api/sharing/request", { itemId: a.itemId, donorHospitalId: p.hospitalId, qty: Number(qty) }),
    onSuccess: (t: any) => { toast({ title: `Transfer #${t.id} requested`, description: `${t.qty} ${t.unit} from ${t.from}. ${t.from} will be asked to approve.` }); queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/sharing") }); },
    onError: (e: any) => toast({ title: "Request blocked", description: e.message, variant: "destructive" }),
  });
  if (!user) return <div className="mt-3 text-xs text-muted-foreground flex items-center gap-2 flex-wrap">Pharmacy, nursing or admin staff of {a.hospital} can request this transfer. <Button size="sm" variant="outline" onClick={() => setLoginOpen(true)} data-testid="button-share-login">Sign in</Button></div>;
  if (!canRequest) return <div className="mt-3 text-xs text-muted-foreground">Only staff of {a.hospital} or its county/national health officers can request this transfer.</div>;
  return (
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <label className="text-xs font-medium">Quantity ({a.unit})<input type="number" min={1} max={p.releasable} value={qty} onChange={(e) => setQty(Number(e.target.value))} className={cn(inputCls, "w-32 mt-1")} data-testid={`input-share-qty-${p.hospitalId}`} /></label>
      <Button type="submit" size="sm" disabled={m.isPending || !qty} data-testid={`button-request-${p.hospitalId}`}><Send className="w-4 h-4 mr-1" />{m.isPending ? "Checking…" : `Request from ${p.hospital}`}</Button>
      <span className="text-[11px] text-muted-foreground">Max {p.releasable.toLocaleString()} — anything more is blocked by the safety rule.</span>
    </form>
  );
}

function Transfers() {
  const { data } = useQuery<any[]>({ queryKey: ["/api/sharing/transfers"] });
  const { user } = useApp();
  const { toast } = useToast();
  const act = useMutation({
    mutationFn: ({ id, action }: { id: number; action: string }) => apiJson("POST", `/api/sharing/transfers/${id}/${action}`, {}),
    onSuccess: (t: any) => { toast({ title: `Transfer #${t.id}: ${t.status}` }); queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/sharing") || String(q.queryKey[0]).startsWith("/api/inventory") }); },
    onError: (e: any) => toast({ title: "Action not allowed", description: e.message, variant: "destructive" }),
  });
  const manages = (hid: number) => !!user && (user.hospital_id === hid || user.role === "officer") && ["admin", "nurse", "doctor", "officer"].includes(user.role);
  const FLOW = ["Requested", "Approved", "Dispatched", "Received"];
  return (
    <Tile title="Transfers in progress" subtitle="Request → supplier approves → dispatch (stock leaves, batches tracked) → receipt (stock arrives). Every step is audit-logged.">
      {!data?.length ? <Empty>No transfers yet. Sign in as hospital staff (e.g. Sarah Mutua, Nakuru) and request one from a recommendation above.</Empty> : (
        <ul className="flex flex-col gap-2" data-testid="list-transfers">
          {data.map((t) => (
            <li key={t.id} className="border border-border rounded-md p-3 flex flex-wrap gap-3 items-center">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">#{t.id} · {t.qty.toLocaleString()} {t.unit} {t.item_name}</div>
                <div className="text-xs text-muted-foreground">{t.from} → {t.to} · {t.km} km · ~{t.hours} h · requested by {t.requested_by} {timeAgo(t.created_at)}</div>
                <ol className="flex items-center gap-1 mt-2" aria-label="Transfer progress">
                  {FLOW.map((f, i) => { const reached = FLOW.indexOf(t.status) >= i; return <li key={f} className="flex items-center gap-1"><span className={cn("text-[11px] px-1.5 py-0.5 rounded border", reached ? "bg-[#E9F3F3] border-[#C5DFE1] text-[#145861]" : "border-border text-muted-foreground")}>{f}</span>{i < 3 && <ArrowRight className="w-3 h-3 text-muted-foreground" />}</li>; })}
                  {["Rejected", "Cancelled"].includes(t.status) && <Pill tone="bad">{t.status}</Pill>}
                </ol>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {t.status === "Requested" && manages(t.from_hospital) && <><Button size="sm" onClick={() => act.mutate({ id: t.id, action: "approve" })} data-testid={`button-approve-${t.id}`}><CheckCircle2 className="w-4 h-4 mr-1" />Approve</Button><Button size="sm" variant="outline" onClick={() => act.mutate({ id: t.id, action: "reject" })}>Reject</Button></>}
                {t.status === "Approved" && manages(t.from_hospital) && <Button size="sm" onClick={() => act.mutate({ id: t.id, action: "dispatch" })} data-testid={`button-dispatch-${t.id}`}><Truck className="w-4 h-4 mr-1" />Dispatch</Button>}
                {t.status === "Dispatched" && manages(t.to_hospital) && <Button size="sm" onClick={() => act.mutate({ id: t.id, action: "receive" })} data-testid={`button-receive-${t.id}`}><PackageCheck className="w-4 h-4 mr-1" />Confirm receipt</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}
