import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import { PageHeader, Tile, Kpi, Pill, Stars, RatingPicker, Loading, AiNote, selectCls, inputCls } from "@/components/bits";
import { HospitalSelect } from "@/components/Shell";
import { useApp, ratingWord, timeAgo, RATING_WORDS } from "@/lib/app";
import { apiJson, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

export default function Feedback() {
  const { hospitalId, user } = useApp();
  const { toast } = useToast();
  const { data, isLoading } = useQuery<any[]>({ queryKey: ["/api/feedback", { hospitalId }] });
  const { data: h } = useQuery<any>({ queryKey: [`/api/hospitals/${hospitalId}`] });
  const [f, setF] = useState({ doctor_id: "", service: "Outpatient consultation (OPD)", doctor_rating: 0, hospital_rating: 0, comment: "", anonymous: true, consent: false });
  const [result, setResult] = useState<any>(null);
  const [reply, setReply] = useState<Record<number, string>>({});
  const [filter, setFilter] = useState("All");
  const submit = useMutation({
    mutationFn: () => apiJson("POST", "/api/feedback", { hospital_id: hospitalId, doctor_id: f.doctor_id ? Number(f.doctor_id) : null, service: f.service, doctor_rating: f.doctor_rating, hospital_rating: f.hospital_rating, comment: f.comment, anonymous: f.anonymous, consent: f.consent }),
    onSuccess: (r: any) => { setResult(r.analysis); setF({ ...f, comment: "", doctor_rating: 0, hospital_rating: 0, consent: false }); queryClient.invalidateQueries({ predicate: (q) => ["/api/feedback", "/api/overview"].includes(String(q.queryKey[0])) || String(q.queryKey[0]).startsWith("/api/hospitals") }); toast({ title: "Thank you", description: "Your rating is now public." }); },
    onError: (e: any) => toast({ title: "Not submitted", description: e.message, variant: "destructive" }),
  });
  const respond = useMutation({ mutationFn: (id: number) => apiJson("POST", `/api/feedback/${id}/respond`, { response: reply[id] }), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/feedback", { hospitalId }] }) });

  const list = (data || []).filter((r) => filter === "All" || r.analysis.label === filter);
  const avg = data?.length ? data.reduce((a, r) => a + r.hospital_rating, 0) / data.length : 0;
  const davg = data?.length ? data.reduce((a, r) => a + r.doctor_rating, 0) / data.length : 0;
  const dist = [1, 2, 3, 4, 5].map((i) => ({ w: RATING_WORDS[i], n: (data || []).filter((r) => r.hospital_rating === i).length }));
  const topics = new Map<string, { n: number; neg: number }>();
  (data || []).forEach((r) => r.analysis.topics.forEach((t: string) => { const e = topics.get(t) || { n: 0, neg: 0 }; e.n++; if (r.analysis.label === "Negative") e.neg++; topics.set(t, e); }));
  const canReply = user && ["admin", "doctor"].includes(user.role) && user.hospital_id === hospitalId;

  return (
    <div className="space-y-4">
      <PageHeader title="Ratings & feedback" desc="Rate the services you received from doctors and the hospital — Poor, Medium, Good, Better or Excellent. AI analyses every comment so managers can fix the most common problems first." actions={<HospitalSelect />} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Hospital rating" value={avg.toFixed(1)} hint={ratingWord(avg)} />
        <Kpi label="Doctor rating" value={davg.toFixed(1)} hint={ratingWord(davg)} />
        <Kpi label="Reviews" value={data?.length ?? "—"} />
        <Kpi label="Negative comments" value={(data || []).filter((r) => r.analysis.label === "Negative").length} tone="warn" hint="Need a management response" />
      </div>
      <div className="grid lg:grid-cols-5 gap-4">
        <Tile className="lg:col-span-2" title="Rate your visit" subtitle={h?.name}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit.mutate(); }}>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-sm font-medium">Doctor / staff
                <select className={selectCls + " w-full mt-1"} value={f.doctor_id} onChange={(e) => setF({ ...f, doctor_id: e.target.value })} data-testid="select-feedback-doctor"><option value="">Not sure</option>{h?.doctors?.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <label className="text-sm font-medium">Service
                <select className={selectCls + " w-full mt-1"} value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })} data-testid="select-feedback-service">{h?.services?.map((s: any) => <option key={s.id}>{s.name}</option>)}</select></label>
            </div>
            <RatingPicker label="Doctor's service" value={f.doctor_rating} onChange={(v) => setF({ ...f, doctor_rating: v })} testid="button-doctor-rating" />
            <RatingPicker label="Hospital overall" value={f.hospital_rating} onChange={(v) => setF({ ...f, hospital_rating: v })} testid="button-hospital-rating" />
            <label className="block text-sm font-medium">Comment (English or Kiswahili)
              <Textarea className="mt-1" rows={3} value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} placeholder="What went well? What should improve?" data-testid="input-feedback-comment" /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.anonymous} onChange={(e) => setF({ ...f, anonymous: e.target.checked })} data-testid="checkbox-anonymous" />Post anonymously</label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} data-testid="checkbox-consent" />I agree that my rating and comment are published. I won't include personal medical details.</label>
            <Button type="submit" className="w-full" disabled={!f.doctor_rating || !f.hospital_rating || f.comment.length < 3 || !f.consent || submit.isPending} data-testid="button-submit-feedback">Submit rating</Button>
            {result && <div className="text-sm border border-border rounded-md p-2.5 bg-secondary" data-testid="text-sentiment-result">AI read your comment as <Pill>{result.label}</Pill>{result.topics.length > 0 && <> about {result.topics.join(", ")}</>}. It's been shared with the hospital management.</div>}
          </form>
        </Tile>
        <div className="lg:col-span-3 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Tile title="Rating distribution">
              <div className="h-40"><ResponsiveContainer width="100%" height="100%"><BarChart data={dist} margin={{ left: -22, right: 4 }}><XAxis dataKey="w" tick={{ fontSize: 11 }} interval={0} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="n" name="Reviews" fill="#20808D" isAnimationActive={false} radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer></div>
            </Tile>
            <Tile title="What patients talk about" subtitle="AI topic detection · share negative">
              <ul className="space-y-1.5 text-sm">
                {Array.from(topics.entries()).sort((a, b) => b[1].neg - a[1].neg).map(([t, v]) => (
                  <li key={t} className="flex items-center gap-2"><span className="w-36 truncate">{t}</span><div className="flex-1 h-1.5 bg-muted rounded"><div className="h-1.5 bg-[#B5533C] rounded" style={{ width: (v.neg / v.n) * 100 + "%" }} /></div><span className="text-xs tnum w-14 text-right">{v.neg}/{v.n}</span></li>
                ))}
              </ul>
            </Tile>
          </div>
          <Tile title="Recent reviews" actions={<select aria-label="Sentiment" className={selectCls} value={filter} onChange={(e) => setFilter(e.target.value)} data-testid="select-sentiment">{["All", "Positive", "Neutral", "Negative"].map((s) => <option key={s}>{s}</option>)}</select>}>
            {isLoading ? <Loading /> : (
              <ul className="divide-y divide-border max-h-[560px] overflow-y-auto pr-1">
                {list.map((r) => (
                  <li key={r.id} className="py-3" data-testid={`row-feedback-${r.id}`}>
                    <div className="flex flex-wrap justify-between gap-2"><div className="flex items-center gap-2"><Stars value={r.hospital_rating} size={12} /><span className="text-sm font-medium">{RATING_WORDS[r.hospital_rating]}</span><Pill>{r.analysis.label}</Pill></div><span className="text-xs text-muted-foreground">{r.author} · {timeAgo(r.ts)}</span></div>
                    <p className="text-sm mt-1">{r.comment}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{r.service}{r.doctor ? ` · ${r.doctor}: ${RATING_WORDS[r.doctor_rating]}` : ""}{r.analysis.topics.length ? " · " + r.analysis.topics.join(", ") : ""}</p>
                    {r.response && <p className="text-xs mt-1.5 border-l-2 border-primary pl-2">{r.response}</p>}
                    {canReply && !r.response && (
                      <div className="flex gap-2 mt-2"><input className={inputCls} placeholder="Respond publicly" value={reply[r.id] || ""} onChange={(e) => setReply({ ...reply, [r.id]: e.target.value })} data-testid={`input-reply-${r.id}`} /><Button size="sm" onClick={() => respond.mutate(r.id)} disabled={!reply[r.id]} data-testid={`button-reply-${r.id}`}>Reply</Button></div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <AiNote>Sentiment uses a transparent English–Kiswahili word list, so every label can be explained. Staff can respond but cannot delete patient reviews.</AiNote>
          </Tile>
        </div>
      </div>
    </div>
  );
}
