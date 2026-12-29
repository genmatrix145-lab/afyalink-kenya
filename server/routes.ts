import type { Express, Request, Response, NextFunction } from "express";
import type { Server } from "node:http";
import crypto from "node:crypto";
import { z } from "zod";
import { db, seedIfEmpty, hashPin, HOSPITALS, ASSESS_CATS, DAY, dayStr, COUNTIES, DISEASES } from "./db";
import { news2, forecastItems, redistribution, outbreaks, sentiment, triage, understandText, SYMPTOMS } from "./ai";

type User = { id: number; name: string; role: string; hospital_id: number | null; department: string; title: string; patient_id: number | null };
const sessions = new Map<string, { userId: number; exp: number }>();
const SESSION_MS = 8 * 3600e3;
const hName = (id: number | null) => (id ? HOSPITALS.find((h) => h[0] === id)?.[2] ?? "" : "National");

// ---------------- Real-time (SSE) ----------------
const clients = new Set<{ res: Response; userId: number | null }>();
function broadcast(topic: string, payload: any = {}) {
  const msg = `event: change\ndata: ${JSON.stringify({ topic, ...payload })}\n\n`;
  for (const c of clients) c.res.write(msg);
}
function sendTo(userId: number, event: string, data: any) {
  for (const c of clients) if (c.userId === userId) c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// ---------------- Tamper-evident audit log (hash chain) ----------------
function audit(u: User | null, action: string, detail: any) {
  const prev = (db.prepare("SELECT hash FROM audit ORDER BY id DESC LIMIT 1").get() as any)?.hash || "GENESIS";
  const ts = Date.now();
  const actor = u?.name || "Public visitor";
  const role = u?.role || "public";
  const d = JSON.stringify(detail);
  const hash = crypto.createHash("sha256").update(prev + actor + role + action + d + ts).digest("hex");
  db.prepare("INSERT INTO audit (actor, role, action, detail, ts, prev_hash, hash) VALUES (?,?,?,?,?,?,?)").run(actor, role, action, d, ts, prev, hash);
}
function activity(hid: number | null, kind: string, message: string, actor = "System", severity = "info") {
  db.prepare("INSERT INTO activity (hospital_id, kind, message, actor, severity, ts) VALUES (?,?,?,?,?,?)").run(hid, kind, message, actor, severity, Date.now());
  broadcast("activity", { hospitalId: hid });
}

// Only allow inert media formats (no SVG/HTML) to prevent stored XSS
const SAFE_MIME = /^(image\/(png|jpeg|webp|gif)|audio\/(webm|ogg|mpeg|mp4|wav)|video\/(webm|mp4))$/;

// ---------------- Auth middleware ----------------
function getUser(req: Request): User | null {
  const h = req.headers.authorization || "";
  const tok = h.startsWith("Bearer ") ? h.slice(7) : (req.query.token as string) || "";
  const s = sessions.get(tok);
  if (!s || s.exp < Date.now()) return null;
  s.exp = Date.now() + SESSION_MS;
  return db.prepare("SELECT id, name, role, hospital_id, department, title, patient_id FROM users WHERE id=?").get(s.userId) as User;
}
const need = (...roles: string[]) => (req: Request, res: Response, next: NextFunction) => {
  const u = getUser(req);
  if (!u) return res.status(401).json({ message: "Please sign in" });
  if (roles.length && !roles.includes(u.role)) return res.status(403).json({ message: "Your role is not permitted to do this" });
  (req as any).user = u; next();
};
// staff can only change their own hospital's records; officers are national
const canManage = (u: User, hid: number) => u.role === "officer" || u.hospital_id === hid;

const loginAttempts = new Map<string, number[]>();
const maskName = (n: string) => n.split(" ").map((p) => p[0] + ".").join(" ");

function parse<T>(schema: z.ZodType<T>, body: any, res: Response): T | null {
  const r = schema.safeParse(body);
  if (!r.success) { res.status(400).json({ message: "Invalid input: " + r.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ") }); return null; }
  return r.data;
}
const clean = (s: string) => s.replace(/[<>]/g, "").trim();

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  seedIfEmpty();

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "geolocation=(), camera=(self), microphone=(self)");
    next();
  });

  // ---------- auth ----------
  app.get("/api/auth/accounts", (_req, res) => {
    const rows = db.prepare("SELECT id, name, role, hospital_id, title, department FROM users ORDER BY CASE role WHEN 'patient' THEN 0 WHEN 'doctor' THEN 1 WHEN 'nurse' THEN 2 WHEN 'admin' THEN 3 ELSE 4 END, id").all() as any[];
    res.json(rows.map((r) => ({ ...r, hospital: hName(r.hospital_id) })));
  });
  app.post("/api/auth/login", (req, res) => {
    const ip = req.ip || "x";
    const now = Date.now();
    const att = (loginAttempts.get(ip) || []).filter((t) => now - t < 60000);
    if (att.length >= 6) return res.status(429).json({ message: "Too many attempts. Wait one minute." });
    att.push(now); loginAttempts.set(ip, att);
    const b = parse(z.object({ userId: z.number().int(), pin: z.string().min(4).max(8) }), req.body, res); if (!b) return;
    const u = db.prepare("SELECT * FROM users WHERE id=?").get(b.userId) as any;
    if (!u || !crypto.timingSafeEqual(Buffer.from(hashPin(b.pin, u.salt), "hex"), Buffer.from(u.pin_hash, "hex"))) {
      audit(null, "login_failed", { userId: b.userId });
      return res.status(401).json({ message: "Incorrect PIN" });
    }
    const token = crypto.randomBytes(24).toString("hex");
    sessions.set(token, { userId: u.id, exp: now + SESSION_MS });
    audit(u, "login", { hospital: hName(u.hospital_id) });
    const { pin_hash, salt, ...safe } = u;
    res.json({ token, user: { ...safe, hospital: hName(u.hospital_id) } });
  });
  app.post("/api/auth/logout", (req, res) => { const t = (req.headers.authorization || "").slice(7); sessions.delete(t); res.json({ ok: true }); });

  // ---------- realtime stream ----------
  app.get("/api/stream", (req, res) => {
    const u = getUser(req);
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write(`event: hello\ndata: {"ok":true}\n\n`);
    const c = { res, userId: u?.id ?? null };
    clients.add(c);
    const ka = setInterval(() => res.write(": ka\n\n"), 15000);
    req.on("close", () => { clearInterval(ka); clients.delete(c); });
  });

  // ---------- national overview ----------
  app.get("/api/overview", (_req, res) => {
    const items = forecastItems();
    const hospitals = HOSPITALS.map((h) => {
      const id = h[0];
      const its = items.filter((i) => i.hospital_id === id);
      const fb = db.prepare("SELECT AVG(hospital_rating) r, AVG(doctor_rating) d, COUNT(*) n FROM feedback WHERE hospital_id=?").get(id) as any;
      const ass = db.prepare("SELECT overall, date FROM assessments WHERE hospital_id=? ORDER BY date DESC LIMIT 1").get(id) as any;
      const pats = db.prepare("SELECT COUNT(*) n FROM patients WHERE hospital_id=? AND status='admitted'").get(id) as any;
      const q = db.prepare("SELECT COUNT(*) n FROM queue WHERE hospital_id=? AND status='waiting'").get(id) as any;
      const svc = db.prepare("SELECT SUM(available) a, COUNT(*) n FROM services WHERE hospital_id=?").get(id) as any;
      const beds = its.find((i) => i.name === "Hospital beds");
      const occ = Math.min(0.98, 0.55 + ((id * 37) % 40) / 100 + pats.n / 400);
      return {
        id, name: h[1], short: h[2], county: h[3], level: h[4], beds: h[5], lat: h[6], lng: h[7], rural: !!h[8], phone: h[9],
        rating: fb.r ? Math.round(fb.r * 10) / 10 : null, doctorRating: fb.d ? Math.round(fb.d * 10) / 10 : null, reviews: fb.n,
        assessment: ass?.overall ?? null, assessedOn: ass?.date ?? null,
        stockouts: its.filter((i) => i.status === "Stock-out").length, critical: its.filter((i) => i.status === "Critical").length,
        equipmentDown: its.filter((i) => i.category === "Equipment").reduce((a, i) => a + (i.quantity - i.functional), 0),
        anomalies: its.filter((i) => i.anomaly).length, waiting: q.n, servicesAvailable: svc.a, servicesTotal: svc.n,
        occupancy: Math.round(occ * 100), bedsFunctional: beds?.functional ?? h[5],
      };
    });
    const ob = outbreaks();
    res.json({
      hospitals,
      totals: {
        stockouts: hospitals.reduce((a, h) => a + h.stockouts, 0), critical: hospitals.reduce((a, h) => a + h.critical, 0),
        outbreakAlerts: ob.filter((o) => o.level === "Alert").length, watch: ob.filter((o) => o.level === "Watch").length,
        avgRating: Math.round((hospitals.reduce((a, h) => a + (h.rating || 0), 0) / hospitals.length) * 10) / 10,
        avgAssessment: Math.round(hospitals.reduce((a, h) => a + (h.assessment || 0), 0) / hospitals.length),
        anomalies: hospitals.reduce((a, h) => a + h.anomalies, 0),
      },
      alerts: ob.filter((o) => o.level !== "Normal").slice(0, 6).map(({ series, forecast, ...o }) => o),
      generatedAt: Date.now(),
    });
  });

  // ---------- hospitals & services ----------
  app.get("/api/hospitals/:id", (req, res) => {
    const id = Number(req.params.id);
    const h = HOSPITALS.find((x) => x[0] === id); if (!h) return res.status(404).json({ message: "Not found" });
    const services = db.prepare("SELECT * FROM services WHERE hospital_id=? ORDER BY department, name").all(id);
    const doctors = db.prepare("SELECT u.id, u.name, u.department, u.title, AVG(f.doctor_rating) rating, COUNT(f.id) reviews FROM users u LEFT JOIN feedback f ON f.doctor_id=u.id WHERE u.hospital_id=? AND u.role IN ('doctor','nurse') GROUP BY u.id").all(id);
    res.json({ id, name: h[1], short: h[2], county: h[3], level: h[4], beds: h[5], phone: h[9], rural: !!h[8], services, doctors });
  });
  app.get("/api/services", (_req, res) => {
    res.json(db.prepare("SELECT s.*, s.hospital_id hid FROM services s ORDER BY name").all().map((s: any) => ({ ...s, hospital: hName(s.hospital_id) })));
  });
  const svcSchema = z.object({ hospital_id: z.number().int(), name: z.string().min(2).max(80), department: z.string().min(2).max(40), description: z.string().max(400).default(""), cost: z.number().int().min(0).max(1e7), sha_covered: z.number().int().min(0).max(1), available: z.number().int().min(0).max(1), hours: z.string().max(40).default("") });
  app.post("/api/services", need("admin", "officer"), (req, res) => {
    const u = (req as any).user; const b = parse(svcSchema, req.body, res); if (!b) return;
    if (!canManage(u, b.hospital_id)) return res.status(403).json({ message: "You can only manage your own hospital" });
    const r = db.prepare("INSERT INTO services (hospital_id, name, department, description, cost, sha_covered, available, hours) VALUES (?,?,?,?,?,?,?,?)").run(b.hospital_id, clean(b.name), clean(b.department), clean(b.description), b.cost, b.sha_covered, b.available, clean(b.hours));
    audit(u, "service_added", b); activity(b.hospital_id, "service", `New service added: ${b.name}`, u.name);
    broadcast("services"); res.json({ id: r.lastInsertRowid });
  });
  app.patch("/api/services/:id", need("admin", "officer", "doctor", "nurse"), (req, res) => {
    const u = (req as any).user; const s = db.prepare("SELECT * FROM services WHERE id=?").get(Number(req.params.id)) as any;
    if (!s) return res.status(404).json({ message: "Not found" });
    if (!canManage(u, s.hospital_id)) return res.status(403).json({ message: "You can only manage your own hospital" });
    const b = parse(z.object({ available: z.number().int().min(0).max(1) }), req.body, res); if (!b) return;
    db.prepare("UPDATE services SET available=? WHERE id=?").run(b.available, s.id);
    audit(u, "service_status", { id: s.id, available: b.available });
    activity(s.hospital_id, "service", `${s.name} is now ${b.available ? "AVAILABLE" : "UNAVAILABLE"}`, u.name, b.available ? "info" : "warning");
    broadcast("services"); res.json({ ok: true });
  });
  app.delete("/api/services/:id", need("admin", "officer"), (req, res) => {
    const u = (req as any).user; const s = db.prepare("SELECT * FROM services WHERE id=?").get(Number(req.params.id)) as any;
    if (!s || !canManage(u, s.hospital_id)) return res.status(403).json({ message: "Not permitted" });
    db.prepare("DELETE FROM services WHERE id=?").run(s.id);
    audit(u, "service_removed", { id: s.id, name: s.name }); activity(s.hospital_id, "service", `Service removed: ${s.name}`, u.name, "warning");
    broadcast("services"); res.json({ ok: true });
  });

  // ---------- inventory ----------
  app.get("/api/inventory", (req, res) => {
    const hid = req.query.hospitalId ? Number(req.query.hospitalId) : undefined;
    res.json(forecastItems(hid).map((i: any) => ({ ...i, hospital: hName(i.hospital_id) })));
  });
  app.get("/api/redistribution", (_req, res) => res.json(redistribution().map((r) => ({ ...r, to: hName(r.toId), from: hName(r.fromId) }))));
  app.get("/api/inventory/:id/tx", (req, res) => {
    res.json(db.prepare("SELECT * FROM inv_tx WHERE item_id=? ORDER BY ts DESC LIMIT 40").all(Number(req.params.id)));
  });
  const itemSchema = z.object({ hospital_id: z.number().int(), name: z.string().min(2).max(80), category: z.enum(["Medicine", "Vaccine", "Diagnostic kit", "Supply", "Equipment"]), unit: z.string().min(1).max(20), quantity: z.number().int().min(0).max(1e7), functional: z.number().int().min(0).nullable().optional(), reorder_level: z.number().int().min(0), unit_cost: z.number().int().min(0), funded_by: z.string().min(2).max(60), expiry: z.string().max(10).nullable().optional() });
  app.post("/api/inventory", need("admin", "officer", "nurse"), (req, res) => {
    const u = (req as any).user; const b = parse(itemSchema, req.body, res); if (!b) return;
    if (!canManage(u, b.hospital_id)) return res.status(403).json({ message: "You can only manage your own hospital" });
    const r = db.prepare("INSERT INTO inventory (hospital_id, name, category, unit, quantity, functional, reorder_level, unit_cost, funded_by, expiry, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(b.hospital_id, clean(b.name), b.category, clean(b.unit), b.quantity, b.category === "Equipment" ? (b.functional ?? b.quantity) : null, b.reorder_level, b.unit_cost, clean(b.funded_by), b.expiry || null, Date.now());
    if (b.quantity) db.prepare("INSERT INTO inv_tx (item_id, hospital_id, type, qty, note, actor, day, ts) VALUES (?,?,?,?,?,?,?,?)").run(r.lastInsertRowid, b.hospital_id, "received", b.quantity, "Opening stock", u.name, dayStr(new Date()), Date.now());
    audit(u, "item_added", b); activity(b.hospital_id, "inventory", `Added to register: ${b.quantity} ${b.unit} of ${b.name} (${b.funded_by})`, u.name);
    broadcast("inventory"); res.json({ id: r.lastInsertRowid });
  });
  app.post("/api/inventory/:id/tx", need("admin", "officer", "nurse", "doctor"), (req, res) => {
    const u = (req as any).user; const it = db.prepare("SELECT * FROM inventory WHERE id=?").get(Number(req.params.id)) as any;
    if (!it) return res.status(404).json({ message: "Not found" });
    if (!canManage(u, it.hospital_id)) return res.status(403).json({ message: "You can only manage your own hospital" });
    const b = parse(z.object({ type: z.enum(["received", "dispensed", "expired", "transferred", "broken", "repaired"]), qty: z.number().int().min(1).max(1e6), note: z.string().max(200).default("") }), req.body, res); if (!b) return;
    if (it.category === "Equipment") {
      let f = it.functional, q = it.quantity;
      if (b.type === "received") { q += b.qty; f += b.qty; } else if (b.type === "broken") f = Math.max(0, f - b.qty); else if (b.type === "repaired") f = Math.min(q, f + b.qty); else if (b.type === "transferred") { q = Math.max(0, q - b.qty); f = Math.min(f, q); }
      db.prepare("UPDATE inventory SET quantity=?, functional=?, updated_at=? WHERE id=?").run(q, f, Date.now(), it.id);
    } else {
      const delta = b.type === "received" ? b.qty : -b.qty;
      if (delta < 0 && it.quantity + delta < 0) return res.status(400).json({ message: `Only ${it.quantity} ${it.unit} in stock` });
      db.prepare("UPDATE inventory SET quantity=quantity+?, updated_at=? WHERE id=?").run(delta, Date.now(), it.id);
    }
    db.prepare("INSERT INTO inv_tx (item_id, hospital_id, type, qty, note, actor, day, ts) VALUES (?,?,?,?,?,?,?,?)").run(it.id, it.hospital_id, b.type, b.qty, clean(b.note), u.name, dayStr(new Date()), Date.now());
    audit(u, "stock_" + b.type, { item: it.name, qty: b.qty, hospital: hName(it.hospital_id) });
    activity(it.hospital_id, "inventory", `${b.type[0].toUpperCase() + b.type.slice(1)}: ${b.qty} ${it.unit} of ${it.name}${b.note ? " — " + clean(b.note) : ""}`, u.name, b.type === "expired" || b.type === "broken" ? "warning" : "info");
    broadcast("inventory"); res.json({ ok: true });
  });
  app.delete("/api/inventory/:id", need("admin", "officer"), (req, res) => {
    const u = (req as any).user; const it = db.prepare("SELECT * FROM inventory WHERE id=?").get(Number(req.params.id)) as any;
    if (!it || !canManage(u, it.hospital_id)) return res.status(403).json({ message: "Not permitted" });
    db.prepare("DELETE FROM inv_tx WHERE item_id=?").run(it.id); db.prepare("DELETE FROM inventory WHERE id=?").run(it.id);
    audit(u, "item_removed", { name: it.name, hospital: hName(it.hospital_id) }); activity(it.hospital_id, "inventory", `Removed from register: ${it.name}`, u.name, "warning");
    broadcast("inventory"); res.json({ ok: true });
  });

  // ---------- funding & usage transparency ----------
  app.get("/api/funding", (req, res) => {
    const hid = req.query.hospitalId ? Number(req.query.hospitalId) : undefined;
    const funds = (hid ? db.prepare("SELECT * FROM funds WHERE hospital_id=?").all(hid) : db.prepare("SELECT * FROM funds").all()) as any[];
    const usage = db.prepare(`SELECT i.name, i.category, i.funded_by, i.unit, i.unit_cost, i.hospital_id, SUM(CASE WHEN t.type='received' THEN t.qty ELSE 0 END) received, SUM(CASE WHEN t.type='dispensed' THEN t.qty ELSE 0 END) used, SUM(CASE WHEN t.type='expired' THEN t.qty ELSE 0 END) wasted, SUM(CASE WHEN t.type='transferred' THEN t.qty ELSE 0 END) transferred, i.quantity balance FROM inventory i LEFT JOIN inv_tx t ON t.item_id=i.id ${hid ? "WHERE i.hospital_id=" + hid : ""} GROUP BY i.id`).all() as any[];
    const items = forecastItems(hid);
    const anomalies = items.filter((i: any) => i.anomaly).map((i: any) => ({ hospital: hName(i.hospital_id), name: i.name, ...i.anomaly }));
    res.json({ funds: funds.map((f) => ({ ...f, hospital: hName(f.hospital_id) })), usage: usage.map((u) => ({ ...u, hospital: hName(u.hospital_id), value: u.used * u.unit_cost, wastedValue: u.wasted * u.unit_cost })), anomalies });
  });

  // ---------- activity feed ----------
  app.get("/api/activity", (req, res) => {
    const hid = req.query.hospitalId ? Number(req.query.hospitalId) : undefined;
    const rows = (hid ? db.prepare("SELECT * FROM activity WHERE hospital_id=? ORDER BY id DESC LIMIT 60").all(hid) : db.prepare("SELECT * FROM activity ORDER BY id DESC LIMIT 60").all()) as any[];
    res.json(rows.map((r) => ({ ...r, hospital: hName(r.hospital_id) })));
  });

  // ---------- IoT patient monitoring ----------
  app.get("/api/monitor/:hid", (req, res) => {
    const hid = Number(req.params.hid);
    const u = getUser(req);
    const staff = u && (u.role === "officer" || (["doctor", "nurse", "admin"].includes(u.role) && u.hospital_id === hid));
    const pats = db.prepare("SELECT * FROM patients WHERE hospital_id=? AND status='admitted'").all(hid) as any[];
    const out = pats.map((p) => {
      const v = db.prepare("SELECT * FROM vitals WHERE patient_id=? ORDER BY ts DESC LIMIT 24").all(p.id).reverse() as any[];
      const last = v[v.length - 1];
      const n = last ? news2(last) : null;
      return { id: p.id, name: staff ? p.name : maskName(p.name), age: p.age, sex: p.sex, ward: p.ward, bed: p.bed, condition: staff ? p.condition : "Restricted", news: n, last, series: staff ? v : [], deviceId: "IoT-MON-" + String(p.id).padStart(4, "0") };
    });
    const q = db.prepare("SELECT * FROM queue WHERE hospital_id=? ORDER BY arrived_at DESC LIMIT 25").all(hid) as any[];
    const waiting = q.filter((x) => x.status === "waiting");
    res.json({ restricted: !staff, patients: out, queue: q, avgWaitMin: waiting.length ? Math.round(waiting.reduce((a, x) => a + (Date.now() - x.arrived_at), 0) / waiting.length / 60000) : 0 });
  });
  app.post("/api/patients/:id/discharge", need("doctor", "nurse", "admin"), (req, res) => {
    const u = (req as any).user; const p = db.prepare("SELECT * FROM patients WHERE id=?").get(Number(req.params.id)) as any;
    if (!p || p.hospital_id !== u.hospital_id) return res.status(403).json({ message: "Not permitted" });
    db.prepare("UPDATE patients SET status='discharged' WHERE id=?").run(p.id);
    audit(u, "patient_discharged", { patient: p.id }); activity(p.hospital_id, "patient", `Patient in bed ${p.bed} discharged from ${p.ward}`, u.name);
    broadcast("vitals"); res.json({ ok: true });
  });
  app.post("/api/queue", (req, res) => {
    const b = parse(z.object({ hospital_id: z.number().int(), service: z.string().min(2).max(40), triage: z.enum(["Green", "Yellow", "Red"]).default("Green") }), req.body, res); if (!b) return;
    const ticket = "Q" + Math.floor(100 + Math.random() * 900);
    db.prepare("INSERT INTO queue (hospital_id, ticket, service, triage, status, arrived_at) VALUES (?,?,?,?,?,?)").run(b.hospital_id, ticket, clean(b.service), b.triage, "waiting", Date.now());
    activity(b.hospital_id, "queue", `Online check-in ${ticket} for ${b.service} (${b.triage})`, "Patient portal");
    broadcast("queue"); res.json({ ticket });
  });

  // ---------- disease surveillance ----------
  app.get("/api/outbreaks", (req, res) => res.json(outbreaks(req.query.county as string | undefined)));
  app.post("/api/cases", need("doctor", "nurse", "officer", "admin"), (req, res) => {
    const u = (req as any).user;
    const b = parse(z.object({ county: z.enum(COUNTIES as [string, ...string[]]), disease: z.enum(DISEASES as [string, ...string[]]), count: z.number().int().min(1).max(500) }), req.body, res); if (!b) return;
    const day = dayStr(new Date());
    const ex = db.prepare("SELECT id FROM cases WHERE county=? AND disease=? AND day=?").get(b.county, b.disease, day) as any;
    if (ex) db.prepare("UPDATE cases SET count=count+? WHERE id=?").run(b.count, ex.id); else db.prepare("INSERT INTO cases (county, disease, day, count) VALUES (?,?,?,?)").run(b.county, b.disease, day, b.count);
    audit(u, "cases_reported", b);
    activity(u.hospital_id, "surveillance", `${b.count} new ${b.disease} case(s) reported in ${b.county} (IDSR)`, u.name, "warning");
    broadcast("outbreaks"); res.json({ ok: true });
  });

  // ---------- assessments ----------
  app.get("/api/assessments", (req, res) => {
    const hid = req.query.hospitalId ? Number(req.query.hospitalId) : undefined;
    const rows = (hid ? db.prepare("SELECT * FROM assessments WHERE hospital_id=? ORDER BY date DESC").all(hid) : db.prepare("SELECT * FROM assessments ORDER BY date DESC").all()) as any[];
    res.json({ categories: ASSESS_CATS, rows: rows.map((r) => ({ ...r, scores: JSON.parse(r.scores), hospital: hName(r.hospital_id) })) });
  });
  app.post("/api/assessments", need("officer"), (req, res) => {
    const u = (req as any).user;
    const b = parse(z.object({ hospital_id: z.number().int(), scores: z.record(z.string(), z.number().min(0).max(5)), notes: z.string().max(1000), actions: z.string().max(1000) }), req.body, res); if (!b) return;
    const vals = ASSESS_CATS.map((c) => b.scores[c] ?? 0);
    const overall = Math.round((vals.reduce((a, x) => a + x, 0) / vals.length) * 20);
    db.prepare("INSERT INTO assessments (hospital_id, officer, date, scores, overall, notes, actions, status) VALUES (?,?,?,?,?,?,?,?)").run(b.hospital_id, u.name, dayStr(new Date()), JSON.stringify(b.scores), overall, clean(b.notes), clean(b.actions), "Corrective actions pending");
    audit(u, "assessment_submitted", { hospital: hName(b.hospital_id), overall });
    activity(b.hospital_id, "assessment", `MoH assessment completed: overall score ${overall}%`, u.name, overall < 60 ? "warning" : "info");
    broadcast("assessments"); res.json({ overall });
  });

  // ---------- feedback & ratings ----------
  app.get("/api/feedback", (req, res) => {
    const hid = req.query.hospitalId ? Number(req.query.hospitalId) : undefined;
    const rows = (hid ? db.prepare("SELECT f.*, u.name doctor FROM feedback f LEFT JOIN users u ON u.id=f.doctor_id WHERE f.hospital_id=? ORDER BY ts DESC").all(hid) : db.prepare("SELECT f.*, u.name doctor FROM feedback f LEFT JOIN users u ON u.id=f.doctor_id ORDER BY ts DESC LIMIT 300").all()) as any[];
    res.json(rows.map((r) => ({ ...r, hospital: hName(r.hospital_id), analysis: sentiment(r.comment) })));
  });
  app.post("/api/feedback", (req, res) => {
    const u = getUser(req);
    const b = parse(z.object({ hospital_id: z.number().int(), doctor_id: z.number().int().nullable(), service: z.string().max(80), doctor_rating: z.number().int().min(1).max(5), hospital_rating: z.number().int().min(1).max(5), comment: z.string().min(3).max(800), anonymous: z.boolean(), consent: z.literal(true) }), req.body, res); if (!b) return;
    const s = sentiment(b.comment);
    db.prepare("INSERT INTO feedback (hospital_id, doctor_id, service, doctor_rating, hospital_rating, comment, sentiment, author, ts) VALUES (?,?,?,?,?,?,?,?,?)").run(b.hospital_id, b.doctor_id, clean(b.service), b.doctor_rating, b.hospital_rating, clean(b.comment), s.score, b.anonymous || !u ? "Anonymous patient" : maskName(u.name), Date.now());
    audit(u, "feedback_submitted", { hospital: hName(b.hospital_id), rating: b.hospital_rating });
    activity(b.hospital_id, "feedback", `New ${["", "Poor", "Fair", "Good", "Very good", "Excellent"][b.hospital_rating]} rating received (${s.label.toLowerCase()} sentiment)`, "Patient", s.label === "Negative" ? "warning" : "info");
    broadcast("feedback"); res.json({ ok: true, analysis: s });
  });
  app.post("/api/feedback/:id/respond", need("admin", "doctor"), (req, res) => {
    const u = (req as any).user; const f = db.prepare("SELECT * FROM feedback WHERE id=?").get(Number(req.params.id)) as any;
    if (!f || f.hospital_id !== u.hospital_id) return res.status(403).json({ message: "Not permitted" });
    const b = parse(z.object({ response: z.string().min(2).max(500) }), req.body, res); if (!b) return;
    db.prepare("UPDATE feedback SET response=? WHERE id=?").run(`${u.title}: ${clean(b.response)}`, f.id);
    audit(u, "feedback_response", { id: f.id }); broadcast("feedback"); res.json({ ok: true });
  });

  // ---------- triage ----------
  app.get("/api/triage/symptoms", (_req, res) => res.json(SYMPTOMS));
  app.post("/api/triage", (req, res) => {
    const b = parse(z.object({ symptoms: z.array(z.string().max(60)).max(24).default([]), description: z.string().max(1000).optional(), age: z.number().min(0).max(120), county: z.string().max(40).optional() }), req.body, res); if (!b) return;
    const picked = b.symptoms.filter((s) => SYMPTOMS.includes(s));
    const nlp = b.description ? understandText(b.description) : null;
    const all = Array.from(new Set([...picked, ...(nlp?.found.map((f) => f.symptom) || [])]));
    if (!all.length) return res.status(400).json({ message: "We could not recognise any symptoms. Please describe them in more detail or select from the list." });
    // The description is analysed in memory only and never stored.
    // Safety: if the text mentions a different age, assess with the younger one (child danger rules are stricter).
    const ageUsed = nlp?.age !== undefined ? Math.min(nlp.age, b.age) : b.age;
    res.json({ ...triage(all, ageUsed, b.county), ageUsed, understood: nlp ? { found: nlp.found, negated: nlp.negated, age: nlp.age, pregnant: nlp.pregnant } : null, used: all });
  });

  // ---------- care hub: education & recovery ----------
  app.get("/api/education", (_req, res) => {
    res.json(db.prepare("SELECT e.*, u.name author, u.department FROM education e JOIN users u ON u.id=e.author_id ORDER BY ts DESC").all().map((e: any) => ({ ...e, hospital: hName(e.hospital_id) })));
  });
  app.post("/api/education", need("doctor", "nurse", "admin"), (req, res) => {
    const u = (req as any).user;
    const b = parse(z.object({ title: z.string().min(3).max(120), category: z.string().max(40), body: z.string().min(10).max(4000), audience: z.string().max(60), media_id: z.string().max(64).nullable().optional() }), req.body, res); if (!b) return;
    db.prepare("INSERT INTO education (author_id, hospital_id, title, category, body, media_id, audience, ts) VALUES (?,?,?,?,?,?,?,?)").run(u.id, u.hospital_id, clean(b.title), clean(b.category), clean(b.body), b.media_id || null, clean(b.audience), Date.now());
    audit(u, "education_posted", { title: b.title }); activity(u.hospital_id, "education", `New health lesson published: “${clean(b.title)}”`, u.name);
    broadcast("education"); res.json({ ok: true });
  });
  app.delete("/api/education/:id", need("doctor", "nurse", "admin"), (req, res) => {
    const u = (req as any).user; const e = db.prepare("SELECT * FROM education WHERE id=?").get(Number(req.params.id)) as any;
    if (!e || (e.author_id !== u.id && u.role !== "admin")) return res.status(403).json({ message: "Not permitted" });
    db.prepare("DELETE FROM education WHERE id=?").run(e.id); audit(u, "education_removed", { id: e.id }); broadcast("education"); res.json({ ok: true });
  });
  app.get("/api/patients-list", need("doctor", "nurse", "admin"), (req, res) => {
    const u = (req as any).user;
    res.json(db.prepare("SELECT id, name, hospital_id FROM users WHERE role='patient' AND hospital_id=?").all(u.hospital_id));
  });
  app.get("/api/recovery/:pid", need(), (req, res) => {
    const u = (req as any).user; const pid = Number(req.params.pid);
    const p = db.prepare("SELECT * FROM users WHERE id=? AND role='patient'").get(pid) as any;
    if (!p) return res.status(404).json({ message: "Not found" });
    if (!(u.id === pid || (["doctor", "nurse", "admin"].includes(u.role) && u.hospital_id === p.hospital_id))) return res.status(403).json({ message: "Only the patient and their care team can view this" });
    audit(u, "recovery_viewed", { patient: pid });
    res.json(db.prepare("SELECT r.*, u.name author FROM recovery r JOIN users u ON u.id=r.author_id WHERE patient_user_id=? ORDER BY ts").all(pid));
  });
  app.post("/api/recovery/:pid", need(), (req, res) => {
    const u = (req as any).user; const pid = Number(req.params.pid);
    const p = db.prepare("SELECT * FROM users WHERE id=? AND role='patient'").get(pid) as any;
    if (!p || !(u.id === pid || (["doctor", "nurse"].includes(u.role) && u.hospital_id === p.hospital_id))) return res.status(403).json({ message: "Not permitted" });
    const b = parse(z.object({ pain: z.number().int().min(0).max(10), mobility: z.number().int().min(0).max(10), adherence: z.number().int().min(0).max(10), mood: z.number().int().min(0).max(10), notes: z.string().max(600) }), req.body, res); if (!b) return;
    const pct = Math.round(((10 - b.pain) + b.mobility + b.adherence + b.mood) / 40 * 100);
    db.prepare("INSERT INTO recovery (patient_user_id, author_id, author_role, pain, mobility, adherence, mood, recovery_pct, notes, ts) VALUES (?,?,?,?,?,?,?,?,?,?)").run(pid, u.id, u.role, b.pain, b.mobility, b.adherence, b.mood, pct, clean(b.notes), Date.now());
    audit(u, "recovery_recorded", { patient: pid, pct });
    if (b.pain >= 8) activity(p.hospital_id, "patient", `Recovery alert: a patient reported severe pain (${b.pain}/10)`, "AfyaLink AI", "critical");
    broadcast("recovery", { pid }); res.json({ pct });
  });

  // ---------- messaging, voice/video notes, calls ----------
  app.get("/api/contacts", need(), (req, res) => {
    const u = (req as any).user;
    let rows: any[];
    if (u.role === "patient") rows = db.prepare("SELECT id, name, role, title, department FROM users WHERE hospital_id=? AND role IN ('doctor','nurse','admin')").all(u.hospital_id);
    else if (u.role === "officer") rows = db.prepare("SELECT id, name, role, title, department FROM users WHERE role='admin'").all();
    else rows = db.prepare("SELECT id, name, role, title, department FROM users WHERE id<>? AND (hospital_id=? OR role='officer')").all(u.id, u.hospital_id);
    const unread = db.prepare("SELECT from_id, COUNT(*) n FROM messages WHERE to_id=? AND read=0 GROUP BY from_id").all(u.id) as any[];
    res.json(rows.map((r) => ({ ...r, unread: unread.find((x) => x.from_id === r.id)?.n || 0 })));
  });
  app.get("/api/messages/:other", need(), (req, res) => {
    const u = (req as any).user; const o = Number(req.params.other);
    db.prepare("UPDATE messages SET read=1 WHERE from_id=? AND to_id=?").run(o, u.id);
    res.json(db.prepare("SELECT * FROM messages WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?) ORDER BY ts").all(u.id, o, o, u.id));
  });
  app.post("/api/messages", need(), (req, res) => {
    const u = (req as any).user;
    const b = parse(z.object({ to: z.number().int(), kind: z.enum(["text", "audio", "video", "image"]), body: z.string().max(2000).default(""), media: z.string().max(14_000_000).optional(), mime: z.string().max(60).optional() }), req.body, res); if (!b) return;
    let mediaId: string | null = null;
    if (b.media) {
      mediaId = crypto.randomUUID();
      const mime = (b.mime || "application/octet-stream").split(";")[0];
      if (!SAFE_MIME.test(mime)) return res.status(400).json({ message: "Unsupported media type" });
      db.prepare("INSERT INTO media (id, mime, data, owner, ts) VALUES (?,?,?,?,?)").run(mediaId, mime, Buffer.from(b.media, "base64"), u.id, Date.now());
    }
    db.prepare("INSERT INTO messages (from_id, to_id, kind, body, media_id, ts) VALUES (?,?,?,?,?,?)").run(u.id, b.to, b.kind, clean(b.body), mediaId, Date.now());
    audit(u, "message_sent", { to: b.to, kind: b.kind });
    sendTo(b.to, "message", { from: u.id, name: u.name, kind: b.kind }); sendTo(u.id, "message", { from: u.id });
    res.json({ ok: true, mediaId });
  });
  app.post("/api/media", need("doctor", "nurse", "admin"), (req, res) => {
    const u = (req as any).user;
    const b = parse(z.object({ media: z.string().max(14_000_000), mime: z.string().max(60) }), req.body, res); if (!b) return;
    const id = crypto.randomUUID(); const mime = b.mime.split(";")[0];
    if (!SAFE_MIME.test(mime)) return res.status(400).json({ message: "Unsupported media type" });
    db.prepare("INSERT INTO media (id, mime, data, owner, ts) VALUES (?,?,?,?,?)").run(id, mime, Buffer.from(b.media, "base64"), u.id, Date.now());
    res.json({ id });
  });
  app.get("/api/media/:id", (req, res) => {
    const m = db.prepare("SELECT * FROM media WHERE id=?").get(req.params.id) as any;
    if (!m) return res.status(404).end();
    // Education media is public; chat media only for the sender or recipient
    const isEdu = db.prepare("SELECT 1 FROM education WHERE media_id=?").get(m.id);
    if (!isEdu) {
      const u = getUser(req);
      const ok = u && (m.owner === u.id || db.prepare("SELECT 1 FROM messages WHERE media_id=? AND (from_id=? OR to_id=?)").get(m.id, u.id, u.id));
      if (!ok) return res.status(403).end();
    }
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox"); res.setHeader("Content-Disposition", "inline");
    res.setHeader("Content-Type", m.mime); res.setHeader("Cache-Control", "private, max-age=3600"); res.end(m.data);
  });
  // WebRTC signalling relay for live video/voice calls
  app.post("/api/rtc", need(), (req, res) => {
    const u = (req as any).user;
    const b = parse(z.object({ to: z.number().int(), data: z.any() }), req.body, res); if (!b) return;
    sendTo(b.to, "rtc", { from: u.id, name: u.name, data: b.data });
    if (b.data?.type === "offer") audit(u, "call_started", { to: b.to });
    res.json({ ok: true });
  });

  // ---------- trust: audit ----------
  app.get("/api/audit", need("officer", "admin"), (_req, res) => {
    res.json(db.prepare("SELECT * FROM audit ORDER BY id DESC LIMIT 80").all());
  });
  app.get("/api/audit/verify", need("officer", "admin"), (_req, res) => {
    const rows = db.prepare("SELECT * FROM audit ORDER BY id").all() as any[];
    let prev = "GENESIS"; let broken: number | null = null;
    for (const r of rows) {
      const h = crypto.createHash("sha256").update(prev + r.actor + r.role + r.action + r.detail + r.ts).digest("hex");
      if (r.prev_hash !== prev || h !== r.hash) { broken = r.id; break; }
      prev = r.hash;
    }
    res.json({ entries: rows.length, intact: broken === null, brokenAt: broken });
  });

  // ---------- IoT + operations simulator ----------
  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  setInterval(() => {
    const pats = db.prepare("SELECT * FROM patients WHERE status='admitted'").all() as any[];
    const ins = db.prepare("INSERT INTO vitals (patient_id, hr, spo2, temp, rr, sbp, ts) VALUES (?,?,?,?,?,?,?)");
    const now = Date.now();
    db.transaction(() => {
      for (const p of pats) {
        const l = db.prepare("SELECT * FROM vitals WHERE patient_id=? ORDER BY ts DESC LIMIT 1").get(p.id) as any;
        const det = p.trend > 0;
        const pull = (v: number, target: number, k = 0.15) => v + (target - v) * k;
        let hr = pull(l.hr, det ? 128 : 80) + rand(-3, 3);
        let spo2 = Math.min(100, pull(l.spo2, det ? 89 : 97, det ? 0.06 : 0.2) + rand(-0.6, 0.6));
        let temp = pull(l.temp, det ? 39.2 : 36.9, 0.08) + rand(-0.08, 0.08);
        let rr = pull(l.rr, det ? 26 : 16, 0.08) + rand(-0.8, 0.8);
        let sbp = pull(l.sbp, det ? 94 : 122, 0.08) + rand(-3, 3);
        ins.run(p.id, hr, spo2, temp, rr, sbp, now);
        const n = news2({ hr, spo2, temp, rr, sbp });
        const prevN = news2(l);
        if (n.score >= 7 && prevN.score < 7) activity(p.hospital_id, "alert", `AI early-warning: NEWS2 ${n.score} (HIGH) for ${p.ward} bed ${p.bed} — ${n.why}. Rapid response team notified.`, "AfyaLink AI", "critical");
        else if (n.score >= 5 && prevN.score < 5) activity(p.hospital_id, "alert", `AI early-warning: NEWS2 ${n.score} (MEDIUM) for ${p.ward} bed ${p.bed}. Urgent clinical review.`, "AfyaLink AI", "warning");
      }
      db.prepare("DELETE FROM vitals WHERE ts < ?").run(now - 15 * 60000);
    })();
    // reset deteriorating patients periodically so the demo cycles
    if (Math.random() < 0.01) db.prepare("UPDATE patients SET trend = 0").run();
    if (Math.random() < 0.012) db.prepare("UPDATE patients SET trend = 1 WHERE id IN (SELECT id FROM patients WHERE status='admitted' ORDER BY RANDOM() LIMIT 2)").run();
    broadcast("vitals");
  }, 5000);

  setInterval(() => {
    const now = Date.now();
    // pharmacy dispensing
    const it = db.prepare("SELECT * FROM inventory WHERE category<>'Equipment' AND quantity>0 ORDER BY RANDOM() LIMIT 1").get() as any;
    if (it) {
      const q = Math.max(1, Math.min(it.quantity, Math.round(rand(1, 6))));
      db.prepare("UPDATE inventory SET quantity=quantity-?, updated_at=? WHERE id=?").run(q, now, it.id);
      db.prepare("INSERT INTO inv_tx (item_id, hospital_id, type, qty, note, actor, day, ts) VALUES (?,?,?,?,?,?,?,?)").run(it.id, it.hospital_id, "dispensed", q, "Dispensed to patient (e-prescription)", "Pharmacy", dayStr(new Date()), now);
      activity(it.hospital_id, "inventory", `Pharmacy dispensed ${q} ${it.unit} of ${it.name}`, "Pharmacy");
      if (it.quantity - q === 0) activity(it.hospital_id, "alert", `STOCK-OUT: ${it.name} is now out of stock. Reorder raised to KEMSA.`, "AfyaLink AI", "critical");
      broadcast("inventory");
    }
    // queue movement
    const hid = 1 + Math.floor(Math.random() * 10);
    if (Math.random() < 0.6) {
      const t = "Q" + Math.floor(100 + Math.random() * 900);
      const svc = ["OPD", "Lab", "Pharmacy", "MCH", "CCC", "A&E"][Math.floor(Math.random() * 6)];
      db.prepare("INSERT INTO queue (hospital_id, ticket, service, triage, status, arrived_at) VALUES (?,?,?,?,?,?)").run(hid, t, svc, Math.random() < 0.15 ? "Red" : Math.random() < 0.4 ? "Yellow" : "Green", "waiting", now);
      activity(hid, "queue", `Patient ${t} registered at ${svc} and triaged`, "Registration desk");
    } else {
      const w = db.prepare("SELECT * FROM queue WHERE hospital_id=? AND status='waiting' ORDER BY CASE triage WHEN 'Red' THEN 0 WHEN 'Yellow' THEN 1 ELSE 2 END, arrived_at LIMIT 1").get(hid) as any;
      if (w) { db.prepare("UPDATE queue SET status='served', served_at=? WHERE id=?").run(now, w.id); activity(hid, "queue", `Patient ${w.ticket} called to ${w.service} after ${Math.round((now - w.arrived_at) / 60000)} min`, "Registration desk"); }
    }
    db.prepare("DELETE FROM queue WHERE status='served' AND served_at < ?").run(now - 6 * 3600e3);
    db.prepare("DELETE FROM activity WHERE id < (SELECT MAX(id) - 3000 FROM activity)").run();
    broadcast("queue");
  }, 12000);

  return httpServer;
}
