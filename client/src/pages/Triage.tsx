import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Siren, MapPin, Mic, MicOff, Sparkles } from "lucide-react";
import { PageHeader, Tile, Pill, AiNote, Empty, selectCls, inputCls } from "@/components/bits";
import { apiJson } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const COUNTIES = ["Nakuru", "Machakos", "Kisumu", "Mombasa", "Kakamega", "Embu", "Garissa", "Kiambu", "Turkana", "Kitui"];

export default function Triage() {
  const { data: symptoms } = useQuery<string[]>({ queryKey: ["/api/triage/symptoms"] });
  const [sel, setSel] = useState<string[]>([]);
  const [age, setAge] = useState(30);
  const [county, setCounty] = useState("Nakuru");
  const [desc, setDesc] = useState("");
  const [listening, setListening] = useState(false);
  const recRef = useRef<any>(null);
  const SR: any = typeof window !== "undefined" ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null;
  useEffect(() => () => recRef.current?.stop?.(), []);
  const toggleMic = () => {
    if (listening) { recRef.current?.stop(); return; }
    const rec = new SR(); recRef.current = rec;
    rec.lang = "en-KE"; rec.interimResults = false; rec.continuous = true;
    rec.onresult = (e: any) => { let t = ""; for (let i = e.resultIndex; i < e.results.length; i++) t += e.results[i][0].transcript; setDesc((d) => (d ? d.trimEnd() + " " : "") + t.trim()); };
    rec.onend = () => setListening(false); rec.onerror = () => setListening(false);
    rec.start(); setListening(true);
  };
  const run = useMutation({ mutationFn: () => apiJson("POST", "/api/triage", { symptoms: sel, description: desc.trim() || undefined, age: Number(age), county }) });
  const r: any = run.data;
  const toggle = (s: string) => setSel((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]));
  return (
    <div className="space-y-4">
      <PageHeader title="AI symptom checker" desc="For people far from a hospital: answer a few questions to learn how urgently you need care, which service to go to, and the nearest hospital that has the service and medicine in stock." />
      <div className="grid lg:grid-cols-2 gap-4">
        <Tile title="Your symptoms" subtitle="Select all that apply">
          <div className="flex flex-wrap gap-1.5">
            {symptoms?.map((s) => (
              <button key={s} type="button" aria-pressed={sel.includes(s)} onClick={() => toggle(s)} data-testid={`button-symptom-${s.replace(/\W+/g, "-").toLowerCase()}`}
                className={cn("text-sm rounded-md border px-2.5 py-1.5", sel.includes(s) ? "bg-primary text-primary-foreground border-primary" : "bg-secondary border-border hover:border-primary")}>{s}</button>
            ))}
          </div>
          <div className="mt-4">
            <label htmlFor="triage-desc" className="text-sm font-medium">Or describe your signs and symptoms in your own words</label>
            <p className="text-xs text-muted-foreground">English or Kiswahili. Say what you feel, since when, and anything that worries you.</p>
            <div className="relative mt-1">
              <textarea id="triage-desc" rows={4} maxLength={1000} value={desc} onChange={(e) => setDesc(e.target.value)} data-testid="input-triage-description"
                placeholder="e.g. I have had a high fever and shivering for 3 days, with a headache and vomiting. / Nina homa na kichwa kinauma tangu jana."
                className={cn(inputCls, "h-auto py-2 pr-12 resize-y leading-relaxed")} />
              {SR && (
                <button type="button" onClick={toggleMic} aria-label={listening ? "Stop dictation" : "Speak your symptoms"} title={listening ? "Stop dictation" : "Speak your symptoms"} data-testid="button-dictate"
                  className={cn("absolute right-2 top-2 rounded-md p-1.5 border", listening ? "bg-[#A84B2F] text-white border-[#A84B2F] animate-pulse" : "bg-secondary border-border hover:border-primary")}>
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
            </div>
            <div className="flex justify-between text-xs text-muted-foreground mt-1"><span>{listening ? "Listening… speak now" : SR ? "Tap the microphone to speak instead of typing" : ""}</span><span className="tnum">{desc.length}/1000</span></div>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <label className="text-sm font-medium">Age (years)<input type="number" min={0} max={120} className={inputCls + " mt-1"} value={age} onChange={(e) => setAge(Number(e.target.value))} data-testid="input-age" /></label>
            <label className="text-sm font-medium">Your county<select className={selectCls + " w-full mt-1"} value={county} onChange={(e) => setCounty(e.target.value)} data-testid="select-triage-county">{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          </div>
          {run.isError && <p className="text-sm text-[#8F3A27] mt-2" data-testid="text-triage-error">{(run.error as any)?.message}</p>}
          <Button className="mt-3 w-full" disabled={(!sel.length && desc.trim().length < 3) || run.isPending} onClick={() => run.mutate()} data-testid="button-run-triage">Check symptoms</Button>
        </Tile>
        <Tile title="Guidance" subtitle="Decision support – not a diagnosis">
          {!r ? <Empty>Select your symptoms or describe them, then press “Check symptoms”.</Empty> : (
            <div className="space-y-3" data-testid="panel-triage-result">
              {r.understood && (
                <div className="rounded-md border border-border bg-secondary p-3" data-testid="panel-understood">
                  <div className="text-sm font-medium flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-primary" />What the AI understood from your description</div>
                  {r.understood.found.length ? (
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {r.understood.found.map((f: any) => <li key={f.symptom} className="text-xs rounded-md border border-[#C5DFE1] bg-[#E9F3F3] px-2 py-1" title={`From: "${f.phrase}"`}><b>{f.symptom}</b> <span className="text-muted-foreground">from “{f.phrase}”</span></li>)}
                    </ul>
                  ) : <p className="text-xs text-muted-foreground mt-1">No symptoms recognised in the text. Try simpler words or select from the list.</p>}
                  {r.understood.negated.length > 0 && <p className="text-xs text-muted-foreground mt-1.5">Noted as not present: {r.understood.negated.map((n: any) => n.symptom).join(", ")}</p>}
                  {r.understood.age !== undefined && r.understood.age !== Number(age) && <p className="text-xs mt-1.5" data-testid="text-age-note">You mentioned age {r.understood.age}, but the age box says {age}. To stay safe, the check used age {r.ageUsed}. Correct the age box and check again if needed.</p>}
                  {r.understood.pregnant && <p className="text-xs mt-1.5">Pregnancy noted: attend antenatal care, and go to maternity immediately for bleeding, severe headache or fits.</p>}
                  <p className="text-xs text-muted-foreground mt-1.5">Assessed together: {r.used.join(", ")}.</p>
                </div>
              )}
              <div className={cn("rounded-md p-3 border", r.urgency === "Emergency" ? "bg-[#F6E6E1] border-[#E8C7BD]" : r.urgency.startsWith("Urgent") ? "bg-[#F7EEDF] border-[#E9D5B3]" : "bg-[#E9F3F3] border-[#C5DFE1]")}>
                <div className="flex items-center gap-2 font-semibold">{r.urgency === "Emergency" && <Siren className="w-5 h-5" />}{r.urgency}</div>
                <p className="text-sm mt-1">{r.advice}</p>
                {r.redFlags.length > 0 && <p className="text-xs mt-1">Danger signs: {r.redFlags.join(", ")}</p>}
              </div>
              <div>
                <div className="text-sm font-medium mb-1">Possible causes to discuss with a clinician</div>
                {r.possibilities.length ? r.possibilities.map((p: any) => (
                  <div key={p.name} className="text-sm mb-1.5"><div className="flex justify-between"><span>{p.name}</span><span className="tnum text-muted-foreground">{p.confidence}% match</span></div><div className="h-1.5 bg-muted rounded"><div className="h-1.5 bg-[#20808D] rounded" style={{ width: p.confidence + "%" }} /></div><div className="text-xs text-muted-foreground">Because: {p.matched.join(", ")}</div></div>
                )) : <p className="text-sm text-muted-foreground">No strong pattern – see a clinician if you are unwell.</p>}
              </div>
              <div>
                <div className="text-sm font-medium mb-1">Go to: {r.service}</div>
                <ul className="space-y-1.5">
                  {r.facilities.map((f: any) => (
                    <li key={f.id} className="text-sm border border-border rounded-md p-2 flex flex-wrap justify-between gap-2 bg-secondary">
                      <span className="flex items-center gap-1"><MapPin className="w-4 h-4 text-primary" />{f.name} <span className="text-muted-foreground">· {f.km ?? "?"} km</span></span>
                      <span className="flex gap-1"><Pill tone={f.serviceAvailable ? "good" : "bad"}>{f.serviceAvailable ? "Service available" : "Service unavailable"}</Pill>{f.medicine && <Pill>{f.medicine.status === "OK" || f.medicine.status === "Overstock" ? "Medicine in stock" : "Medicine " + f.medicine.status.toLowerCase()}</Pill>}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <AiNote>{r.disclaimer} Your answers are not stored.</AiNote>
            </div>
          )}
        </Tile>
      </div>
    </div>
  );
}
