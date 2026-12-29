// AfyaLink Medicine Sharing Engine
// Finds hospitals that can safely supply a medicine another hospital is short of.
// Hard rule: a supplier is never asked to release stock its own patients need.
import { db, HOSPITALS } from "./db";
import { forecastItems, outbreaks } from "./ai";

const DAY = 86400000;
const dayStr = (d: Date) => d.toISOString().slice(0, 10);

// ---------- product master (generic, formulation, strength, storage) ----------
type Spec = { generic: string; form: string; strength: string; storage: string; cold: boolean; maxTransitH: number | null; critical: boolean; disease?: string[]; emergencyMin: number };
const P = (generic: string, form: string, strength: string, o: Partial<Spec> = {}): Spec => ({ generic, form, strength, storage: "Room temperature (below 25°C)", cold: false, maxTransitH: null, critical: false, emergencyMin: 0, ...o });
const COLD = { storage: "Cold chain 2–8°C", cold: true, maxTransitH: 36 };
export const PRODUCTS: Record<string, Spec> = {
  "Artemether-Lumefantrine 20/120mg": P("Artemether-Lumefantrine", "Tablet", "20/120 mg", { disease: ["Malaria"], critical: true, emergencyMin: 20 }),
  "Artemether-Lumefantrine 20/120mg dispersible": P("Artemether-Lumefantrine", "Dispersible tablet (paediatric)", "20/120 mg", { disease: ["Malaria"], critical: true }),
  "Amoxicillin 500mg capsules": P("Amoxicillin", "Capsule", "500 mg", { disease: ["Pneumonia"] }),
  "Amoxicillin 250mg/5ml suspension": P("Amoxicillin", "Oral suspension", "250 mg/5 ml", { disease: ["Pneumonia"] }),
  "Paracetamol 500mg tablets": P("Paracetamol", "Tablet", "500 mg"),
  "ORS + Zinc co-pack": P("ORS + Zinc", "Co-pack", "20.5 g + 20 mg", { disease: ["Cholera", "Acute watery diarrhoea"], critical: true, emergencyMin: 20 }),
  "Metformin 500mg tablets": P("Metformin", "Tablet", "500 mg"),
  "Amlodipine 5mg tablets": P("Amlodipine", "Tablet", "5 mg"),
  "Soluble insulin 100IU/ml": P("Insulin (soluble)", "Injection", "100 IU/ml", { storage: "Cold chain 2–8°C (tolerates <30°C for 28 days)", cold: true, maxTransitH: 72, critical: true, emergencyMin: 5 }),
  "Isophane insulin (NPH) 100IU/ml": P("Insulin (isophane/NPH)", "Injection", "100 IU/ml", { storage: "Cold chain 2–8°C (tolerates <30°C for 28 days)", cold: true, maxTransitH: 72 }),
  "Oxytocin 10IU injection": P("Oxytocin", "Injection", "10 IU/ml", { ...COLD, critical: true, emergencyMin: 10 }),
  "Oxytocin 5IU injection": P("Oxytocin", "Injection", "5 IU/ml", { ...COLD, critical: true }),
  "Magnesium sulphate 50%": P("Magnesium sulphate", "Injection", "50% w/v", { critical: true, emergencyMin: 10 }),
  "TLD (TDF/3TC/DTG) ARVs": P("Tenofovir/Lamivudine/Dolutegravir", "Tablet", "300/300/50 mg", { critical: true, emergencyMin: 10 }),
  "RHZE TB fixed-dose": P("Rifampicin/Isoniazid/Pyrazinamide/Ethambutol", "Tablet", "150/75/400/275 mg", { critical: true, emergencyMin: 5 }),
  "Ceftriaxone 1g injection": P("Ceftriaxone", "Powder for injection", "1 g"),
  "Normal saline 500ml": P("Sodium chloride 0.9%", "IV infusion", "500 ml", { disease: ["Cholera"] }),
  "Anti-rabies vaccine": P("Rabies vaccine", "Injection", "≥2.5 IU/dose", { ...COLD, critical: true, emergencyMin: 4 }),
  "Anti-snake venom": P("Snake antivenom (polyvalent)", "Injection", "10 ml vial", { ...COLD, maxTransitH: 48, critical: true, emergencyMin: 2 }),
  "Measles-Rubella vaccine": P("Measles-Rubella vaccine", "Injection", "Single dose", { ...COLD, disease: ["Measles"], critical: true, emergencyMin: 10 }),
  "Malaria RDT kits": P("Malaria RDT", "Test kit", "Pf/Pan", { disease: ["Malaria"] }),
  "HIV rapid test kits": P("HIV rapid test", "Test kit", "Determine", {}),
  "Examination gloves": P("Examination gloves", "Box", "Medium"),
  "Syringes 5ml": P("Syringe", "Single use", "5 ml"),
};
const spec = (name: string) => PRODUCTS[name] || P(name, "Unspecified", "Unspecified");
const key = (s: Spec) => `${s.generic}|${s.form}|${s.strength}`;

const H = (id: number) => HOSPITALS.find((h) => h[0] === id)!;
const short = (id: number) => H(id)[2] as string;
const isRural = (id: number) => !!H(id)[8];
export const leadTimeDays = (id: number) => (isRural(id) ? 21 : 14); // next KEMSA/county delivery cycle
const hav = (a: [number, number], b: [number, number]) => {
  const R = 6371, t = (x: number) => (x * Math.PI) / 180;
  const dLa = t(b[0] - a[0]), dLo = t(b[1] - a[1]);
  return 2 * R * Math.asin(Math.sqrt(Math.sin(dLa / 2) ** 2 + Math.cos(t(a[0])) * Math.cos(t(b[0])) * Math.sin(dLo / 2) ** 2));
};
export function route(from: number, to: number) {
  const a = H(from), b = H(to);
  const km = Math.round(hav([a[6] as number, a[7] as number], [b[6] as number, b[7] as number]) * 1.3); // road factor
  const speed = isRural(from) || isRural(to) ? 45 : 60;
  const hours = Math.round((km / speed + 1) * 10) / 10; // + loading/handover
  return { km, hours };
}

// ---------- batches (FEFO ledger, reconciled with the inventory balance) ----------
db.exec(`CREATE TABLE IF NOT EXISTS inv_batches (id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER, batch_no TEXT, qty INTEGER, expiry TEXT);
CREATE INDEX IF NOT EXISTS ix_batch_item ON inv_batches(item_id);
CREATE TABLE IF NOT EXISTS transfers (id INTEGER PRIMARY KEY AUTOINCREMENT, item_name TEXT, from_hospital INTEGER, to_hospital INTEGER, from_item INTEGER, to_item INTEGER, qty INTEGER, unit TEXT, batches TEXT, status TEXT, reason TEXT, requested_by TEXT, decided_by TEXT, km INTEGER, hours REAL, storage TEXT, score REAL, created_at INTEGER, updated_at INTEGER, history TEXT);`);

export function seedSharing() {
  // look-alike products so formulation/strength matching is meaningful
  const variants: [number, string, string, string, number, number, number][] = [
    [6, "Artemether-Lumefantrine 20/120mg dispersible", "Medicine", "packs", 2400, 60, 90],
    [4, "Amoxicillin 250mg/5ml suspension", "Medicine", "bottles", 1800, 80, 70],
    [5, "Amoxicillin 250mg/5ml suspension", "Medicine", "bottles", 1200, 80, 70],
    [1, "Isophane insulin (NPH) 100IU/ml", "Medicine", "vials", 900, 40, 650],
    [9, "Oxytocin 5IU injection", "Medicine", "ampoules", 600, 30, 45],
  ];
  const ins = db.prepare("INSERT INTO inventory (hospital_id, name, category, unit, quantity, functional, reorder_level, unit_cost, funded_by, expiry, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  for (const [hid, name, cat, unit, qty, reorder, cost] of variants) {
    if (!db.prepare("SELECT 1 FROM inventory WHERE hospital_id=? AND name=?").get(hid, name)) ins.run(hid, name, cat, unit, qty, null, reorder, cost, "National (KEMSA)", dayStr(new Date(Date.now() + 400 * DAY)), Date.now());
  }
  if ((db.prepare("SELECT COUNT(*) c FROM inv_batches").get() as any).c > 0) return;
  const items = db.prepare("SELECT * FROM inventory WHERE category!='Equipment' AND quantity>0").all() as any[];
  const insB = db.prepare("INSERT INTO inv_batches (item_id, batch_no, qty, expiry) VALUES (?,?,?,?)");
  db.transaction(() => {
    for (const it of items) {
      const exp = it.expiry ? new Date(it.expiry).getTime() : Date.now() + 365 * DAY;
      const r = (it.id * 7919) % 100; // deterministic
      let left = it.quantity;
      const tag = (n: number) => `${it.name.slice(0, 3).toUpperCase()}-${String(24000 + it.id * 3 + n)}`;
      if (r < 22 && left > 20) { const q = Math.round(left * (0.08 + (r % 7) / 100)); insB.run(it.id, tag(0), q, dayStr(new Date(Date.now() - (5 + (r % 30)) * DAY))); left -= q; } // expired, quarantined
      if (r >= 22 && r < 40 && left > 20) { const q = Math.round(left * 0.2); insB.run(it.id, tag(1), q, dayStr(new Date(Date.now() + (20 + (r % 40)) * DAY))); left -= q; } // near expiry
      const a = Math.round(left * 0.55);
      if (a > 0) insB.run(it.id, tag(2), a, dayStr(new Date(Math.max(exp, Date.now() + 60 * DAY))));
      if (left - a > 0) insB.run(it.id, tag(3), left - a, dayStr(new Date(Math.max(exp, Date.now() + 60 * DAY) + 150 * DAY)));
    }
  })();
}

/** Keep batches consistent with the live balance: consumption is taken FEFO from unexpired batches, new stock becomes a new batch. */
export function batchesOf(it: any) {
  const today = dayStr(new Date());
  let rows = db.prepare("SELECT * FROM inv_batches WHERE item_id=? ORDER BY expiry").all(it.id) as any[];
  const total = rows.reduce((a, b) => a + b.qty, 0);
  if (total > it.quantity) {
    let diff = total - it.quantity;
    const upd = db.prepare("UPDATE inv_batches SET qty=? WHERE id=?");
    for (const pass of [0, 1]) for (const b of rows) { // pass 0: unexpired FEFO; pass 1: write-offs of expired
      if (diff <= 0) break; if ((pass === 0) !== (b.expiry >= today) || b.qty <= 0) continue;
      const take = Math.min(b.qty, diff); b.qty -= take; diff -= take; upd.run(b.qty, b.id);
    }
    db.prepare("DELETE FROM inv_batches WHERE item_id=? AND qty<=0").run(it.id);
  } else if (total < it.quantity) {
    db.prepare("INSERT INTO inv_batches (item_id, batch_no, qty, expiry) VALUES (?,?,?,?)").run(it.id, `GRN-${it.id}-${Date.now().toString(36).slice(-5).toUpperCase()}`, it.quantity - total, it.expiry || dayStr(new Date(Date.now() + 365 * DAY)));
  }
  rows = db.prepare("SELECT * FROM inv_batches WHERE item_id=? AND qty>0 ORDER BY expiry").all(it.id) as any[];
  return rows.map((b) => ({ ...b, expired: b.expiry < today, daysToExpiry: Math.round((new Date(b.expiry).getTime() - Date.now()) / DAY) }));
}

// ---------- demand model ----------
function demand(it: any, alerts: any[]) {
  const s = spec(it.name);
  const county = H(it.hospital_id)[3] as string;
  const hits = alerts.filter((o) => o.county === county && s.disease?.includes(o.disease) && o.level !== "Normal");
  const uplift = hits.some((o) => o.level === "Alert") ? 1.5 : hits.length ? 1.25 : 1;
  const recent = db.prepare("SELECT COALESCE(SUM(qty),0) q FROM inv_tx WHERE item_id=? AND type='dispensed' AND ts>=?").get(it.id, Date.now() - 7 * DAY) as any;
  const avg7 = recent.q / 7;
  const base = Math.max(it.avgDaily ?? 0.1, avg7, 0.1); // use the higher of 14-day and 7-day rates (cautious)
  return { daily: base * uplift, base, uplift, outbreak: hits.map((o) => `${o.disease} ${o.level.toLowerCase()} in ${county}`) };
}
const pending = (col: "from_item" | "to_item", itemId: number) => (db.prepare(`SELECT COALESCE(SUM(qty),0) q FROM transfers WHERE ${col}=? AND status IN ('Requested','Approved','Dispatched')`).get(itemId) as any).q as number;

export type Check = { rule: string; pass: boolean; detail: string };

/** Analyse one shortage: every hospital is screened, every exclusion is explained, and the safest feasible supplier is recommended. */
export function analyse(receiverItemId: number, opts: { all?: any[]; alerts?: any[]; alloc?: Map<number, number> } = {}) {
  const all = opts.all || forecastItems();
  const alerts = opts.alerts || outbreaks();
  const r = all.find((i) => i.id === receiverItemId);
  if (!r || r.category === "Equipment") return null;
  const rs = spec(r.name);
  const rb = batchesOf(r);
  const rUsable = rb.filter((b) => !b.expired).reduce((a, b) => a + b.qty, 0);
  const rExpired = rb.filter((b) => b.expired).reduce((a, b) => a + b.qty, 0);
  const rd = demand(r, alerts);
  const inbound = pending("to_item", r.id);
  const lt = leadTimeDays(r.hospital_id);
  const targetDays = lt + 14;
  const need = Math.max(0, Math.ceil(rd.daily * targetDays - rUsable - inbound));
  const cover = Math.round((rUsable / rd.daily) * 10) / 10;
  const severity = rUsable === 0 ? "Stock-out" : cover < 7 ? "Critical" : cover < 14 ? "Low" : "Adequate";

  const candidates = all.filter((i) => i.hospital_id !== r.hospital_id && i.category !== "Equipment" && spec(i.name).generic === rs.generic).map((d) => {
    const ds = spec(d.name);
    const rt = route(d.hospital_id, r.hospital_id);
    const checks: Check[] = [];
    const sameKey = key(ds) === key(rs);
    checks.push({ rule: "Same medicine, formulation and strength", pass: sameKey, detail: sameKey ? `${ds.generic} ${ds.form} ${ds.strength}` : `Holds ${ds.form} ${ds.strength}; ${short(r.hospital_id)} needs ${rs.form} ${rs.strength}. Not interchangeable without a prescriber's review.` });
    const bt = batchesOf(d);
    const usable = bt.filter((b) => !b.expired);
    const usableQty = usable.reduce((a, b) => a + b.qty, 0);
    const expiredQty = bt.filter((b) => b.expired).reduce((a, b) => a + b.qty, 0);
    checks.push({ rule: "Unexpired stock on hand", pass: usableQty > 0, detail: `${usableQty.toLocaleString()} ${d.unit} unexpired` + (expiredQty ? ` · ${expiredQty.toLocaleString()} expired and quarantined (never offered)` : "") });
    const dd = demand(d, alerts);
    const dlt = leadTimeDays(d.hospital_id);
    const safetyDays = ds.critical ? 21 : 14;
    const planned = opts.alloc?.get(d.id) || 0; // already planned for higher-priority shortages in this scan
    const committed = pending("from_item", d.id) + planned;
    const reserve = Math.max(Math.ceil(dd.daily * (dlt + safetyDays)), d.reorder_level || 0, ds.emergencyMin);
    const ownShort = d.status === "Stock-out" || d.status === "Critical" || d.status === "Low";
    checks.push({ rule: "Supplier's own patients protected", pass: usableQty - committed > reserve && !ownShort, detail: `${short(d.hospital_id)} uses ~${dd.daily.toFixed(1)} ${d.unit}/day${dd.uplift > 1 ? ` (×${dd.uplift} for ${dd.outbreak.join(", ")})` : ""}. It must keep ${reserve.toLocaleString()} ${d.unit} = ${dlt} days until its next delivery + ${safetyDays} days safety stock${ds.emergencyMin ? `, never below the emergency floor of ${ds.emergencyMin}` : ""}${committed ? `, plus ${committed} already promised to other hospitals` : ""}.` + (ownShort ? ` It is itself ${d.status.toLowerCase()} on this item.` : "") });
    // shelf life: receiver must be able to use the stock before it expires, with a 30-day margin
    const daysToUse = (q: number) => q / rd.daily;
    let releasable = Math.max(0, usableQty - committed - reserve);
    if (ownShort) releasable = 0;
    // offer the supplier's earliest-expiring eligible batches first (FEFO) — they would otherwise risk expiring there
    const offer = Math.min(releasable, need);
    const picked: { batch_no: string; qty: number; expiry: string; daysToExpiry: number }[] = [];
    let left = offer, shelfOk = true;
    for (const b of usable) {
      if (left <= 0) break;
      const q = Math.min(b.qty, left);
      const okShelf = b.daysToExpiry - rt.hours / 24 >= daysToUse(q) + 30;
      if (!okShelf) continue;
      picked.push({ batch_no: b.batch_no, qty: q, expiry: b.expiry, daysToExpiry: b.daysToExpiry }); left -= q;
    }
    const qty = offer - left;
    if (offer > 0 && qty === 0) shelfOk = false;
    checks.push({ rule: "Enough shelf life after delivery", pass: offer === 0 ? usableQty > 0 : shelfOk, detail: picked.length ? `Batches ${picked.map((p) => `${p.batch_no} (exp ${p.expiry})`).join(", ")} will still have ≥30 days left once ${short(r.hospital_id)} has used them` : offer > 0 ? "Remaining batches would expire before they could be used" : "No releasable quantity to check" });
    const coldOk = !ds.cold || (ds.maxTransitH != null && rt.hours <= ds.maxTransitH);
    checks.push({ rule: "Storage and transport conditions", pass: coldOk, detail: `${ds.storage}. ${rt.km} km by road ≈ ${rt.hours} h` + (ds.cold ? (coldOk ? `, within the ${ds.maxTransitH} h validated cold-box limit` : `, exceeds the ${ds.maxTransitH} h cold-box limit`) : "") });
    const after = usableQty - qty - committed;
    const afterDays = Math.round(after / dd.daily);
    const eligible = sameKey && usableQty > 0 && qty > 0 && coldOk && !ownShort && after >= reserve;
    // waste avoided: supplier stock in the picked batches that it would not have used before expiry
    let projected = 0, wasteAvoided = 0;
    for (const b of usable) { const useBy = b.daysToExpiry * dd.daily - projected; const wasted = Math.max(0, b.qty - Math.max(0, useBy)); const p = picked.find((x) => x.batch_no === b.batch_no); if (p) wasteAvoided += Math.min(p.qty, wasted); projected += b.qty; }
    const fulfil = need ? qty / need : 0;
    const score = eligible ? Math.round((0.4 * fulfil + 0.3 * (1 - Math.min(rt.hours, 24) / 24) + 0.15 * Math.min(1, afterDays / ((dlt + safetyDays) * 2)) + 0.15 * (qty ? Math.min(1, wasteAvoided / qty) : 0)) * 100) : 0;
    const blocker = checks.find((c) => !c.pass);
    return {
      hospitalId: d.hospital_id, hospital: short(d.hospital_id), county: H(d.hospital_id)[3], itemId: d.id, item: d.name, unit: d.unit,
      form: ds.form, strength: ds.strength, storage: ds.storage, usable: usableQty, expired: expiredQty, committed, daily: Math.round(dd.daily * 10) / 10,
      reserve, releasable: eligible ? Math.max(0, usableQty - committed - reserve) : 0, qty: eligible ? qty : 0, batches: eligible ? picked : [], afterQty: after, afterDays,
      coverDays: Math.round(usableQty / dd.daily), km: rt.km, hours: rt.hours, eligible, score, wasteAvoided: Math.round(wasteAvoided), checks,
      status: eligible ? "Eligible" : blocker?.rule === "Same medicine, formulation and strength" ? "Wrong formulation/strength" : blocker?.rule === "Supplier's own patients protected" ? "Protected – needs its own stock" : blocker?.rule === "Unexpired stock on hand" ? "No unexpired stock" : blocker?.rule === "Storage and transport conditions" ? "Cold chain too long" : blocker?.rule === "Enough shelf life after delivery" ? "Short shelf life" : "Not needed",
    };
  }).sort((a, b) => b.score - a.score || a.hours - b.hours);

  // plan: best supplier, plus a second supplier if one cannot cover the full need
  const plan: any[] = [];
  let remaining = need;
  for (const c of candidates.filter((c) => c.eligible)) {
    if (remaining <= 0 || plan.length >= 2) break;
    const q = Math.min(c.qty, remaining);
    plan.push({ ...c, qty: q, batches: trimBatches(c.batches, q) }); remaining -= q;
  }
  const covered = need - remaining;
  return {
    itemId: r.id, hospitalId: r.hospital_id, hospital: short(r.hospital_id), county: H(r.hospital_id)[3], item: r.name, unit: r.unit,
    spec: rs, usable: rUsable, expired: rExpired, inbound, daily: Math.round(rd.daily * 10) / 10, outbreak: rd.outbreak, coverDays: cover, severity,
    stockoutDate: rUsable === 0 ? "Now" : dayStr(new Date(Date.now() + cover * DAY)), leadTime: lt, targetDays, need,
    candidates, plan, covered, gap: remaining,
    recommendation: plan.length
      ? `Request ${plan.map((p) => `${p.qty.toLocaleString()} ${r.unit} from ${p.hospital} (${p.km} km, ~${p.hours} h)`).join(" and ")}. ${plan[0].hospital} still keeps ${plan[0].afterDays} days of its own supply after the transfer.` + (remaining > 0 ? ` ${remaining.toLocaleString()} ${r.unit} cannot be supplied safely by any hospital — place an emergency KEMSA order.` : "")
      : need === 0 ? "Inbound stock and current balance cover the next delivery cycle." : `No hospital can release ${r.name} without putting its own patients at risk. Place an emergency KEMSA order for ${need.toLocaleString()} ${r.unit}.`,
  };
}
function trimBatches(b: any[], q: number) { const out: any[] = []; let l = q; for (const x of b) { if (l <= 0) break; const t = Math.min(x.qty, l); out.push({ ...x, qty: t }); l -= t; } return out; }

/** Scan every connected hospital for shortages and plan the safest supply for each. */
export function scan() {
  const all = forecastItems();
  const alerts = outbreaks();
  const out: any[] = [];
  const rank = { "Stock-out": 0, Critical: 1, Low: 2 } as any;
  // priority: stock-outs first, then life-saving medicines, then lowest cover — they get first call on spare stock
  const queue = all.filter((it) => it.category !== "Equipment" && it.category !== "Supply" && (it.status === "Stock-out" || it.status === "Critical" || it.status === "Low"))
    .sort((a, b) => rank[a.status] - rank[b.status] || (spec(b.name).critical ? 1 : 0) - (spec(a.name).critical ? 1 : 0) || (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
  const alloc = new Map<number, number>();
  for (const it of queue) {
    const a = analyse(it.id, { all, alerts, alloc });
    if (!a || a.severity === "Adequate" || a.need <= 0) continue;
    for (const p of a.plan) alloc.set(p.itemId, (alloc.get(p.itemId) || 0) + p.qty);
    out.push(a);
  }
  out.sort((a, b) => rank[a.severity] - rank[b.severity] || (b.spec.critical ? 1 : 0) - (a.spec.critical ? 1 : 0) || a.coverDays - b.coverDays);
  // safety self-test: no plan may leave a supplier below its protected reserve
  const sent = new Map<number, number>();
  for (const p of out.flatMap((s) => s.plan)) sent.set(p.itemId, (sent.get(p.itemId) || 0) + p.qty);
  const violations = [...sent].filter(([id, q]) => { const it = all.find((i) => i.id === id)!; const usable = batchesOf(it).filter((b) => !b.expired).reduce((a, b) => a + b.qty, 0); const p = out.flatMap((s) => s.plan).find((x: any) => x.itemId === id); return usable - pending("from_item", id) - q < p.reserve; }).length;
  return {
    generatedAt: Date.now(), shortages: out,
    stats: {
      shortages: out.length, stockouts: out.filter((s) => s.severity === "Stock-out").length, matched: out.filter((s) => s.plan.length).length,
      fully: out.filter((s) => s.plan.length && s.gap === 0).length, kemsa: out.filter((s) => s.gap > 0).length,
      protectedSkips: out.reduce((a, s) => a + s.candidates.filter((c: any) => c.status.startsWith("Protected")).length, 0),
      wrongForm: out.reduce((a, s) => a + s.candidates.filter((c: any) => c.status === "Wrong formulation/strength").length, 0),
      wasteAvoided: out.reduce((a, s) => a + s.plan.reduce((x: number, p: any) => x + p.wasteAvoided, 0), 0),
      unitsPlanned: out.reduce((a, s) => a + s.covered, 0),
      valuePlanned: out.reduce((a, s) => a + s.covered * ((db.prepare("SELECT unit_cost FROM inventory WHERE id=?").get(s.itemId) as any)?.unit_cost || 0), 0),
      violations,
    },
  };
}

// ---------- transfer workflow ----------
export function listTransfers(limit = 50) {
  return (db.prepare("SELECT * FROM transfers ORDER BY updated_at DESC LIMIT ?").all(limit) as any[]).map((t) => ({ ...t, batches: JSON.parse(t.batches || "[]"), history: JSON.parse(t.history || "[]"), from: short(t.from_hospital), to: short(t.to_hospital) }));
}
export function getTransfer(id: number) { return listTransfers(500).find((t) => t.id === id); }
function pushHistory(t: any, status: string, by: string, note = "") {
  const h = JSON.parse(t.history || "[]"); h.push({ status, by, note, ts: Date.now() });
  db.prepare("UPDATE transfers SET status=?, decided_by=?, history=?, updated_at=? WHERE id=?").run(status, by, JSON.stringify(h), Date.now(), t.id);
}

export function requestTransfer(receiverItemId: number, donorHospitalId: number, qty: number, by: string) {
  const a = analyse(receiverItemId);
  if (!a) throw new Error("Item not found");
  const c = a.candidates.find((x) => x.hospitalId === donorHospitalId);
  if (!c || !c.eligible) throw new Error(`${c?.hospital || "That hospital"} cannot safely supply this item: ${c?.checks.find((k) => !k.pass)?.detail || "not a match"}`);
  if (qty > c.releasable) throw new Error(`Blocked by the safety rule: ${c.hospital} can release at most ${c.releasable} ${c.unit} without risking its own patients`);
  const batches = trimBatches(c.batches, qty);
  const now = Date.now();
  const id = db.prepare("INSERT INTO transfers (item_name, from_hospital, to_hospital, from_item, to_item, qty, unit, batches, status, reason, requested_by, km, hours, storage, score, created_at, updated_at, history) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(a.item, donorHospitalId, a.hospitalId, c.itemId, a.itemId, qty, a.unit, JSON.stringify(batches), "Requested", `${a.hospital}: ${a.severity.toLowerCase()} (${a.coverDays} days of cover)`, by, c.km, c.hours, c.storage, c.score, now, now, JSON.stringify([{ status: "Requested", by, note: a.recommendation, ts: now }])).lastInsertRowid as number;
  return getTransfer(id);
}

export function advanceTransfer(id: number, action: "approve" | "reject" | "dispatch" | "receive" | "cancel", by: string, note = "") {
  const t = db.prepare("SELECT * FROM transfers WHERE id=?").get(id) as any;
  if (!t) throw new Error("Transfer not found");
  const flow: Record<string, [string[], string]> = { approve: [["Requested"], "Approved"], reject: [["Requested", "Approved"], "Rejected"], dispatch: [["Approved"], "Dispatched"], receive: [["Dispatched"], "Received"], cancel: [["Requested", "Approved"], "Cancelled"] };
  const [from, to] = flow[action];
  if (!from.includes(t.status)) throw new Error(`Cannot ${action} a transfer that is ${t.status.toLowerCase()}`);
  if (action === "approve" || action === "dispatch") {
    // re-check the safety rule at the moment of decision: stock may have changed since the request
    const donor = forecastItems(t.from_hospital).find((i: any) => i.id === t.from_item);
    const dd = demand(donor, outbreaks());
    const s = spec(t.item_name);
    const usable = batchesOf(donor).filter((b) => !b.expired).reduce((a, b) => a + b.qty, 0);
    const others = (db.prepare("SELECT COALESCE(SUM(qty),0) q FROM transfers WHERE from_item=? AND id!=? AND status IN ('Approved','Dispatched')").get(t.from_item, t.id) as any).q;
    const reserve = Math.max(Math.ceil(dd.daily * (leadTimeDays(t.from_hospital) + (s.critical ? 21 : 14))), donor.reorder_level || 0, s.emergencyMin);
    if (usable - others - t.qty < reserve) throw new Error(`Safety rule: ${short(t.from_hospital)} now needs this stock for its own patients (would fall below its ${reserve} ${t.unit} reserve). Transfer held.`);
  }
  db.transaction(() => {
    const day = dayStr(new Date()), now = Date.now();
    if (action === "dispatch") {
      db.prepare("UPDATE inventory SET quantity=MAX(0, quantity-?), updated_at=? WHERE id=?").run(t.qty, now, t.from_item);
      const upd = db.prepare("UPDATE inv_batches SET qty=MAX(0, qty-?) WHERE item_id=? AND batch_no=?");
      for (const b of JSON.parse(t.batches || "[]")) upd.run(b.qty, t.from_item, b.batch_no);
      db.prepare("INSERT INTO inv_tx (item_id, hospital_id, type, qty, note, actor, day, ts) VALUES (?,?,?,?,?,?,?,?)").run(t.from_item, t.from_hospital, "transferred", t.qty, `Transfer #${t.id} to ${short(t.to_hospital)}`, by, day, now);
    }
    if (action === "receive") {
      db.prepare("UPDATE inventory SET quantity=quantity+?, updated_at=? WHERE id=?").run(t.qty, now, t.to_item);
      const ins = db.prepare("INSERT INTO inv_batches (item_id, batch_no, qty, expiry) VALUES (?,?,?,?)");
      for (const b of JSON.parse(t.batches || "[]")) ins.run(t.to_item, b.batch_no, b.qty, b.expiry);
      db.prepare("INSERT INTO inv_tx (item_id, hospital_id, type, qty, note, actor, day, ts) VALUES (?,?,?,?,?,?,?,?)").run(t.to_item, t.to_hospital, "received", t.qty, `Transfer #${t.id} from ${short(t.from_hospital)}`, by, day, now);
    }
    pushHistory(t, to, by, note);
  })();
  return getTransfer(id);
}
