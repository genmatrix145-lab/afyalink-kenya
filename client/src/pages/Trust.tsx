import { useQuery } from "@tanstack/react-query";
import { ShieldCheck, Lock, Eye, Brain, Cpu, Scale } from "lucide-react";
import { PageHeader, Tile, Pill, Loading } from "@/components/bits";
import { useApp, timeAgo } from "@/lib/app";
import { Link } from "wouter";

const SECURITY = [
  ["PINs hashed with scrypt", "Passwords/PINs are never stored in plain text; salted scrypt hashes with constant-time comparison."],
  ["Short-lived sessions", "Random 256-bit bearer tokens held in memory only (8 h max) plus automatic sign-out after 15 minutes idle — safe on shared hospital computers."],
  ["Role-based access (RBAC)", "Patients, doctors, nurses, administrators and health officers each see only what their role needs. Patient records are visible only to the patient and their hospital's care team."],
  ["Brute-force protection & lockout", "Sign-in is rate-limited to 6 attempts per minute per address; 5 wrong PINs lock that account for that source for 5 minutes, and credential spraying across accounts is detected."],
  ["Encryption at rest", "Chat messages, recovery notes and voice/video/image files are encrypted with AES-256-GCM using purpose-specific HKDF keys, so a copied database file reveals nothing readable."],
  ["Intrusion detection & prevention", "Every API request is checked for SQL injection, cross-site scripting, path traversal and command injection; floods, token guessing and privilege probing are flagged; repeat offenders are blocked automatically. See the Cybersecurity engine page."],
  ["Privacy gateway for AI", "AI models only receive aggregated counts or pseudonymous references (PX-…). Every model read is logged with its purpose and whether any identity was exposed."],
  ["Input validation & sanitization", "Every request is validated with strict schemas (zod); text is sanitized to stop script injection; media type and size are checked."],
  ["Privacy by default", "Public visitors see aggregated, de-identified data — patient names are masked as initials and ward numbers. Feedback requires explicit consent."],
  ["Tamper-evident audit trail", "Every sensitive action is chained with SHA-256 hashes; altering any past entry breaks the chain and is detected instantly."],
  ["Secure headers & encrypted calls", "Hardened HTTP headers (Content-Security-Policy, HSTS, nosniff, no-referrer, camera/mic permissions policy), no third-party trackers; video calls are peer-to-peer with DTLS-SRTP encryption."],
];

const MODELS = [
  { name: "Patient deterioration (NEWS2)", icon: Cpu, input: "IoT bedside vitals every 5 s: respiration, SpO₂, BP, pulse, temperature, consciousness", out: "Score 0–20 and risk band; score ≥5 or any 3 raises an alert to the ward", basis: "Royal College of Physicians NEWS2, a validated clinical rule", limits: "Not validated for children or pregnancy; sensor errors can cause false alarms — a nurse confirms each alert." },
  { name: "Stock forecasting & anomaly detection", icon: Brain, input: "30-day dispensing history per item", out: "Days of stock left, reorder quantity, expiry risk, unusual consumption (z > 3) flags possible leakage", basis: "Exponentially weighted demand + statistical outlier test", limits: "Sudden outbreaks change demand faster than history; pharmacists approve every order." },
  { name: "Medicine sharing engine", icon: Scale, input: "Stock balances, batch expiry dates, daily use, outbreak alerts and road distance between hospitals", out: "Best supplying hospital, quantity, batches (first-expiry-first-out), travel time and a full safety checklist for every hospital screened", basis: "Constraint check (same medicine, formulation and strength; unexpired; shelf life after delivery; cold-chain transit limit) then a weighted score. Hard rule: the supplier always keeps stock until its next delivery plus 14–21 days safety stock, raised during outbreaks", limits: "Road times are estimates; pharmacists approve and the safety rule is re-checked at approval and dispatch." },
  { name: "Outbreak early warning", icon: Eye, input: "Daily cases by county and disease", out: "Alert / Watch / Normal with reason and 7-day forecast", basis: "CDC EARS-style z-score against a 28-day baseline + log-linear growth rate", limits: "Depends on timely reporting; low counts are noisy. Alerts trigger human investigation, not automatic action." },
  { name: "Feedback sentiment & topics", icon: Brain, input: "Patient comments in English and Kiswahili", out: "Positive/neutral/negative and topics (waiting time, staff attitude, cleanliness, drugs, cost)", basis: "Transparent bilingual lexicon — every word that drove the score is explainable", limits: "Misses sarcasm and Sheng slang; star ratings remain the primary signal." },
  { name: "Symptom checker", icon: ShieldCheck, input: "Symptoms, age, county (not stored)", out: "Urgency, possible conditions, service and nearest facility with stock", basis: "Rules from Kenya Clinical Guidelines danger signs and IMCI", limits: "Not a diagnosis. Always errs toward referral when danger signs are present." },
];

function Audit() {
  const { data: v } = useQuery<any>({ queryKey: ["/api/audit/verify"] });
  const { data, isLoading } = useQuery<any[]>({ queryKey: ["/api/audit"] });
  return (
    <Tile title="Audit trail" subtitle="Who did what, when — visible to officers and administrators" actions={v && <Pill tone={v.intact ? "good" : "bad"} testid="pill-audit-integrity">{v.intact ? `Chain intact · ${v.entries} entries` : `Tampering at #${v.brokenAt}`}</Pill>}>
      {isLoading ? <Loading /> : (
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground sticky top-0 bg-card"><tr><th className="py-1.5 pr-3">When</th><th className="pr-3">Actor</th><th className="pr-3">Action</th><th className="pr-3">Detail</th><th>Hash</th></tr></thead>
            <tbody>{data?.map((a) => <tr key={a.id} className="border-t border-border"><td className="py-1.5 pr-3 whitespace-nowrap">{timeAgo(a.ts)}</td><td className="pr-3 whitespace-nowrap">{a.actor} <span className="text-muted-foreground">({a.role})</span></td><td className="pr-3">{a.action.replace(/_/g, " ")}</td><td className="pr-3 text-muted-foreground max-w-[260px] truncate">{a.detail}</td><td className="font-mono text-xs text-muted-foreground">{a.hash.slice(0, 10)}…</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </Tile>
  );
}

export default function Trust() {
  const { user } = useApp();
  return (
    <div className="space-y-4">
      <PageHeader title="Trust, safety & responsible AI" desc="How AfyaLink protects patient data, keeps AI decisions explainable, and keeps clinicians in control. Built to align with the Kenya Data Protection Act, 2019 and the Digital Health Act, 2023." />
      <div className="grid sm:grid-cols-3 gap-3 mb-4">
        {[["/security", "Cybersecurity engine", "Authentication, encryption, access control, audit logs and live intrusion detection"], ["/ai", "AI surveillance engine", "Disease prediction, outbreak detection, validation and model monitoring"], ["/command", "Central monitoring", "Scoped dashboards for hospital managers, county officers and the Ministry"]].map(([h, t, d]) => (
          <Link key={h} href={h} className="bg-card border border-card-border rounded-md p-3 hover:border-primary transition-colors" data-testid={`link-trust-${h.slice(1)}`}><div className="text-sm font-semibold text-primary">{t} →</div><div className="text-xs text-muted-foreground mt-0.5">{d}</div></Link>
        ))}
      </div>
      <Tile title="Cybersecurity controls">
        <div className="grid sm:grid-cols-2 gap-3">
          {SECURITY.map(([t, d]) => <div key={t} className="flex gap-2"><Lock className="w-4 h-4 text-primary shrink-0 mt-0.5" /><div><div className="text-sm font-medium">{t}</div><p className="text-sm text-muted-foreground">{d}</p></div></div>)}
        </div>
      </Tile>
      <Tile title="AI model cards" subtitle="Every model is explainable, its limits are stated, and a human makes the final decision">
        <div className="grid md:grid-cols-2 gap-3">
          {MODELS.map((m) => (
            <article key={m.name} className="border border-border rounded-md p-3 bg-secondary text-sm space-y-1">
              <h3 className="font-semibold flex items-center gap-2"><m.icon className="w-4 h-4 text-primary" />{m.name}</h3>
              <p><span className="text-muted-foreground">Input:</span> {m.input}</p>
              <p><span className="text-muted-foreground">Output:</span> {m.out}</p>
              <p><span className="text-muted-foreground">Method:</span> {m.basis}</p>
              <p><span className="text-muted-foreground">Limitations:</span> {m.limits}</p>
            </article>
          ))}
        </div>
      </Tile>
      <Tile title="Responsible AI principles">
        <ul className="grid sm:grid-cols-2 gap-2 text-sm list-disc pl-5">
          <li>Human-in-the-loop: AI suggests, clinicians and officers decide.</li>
          <li>Explainability: every alert shows why it fired.</li>
          <li>Safety first: the medicine sharing engine never takes stock a supplying hospital needs for its own patients.</li>
          <li>Fairness: rural facilities get longer delivery lead times in the model so they are not left short.</li>
          <li>Data minimisation: the symptom checker stores nothing; public views are de-identified.</li>
          <li>Accountability: every action is logged in a tamper-evident chain.</li>
          <li>Transparency: this prototype uses simulated sample data and says so on every page.</li>
        </ul>
      </Tile>
      {user && ["officer", "admin"].includes(user.role) ? <Audit /> : <p className="text-sm text-muted-foreground">Sign in as a health officer or administrator to view and verify the audit trail.</p>}
    </div>
  );
}
