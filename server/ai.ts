// Explainable, lightweight AI/analytics models. Every output carries a plain-language "why".
import { db, DAY, dayStr, HOSPITALS } from "./db";

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sd = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };

// ---------------- NEWS2 early-warning score from IoT vitals ----------------
export function news2(v: { hr: number; spo2: number; temp: number; rr: number; sbp: number }) {
  const parts: Record<string, number> = {};
  const rr = v.rr; parts.rr = rr <= 8 ? 3 : rr <= 11 ? 1 : rr <= 20 ? 0 : rr <= 24 ? 2 : 3;
  const s = v.spo2; parts.spo2 = s <= 91 ? 3 : s <= 93 ? 2 : s <= 95 ? 1 : 0;
  const b = v.sbp; parts.sbp = b <= 90 ? 3 : b <= 100 ? 2 : b <= 110 ? 1 : b <= 219 ? 0 : 3;
  const h = v.hr; parts.hr = h <= 40 ? 3 : h <= 50 ? 1 : h <= 90 ? 0 : h <= 110 ? 1 : h <= 130 ? 2 : 3;
  const t = v.temp; parts.temp = t <= 35 ? 3 : t <= 36 ? 1 : t <= 38 ? 0 : t <= 39 ? 1 : 2;
  const score = Object.values(parts).reduce((a, x) => a + x, 0);
  const any3 = Object.values(parts).some((x) => x === 3);
  const risk = score >= 7 ? "High" : score >= 5 ? "Medium" : any3 ? "Low-medium" : "Low";
  const drivers = Object.entries(parts).filter(([, x]) => x > 0).map(([k, x]) => `${({ rr: "Respiratory rate", spo2: "SpO₂", sbp: "Systolic BP", hr: "Heart rate", temp: "Temperature" } as any)[k]} (+${x})`);
  return { score, risk, parts, why: drivers.length ? drivers.join(", ") : "All vitals within normal range" };
}

// ---------------- Inventory forecasting & anomaly detection ----------------
export function forecastItems(hospitalId?: number) {
  const items = (hospitalId
    ? db.prepare("SELECT * FROM inventory WHERE hospital_id=? ORDER BY category, name").all(hospitalId)
    : db.prepare("SELECT * FROM inventory ORDER BY hospital_id, category, name").all()) as any[];
  const since = dayStr(new Date(Date.now() - 31 * DAY));
  const txs = db.prepare(`SELECT item_id, day, SUM(qty) q FROM inv_tx WHERE type='dispensed' AND day>=? ${hospitalId ? "AND hospital_id=" + Number(hospitalId) : ""} GROUP BY item_id, day`).all(since) as any[];
  const byItem = new Map<number, Map<string, number>>();
  for (const t of txs) { if (!byItem.has(t.item_id)) byItem.set(t.item_id, new Map()); byItem.get(t.item_id)!.set(t.day, t.q); }
  const days: string[] = []; for (let d = 30; d >= 1; d--) days.push(dayStr(new Date(Date.now() - d * DAY)));
  return items.map((it) => {
    if (it.category === "Equipment") {
      const pct = it.quantity ? it.functional / it.quantity : 0;
      const status = it.quantity === 0 ? "Not available" : pct < 0.6 ? "Critical" : pct < 0.85 ? "Low" : "OK";
      return { ...it, status, daysLeft: null, avgDaily: null, reorderQty: Math.max(0, it.reorder_level - it.functional), why: it.quantity === 0 ? "Facility has no units of this equipment" : `${it.functional} of ${it.quantity} units functional (${Math.round(pct * 100)}%)`, anomaly: null };
    }
    const m = byItem.get(it.id) || new Map();
    const series = days.map((d) => m.get(d) || 0);
    const last14 = series.slice(-14);
    const avg = Math.max(0.1, mean(last14));
    const daysLeft = it.quantity / avg;
    const prior = series.slice(0, -3);
    const mu = mean(prior), sigma = sd(prior) || 1;
    const recent = series.slice(-3);
    const maxR = Math.max(...recent);
    const z = (maxR - mu) / sigma;
    const anomaly = z > 3 && maxR > mu * 2 ? { z: Math.round(z * 10) / 10, value: maxR, baseline: Math.round(mu), why: `Consumption of ${maxR} ${it.unit} in one day is ${Math.round(z)}σ above the 27-day average of ${Math.round(mu)}. Verify dispensing records.` } : null;
    const daysToExpiry = it.expiry ? (new Date(it.expiry).getTime() - Date.now()) / DAY : 9999;
    let status = it.quantity === 0 ? "Stock-out" : daysLeft < 7 ? "Critical" : daysLeft < 21 || it.quantity <= it.reorder_level ? "Low" : daysLeft > 180 ? "Overstock" : "OK";
    const expiryRisk = daysToExpiry < daysLeft && daysToExpiry < 90 ? Math.round((daysLeft - daysToExpiry) * avg) : 0;
    const reorderQty = Math.max(0, Math.round(avg * 60 - it.quantity));
    const stockoutDate = it.quantity === 0 ? "Now" : dayStr(new Date(Date.now() + daysLeft * DAY));
    return {
      ...it, status, avgDaily: Math.round(avg * 10) / 10, daysLeft: Math.round(daysLeft), stockoutDate, reorderQty, expiryRisk, anomaly,
      why: it.quantity === 0 ? `Out of stock. Average use is ${avg.toFixed(1)} ${it.unit}/day.` : `${it.quantity} ${it.unit} ÷ ${avg.toFixed(1)}/day (14-day average) ≈ ${Math.round(daysLeft)} days of cover. Order ${reorderQty} for 60 days (14-day KEMSA lead time).`,
      series,
    };
  });
}

const hav = (a: [number, number], b: [number, number]) => {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR, dLng = (b[1] - a[1]) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
export const distanceKm = (h1: number, h2: number) => {
  const a = HOSPITALS.find((h) => h[0] === h1)!, b = HOSPITALS.find((h) => h[0] === h2)!;
  return Math.round(hav([a[6], a[7]], [b[6], b[7]]));
};

export function redistribution() {
  const all = forecastItems().filter((i) => i.category !== "Equipment");
  const out: any[] = [];
  const byName = new Map<string, any[]>();
  all.forEach((i) => { if (!byName.has(i.name)) byName.set(i.name, []); byName.get(i.name)!.push(i); });
  for (const [name, arr] of byName) {
    const needy = arr.filter((i) => i.status === "Stock-out" || i.status === "Critical");
    const donors = arr.filter((i) => (i.daysLeft ?? 0) > 75);
    for (const n of needy) {
      const best = donors.map((d) => ({ d, km: distanceKm(n.hospital_id, d.hospital_id) })).sort((a, b) => a.km - b.km)[0];
      if (!best) continue;
      const surplus = Math.floor(best.d.quantity - best.d.avgDaily * 45);
      const need = Math.ceil(n.avgDaily * 30 - n.quantity);
      const qty = Math.min(surplus, need);
      if (qty <= 0) continue;
      out.push({ item: name, unit: n.unit, toId: n.hospital_id, fromId: best.d.hospital_id, qty, km: best.km, why: `${HOSPITALS.find((h) => h[0] === n.hospital_id)![2]} has ${n.daysLeft} days of cover; ${HOSPITALS.find((h) => h[0] === best.d.hospital_id)![2]} (${best.km} km away) holds ${best.d.daysLeft} days. Transferring ${qty} ${n.unit} gives both sites ≥30 days while KEMSA restocks.` });
    }
  }
  return out.sort((a, b) => a.km - b.km);
}

// ---------------- Disease outbreak early warning ----------------
// Outbreak detector for one county/disease series. Shared by live alerts and the validation backtest.
export function detectSeries(counts: number[], d: string) {
  const n = counts.length;
  const cur = counts.slice(n - 7).reduce((a, b) => a + b, 0);
  const weeks = [1, 2, 3, 4].map((w) => counts.slice(n - 7 * (w + 1), n - 7 * w).reduce((a, b) => a + b, 0));
  const mu = mean(weeks), sigma = Math.max(sd(weeks), Math.sqrt(Math.max(mu, 1)));
  const z = (cur - mu) / sigma;
  // log-linear regression on last 14 days for growth & forecast
  const y = counts.slice(n - 14).map((x) => Math.log(1 + x));
  const xs = y.map((_, i) => i);
  const mx = mean(xs), my = mean(y);
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (y[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const icpt = my - slope * mx;
  const forecast = [1, 2, 3, 4, 5, 6, 7].map((h) => Math.max(0, Math.exp(icpt + slope * (13 + h)) - 1));
  const fc7 = Math.round(forecast.reduce((a, b) => a + b, 0));
  const growth = Math.round((Math.exp(slope) - 1) * 1000) / 10;
  let level = "Normal";
  if ((d === "Cholera" && cur >= 5) || (d === "Measles" && cur >= 5) || z >= 3 || (z >= 2 && growth > 4)) level = "Alert";
  else if (z >= 1.5 || (growth > 3 && cur > mu)) level = "Watch";
  const why = `Last 7 days: ${cur} cases vs 4-week baseline ${mu.toFixed(1)} (z = ${z.toFixed(1)}). Trend ${growth >= 0 ? "+" : ""}${growth}%/day; model expects ~${fc7} cases next week.` + (d === "Cholera" && cur >= 5 ? " Cholera cluster threshold reached (IDSR)." : "") + (d === "Measles" && cur >= 5 ? " Measles cluster ≥5 cases (IDSR threshold)." : "");
  return { cur, mu, z, growth, forecast, fc7, level, why };
}

export function outbreaks(county?: string) {
  const rows = (county ? db.prepare("SELECT * FROM cases WHERE county=? ORDER BY day").all(county) : db.prepare("SELECT * FROM cases ORDER BY day").all()) as any[];
  const groups = new Map<string, any[]>();
  rows.forEach((r) => { const k = r.county + "|" + r.disease; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r); });
  const res: any[] = [];
  for (const [k, arr] of groups) {
    const [c, d] = k.split("|");
    const counts = arr.map((r) => r.count);
    const { cur, mu, z, growth, forecast, fc7, level, why } = detectSeries(counts, d);
    res.push({ county: c, disease: d, last7: cur, baseline: Math.round(mu * 10) / 10, z: Math.round(z * 10) / 10, growth, forecast7: fc7, level, why, series: arr.slice(-28).map((r) => ({ day: r.day, count: r.count })), forecast: forecast.map((v, i) => ({ day: dayStr(new Date(Date.now() + (i + 1) * DAY)), count: Math.round(v * 10) / 10 })) });
  }
  const order: any = { Alert: 0, Watch: 1, Normal: 2 };
  return res.sort((a, b) => order[a.level] - order[b.level] || b.z - a.z);
}

// ---------------- Feedback sentiment (English + Kiswahili lexicon) ----------------
const POS = ["good", "great", "excellent", "kind", "clean", "quick", "fast", "helpful", "attentive", "professional", "friendly", "saved", "thank", "asante", "nzuri", "safi", "poa", "clearly", "respect", "caring", "better", "well", "happy", "satisfied"];
const NEG = ["poor", "bad", "rude", "dirty", "slow", "long", "waited", "broken", "no medicine", "not working", "mbaya", "chafu", "polepole", "ignored", "expensive", "bribe", "lost", "died", "pain", "worst", "terrible", "never", "no oxygen", "rushed", "referred elsewhere", "buy outside"];
export function sentiment(text: string) {
  const t = (text || "").toLowerCase();
  let s = 0; const hits: string[] = [];
  POS.forEach((w) => { if (t.includes(w)) { s += 1; hits.push("+" + w); } });
  NEG.forEach((w) => { if (t.includes(w)) { s -= 1; hits.push("−" + w); } });
  const score = Math.max(-1, Math.min(1, s / 3));
  const topics: string[] = [];
  if (/wait|queue|hour|slow|long/.test(t)) topics.push("Waiting time");
  if (/medicine|pharmacy|drug|buy outside|stock/.test(t)) topics.push("Medicine availability");
  if (/rude|attitude|ignored|kind|friendly|respect/.test(t)) topics.push("Staff attitude");
  if (/dirty|clean|toilet|water|chafu|safi/.test(t)) topics.push("Hygiene");
  if (/machine|broken|x-ray|oxygen|equipment/.test(t)) topics.push("Equipment");
  if (/bribe|pay|expensive|cost|charge/.test(t)) topics.push("Cost / integrity");
  return { score, label: score > 0.2 ? "Positive" : score < -0.2 ? "Negative" : "Neutral", hits, topics };
}

// ---------------- AI symptom triage (decision support, not diagnosis) ----------------
export const SYMPTOMS = ["Fever", "Chills / shivering", "Headache", "Cough", "Cough for more than 2 weeks", "Night sweats", "Weight loss", "Difficulty breathing", "Chest pain", "Watery diarrhoea", "Vomiting", "Abdominal pain", "Rash", "Red eyes", "Excessive thirst", "Frequent urination", "Severe headache with blurred vision", "Bleeding in pregnancy", "Convulsions / fits", "Unconscious or very drowsy", "Severe bleeding / injury", "Snake or dog bite", "Body weakness", "Joint pain"];
const RED = ["Difficulty breathing", "Chest pain", "Bleeding in pregnancy", "Convulsions / fits", "Unconscious or very drowsy", "Severe bleeding / injury", "Snake or dog bite", "Severe headache with blurred vision"];
const RULES: { name: string; service: string; med?: string; sx: Record<string, number> }[] = [
  { name: "Malaria-like illness", service: "Laboratory services", med: "Artemether-Lumefantrine", sx: { Fever: 3, "Chills / shivering": 3, Headache: 2, Vomiting: 1, "Body weakness": 1, "Joint pain": 1 } },
  { name: "Cholera / acute watery diarrhoea", service: "Accident & Emergency", med: "ORS + Zinc", sx: { "Watery diarrhoea": 4, Vomiting: 2, "Abdominal pain": 1, "Excessive thirst": 1, "Body weakness": 1 } },
  { name: "Respiratory infection / pneumonia", service: "Outpatient consultation (OPD)", med: "Amoxicillin", sx: { Cough: 3, Fever: 2, "Difficulty breathing": 3, "Chest pain": 1 } },
  { name: "Possible tuberculosis", service: "TB clinic", med: "RHZE", sx: { "Cough for more than 2 weeks": 4, "Night sweats": 3, "Weight loss": 3, Fever: 1 } },
  { name: "Measles-like illness", service: "Outpatient consultation (OPD)", med: "Measles-Rubella", sx: { Rash: 4, Fever: 2, "Red eyes": 2, Cough: 1 } },
  { name: "Possible diabetes", service: "Outpatient consultation (OPD)", med: "Metformin", sx: { "Excessive thirst": 3, "Frequent urination": 3, "Weight loss": 1, "Body weakness": 1 } },
  { name: "Pregnancy danger sign (e.g. pre-eclampsia, haemorrhage)", service: "Maternity & delivery (Linda Mama)", med: "Magnesium sulphate", sx: { "Bleeding in pregnancy": 5, "Severe headache with blurred vision": 4, "Convulsions / fits": 3 } },
  { name: "Typhoid-like illness", service: "Laboratory services", sx: { Fever: 2, "Abdominal pain": 2, Headache: 1, "Body weakness": 2 } },
  { name: "Envenomation / rabies exposure", service: "Accident & Emergency", med: "Anti-snake venom", sx: { "Snake or dog bite": 6 } },
];
// Free-text understanding: maps a person's own words (English or Kiswahili) to known symptoms.
// Rule-based and explainable: every match returns the phrase that triggered it.
const LEXICON: [string, RegExp][] = [
  ["Cough for more than 2 weeks", /cough(ing)?[^.;]{0,40}?\b(([2-9]|\d{2,})\s*(weeks?|months?)|(two|three|four|several|many)\s*(weeks?|months?)|a month|long time)|kikohozi[^.;]{0,30}?(wiki\s*(mbili|tatu|nne)|mwezi|miezi)|(chronic|persistent|long[- ]lasting) cough/i],
  ["Severe headache with blurred vision", /(severe|bad|terrible|serious)[^.;]{0,15}headache[^.;]{0,40}(blur|vision|see)|(blurred|blurry|poor) (vision|eyesight)|siwezi kuona vizuri|macho (yanafifia|hayaoni)/i],
  ["Bleeding in pregnancy", /(pregnan|expecting|mjamzito|ujauzito)[^.;]{0,60}(bleed|blood|damu)|(bleed|blood|damu)[^.;]{0,60}(pregnan|mjamzito|ujauzito)/i],
  ["Convulsions / fits", /convuls|seizure|\bfits?\b|fitting|kifafa|degedege|shaking uncontrollably/i],
  ["Unconscious or very drowsy", /unconscious|passed out|faint(ed|ing)?|not waking|won'?t wake|very (drowsy|sleepy)|collapsed|kuzimia|amezimia|hajitambui/i],
  ["Severe bleeding / injury", /(heavy|severe|lots of|a lot of|won'?t stop|nonstop)[^.;]{0,15}(bleed|blood)|(accident|deep (cut|wound)|fracture|broken (bone|leg|arm)|stab|gunshot|burn(s|ed)?)\b|ajali|damu nyingi|amevunjika/i],
  ["Snake or dog bite", /(snake|nyoka|dog|mbwa)[^.;]{0,20}(bit|bite|bitten|ameuma|kuumwa|ng'?atwa)|(bit|bitten|bite|kuumwa|ng'?atwa)[^.;]{0,20}(snake|nyoka|dog|mbwa)/i],
  ["Difficulty breathing", /(difficult|hard|trouble|struggl|can'?t|cannot|unable)[^.;]{0,15}(breath|breathe)|short(ness)? of breath|breathless|gasping|wheez|kupumua (kwa shida|vigumu)|siwezi kupumua|kubanwa na kifua/i],
  ["Chest pain", /chest (pain|hurts|ache|tight)|pain in (my|the) chest|maumivu ya kifua|kifua kinauma/i],
  ["Watery diarrhoea", /diarr?h(o)?ea|loose (stool|motion)s?|watery stool|running stomach|runny tummy|kuhara|kuendesha|tumbo la kuhara/i],
  ["Vomiting", /vomit|throwing up|throw up|puk(e|ing)|kutapika|natapika|anatapika/i],
  ["Abdominal pain", /(stomach|abdominal|abdomen|tummy|belly)[^.;]{0,10}(pain|ache|hurts|cramp)|stomach ?ache|tumbo (linauma|kuuma)|maumivu ya tumbo/i],
  ["Fever", /fever|high (temp|temperature)|hot body|body (is )?hot|feverish|temperature (of )?(3[89]|4[0-2])|\b(3[89]|4[0-2])(\.\d)?\s*°?\s*c\b|homa|joto (jingi|kali)|mwili (una|ni) joto/i],
  ["Chills / shivering", /chill|shiver|shaking with cold|feeling cold|baridi|kutetemeka/i],
  ["Headache", /headache|head (pain|hurts|aches)|maumivu ya kichwa|kichwa (kinauma|kuuma)/i],
  ["Cough", /cough|kikohozi|kukohoa|nakohoa/i],
  ["Night sweats", /(night|sleep)[^.;]{0,15}sweat|sweat(ing)?[^.;]{0,15}(at night|in bed)|jasho (usiku|jingi)/i],
  ["Weight loss", /(los(t|ing|e)|dropp(ed|ing))[^.;]{0,10}(weight|kilos?|kgs?)|weight loss|getting thin|nimekonda|kupungua uzito|amekonda/i],
  ["Rash", /rash|spots on (my|the|his|her) (skin|body)|skin (spots|bumps)|upele|vipele/i],
  ["Red eyes", /red eyes?|eyes? (are |is )?red|pink eye|macho mekundu|macho mekundu/i],
  ["Excessive thirst", /(very|always|extremely|so) thirsty|excessive thirst|thirsty all the time|kiu (kali|nyingi|sana)/i],
  ["Frequent urination", /(urinat|pee|peeing|passing urine)[^.;]{0,20}(often|a lot|frequent|many times|all the time)|frequent urination|kukojoa mara kwa mara|kukojoa sana/i],
  ["Body weakness", /weak(ness)?|tired|fatigue|no energy|exhausted|udhaifu|uchovu|nimechoka|mwili (dhaifu|umechoka)/i],
  ["Joint pain", /joint(s)? (pain|ache|hurt)|pain(ful)? (in )?(my )?joints|body ache|aching (body|joints)|maumivu ya viungo|viungo vinauma/i],
];
const NEG_RE = /\b(no|not|never|without|don'?t have|do not have|haven'?t|hakuna|sina|hana|bila)\b[^.;,]{0,25}$/i;
export function understandText(text: string) {
  const found: { symptom: string; phrase: string }[] = [];
  const negated: { symptom: string; phrase: string }[] = [];
  const t = (text || "").slice(0, 1000);
  for (const [symptom, re] of LEXICON) {
    const m = t.match(re); if (!m || m.index === undefined) continue;
    const before = t.slice(Math.max(0, m.index - 30), m.index);
    (NEG_RE.test(before) ? negated : found).push({ symptom, phrase: m[0].trim() });
  }
  // A long cough implies cough too; avoid double-reporting the same phrase.
  const ageMatch = t.match(/\b(\d{1,3})\s*(years?|yrs?|y\/o|miaka)\b|\bmiaka\s*(\d{1,3})/i);
  const age = ageMatch ? Number(ageMatch[1] || ageMatch[3]) : undefined;
  const pregnant = /pregnan|expecting|mjamzito|ujauzito/i.test(t);
  return { found, negated, age: age !== undefined && age <= 120 ? age : undefined, pregnant };
}

export function triage(symptoms: string[], age: number, county?: string) {
  const red = symptoms.filter((s) => RED.includes(s));
  const childFever = age < 5 && symptoms.includes("Fever");
  const scored = RULES.map((r) => {
    const max = Object.values(r.sx).reduce((a, b) => a + b, 0);
    const got = symptoms.reduce((a, s) => a + (r.sx[s] || 0), 0);
    return { ...r, conf: got / max, matched: symptoms.filter((s) => r.sx[s]) };
  }).filter((r) => r.conf >= 0.25).sort((a, b) => b.conf - a.conf).slice(0, 3);
  const urgency = red.length || (age < 5 && symptoms.includes("Watery diarrhoea")) ? "Emergency" : childFever || scored.some((s) => s.conf > 0.6) ? "Urgent (today)" : symptoms.length ? "Routine" : "None";
  const service = urgency === "Emergency" ? "Accident & Emergency" : scored[0]?.service || "Outpatient consultation (OPD)";
  // nearest facilities with the service + stock of the key medicine
  const ref = county ? HOSPITALS.find((h) => h[3] === county) : undefined;
  const items = forecastItems();
  const facilities = HOSPITALS.map((h) => {
    const svc = db.prepare("SELECT available FROM services WHERE hospital_id=? AND name=?").get(h[0], service) as any;
    const med = scored[0]?.med ? items.find((i) => i.hospital_id === h[0] && i.name.startsWith(scored[0].med!)) : undefined;
    return { id: h[0], name: h[2], county: h[3], km: ref ? distanceKm(ref[0], h[0]) : null, serviceAvailable: !!svc?.available, medicine: med ? { name: med.name, status: med.status } : null };
  }).sort((a, b) => (a.km ?? 0) - (b.km ?? 0)).slice(0, 4);
  return {
    urgency, service, redFlags: red,
    possibilities: scored.map((s) => ({ name: s.name, confidence: Math.round(s.conf * 100), matched: s.matched })),
    advice: urgency === "Emergency" ? "Go to the nearest Accident & Emergency department now or call an ambulance (dial 1199 / 999)." : urgency === "Urgent (today)" ? "Visit a health facility today. Children under 5 with fever must be tested for malaria." : "Book an outpatient or telemedicine consultation. Monitor symptoms and seek care if they worsen.",
    facilities,
    disclaimer: "AfyaLink triage is decision support based on Kenya Clinical Guidelines danger signs. It is not a diagnosis; a clinician must confirm.",
  };
}
