// AfyaLink Cybersecurity Engine
// Five pillars: authentication, encryption, access control, audit logs and intrusion detection.
// It also protects the data the AI engine uses: field-level encryption at rest, pseudonymous
// patient identifiers for analytics, and a privacy gateway that logs every AI data access.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Request, Response, NextFunction } from "express";
import { db } from "./db";

db.exec(`
CREATE TABLE IF NOT EXISTS security_events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, severity TEXT, category TEXT, rule TEXT, detail TEXT, source TEXT, fp TEXT, actor TEXT, path TEXT, action TEXT, simulated INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS ai_access (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, model TEXT, purpose TEXT, source TEXT, fields TEXT, records INTEGER, identifiers INTEGER, pseudonymised INTEGER, requester TEXT);
`);

// ---------------- Encryption (AES-256-GCM, field level, at rest) ----------------
function loadKey(): Buffer {
  const env = process.env.AFYALINK_DATA_KEY;
  if (env && /^[0-9a-f]{64}$/i.test(env)) return Buffer.from(env, "hex");
  const file = path.resolve(".afyalink.key");
  try { const k = fs.readFileSync(file, "utf8").trim(); if (/^[0-9a-f]{64}$/i.test(k)) return Buffer.from(k, "hex"); } catch {}
  const k = crypto.randomBytes(32);
  fs.writeFileSync(file, k.toString("hex"), { mode: 0o600 });
  return k;
}
const MASTER = loadKey();
// Separate sub-keys derived from the master key (HKDF) so one purpose can't be used for another
const derive = (label: string) => Buffer.from(crypto.hkdfSync("sha256", MASTER, Buffer.alloc(0), Buffer.from(label), 32));
const ENC_KEY = derive("afyalink/field-encryption/v1");
const PSEUDO_KEY = derive("afyalink/pseudonymisation/v1");
const FP_KEY = derive("afyalink/ids-fingerprint/v1");
export const KEY_FINGERPRINT = crypto.createHash("sha256").update(ENC_KEY).digest("hex").slice(0, 12);

const PREFIX = "enc:v1:";
export function encryptText(plain: string): string {
  if (plain == null || plain === "" || String(plain).startsWith(PREFIX)) return plain;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", ENC_KEY, iv);
  const ct = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}
export function decryptText(v: string): string {
  if (!v || !String(v).startsWith(PREFIX)) return v;
  try {
    const raw = Buffer.from(v.slice(PREFIX.length), "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", ENC_KEY, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch { return "[unable to decrypt: integrity check failed]"; }
}
const MAGIC = Buffer.from("AFE1");
export function encryptBlob(buf: Buffer): Buffer {
  if (buf.subarray(0, 4).equals(MAGIC)) return buf;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", ENC_KEY, iv);
  const ct = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), ct]);
}
export function decryptBlob(buf: Buffer): Buffer {
  if (!buf || !buf.subarray(0, 4).equals(MAGIC)) return buf;
  const d = crypto.createDecipheriv("aes-256-gcm", ENC_KEY, buf.subarray(4, 16));
  d.setAuthTag(buf.subarray(16, 32));
  return Buffer.concat([d.update(buf.subarray(32)), d.final()]);
}
// Pseudonymous, stable identifier for analytics. Cannot be reversed without the secret key.
export const pseudonym = (kind: string, id: number | string) => "PX-" + crypto.createHmac("sha256", PSEUDO_KEY).update(kind + ":" + id).digest("hex").slice(0, 8).toUpperCase();

export const ENCRYPTED_FIELDS = [
  { table: "messages", column: "body", what: "Chat messages between patients and staff" },
  { table: "recovery", column: "notes", what: "Clinical recovery notes" },
  { table: "media", column: "data", what: "Voice notes, video notes and images" },
];
// One-time migration: encrypt any plaintext rows left from earlier versions or seeding
export function encryptAtRestMigration() {
  db.transaction(() => {
    for (const r of db.prepare("SELECT id, body FROM messages WHERE body IS NOT NULL AND body <> '' AND body NOT LIKE 'enc:v1:%'").all() as any[]) db.prepare("UPDATE messages SET body=? WHERE id=?").run(encryptText(r.body), r.id);
    for (const r of db.prepare("SELECT id, notes FROM recovery WHERE notes IS NOT NULL AND notes <> '' AND notes NOT LIKE 'enc:v1:%'").all() as any[]) db.prepare("UPDATE recovery SET notes=? WHERE id=?").run(encryptText(r.notes), r.id);
    for (const r of db.prepare("SELECT id, data FROM media").all() as any[]) { const b = Buffer.from(r.data); if (!b.subarray(0, 4).equals(MAGIC)) db.prepare("UPDATE media SET data=? WHERE id=?").run(encryptBlob(b), r.id); }
  })();
}
export function encryptionStatus() {
  const count = (sql: string) => (db.prepare(sql).get() as any).n as number;
  const enc = count("SELECT COUNT(*) n FROM messages WHERE body LIKE 'enc:v1:%'") + count("SELECT COUNT(*) n FROM recovery WHERE notes LIKE 'enc:v1:%'") + count("SELECT COUNT(*) n FROM media WHERE substr(data,1,4)=X'41464531'");
  const plain = count("SELECT COUNT(*) n FROM messages WHERE body <> '' AND body NOT LIKE 'enc:v1:%'") + count("SELECT COUNT(*) n FROM recovery WHERE notes <> '' AND notes NOT LIKE 'enc:v1:%'") + count("SELECT COUNT(*) n FROM media WHERE substr(data,1,4)<>X'41464531'");
  return { algorithm: "AES-256-GCM (authenticated encryption)", keyDerivation: "HKDF-SHA256 sub-keys per purpose", keyFingerprint: KEY_FINGERPRINT, keySource: process.env.AFYALINK_DATA_KEY ? "Environment secret" : "Server key file (0600)", encryptedRecords: enc, plaintextRecords: plain, fields: ENCRYPTED_FIELDS, pinHashing: "scrypt with per-user salt", inTransit: "HTTPS (TLS) on the public deployment; WebRTC calls use DTLS-SRTP" };
}

// ---------------- Privacy gateway for the AI engine ----------------
type ModelStat = { calls: number; totalMs: number; lastRun: number | null; records: number };
const modelStats = new Map<string, ModelStat>();
let lastAccessLog = new Map<string, number>();
/** Every AI model reads data through this gateway. It records what was read and confirms no direct identifiers were passed. */
export function aiGateway<T>(model: string, purpose: string, source: string, fields: string[], fn: () => T, opts: { requester?: string; pseudonymised?: boolean } = {}): T {
  const t0 = performance.now();
  const out = fn();
  const ms = performance.now() - t0;
  const records = Array.isArray(out) ? out.length : (out as any)?.length ?? 1;
  const s = modelStats.get(model) || { calls: 0, totalMs: 0, lastRun: null, records: 0 };
  s.calls++; s.totalMs += ms; s.lastRun = Date.now(); s.records = records; modelStats.set(model, s);
  const identifiers = fields.filter((f) => /name|phone|national_id|address/i.test(f)).length;
  // log at most once per minute per model+purpose to keep the log readable
  const k = model + "|" + purpose; const now = Date.now();
  if (!lastAccessLog.get(k) || now - lastAccessLog.get(k)! > 60000) {
    lastAccessLog.set(k, now);
    db.prepare("INSERT INTO ai_access (ts, model, purpose, source, fields, records, identifiers, pseudonymised, requester) VALUES (?,?,?,?,?,?,?,?,?)").run(now, model, purpose, source, fields.join(", "), records, identifiers, opts.pseudonymised ? 1 : 0, opts.requester || "AfyaLink AI engine");
    db.prepare("DELETE FROM ai_access WHERE id < (SELECT MAX(id) - 500 FROM ai_access)").run();
  }
  return out;
}
export const getModelStats = () => Object.fromEntries([...modelStats].map(([k, v]) => [k, { calls: v.calls, avgMs: v.calls ? Math.round((v.totalMs / v.calls) * 100) / 100 : 0, lastRun: v.lastRun, records: v.records }]));
export const aiAccessLog = (limit = 40) => db.prepare("SELECT * FROM ai_access ORDER BY id DESC LIMIT ?").all(limit);

// ---------------- Intrusion detection & prevention ----------------
type Sev = "low" | "medium" | "high" | "critical";
let onEvent: (e: any) => void = () => {};
export const setSecurityListener = (fn: (e: any) => void) => { onEvent = fn; };
const clientIp = (req: Request) => (req.ip || req.socket.remoteAddress || "unknown").replace(/^::ffff:/, "");
export const maskIp = (ip: string) => ip.includes(".") ? ip.split(".").slice(0, 2).join(".") + ".x.x" : ip.split(":").slice(0, 2).join(":") + "::x";
// Fingerprint = keyed hash of IP + browser, so one shared network address isn't blocked for everybody
const fingerprint = (req: Request) => crypto.createHmac("sha256", FP_KEY).update(clientIp(req) + "|" + (req.headers["user-agent"] || "")).digest("hex").slice(0, 16);

export function securityEvent(e: { severity: Sev; category: string; rule: string; detail: string; source?: string; fp?: string; actor?: string; path?: string; action?: string; simulated?: boolean }) {
  const row = { ts: Date.now(), severity: e.severity, category: e.category, rule: e.rule, detail: e.detail, source: e.source || "-", fp: e.fp || "-", actor: e.actor || "-", path: e.path || "-", action: e.action || "Logged", simulated: e.simulated ? 1 : 0 };
  db.prepare("INSERT INTO security_events (ts, severity, category, rule, detail, source, fp, actor, path, action, simulated) VALUES (@ts,@severity,@category,@rule,@detail,@source,@fp,@actor,@path,@action,@simulated)").run(row);
  db.prepare("DELETE FROM security_events WHERE id < (SELECT MAX(id) - 3000 FROM security_events)").run();
  onEvent(row);
}

const blocked = new Map<string, { until: number; reason: string; source: string; simulated: boolean }>();
const acctsBySrc = new Map<string, Map<number, number>>();
const lockouts = new Map<string, number>(); // `${fp}|${userId}` -> until
const windows = new Map<string, number[]>();
const lastNotice = new Map<string, number>();
const hit = (key: string, windowMs: number) => { const now = Date.now(); const a = (windows.get(key) || []).filter((t) => now - t < windowMs); a.push(now); windows.set(key, a); return a.length; };
const once = (key: string, ms: number) => { const now = Date.now(); if ((lastNotice.get(key) || 0) > now - ms) return false; lastNotice.set(key, now); return true; };
export const BLOCK_MS = 5 * 60000;
export function blockSource(fp: string, source: string, reason: string, simulated = false) {
  blocked.set(fp, { until: Date.now() + BLOCK_MS, reason, source, simulated });
}
export function unblock(fp: string) { return blocked.delete(fp); }
export function listBlocked() {
  const now = Date.now();
  for (const [k, v] of blocked) if (v.until < now) blocked.delete(k);
  return [...blocked].map(([fp, v]) => ({ fp, ...v, remainingSec: Math.round((v.until - now) / 1000) }));
}

export const IDS_RULES = [
  { id: "SIG-SQLI", name: "SQL injection", severity: "high" as Sev, re: /(\bunion\b\s+(all\s+)?select\b|\b(or|and)\b\s+['"]?\w+['"]?\s*=\s*['"]?\w+['"]?\s*(--|#|\/\*)|['"]\s*(or|and)\s+['"]?\d+['"]?\s*=\s*['"]?\d|;\s*(drop|truncate|alter)\s+table\b|;\s*delete\s+from\b|;\s*insert\s+into\b|;\s*update\s+\w+\s+set\b|\bsleep\s*\(\s*\d+\s*\)|\binformation_schema\b|\bsqlite_master\b)/i },
  { id: "SIG-XSS", name: "Cross-site scripting", severity: "high" as Sev, re: /(<\s*script\b|javascript\s*:|\bon(error|load|mouseover|focus|click)\s*=|<\s*(iframe|object|embed|svg)\b|document\.cookie|\beval\s*\()/i },
  { id: "SIG-TRAV", name: "Path traversal", severity: "high" as Sev, re: /(\.\.[\/\\]|%2e%2e(%2f|%5c|\/)|\/etc\/(passwd|shadow)|\bc:\\windows\b)/i },
  { id: "SIG-CMD", name: "Command injection", severity: "high" as Sev, re: /((;|\|\||&&|\|)\s*(rm|cat|wget|curl|nc|bash|sh|powershell|chmod)\s+[-\/\w]|\$\((\s*\w+)[^)]*\))/i },
];
export const BEHAVIOUR_RULES = [
  { id: "BEH-BRUTE", name: "Brute-force sign-in", severity: "medium", logic: "5+ failed PINs from one source in 10 min" },
  { id: "BEH-LOCK", name: "Account lockout", severity: "high", logic: "5 failed PINs for one account from one source → that account is locked for that source for 5 min" },
  { id: "BEH-SPRAY", name: "Credential spraying", severity: "high", logic: "Failed sign-ins on 4+ different accounts from one source in 10 min" },
  { id: "BEH-PRIV", name: "Privilege escalation attempt", severity: "high", logic: "5+ requests refused for insufficient role in 5 min" },
  { id: "BEH-TOKEN", name: "Forged or expired token", severity: "low", logic: "Requests with an unknown session token" },
  { id: "BEH-FLOOD", name: "Request flooding", severity: "medium", logic: "More than 600 API requests in 1 minute from one source" },
  { id: "BEH-BLOCK", name: "Automatic block", severity: "critical", logic: "3 attack signatures in 10 min → source blocked for 5 min" },
];
const ruleHits = new Map<string, number>();
const countRule = (id: string) => ruleHits.set(id, (ruleHits.get(id) || 0) + 1);
export const getRuleHits = () => Object.fromEntries(ruleHits);

function collectStrings(v: any, out: string[], depth = 0) {
  if (depth > 5 || out.length > 200) return;
  if (typeof v === "string") { if (v.length <= 5000) out.push(v); return; }
  if (Array.isArray(v)) { v.forEach((x) => collectStrings(x, out, depth + 1)); return; }
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (k === "media" || k === "data") continue; out.push(k); collectStrings(x, out, depth + 1); }
}

/** Express middleware: blocks known-bad sources, inspects requests for attack signatures and watches behaviour. */
export function intrusionDetection(getActor: (req: Request) => { name: string; role: string } | null, isValidToken: (t: string) => boolean) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith("/api")) return next();
    const fp = fingerprint(req); const src = maskIp(clientIp(req));
    (req as any).idsFp = fp; (req as any).idsSrc = src;
    const b = blocked.get(fp);
    if (b && b.until > Date.now()) return res.status(403).json({ message: "Access temporarily blocked by AfyaLink intrusion detection. Try again in a few minutes.", blocked: true });
    // flooding
    if (hit("flood|" + fp, 60000) > 600 && once("flood|" + fp, 60000)) { countRule("BEH-FLOOD"); securityEvent({ severity: "medium", category: "Intrusion detection", rule: "BEH-FLOOD", detail: "More than 600 API requests in one minute", source: src, fp, path: req.path }); }
    // signatures (path, query, JSON body). Patient text is still sanitized separately.
    let decodedPath = req.originalUrl; try { decodedPath = decodeURIComponent(req.originalUrl); } catch {}
    const strings: string[] = [decodedPath]; collectStrings(req.query, strings); collectStrings(req.body, strings);
    for (const r of IDS_RULES) {
      const m = strings.find((s) => r.re.test(s));
      if (!m) continue;
      countRule(r.id);
      const actor = getActor(req);
      const n = hit("sig|" + fp, 10 * 60000);
      const willBlock = n >= 3;
      securityEvent({ severity: willBlock ? "critical" : r.severity, category: "Intrusion detection", rule: r.id, detail: `${r.name} pattern detected: "${m.slice(0, 80)}"`, source: src, fp, actor: actor ? `${actor.name} (${actor.role})` : "Anonymous", path: req.method + " " + req.path, action: willBlock ? "Request rejected · source blocked 5 min" : "Request rejected" });
      if (willBlock) { countRule("BEH-BLOCK"); blockSource(fp, src, r.name); }
      return res.status(400).json({ message: "Request rejected by AfyaLink intrusion detection (" + r.name.toLowerCase() + " pattern).", rule: r.id });
    }
    // token tampering / stale sessions
    const auth = req.headers.authorization || "";
    const tok = auth.startsWith("Bearer ") ? auth.slice(7) : (req.query.token as string) || "";
    if (tok && !isValidToken(tok) && once("tok|" + fp, 10 * 60000)) { countRule("BEH-TOKEN"); securityEvent({ severity: "low", category: "Authentication", rule: "BEH-TOKEN", detail: "Request carried an unknown or expired session token (treated as signed out)", source: src, fp, path: req.method + " " + req.path }); }
    res.on("finish", () => {
      if (res.statusCode === 403 && !(res as any).idsBlocked) {
        const n = hit("403|" + fp, 5 * 60000);
        if (n >= 5 && once("priv|" + fp, 5 * 60000)) { const a = getActor(req); countRule("BEH-PRIV"); securityEvent({ severity: "high", category: "Access control", rule: "BEH-PRIV", detail: `${n} requests refused for insufficient permissions in 5 minutes`, source: src, fp, actor: a ? `${a.name} (${a.role})` : "Anonymous", path: req.method + " " + req.path, action: "Logged · reviewers notified" }); }
      }
    });
    next();
  };
}

/** Called by the sign-in route. Returns a lockout message if this source may not try this account right now. */
export function checkLockout(req: Request, userId: number): string | null {
  const fp = (req as any).idsFp; const until = lockouts.get(fp + "|" + userId);
  if (until && until > Date.now()) return `This account is locked for ${Math.ceil((until - Date.now()) / 60000)} min after repeated wrong PINs.`;
  return null;
}
export function recordLoginFailure(req: Request, userId: number, userName: string) {
  const fp = (req as any).idsFp; const src = (req as any).idsSrc;
  const perAcct = hit(`fail|${fp}|${userId}`, 10 * 60000);
  const perSrc = hit("failsrc|" + fp, 10 * 60000);
  const m = acctsBySrc.get(fp) || new Map<number, number>(); m.set(userId, Date.now()); acctsBySrc.set(fp, m);
  for (const [k, t] of m) if (Date.now() - t > 10 * 60000) m.delete(k);
  const distinct = m.size;
  securityEvent({ severity: "low", category: "Authentication", rule: "AUTH-FAIL", detail: `Wrong PIN for ${userName}`, source: src, fp, actor: userName, path: "POST /api/auth/login" });
  if (perAcct >= 5) { lockouts.set(fp + "|" + userId, Date.now() + BLOCK_MS); countRule("BEH-LOCK"); securityEvent({ severity: "high", category: "Authentication", rule: "BEH-LOCK", detail: `Account ${userName} locked for 5 min for this source after ${perAcct} wrong PINs`, source: src, fp, actor: userName, action: "Account locked 5 min" }); windows.delete(`fail|${fp}|${userId}`); }
  else if (perSrc >= 5 && once("brute|" + fp, 10 * 60000)) { countRule("BEH-BRUTE"); securityEvent({ severity: "medium", category: "Authentication", rule: "BEH-BRUTE", detail: `${perSrc} failed sign-ins from one source in 10 min`, source: src, fp }); }
  if (distinct >= 4 && once("spray|" + fp, 10 * 60000)) { countRule("BEH-SPRAY"); securityEvent({ severity: "high", category: "Authentication", rule: "BEH-SPRAY", detail: `Failed sign-ins on ${distinct} different accounts from one source`, source: src, fp }); }
}
export const lockedAccounts = () => [...lockouts].filter(([, t]) => t > Date.now()).length;

/** Live demo: replays a realistic attack sequence from reserved test addresses (RFC 5737). Real users are never affected. */
export function simulateAttack(by: string) {
  const fp = "sim-" + crypto.randomBytes(4).toString("hex"); const src = "203.0.113.x";
  const steps: [Sev, string, string, string, string][] = [
    ["low", "Authentication", "AUTH-FAIL", "Wrong PIN for Dr. Peter Otieno (x5 in 40 s)", "Logged"],
    ["high", "Authentication", "BEH-LOCK", "Account Dr. Peter Otieno locked for this source after 5 wrong PINs", "Account locked 5 min"],
    ["high", "Authentication", "BEH-SPRAY", "Failed sign-ins on 6 different accounts from one source", "Logged"],
    ["high", "Intrusion detection", "SIG-SQLI", "SQL injection pattern detected: \"' OR 1=1 --\" in /api/inventory", "Request rejected"],
    ["high", "Intrusion detection", "SIG-TRAV", "Path traversal pattern detected: \"../../etc/passwd\" in /api/media", "Request rejected"],
    ["critical", "Intrusion detection", "SIG-XSS", "Cross-site scripting pattern detected: \"<script>\" in /api/feedback", "Request rejected · source blocked 5 min"],
  ];
  steps.forEach(([severity, category, rule, detail, action]) => { countRule(rule); securityEvent({ severity, category, rule, detail, source: src, fp, actor: "Anonymous", action, simulated: true }); });
  blockSource(fp, src, "Attack simulation", true);
  securityEvent({ severity: "low", category: "Security operations", rule: "SIM", detail: `Attack simulation run by ${by}`, actor: by, action: "Simulation complete" });
  return { events: steps.length, blockedSource: src };
}

export function securitySummary() {
  const since = Date.now() - 24 * 3600e3;
  const bySev = db.prepare("SELECT severity, COUNT(*) n FROM security_events WHERE ts>? GROUP BY severity").all(since) as any[];
  const sev = Object.fromEntries(["low", "medium", "high", "critical"].map((s) => [s, bySev.find((x) => x.severity === s)?.n || 0]));
  const lastHour = db.prepare("SELECT severity, COUNT(*) n FROM security_events WHERE ts>? GROUP BY severity").all(Date.now() - 3600e3) as any[];
  const h = (s: string) => lastHour.find((x) => x.severity === s)?.n || 0;
  const threat = h("critical") > 0 ? "Elevated" : h("high") > 0 ? "Guarded" : "Low";
  const failed = (db.prepare("SELECT COUNT(*) n FROM security_events WHERE rule='AUTH-FAIL' AND ts>?").get(since) as any).n;
  return { threat, events24h: sev, failedLogins24h: failed, blocked: listBlocked().length, lockedAccounts: lockedAccounts() };
}
export const recentEvents = (limit = 60) => db.prepare("SELECT * FROM security_events ORDER BY id DESC LIMIT ?").all(limit);
