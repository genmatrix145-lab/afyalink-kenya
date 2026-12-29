import { useMutation, useQuery } from "@tanstack/react-query";
import { ShieldCheck, KeyRound, Lock, UserCog, ScrollText, Radar, Play, Unlock, CheckCircle2, AlertTriangle, Fingerprint } from "lucide-react";
import { PageHeader, Tile, Kpi, Pill, Loading, ErrorBox, AiNote } from "@/components/bits";
import { RequireLogin } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { apiJson, queryClient } from "@/lib/queryClient";
import { timeAgo } from "@/lib/app";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const SEV: Record<string, any> = { critical: "bad", high: "bad", medium: "warn", low: "neutral" };
const ROLES = ["public", "patient", "doctor", "nurse", "admin", "officer"];
const ROLE_LABEL: Record<string, string> = { public: "Public", patient: "Patient", doctor: "Doctor", nurse: "Nurse/Pharm.", admin: "Hosp. admin", officer: "Health officer" };

export default function Security() {
  return <RequireLogin roles={["admin", "officer"]} message="The cybersecurity console is for hospital administrators and health officers. Try Sarah Mutua or James Kiprono (PIN 1234)."><Inner /></RequireLogin>;
}

function Inner() {
  const { data: s, isLoading, error } = useQuery<any>({ queryKey: ["/api/security/status"], refetchInterval: 15000 });
  const { data: events } = useQuery<any[]>({ queryKey: ["/api/security/events"], refetchInterval: 15000 });
  const { data: audit } = useQuery<any[]>({ queryKey: ["/api/audit"] });
  const { data: verify } = useQuery<any>({ queryKey: ["/api/audit/verify"] });
  const { toast } = useToast();
  const refresh = () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/security") || String(q.queryKey[0]).startsWith("/api/audit") });
  const sim = useMutation({ mutationFn: () => apiJson("POST", "/api/security/simulate", {}), onSuccess: (r: any) => { toast({ title: "Attack simulation complete", description: `${r.events} events detected; simulated source ${r.blockedSource} was blocked.` }); refresh(); } });
  const unblock = useMutation({ mutationFn: (fp: string) => apiJson("POST", "/api/security/unblock", { fp }), onSuccess: () => { toast({ title: "Source unblocked" }); refresh(); } });
  if (error) return <ErrorBox error={error} />;
  if (isLoading || !s) return <Loading rows={8} />;
  const e24 = s.summary.events24h;
  return (
    <div className="space-y-4">
      <PageHeader title="Cybersecurity engine" desc="Authentication, encryption, access control, audit logs and intrusion detection protecting patient records and the data the AI engine uses." actions={<Button onClick={() => sim.mutate()} disabled={sim.isPending} data-testid="button-simulate"><Play className="w-4 h-4 mr-1" />{sim.isPending ? "Simulating…" : "Run attack simulation"}</Button>} />
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi testid="kpi-threat" label="Threat level" value={s.summary.threat} tone={s.summary.threat === "Low" ? "good" : s.summary.threat === "Guarded" ? "warn" : "bad"} icon={<ShieldCheck className="w-4 h-4" />} hint="Last 24 hours" />
        <Kpi testid="kpi-critical" label="Critical / high events" value={`${e24.critical} / ${e24.high}`} tone={e24.critical ? "bad" : "good"} icon={<AlertTriangle className="w-4 h-4" />} hint={`${e24.medium} medium · ${e24.low} low`} />
        <Kpi testid="kpi-failed" label="Failed sign-ins" value={s.summary.failedLogins24h} tone={s.summary.failedLogins24h > 5 ? "warn" : undefined} icon={<KeyRound className="w-4 h-4" />} hint={`${s.summary.lockedAccounts} accounts locked now`} />
        <Kpi testid="kpi-blocked" label="Sources blocked" value={s.summary.blocked} icon={<Radar className="w-4 h-4" />} hint="Auto-block for 5 minutes" />
        <Kpi testid="kpi-encrypted" label="Records encrypted" value={s.encryption.encryptedRecords} tone="good" icon={<Lock className="w-4 h-4" />} hint={`${s.encryption.plaintextRecords} sensitive records in plain text`} />
        <Kpi testid="kpi-sessions" label="Active sessions" value={s.authentication.activeSessions} icon={<Fingerprint className="w-4 h-4" />} hint="Server-side, revocable" />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Tile title={<span className="flex items-center gap-2"><KeyRound className="w-4 h-4 text-primary" />Authentication</span>}>
          <dl className="text-sm grid gap-2">
            {[["Method", s.authentication.method], ["Sessions", s.authentication.session], ["Lockout", s.authentication.lockout], ["Rate limit", s.authentication.rateLimit]].map(([k, v]) => <div key={k} className="grid grid-cols-[90px_1fr] gap-2"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </Tile>
        <Tile title={<span className="flex items-center gap-2"><Lock className="w-4 h-4 text-primary" />Encryption</span>} subtitle={`${s.encryption.algorithm} · key ${s.encryption.keyFingerprint}`}>
          <ul className="text-sm flex flex-col gap-1.5">
            {s.encryption.fields.map((f: any) => <li key={f.table + f.column} className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-[#1B707B] shrink-0" /><span><b className="font-medium">{f.what}</b> <span className="text-xs text-muted-foreground font-mono">{f.table}.{f.column}</span></span></li>)}
            <li className="text-xs text-muted-foreground mt-1">Keys: {s.encryption.keyDerivation} · {s.encryption.keySource}. PINs: {s.encryption.pinHashing}. In transit: {s.encryption.inTransit}.</li>
          </ul>
        </Tile>
      </div>

      <Tile title={<span className="flex items-center gap-2"><UserCog className="w-4 h-4 text-primary" />Access control (role-based)</span>} subtitle="Enforced on the server for every request. County officers are limited to their county; hospital staff to their hospital.">
        <div className="overflow-x-auto -mx-4 px-4">
          <table className="w-full text-sm min-w-[720px]" data-testid="table-rbac">
            <thead className="text-xs text-muted-foreground border-b border-border"><tr><th className="py-2 text-left font-medium">Capability</th>{ROLES.map((r) => <th key={r} className="font-medium text-center px-1">{ROLE_LABEL[r]}</th>)}</tr></thead>
            <tbody>{s.rbac.map((r: any) => <tr key={r.capability} className="border-b border-border/60"><td className="py-1.5 pr-2">{r.capability}</td>{ROLES.map((x) => <td key={x} className="text-center">{r.roles.includes(x) ? <CheckCircle2 className="w-4 h-4 text-[#1B707B] inline" aria-label="Allowed" /> : <span className="text-muted-foreground" aria-label="Not allowed">—</span>}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </Tile>

      <div className="grid xl:grid-cols-[1.3fr_1fr] gap-4">
        <Tile title={<span className="flex items-center gap-2"><Radar className="w-4 h-4 text-primary" />Intrusion detection — live events</span>} subtitle="Signature rules inspect every API request; behaviour rules watch for floods, brute force and privilege probing">
          <ul className="flex flex-col gap-1.5 max-h-[420px] overflow-y-auto" data-testid="list-security-events">
            {!events?.length && <li className="text-sm text-muted-foreground">No events yet. Run the attack simulation to see detection and blocking in action.</li>}
            {events?.map((e) => (
              <li key={e.id} className="border border-border rounded-md p-2.5 text-sm flash">
                <div className="flex flex-wrap items-center gap-1.5"><Pill tone={SEV[e.severity]}>{e.severity}</Pill><span className="font-mono text-xs">{e.rule}</span><span className="text-xs text-muted-foreground">{e.category}</span>{e.simulated ? <Pill tone="info">Simulation</Pill> : null}<span className="ml-auto text-xs text-muted-foreground">{timeAgo(e.ts)}</span></div>
                <p className="mt-1 break-words">{e.detail}</p>
                <p className="text-xs text-muted-foreground">Source {e.source} · {e.actor} · <b>{e.action}</b></p>
              </li>
            ))}
          </ul>
        </Tile>
        <div className="flex flex-col gap-4 min-w-0">
          <Tile title="Detection rules">
            <ul className="text-sm flex flex-col gap-1.5">{s.rules.map((r: any) => <li key={r.id} className="flex items-start gap-2"><Pill tone={SEV[r.severity]} className="mt-0.5">{r.severity}</Pill><span className="min-w-0 flex-1"><b className="font-medium">{r.name}</b> <span className="font-mono text-[11px] text-muted-foreground">{r.id}</span><span className="block text-xs text-muted-foreground">{r.logic}</span></span><span className="tnum text-xs font-semibold">{r.hits}</span></li>)}</ul>
          </Tile>
          <Tile title="Blocked sources">
            {!s.blocked.length ? <p className="text-sm text-muted-foreground">No sources blocked.</p> : <ul className="flex flex-col gap-2">{s.blocked.map((b: any) => <li key={b.fp} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1"><span className="font-mono text-xs">{b.source}</span> · {b.reason}<span className="block text-xs text-muted-foreground">{Math.ceil(b.remainingSec / 60)} min left{b.simulated ? " · simulated" : ""}</span></span><Button size="sm" variant="outline" onClick={() => unblock.mutate(b.fp)} data-testid={`button-unblock-${b.fp}`}><Unlock className="w-3.5 h-3.5 mr-1" />Unblock</Button></li>)}</ul>}
          </Tile>
          <Tile title="Security headers"><ul className="text-xs flex flex-col gap-1">{s.headers.map((h: string) => <li key={h} className="flex gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-[#1B707B] shrink-0" />{h}</li>)}</ul></Tile>
        </div>
      </div>

      <Tile title={<span className="flex items-center gap-2"><ScrollText className="w-4 h-4 text-primary" />Audit log</span>} subtitle="SHA-256 hash chain — editing any past entry breaks the chain" actions={verify && <Pill tone={verify.intact ? "good" : "bad"} testid="pill-chain">{verify.intact ? `Chain intact · ${verify.entries} entries` : `Tampering detected at #${verify.brokenAt}`}</Pill>}>
        <div className="overflow-x-auto -mx-4 px-4 max-h-[360px] overflow-y-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead className="text-left text-xs text-muted-foreground border-b border-border sticky top-0 bg-card"><tr><th className="py-2 font-medium">When</th><th className="font-medium">Who</th><th className="font-medium">Action</th><th className="font-medium">Hash</th></tr></thead>
            <tbody>{audit?.slice(0, 40).map((a) => <tr key={a.id} className="border-b border-border/60"><td className="py-1.5 text-xs whitespace-nowrap">{timeAgo(a.ts)}</td><td className="text-xs">{a.actor} <span className="text-muted-foreground">({a.role})</span></td><td className={cn("text-xs font-mono", /blocked|failed|ids/.test(a.action) && "text-[#8F3A27]")}>{a.action}</td><td className="text-[11px] font-mono text-muted-foreground">{String(a.hash).slice(0, 12)}…</td></tr>)}</tbody>
          </table>
        </div>
      </Tile>
      <AiNote>The attack simulation uses a reserved documentation address (203.0.113.x) and is clearly labelled, so it never blocks real users. Real detections block the offending source for 5 minutes and are written to the audit log.</AiNote>
    </div>
  );
}
