import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { Phone, MapPin, Trash2, Plus } from "lucide-react";
import { PageHeader, Tile, Kpi, Pill, Stars, Loading, ErrorBox, inputCls, selectCls } from "@/components/bits";
import { ActivityFeed } from "./Overview";
import { ratingWord, useApp, fmtNum } from "@/lib/app";
import { apiJson, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

export function HospitalList() {
  const { data, isLoading } = useQuery<any>({ queryKey: ["/api/overview"] });
  const [q, setQ] = useState("");
  const { setHospitalId } = useApp();
  const list = (data?.hospitals || []).filter((h: any) => (h.name + h.county).toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader title="Hospitals" desc="Level 5 and county referral hospitals connected to AfyaLink. Each profile shows services, staff ratings, stock and live activity." actions={<input data-testid="input-search-hospital" placeholder="Search hospital or county" className={inputCls + " w-60"} value={q} onChange={(e) => setQ(e.target.value)} />} />
      {isLoading ? <Loading /> : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {list.map((h: any) => (
            <Link key={h.id} href={`/hospitals/${h.id}`} onClick={() => setHospitalId(h.id)} data-testid={`card-hospital-${h.id}`} className="bg-card border border-card-border rounded-md p-4 hover:border-primary transition-colors block">
              <div className="flex justify-between gap-2"><div className="font-semibold leading-snug">{h.name}</div><Pill tone="info">Level {h.level}</Pill></div>
              <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1"><MapPin className="w-3 h-3" />{h.county} County{h.rural ? " · rural / ASAL" : ""} · {fmtNum(h.beds)} beds</div>
              <div className="flex items-center gap-2 mt-3 text-sm"><Stars value={h.rating} /><span className="tnum">{h.rating?.toFixed(1)}</span><span className="text-muted-foreground">{ratingWord(h.rating)} · {h.reviews} reviews</span></div>
              <div className="flex flex-wrap gap-1.5 mt-3">
                <Pill tone={h.assessment >= 75 ? "good" : h.assessment >= 60 ? "warn" : "bad"}>MoH score {h.assessment}%</Pill>
                {h.stockouts > 0 ? <Pill tone="bad">{h.stockouts} stock-outs</Pill> : <Pill tone="good">No stock-outs</Pill>}
                <Pill tone="neutral">{h.servicesAvailable}/{h.servicesTotal} services running</Pill>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function HospitalDetail() {
  const { id } = useParams();
  const hid = Number(id);
  const { user } = useApp();
  const { toast } = useToast();
  const { data, isLoading, error } = useQuery<any>({ queryKey: [`/api/hospitals/${hid}`] });
  const { data: ov } = useQuery<any>({ queryKey: ["/api/overview"] });
  const stats = ov?.hospitals.find((h: any) => h.id === hid);
  const canEdit = user && (user.role === "officer" || (["admin", "doctor", "nurse"].includes(user.role) && user.hospital_id === hid));
  const isAdmin = user && (user.role === "officer" || (user.role === "admin" && user.hospital_id === hid));
  const [dept, setDept] = useState("All");
  const [form, setForm] = useState({ name: "", department: "Outpatient", description: "", cost: 0, sha: true, hours: "Mon–Fri 8am–5pm" });

  const toggle = useMutation({
    mutationFn: (s: any) => apiJson("PATCH", `/api/services/${s.id}`, { available: s.available ? 0 : 1 }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [`/api/hospitals/${hid}`] }),
    onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const del = useMutation({ mutationFn: (sid: number) => apiJson("DELETE", `/api/services/${sid}`), onSuccess: () => queryClient.invalidateQueries({ queryKey: [`/api/hospitals/${hid}`] }) });
  const add = useMutation({
    mutationFn: () => apiJson("POST", "/api/services", { hospital_id: hid, name: form.name, department: form.department, description: form.description, cost: Number(form.cost) || 0, sha_covered: form.sha ? 1 : 0, available: 1, hours: form.hours }),
    onSuccess: () => { setForm({ ...form, name: "", description: "" }); queryClient.invalidateQueries({ queryKey: [`/api/hospitals/${hid}`] }); toast({ title: "Service added", description: "Visible to the public immediately." }); },
    onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });

  if (error) return <ErrorBox error={error} />;
  if (isLoading || !data) return <Loading rows={6} />;
  const depts = ["All", ...Array.from(new Set<string>(data.services.map((s: any) => s.department)))];
  const services = data.services.filter((s: any) => dept === "All" || s.department === dept);
  return (
    <div className="space-y-4">
      <PageHeader title={data.name} desc={`${data.county} County · Level ${data.level} referral hospital · ${fmtNum(data.beds)} beds`} actions={<>
        <a href={`tel:${data.phone}`} className="inline-flex items-center gap-1 text-sm border border-border rounded-md px-3 h-9 bg-card"><Phone className="w-4 h-4" />{data.phone}</a>
        <Link href="/monitor" className="inline-flex items-center text-sm border border-border rounded-md px-3 h-9 bg-card">Live monitor</Link>
        <Link href="/supplies" className="inline-flex items-center text-sm border border-border rounded-md px-3 h-9 bg-card">Stock</Link>
      </>} />
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <Kpi label="Hospital rating" value={stats.rating?.toFixed(1)} hint={ratingWord(stats.rating) + ` · ${stats.reviews} reviews`} />
          <Kpi label="MoH assessment" value={stats.assessment + "%"} hint={"Last visit " + stats.assessedOn} tone={stats.assessment < 60 ? "bad" : "good"} />
          <Kpi label="Stock-outs" value={stats.stockouts} tone={stats.stockouts ? "bad" : "good"} hint={`${stats.critical} critical`} />
          <Kpi label="Bed occupancy" value={stats.occupancy + "%"} hint={`${fmtNum(stats.bedsFunctional)} functional beds`} tone={stats.occupancy > 90 ? "warn" : undefined} />
          <Kpi label="Patients waiting" value={stats.waiting} hint="Across OPD, lab, pharmacy" />
        </div>
      )}
      <div className="grid lg:grid-cols-3 gap-4">
        <Tile className="lg:col-span-2" title="Services offered" subtitle={canEdit ? "Toggle availability as it changes – the public sees it instantly" : "SHA = covered by the Social Health Authority"}
          actions={<select aria-label="Department" className={selectCls} value={dept} onChange={(e) => setDept(e.target.value)} data-testid="select-department">{depts.map((d) => <option key={d}>{d}</option>)}</select>}>
          <ul className="divide-y divide-border">
            {services.map((s: any) => (
              <li key={s.id} className="py-2.5 flex flex-wrap items-start gap-2 justify-between" data-testid={`row-service-${s.id}`}>
                <div className="min-w-0 flex-1 basis-64">
                  <div className="font-medium text-sm">{s.name} <span className="text-xs text-muted-foreground font-normal">· {s.department}</span></div>
                  <div className="text-xs text-muted-foreground">{s.description}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{s.hours} · {s.cost ? "KES " + fmtNum(s.cost) : "Free"}{s.sha_covered ? " · SHA covered" : ""}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Pill>{s.available ? "Available" : "Unavailable"}</Pill>
                  {canEdit && <Button size="sm" variant="outline" onClick={() => toggle.mutate(s)} data-testid={`button-toggle-service-${s.id}`}>{s.available ? "Mark unavailable" : "Mark available"}</Button>}
                  {isAdmin && <Button size="icon" variant="ghost" aria-label={`Remove ${s.name}`} onClick={() => del.mutate(s.id)} data-testid={`button-delete-service-${s.id}`}><Trash2 className="w-4 h-4" /></Button>}
                </div>
              </li>
            ))}
          </ul>
          {isAdmin && (
            <form className="mt-3 border-t border-border pt-3 grid sm:grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
              <div className="sm:col-span-2 text-sm font-medium flex items-center gap-1"><Plus className="w-4 h-4" />Add a new service</div>
              <input required minLength={2} className={inputCls} placeholder="Service name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="input-service-name" />
              <input className={inputCls} placeholder="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} data-testid="input-service-dept" />
              <input className={inputCls + " sm:col-span-2"} placeholder="Short description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              <input type="number" min={0} className={inputCls} placeholder="Cost (KES)" value={form.cost} onChange={(e) => setForm({ ...form, cost: Number(e.target.value) })} />
              <input className={inputCls} placeholder="Hours" value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} />
              <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={form.sha} onChange={(e) => setForm({ ...form, sha: e.target.checked })} />Covered by SHA</label>
              <Button type="submit" disabled={add.isPending} data-testid="button-add-service">Add service</Button>
            </form>
          )}
        </Tile>
        <div className="space-y-4">
          <Tile title="Doctors & clinical staff" subtitle="Average patient rating">
            <ul className="space-y-2">
              {data.doctors.map((d: any) => (
                <li key={d.id} className="flex justify-between gap-2 text-sm">
                  <div className="min-w-0"><div className="font-medium truncate">{d.name}</div><div className="text-xs text-muted-foreground">{d.department}</div></div>
                  <div className="text-right shrink-0"><Stars value={d.rating} size={12} /><div className="text-xs text-muted-foreground">{d.reviews ? ratingWord(d.rating) + ` (${d.reviews})` : "No ratings yet"}</div></div>
                </li>
              ))}
            </ul>
            <Link href="/feedback" className="text-sm text-primary mt-2 inline-block" data-testid="link-rate">Rate a doctor or this hospital →</Link>
          </Tile>
          <Tile title="Live activity" subtitle="Everything recorded at this hospital"><ActivityFeed hospitalId={hid} limit={10} /></Tile>
        </div>
      </div>
    </div>
  );
}
