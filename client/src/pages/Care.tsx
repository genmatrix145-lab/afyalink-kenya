import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from "recharts";
import { Trash2, Paperclip } from "lucide-react";
import { PageHeader, Tile, Pill, Loading, Empty, AiNote, selectCls, inputCls } from "@/components/bits";
import { Recorder, blobToBase64 } from "@/components/Recorder";
import { RequireLogin } from "@/components/Shell";
import { useApp, timeAgo } from "@/lib/app";
import { apiJson, queryClient, mediaUrl, getToken } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/hooks/use-toast";

export function Media({ id, mime }: { id: string; mime?: string }) {
  const src = mediaUrl(id) + (getToken() ? "?token=" + getToken() : "");
  if (mime?.startsWith("audio")) return <audio controls src={src} className="w-64 max-w-full" />;
  if (mime?.startsWith("image")) return <img src={src} alt="Attachment" className="max-h-56 rounded-md" />;
  return <video controls playsInline src={src} className="w-full max-h-64 rounded-md bg-black" />;
}

function Education() {
  const { user } = useApp();
  const { toast } = useToast();
  const { data, isLoading } = useQuery<any[]>({ queryKey: ["/api/education"] });
  const [f, setF] = useState({ title: "", category: "Chronic disease", body: "", audience: "All patients" });
  const [blob, setBlob] = useState<{ b: Blob; kind: string } | null>(null);
  const [cat, setCat] = useState("All");
  const staff = user && ["doctor", "nurse", "admin"].includes(user.role);
  const post = useMutation({
    mutationFn: async () => {
      let media_id = null;
      if (blob) media_id = (await apiJson("POST", "/api/media", { media: await blobToBase64(blob.b), mime: blob.b.type })).id;
      return apiJson("POST", "/api/education", { ...f, media_id });
    },
    onSuccess: () => { setF({ ...f, title: "", body: "" }); setBlob(null); queryClient.invalidateQueries({ queryKey: ["/api/education"] }); toast({ title: "Lesson published" }); },
    onError: (e: any) => toast({ title: "Not published", description: e.message, variant: "destructive" }),
  });
  const del = useMutation({ mutationFn: (id: number) => apiJson("DELETE", `/api/education/${id}`), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/education"] }) });
  const cats = ["All", ...Array.from(new Set((data || []).map((e) => e.category)))];
  return (
    <div className="grid lg:grid-cols-5 gap-4">
      <Tile className={staff ? "lg:col-span-3" : "lg:col-span-5"} title="Patient education library" subtitle="Lessons written by doctors and nurses" actions={<select aria-label="Category" className={selectCls} value={cat} onChange={(e) => setCat(e.target.value)} data-testid="select-education-category">{cats.map((c) => <option key={c}>{c}</option>)}</select>}>
        {isLoading ? <Loading /> : (
          <div className="grid sm:grid-cols-2 gap-3">
            {(data || []).filter((e) => cat === "All" || e.category === cat).map((e) => (
              <article key={e.id} className="border border-border rounded-md p-3 bg-secondary flex flex-col gap-1.5" data-testid={`card-lesson-${e.id}`}>
                <div className="flex justify-between gap-2"><Pill tone="info">{e.category}</Pill>{user && (e.author_id === user.id || user.role === "admin") && <button aria-label="Delete lesson" onClick={() => del.mutate(e.id)}><Trash2 className="w-4 h-4 text-muted-foreground" /></button>}</div>
                <h3 className="font-semibold text-sm">{e.title}</h3>
                <p className="text-sm text-foreground/85 whitespace-pre-line">{e.body}</p>
                {e.media_id && <Media id={e.media_id} />}
                <p className="text-xs text-muted-foreground mt-auto">{e.author} · {e.department} · {e.hospital} · for {e.audience} · {timeAgo(e.ts)}</p>
              </article>
            ))}
          </div>
        )}
      </Tile>
      {staff && (
        <Tile className="lg:col-span-2" title="Teach your patients" subtitle="Publish a lesson, optionally with a short video or voice explanation">
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); post.mutate(); }}>
            <input required minLength={3} className={inputCls} placeholder="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} data-testid="input-lesson-title" />
            <div className="grid grid-cols-2 gap-2">
              <select className={selectCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{["Chronic disease", "Child health", "Maternal health", "Recovery", "Nutrition", "Mental health", "Outbreak alert", "Medication"].map((c) => <option key={c}>{c}</option>)}</select>
              <select className={selectCls} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>{["All patients", "Discharged patients", "Parents & caregivers", "Mothers", "Community"].map((c) => <option key={c}>{c}</option>)}</select>
            </div>
            <Textarea required minLength={10} rows={5} placeholder="Simple, practical advice…" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} data-testid="input-lesson-body" />
            <Recorder onDone={(b, kind) => setBlob({ b, kind })} />
            <label className="text-sm flex items-center gap-2 cursor-pointer"><Paperclip className="w-4 h-4" />Or attach a file<input type="file" accept="video/*,audio/*,image/*" className="text-xs" onChange={(e) => { const fl = e.target.files?.[0]; if (fl) { if (fl.size > 9e6) return toast({ title: "File too large", description: "Max 9 MB", variant: "destructive" }); setBlob({ b: fl, kind: fl.type }); } }} /></label>
            {blob && <p className="text-xs text-muted-foreground">Attached {blob.kind} ({Math.round(blob.b.size / 1024)} KB) <button type="button" className="underline" onClick={() => setBlob(null)}>remove</button></p>}
            <Button type="submit" className="w-full" disabled={post.isPending} data-testid="button-publish-lesson">{post.isPending ? "Publishing…" : "Publish lesson"}</Button>
          </form>
        </Tile>
      )}
    </div>
  );
}

function Slide({ label, value, onChange, hint }: { label: string; value: number; onChange: (v: number) => void; hint: string }) {
  return (
    <div><div className="flex justify-between text-sm"><span className="font-medium">{label}</span><span className="tnum">{value}/10</span></div><Slider value={[value]} max={10} step={1} onValueChange={(v) => onChange(v[0])} aria-label={label} className="my-2" /><div className="text-xs text-muted-foreground">{hint}</div></div>
  );
}

function Recovery() {
  const { user } = useApp();
  const { toast } = useToast();
  const isPatient = user?.role === "patient";
  const { data: pats } = useQuery<any[]>({ queryKey: ["/api/patients-list"], enabled: !!user && !isPatient && user.role !== "officer" });
  const [pid, setPid] = useState<number | null>(null);
  const patientId = isPatient ? user!.id : pid ?? pats?.[0]?.id;
  const { data, isLoading } = useQuery<any[]>({ queryKey: [`/api/recovery/${patientId}`], enabled: !!patientId });
  const [f, setF] = useState({ pain: 3, mobility: 7, adherence: 9, mood: 7, notes: "" });
  const save = useMutation({ mutationFn: () => apiJson("POST", `/api/recovery/${patientId}`, f), onSuccess: (r: any) => { queryClient.invalidateQueries({ queryKey: [`/api/recovery/${patientId}`] }); toast({ title: `Recovery score ${r.pct}%`, description: "Saved to the shared recovery record." }); setF({ ...f, notes: "" }); }, onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }) });
  const last = data?.[data.length - 1];
  const prev = data?.[data.length - 2];
  const trend = last && prev ? last.recovery_pct - prev.recovery_pct : 0;
  return (
    <div className="grid lg:grid-cols-5 gap-4">
      <Tile className="lg:col-span-3" title="Recovery progress" subtitle={isPatient ? "Your recovery as assessed by you and your doctor" : "Assess your patient's recovery and performance"}
        actions={!isPatient && pats?.length ? <select aria-label="Patient" className={selectCls} value={patientId} onChange={(e) => setPid(Number(e.target.value))} data-testid="select-recovery-patient">{pats.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : undefined}>
        {isLoading ? <Loading /> : !data?.length ? <Empty>No recovery records yet.</Empty> : (
          <>
            <div className="flex flex-wrap gap-2 items-center"><span className="text-[26px] font-semibold tnum">{last.recovery_pct}%</span><span className="text-sm text-muted-foreground">current recovery score</span>{trend !== 0 && <Pill tone={trend > 0 ? "good" : "bad"}>{trend > 0 ? "+" : ""}{trend} pts since last check</Pill>}</div>
            <div className="h-60 mt-2">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.map((r) => ({ d: new Date(r.ts).toLocaleDateString("en-KE", { day: "numeric", month: "short" }), recovery: r.recovery_pct, pain: r.pain * 10, adherence: r.adherence * 10 }))} margin={{ left: -18, right: 6 }}>
                  <CartesianGrid stroke="#ECEBE5" vertical={false} /><XAxis dataKey="d" tick={{ fontSize: 11 }} /><YAxis domain={[0, 100]} tick={{ fontSize: 11 }} /><Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line dataKey="recovery" name="Recovery %" stroke="#20808D" strokeWidth={2} isAnimationActive={false} />
                  <Line dataKey="pain" name="Pain (×10)" stroke="#B5533C" strokeDasharray="4 3" isAnimationActive={false} />
                  <Line dataKey="adherence" name="Medicine adherence (×10)" stroke="#4F6D9A" isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ul className="divide-y divide-border mt-2 max-h-56 overflow-y-auto">
              {data.slice().reverse().map((r) => <li key={r.id} className="py-2 text-sm"><span className="font-medium">{r.author}</span> <Pill tone="neutral">{r.author_role}</Pill> <span className="text-xs text-muted-foreground">{timeAgo(r.ts)} · {r.recovery_pct}%</span><p className="text-muted-foreground">{r.notes}</p></li>)}
            </ul>
            {last.pain >= 7 && <AiNote>AI flag: pain has stayed high. The care team is prompted to review medication or call the patient.</AiNote>}
          </>
        )}
      </Tile>
      {user?.role !== "officer" && user?.role !== "admin" && (
        <Tile className="lg:col-span-2" title={isPatient ? "How are you feeling today?" : "Record a clinical assessment"}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Slide label="Pain" value={f.pain} onChange={(v) => setF({ ...f, pain: v })} hint="0 = no pain, 10 = worst pain" />
            <Slide label="Mobility" value={f.mobility} onChange={(v) => setF({ ...f, mobility: v })} hint="Walking and daily activities" />
            <Slide label="Taking medicine as prescribed" value={f.adherence} onChange={(v) => setF({ ...f, adherence: v })} hint="10 = never missed a dose" />
            <Slide label="Mood & sleep" value={f.mood} onChange={(v) => setF({ ...f, mood: v })} hint="10 = feeling very well" />
            <Textarea rows={2} placeholder="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} data-testid="input-recovery-notes" />
            <Button type="submit" className="w-full" disabled={save.isPending || !patientId} data-testid="button-save-recovery">Save assessment</Button>
          </form>
        </Tile>
      )}
    </div>
  );
}

export default function Care() {
  const { user } = useApp();
  const [tab, setTab] = useState<"learn" | "recovery">("learn");
  return (
    <div className="space-y-4">
      <PageHeader title="Care hub" desc="Doctors and staff educate patients and track recovery. Patients follow lessons and report how they feel between visits — no travel needed." />
      <div className="flex gap-1 border-b border-border" role="tablist">
        {[["learn", "Health education"], ["recovery", "Recovery & performance"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k as any)} data-testid={`tab-${k}`} className={`px-3 py-2 text-sm -mb-px border-b-2 ${tab === k ? "border-primary font-medium" : "border-transparent text-muted-foreground"}`}>{l}</button>
        ))}
      </div>
      {tab === "learn" ? <Education /> : <RequireLogin roles={["patient", "doctor", "nurse", "admin"]}>{user && <Recovery />}</RequireLogin>}
    </div>
  );
}
