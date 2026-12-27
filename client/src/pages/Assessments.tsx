import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer, Tooltip, Legend } from "recharts";
import { PageHeader, Tile, Pill, Loading, Kpi, AiNote, selectCls } from "@/components/bits";
import { HospitalSelect } from "@/components/Shell";
import { useApp } from "@/lib/app";
import { apiJson, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

const short = (c: string) => c.split(" & ")[0].replace("Health records", "Records").replace("Service delivery", "Service delivery");

export default function Assessments() {
  const { user, hospitalId } = useApp();
  const { toast } = useToast();
  const { data, isLoading } = useQuery<any>({ queryKey: ["/api/assessments", { hospitalId }] });
  const cats: string[] = data?.categories || [];
  const rows: any[] = data?.rows || [];
  const [scores, setScores] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState("");
  const [actions, setActions] = useState("");
  useEffect(() => { if (cats.length && !Object.keys(scores).length) setScores(Object.fromEntries(cats.map((c) => [c, 3]))); }, [cats.length]);
  const officer = user?.role === "officer";
  const submit = useMutation({
    mutationFn: () => apiJson("POST", "/api/assessments", { hospital_id: hospitalId, scores, notes, actions }),
    onSuccess: (r: any) => { queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/assessments") }); toast({ title: `Assessment saved · overall ${r.overall}%` }); setNotes(""); setActions(""); },
    onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const latest = rows[0];
  const prev = rows[1];
  const radar = cats.map((c) => ({ cat: short(c), latest: latest?.scores[c] ?? 0, previous: prev?.scores[c] ?? 0 }));
  const weakest = latest ? [...cats].sort((a, b) => latest.scores[a] - latest.scores[b]).slice(0, 3) : [];
  return (
    <div className="space-y-4">
      <PageHeader title="Government assessments" desc="Ministry of Health and county officers score each hospital against the Kenya Quality Model for Health (KQMH) areas. Results, notes and corrective actions are public." actions={<HospitalSelect />} />
      {isLoading ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Kpi label="Latest overall score" value={latest ? latest.overall + "%" : "—"} tone={latest && latest.overall < 60 ? "bad" : latest?.overall >= 75 ? "good" : "warn"} hint={latest?.date} testid="kpi-assessment-overall" />
            <Kpi label="Change vs previous" value={latest && prev ? (latest.overall - prev.overall > 0 ? "+" : "") + (latest.overall - prev.overall) + " pts" : "—"} />
            <Kpi label="Assessments on record" value={rows.length} />
            <Kpi label="Action status" value={<span className="text-base">{latest?.status || "—"}</span>} />
          </div>
          <div className="grid lg:grid-cols-2 gap-4">
            <Tile title="Scores by area (0–5)" subtitle="Latest vs previous assessment">
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radar} outerRadius="70%">
                    <PolarGrid stroke="#DEDDD6" /><PolarAngleAxis dataKey="cat" tick={{ fontSize: 10, fill: "#626259" }} /><PolarRadiusAxis domain={[0, 5]} tick={{ fontSize: 9 }} />
                    <Radar name="Previous" dataKey="previous" stroke="#A8A79E" fill="#A8A79E" fillOpacity={0.15} isAnimationActive={false} />
                    <Radar name="Latest" dataKey="latest" stroke="#20808D" fill="#20808D" fillOpacity={0.3} isAnimationActive={false} />
                    <Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
              {weakest.length > 0 && <AiNote>Priority gaps: {weakest.map((w) => `${w} (${latest.scores[w]}/5)`).join(", ")}. Funding and supervision should target these first.</AiNote>}
            </Tile>
            <Tile title="Assessment history">
              <ul className="divide-y divide-border">
                {rows.map((r) => (
                  <li key={r.id} className="py-2.5 text-sm" data-testid={`row-assessment-${r.id}`}>
                    <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{r.date} · {r.officer}</span><span className="flex gap-1"><Pill tone={r.overall >= 75 ? "good" : r.overall >= 60 ? "warn" : "bad"}>{r.overall}%</Pill><Pill>{r.status}</Pill></span></div>
                    {r.notes && <p className="text-muted-foreground mt-1">Findings: {r.notes}</p>}
                    {r.actions && <p className="text-muted-foreground">Actions: {r.actions}</p>}
                  </li>
                ))}
              </ul>
            </Tile>
          </div>
          {officer ? (
            <Tile title="New assessment" subtitle={`Score each area 0 (absent) to 5 (excellent) for the selected hospital. Signed as ${user!.name}.`}>
              <form onSubmit={(e) => { e.preventDefault(); submit.mutate(); }} className="space-y-3">
                <div className="grid sm:grid-cols-2 gap-2">
                  {cats.map((c) => (
                    <label key={c} className="flex items-center justify-between gap-2 text-sm border border-border rounded-md px-3 py-2 bg-secondary">{c}
                      <select aria-label={c} className={selectCls} value={scores[c] ?? 3} onChange={(e) => setScores({ ...scores, [c]: Number(e.target.value) })}>{[0, 1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>
                    </label>
                  ))}
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  <Textarea rows={3} placeholder="Findings" value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="input-assessment-notes" />
                  <Textarea rows={3} placeholder="Corrective actions and deadlines" value={actions} onChange={(e) => setActions(e.target.value)} />
                </div>
                <Button type="submit" disabled={submit.isPending} data-testid="button-submit-assessment">Submit assessment</Button>
              </form>
            </Tile>
          ) : <p className="text-sm text-muted-foreground">Health officers sign in to record new assessments (demo: James Kiprono, PIN 1234).</p>}
        </>
      )}
    </div>
  );
}
