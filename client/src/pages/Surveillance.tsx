import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ComposedChart, Bar, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from "recharts";
import { PageHeader, Tile, Kpi, Pill, Loading, AiNote, selectCls, inputCls } from "@/components/bits";
import { useApp } from "@/lib/app";
import { apiJson, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

const COUNTIES = ["Nakuru", "Machakos", "Kisumu", "Mombasa", "Kakamega", "Embu", "Garissa", "Kiambu", "Turkana", "Kitui"];
const DISEASES = ["Malaria", "Cholera", "Measles", "Typhoid", "Acute respiratory infection", "Acute watery diarrhoea"];

export default function Surveillance() {
  const { user } = useApp();
  const { toast } = useToast();
  const [county, setCounty] = useState("All");
  const [level, setLevel] = useState("Alerts & watch");
  const { data, isLoading } = useQuery<any[]>({ queryKey: ["/api/outbreaks"] });
  const [sel, setSel] = useState<string | null>(null);
  const [rep, setRep] = useState({ county: "Garissa", disease: "Cholera", count: 1 });
  const report = useMutation({ mutationFn: () => apiJson("POST", "/api/cases", { ...rep, count: Number(rep.count) }), onSuccess: () => { queryClient.invalidateQueries({ predicate: (q) => ["/api/outbreaks", "/api/overview"].includes(String(q.queryKey[0])) }); toast({ title: "Cases reported", description: "The AI model has re-scored this county." }); }, onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }) });
  if (isLoading || !data) return <div><PageHeader title="Disease surveillance" /><Loading rows={6} /></div>;
  const rows = data.filter((o) => (county === "All" || o.county === county) && (level === "All" ? true : level === "Alerts & watch" ? o.level !== "Normal" : o.level === level));
  const cur = data.find((o) => o.county + o.disease === sel) || rows[0] || data[0];
  const chart = [...cur.series.map((s: any) => ({ day: s.day.slice(5), cases: s.count })), ...cur.forecast.map((f: any) => ({ day: f.day.slice(5), forecast: f.count }))];
  return (
    <div className="space-y-4">
      <PageHeader title="Disease surveillance & outbreak prediction" desc="Daily case reports from hospitals are analysed by an early-warning model (baseline comparison + growth-rate forecast) to detect outbreaks before they spread, especially in rural counties." />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Outbreak alerts" value={data.filter((o) => o.level === "Alert").length} tone="bad" hint="Investigate within 24 h (IDSR)" />
        <Kpi label="On watch" value={data.filter((o) => o.level === "Watch").length} tone="warn" hint="Above baseline" />
        <Kpi label="Counties monitored" value={COUNTIES.length} hint={`${DISEASES.length} priority diseases`} />
        <Kpi label="Cases this week" value={data.reduce((a, o) => a + o.last7, 0).toLocaleString()} hint="All reported diseases" />
      </div>
      <div className="grid lg:grid-cols-5 gap-4">
        <Tile className="lg:col-span-2" title="County signals" actions={<div className="flex gap-2">
          <select aria-label="County" className={selectCls} value={county} onChange={(e) => setCounty(e.target.value)} data-testid="select-county"><option>All</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select>
          <select aria-label="Level" className={selectCls} value={level} onChange={(e) => setLevel(e.target.value)} data-testid="select-level">{["Alerts & watch", "Alert", "Watch", "Normal", "All"].map((c) => <option key={c}>{c}</option>)}</select>
        </div>}>
          <ul className="space-y-1.5 max-h-[460px] overflow-y-auto pr-1">
            {rows.map((o) => (
              <li key={o.county + o.disease}>
                <button onClick={() => setSel(o.county + o.disease)} data-testid={`button-signal-${o.county}-${o.disease}`} className={`w-full text-left border rounded-md p-2.5 ${cur === o ? "border-primary bg-accent/40" : "border-border bg-secondary"}`}>
                  <div className="flex justify-between gap-2 text-sm"><span className="font-medium">{o.disease} · {o.county}</span><Pill>{o.level}</Pill></div>
                  <div className="text-xs text-muted-foreground tnum">{o.last7} this week · baseline {o.baseline} · z {o.z} · {o.growth > 0 ? "+" : ""}{o.growth}%/day</div>
                </button>
              </li>
            ))}
          </ul>
        </Tile>
        <Tile className="lg:col-span-3" title={`${cur.disease} in ${cur.county}`} subtitle="Last 28 days of reported cases and 7-day AI forecast">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ left: -16, right: 6 }}>
                <CartesianGrid stroke="#ECEBE5" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} interval={4} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="cases" name="Reported cases" fill="#20808D" isAnimationActive={false} />
                <Line dataKey="forecast" name="Forecast" stroke="#B5533C" strokeDasharray="5 4" strokeWidth={2} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center gap-2"><Pill>{cur.level}</Pill><span className="text-sm">~{cur.forecast7} cases expected next 7 days</span></div>
          <AiNote>{cur.why}</AiNote>
          <div className="text-sm">
            <div className="font-medium mb-1">Recommended response</div>
            <ul className="list-disc pl-5 text-muted-foreground space-y-0.5">
              {cur.level === "Alert" ? <>
                <li>County rapid-response team to investigate and confirm cases within 24 hours.</li>
                <li>Pre-position {cur.disease === "Cholera" || cur.disease.includes("diarrhoea") ? "ORS, zinc, IV fluids and cholera kits" : cur.disease === "Malaria" ? "malaria RDTs and artemether-lumefantrine" : cur.disease === "Measles" ? "measles-rubella vaccine for a reactive campaign" : "relevant medicines"} at hospitals in {cur.county}.</li>
                <li>Publish community health messages through the Care Hub and community health promoters.</li>
              </> : cur.level === "Watch" ? <><li>Increase testing and daily reporting from facilities in {cur.county}.</li><li>Check stock of key medicines on the supplies page.</li></> : <li>Continue routine weekly IDSR reporting.</li>}
            </ul>
          </div>
        </Tile>
      </div>
      {user && ["doctor", "nurse", "officer", "admin"].includes(user.role) && (
        <Tile title="Report new cases (IDSR)" subtitle="Submitted cases update the model instantly for everyone">
          <form className="flex flex-wrap gap-2 items-end" onSubmit={(e) => { e.preventDefault(); report.mutate(); }}>
            <select aria-label="County" className={selectCls} value={rep.county} onChange={(e) => setRep({ ...rep, county: e.target.value })} data-testid="select-report-county">{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select>
            <select aria-label="Disease" className={selectCls} value={rep.disease} onChange={(e) => setRep({ ...rep, disease: e.target.value })} data-testid="select-report-disease">{DISEASES.map((c) => <option key={c}>{c}</option>)}</select>
            <input aria-label="Cases" type="number" min={1} max={500} className={inputCls + " w-24"} value={rep.count} onChange={(e) => setRep({ ...rep, count: Number(e.target.value) })} data-testid="input-report-count" />
            <Button type="submit" disabled={report.isPending} data-testid="button-report-cases">Report</Button>
          </form>
        </Tile>
      )}
    </div>
  );
}
