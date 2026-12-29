// AfyaLink AI Surveillance Engine
// Disease prediction, outbreak detection, validation (backtesting + officer review) and
// model performance monitoring. It reads only aggregate or pseudonymous data through the
// cybersecurity engine's privacy gateway.
import { scan as sharingScan } from "./sharing";
import { db, DAY, dayStr, COUNTIES, DISEASES, HOSPITALS } from "./db";
import { detectSeries, forecastItems, news2, triage, understandText, sentiment } from "./ai";
import { aiGateway, getModelStats, pseudonym } from "./security";

db.exec(`CREATE TABLE IF NOT EXISTS outbreak_reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, county TEXT, disease TEXT, decision TEXT, onset_day TEXT, reviewer TEXT, note TEXT, ts INTEGER);`);
export function seedReviews() {
  if ((db.prepare("SELECT COUNT(*) n FROM outbreak_reviews").get() as any).n) return;
  const ins = db.prepare("INSERT INTO outbreak_reviews (county, disease, decision, onset_day, reviewer, note, ts) VALUES (?,?,?,?,?,?,?)");
  const day = (k: number) => dayStr(new Date(Date.now() - k * DAY));
  // Ground truth for the sample data: outbreaks confirmed by county surveillance teams
  ins.run("Garissa", "Cholera", "confirmed", day(13), "Garissa county surveillance team", "Lab-confirmed Vibrio cholerae O1 (sample data)", Date.now());
  ins.run("Garissa", "Acute watery diarrhoea", "confirmed", day(13), "Garissa county surveillance team", "Linked to the cholera outbreak (sample data)", Date.now());
  ins.run("Turkana", "Measles", "confirmed", day(9), "Turkana county surveillance team", "IgM-positive cluster (sample data)", Date.now());
  ins.run("Kisumu", "Malaria", "confirmed", day(11), "Kisumu county surveillance team", "Seasonal upsurge above threshold (sample data)", Date.now());
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const r1 = (x: number) => Math.round(x * 10) / 10;

function loadSeries() {
  return aiGateway("Disease forecaster", "Disease prediction and outbreak detection", "IDSR case counts (aggregated by county and day)", ["county", "disease", "day", "count"], () => {
    const rows = db.prepare("SELECT county, disease, day, count FROM cases ORDER BY day").all() as any[];
    const m = new Map<string, { county: string; disease: string; days: string[]; counts: number[] }>();
    for (const r of rows) {
      const k = r.county + "|" + r.disease;
      if (!m.has(k)) m.set(k, { county: r.county, disease: r.disease, days: [], counts: [] });
      const s = m.get(k)!; s.days.push(r.day); s.counts.push(r.count);
    }
    return [...m.values()];
  });
}

// Damped log-linear trend forecast with a Poisson-style prediction interval
export function forecastSeries(counts: number[], horizon = 14) {
  const n = counts.length;
  const level = Math.log(1 + mean(counts.slice(n - 7)));
  const y = counts.slice(n - 14).map((x) => Math.log(1 + x));
  const xs = y.map((_, i) => i); const mx = mean(xs), my = mean(y);
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (y[i] - my), 0) / (xs.reduce((a, x) => a + (x - mx) ** 2, 0) || 1);
  const phi = 0.85; let cum = 0;
  return Array.from({ length: horizon }, (_, i) => {
    cum += Math.pow(phi, i + 1) * slope;
    const m = Math.max(0, Math.exp(level + cum) - 1);
    const sdv = Math.sqrt(m * 1.6 + 0.25) * (1 + 0.04 * (i + 1));
    return { mean: m, lo: Math.max(0, m - 1.96 * sdv), hi: m + 1.96 * sdv };
  });
}
const naiveForecast = (counts: number[], h: number) => Array(h).fill(mean(counts.slice(counts.length - 7)));

export function predictions() {
  const series = loadSeries();
  return series.map((s) => {
    const det = detectSeries(s.counts, s.disease);
    const fc = forecastSeries(s.counts, 14);
    const last = s.days[s.days.length - 1];
    const raw = 0.9 * det.z + 0.15 * Math.max(0, det.growth) + (det.level === "Alert" ? 2 : det.level === "Watch" ? 1 : 0);
    const risk = Math.round(100 / (1 + Math.exp(-(raw - 2))));
    const next14 = Math.round(fc.reduce((a, f) => a + f.mean, 0));
    const prev14 = s.counts.slice(-14).reduce((a, b) => a + b, 0);
    return {
      county: s.county, disease: s.disease, level: det.level, risk, z: r1(det.z), growth: det.growth, last7: det.cur, next14, prev14,
      change: prev14 ? Math.round(((next14 - prev14) / prev14) * 100) : next14 > 0 ? 100 : 0,
      why: `${det.why} Risk score combines the anomaly (z), growth rate and alert level.`,
      history: s.counts.slice(-28).map((c, i) => ({ day: s.days[s.days.length - 28 + i], count: c })),
      forecast: fc.map((f, i) => ({ day: dayStr(new Date(new Date(last).getTime() + (i + 1) * DAY)), mean: r1(f.mean), lo: r1(f.lo), hi: r1(f.hi) })),
    };
  }).sort((a, b) => b.risk - a.risk);
}

function latestReviews() {
  const rows = db.prepare("SELECT * FROM outbreak_reviews ORDER BY ts").all() as any[];
  const m = new Map<string, any>(); rows.forEach((r) => m.set(r.county + "|" + r.disease, r));
  return m;
}

export function validation() {
  const series = loadSeries();
  // 1) Forecast backtest: rolling origins, 7-day horizon, compared with a naive "same as last week" model
  const origins = [35, 28, 21, 14, 7];
  const byDisease: Record<string, { err: number; naive: number; inside: number; n: number }> = {};
  const byOrigin: Record<string, { err: number; naive: number; n: number }> = {};
  for (const s of series) {
    const n = s.counts.length;
    for (const back of origins) {
      const o = n - back; if (o < 21) continue;
      const hist = s.counts.slice(0, o), act = s.counts.slice(o, o + 7);
      const fc = forecastSeries(hist, 7), nv = naiveForecast(hist, 7);
      const d = (byDisease[s.disease] ||= { err: 0, naive: 0, inside: 0, n: 0 });
      const label = s.days[o];
      const w = (byOrigin[label] ||= { err: 0, naive: 0, n: 0 });
      act.forEach((a, i) => {
        d.err += Math.abs(fc[i].mean - a); d.naive += Math.abs(nv[i] - a); d.n++; if (a >= fc[i].lo && a <= fc[i].hi) d.inside++;
        w.err += Math.abs(fc[i].mean - a); w.naive += Math.abs(nv[i] - a); w.n++;
      });
    }
  }
  const forecast = Object.entries(byDisease).map(([disease, v]) => ({ disease, mae: r1(v.err / v.n), naiveMae: r1(v.naive / v.n), skill: v.naive ? Math.round((1 - v.err / v.naive) * 100) : 0, coverage: Math.round((v.inside / v.n) * 100), points: v.n }));
  const tot = Object.values(byDisease).reduce((a, v) => ({ err: a.err + v.err, naive: a.naive + v.naive, inside: a.inside + v.inside, n: a.n + v.n }), { err: 0, naive: 0, inside: 0, n: 0 });
  const weekly = Object.entries(byOrigin).sort().map(([week, v]) => ({ week: week.slice(5), mae: Math.round((v.err / v.n) * 100) / 100, naiveMae: Math.round((v.naive / v.n) * 100) / 100 }));

  // 2) Outbreak detection backtest: run the live detector on each of the last 21 days and compare with confirmed outbreaks
  const reviews = latestReviews();
  let tp = 0, fp = 0, fn = 0, tn = 0; const leads: number[] = []; const cases: any[] = [];
  for (const s of series) {
    const n = s.counts.length; let first: string | null = null;
    for (let o = n - 21; o <= n; o++) { if (o < 35) continue; if (detectSeries(s.counts.slice(0, o), s.disease).level === "Alert") { first = s.days[o - 1]; break; } }
    const rv = reviews.get(s.county + "|" + s.disease);
    const truth = rv?.decision === "confirmed";
    if (truth && first) { tp++; if (rv.onset_day) leads.push(Math.round((new Date(first).getTime() - new Date(rv.onset_day).getTime()) / DAY)); }
    else if (truth) fn++; else if (first) fp++; else tn++;
    if (truth || first) cases.push({ county: s.county, disease: s.disease, truth: truth ? "Confirmed outbreak" : rv?.decision === "dismissed" ? "Dismissed by officer" : "Not confirmed", firstAlert: first, onset: rv?.onset_day || null, result: truth && first ? "Detected" : truth ? "Missed" : first ? "False alarm" : "-" });
  }
  const precision = tp + fp ? Math.round((tp / (tp + fp)) * 100) : null;
  const recall = tp + fn ? Math.round((tp / (tp + fn)) * 100) : null;
  const f1 = precision !== null && recall !== null && precision + recall ? Math.round((2 * precision * recall) / (precision + recall)) : null;
  const sortedLeads = [...leads].sort((a, b) => a - b);
  return {
    forecast, weekly,
    forecastOverall: { mae: r1(tot.err / tot.n), naiveMae: r1(tot.naive / tot.n), skill: Math.round((1 - tot.err / tot.naive) * 100), coverage: Math.round((tot.inside / tot.n) * 100), points: tot.n },
    detection: { tp, fp, fn, tn, precision, recall, f1, specificity: tn + fp ? Math.round((tn / (tn + fp)) * 100) : null, medianDaysToDetect: sortedLeads.length ? sortedLeads[Math.floor(sortedLeads.length / 2)] : null, cases },
    method: "Rolling-origin backtest: the models are re-run as if on earlier dates and compared with what actually happened. Unreviewed alerts are counted as false alarms (conservative).",
  };
}

// Built-in test vignettes: re-checked on every run to catch regressions in rule-based models
const TRIAGE_TESTS: [string, number, string][] = [
  ["fever, shivering and headache for 2 days", 30, "Urgent (today)"],
  ["my baby of 2 years has fever", 2, "Urgent (today)"],
  ["I am pregnant and bleeding", 25, "Emergency"],
  ["he had convulsions and is very drowsy", 40, "Emergency"],
  ["bitten by a snake on the leg", 33, "Emergency"],
  ["mild joint pain", 45, "Routine"],
  ["coughing for three weeks with night sweats and weight loss", 38, "Urgent (today)"],
  ["Nina homa na kichwa kinauma, natapika", 28, "Urgent (today)"],
  ["difficulty breathing and chest pain", 60, "Emergency"],
  ["very thirsty and urinating a lot", 50, "Routine"],
];
const SENTIMENT_TESTS: [string, string][] = [
  ["The nurses were kind and the ward was clean", "Positive"], ["Very rude staff and we waited for hours", "Negative"],
  ["Huduma nzuri sana, asante daktari", "Positive"], ["Hospitali chafu na huduma mbaya", "Negative"],
  ["Doctor was professional and explained clearly", "Positive"], ["No medicine in the pharmacy and the X-ray was broken", "Negative"],
  ["It was okay", "Neutral"], ["Fast service, friendly and helpful team", "Positive"],
];

export function performance() {
  const stats = getModelStats();
  const v = validation();
  // stock forecaster backtest: predicted daily use (days -21..-8) vs actual use in the last 7 days
  const items = forecastItems().filter((i: any) => i.category !== "Equipment" && i.series);
  const errs: number[] = [];
  for (const it of items) { const s = it.series as number[]; const pred = mean(s.slice(-21, -7)); const act = mean(s.slice(-7)); if (act >= 1) errs.push(Math.abs(pred - act) / act); }
  const stockMape = errs.length ? Math.round(mean(errs) * 100) : null;
  // input drift: national daily cases, last 7 days vs previous 28 days
  const series = db.prepare("SELECT day, SUM(count) n FROM cases GROUP BY day ORDER BY day").all() as any[];
  const vals = series.map((x) => x.n);
  const drift = vals.length > 35 ? Math.round((mean(vals.slice(-7)) / Math.max(1, mean(vals.slice(-35, -7))) - 1) * 100) : 0;
  const disp = db.prepare("SELECT day, SUM(qty) n FROM inv_tx WHERE type='dispensed' GROUP BY day ORDER BY day").all() as any[];
  const dv = disp.map((x) => x.n);
  const stockDrift = dv.length > 14 ? Math.round((mean(dv.slice(-7)) / Math.max(1, mean(dv.slice(-28, -7))) - 1) * 100) : 0;
  const tri = TRIAGE_TESTS.map(([t, age, exp]) => { const u = understandText(t); const r = triage(u.found.map((f) => f.symptom), Math.min(age, u.age ?? age)); return r.urgency === exp; });
  const triAcc = Math.round((tri.filter(Boolean).length / tri.length) * 100);
  const sen = SENTIMENT_TESTS.map(([t, exp]) => sentiment(t).label === exp);
  const senAcc = Math.round((sen.filter(Boolean).length / sen.length) * 100);
  const status = (ok: boolean, warn: boolean) => (ok ? "Healthy" : warn ? "Monitor" : "Needs review");
  const st = (name: string) => stats[name] || { calls: 0, avgMs: 0, lastRun: null, records: 0 };
  const det = v.detection;
  return [
    { name: "Disease forecaster", version: "1.1", task: "Predict daily cases 14 days ahead per county and disease", metric: `Skill vs naive ${v.forecastOverall.skill}% · interval coverage ${v.forecastOverall.coverage}%`, threshold: "Skill ≥ 0% and coverage ≥ 80%", drift: `${drift >= 0 ? "+" : ""}${drift}% case volume`, status: status(v.forecastOverall.skill >= 0 && v.forecastOverall.coverage >= 80 && Math.abs(drift) < 40, v.forecastOverall.coverage >= 70), ...st("Disease forecaster") },
    { name: "Outbreak detector", version: "1.2", task: "Flag county outbreaks (EARS-style z-score + growth)", metric: `Recall ${det.recall ?? "-"}% · precision ${det.precision ?? "-"}%${det.medianDaysToDetect !== null ? ` · detects in ${det.medianDaysToDetect} days (median)` : ""}`, threshold: "Recall ≥ 75%, precision ≥ 50%", drift: `${drift >= 0 ? "+" : ""}${drift}% case volume`, status: status((det.recall ?? 0) >= 75 && (det.precision ?? 0) >= 50, (det.recall ?? 0) >= 50), ...st("Outbreak detector") },
    { name: "Stock-out forecaster", version: "1.3", task: "Days of cover and reorder quantity per item", metric: `Usage error (MAPE) ${stockMape ?? "-"}%`, threshold: "MAPE ≤ 25%", drift: `${stockDrift >= 0 ? "+" : ""}${stockDrift}% dispensing volume`, status: status((stockMape ?? 100) <= 25 && Math.abs(stockDrift) < 40, (stockMape ?? 100) <= 40), ...st("Stock-out forecaster") },
    { name: "NEWS2 deterioration", version: "2.0", task: "Early-warning score from IoT bedside vitals", metric: "Fixed clinical rule (Royal College of Physicians NEWS2)", threshold: "Matches published score bands", drift: "Not applicable (rule-based)", status: "Healthy", ...st("NEWS2 deterioration") },
    { name: "Symptom triage", version: "1.2", task: "Urgency and nearest suitable hospital from symptoms", metric: `${triAcc}% of ${TRIAGE_TESTS.length} test vignettes correct`, threshold: "100% of danger-sign vignettes", drift: "Not applicable (rule-based)", status: status(triAcc === 100, triAcc >= 80), ...st("Symptom triage") },
    (() => { const sc = sharingScan(); const sv = sc.stats; const mism = sc.shortages.flatMap((x: any) => x.plan.filter((p: any) => p.form !== x.spec.form || p.strength !== x.spec.strength)).length; return { name: "Medicine sharing engine", version: "1.0", task: "Match shortages to safe suppliers (formulation, expiry, reserve, cold chain, distance)", metric: `${sv.matched}/${sv.shortages} shortages matched · ${sv.violations} safety-rule violations · ${mism} formulation mismatches`, threshold: "0 violations and 0 mismatches (hard rule)", drift: "Not applicable (constraint solver)", status: sv.violations === 0 && mism === 0 ? "Healthy" : "Needs review", ...st("Medicine sharing engine") }; })(),
    { name: "Feedback sentiment", version: "1.0", task: "Tone of patient comments (English and Kiswahili)", metric: `${senAcc}% of ${SENTIMENT_TESTS.length} labelled comments correct`, threshold: "≥ 80% accuracy", drift: "Not applicable (lexicon)", status: status(senAcc >= 80, senAcc >= 60), ...st("Feedback sentiment") },
  ];
}

// Patients flagged by NEWS2 for the central dashboard: pseudonymous, no names
export function deteriorating(hospitalIds: number[]) {
  return aiGateway("NEWS2 deterioration", "Central dashboard deterioration list", "IoT vitals (pseudonymous device ID)", ["patient_pseudonym", "ward", "bed", "hr", "spo2", "temp", "rr", "sbp"], () => {
    const out: any[] = [];
    for (const hid of hospitalIds) {
      const pats = db.prepare("SELECT id, ward, bed, hospital_id FROM patients WHERE hospital_id=? AND status='admitted'").all(hid) as any[];
      for (const p of pats) {
        const l = db.prepare("SELECT * FROM vitals WHERE patient_id=? ORDER BY ts DESC LIMIT 1").get(p.id) as any; if (!l) continue;
        const n = news2(l); if (n.score >= 5) out.push({ ref: pseudonym("patient", p.id), hospital: HOSPITALS.find((h) => h[0] === p.hospital_id)?.[2], ward: p.ward, bed: p.bed, score: n.score, risk: n.risk, why: n.why });
      }
    }
    return out.sort((a, b) => b.score - a.score);
  }, { pseudonymised: true });
}

export function reviewOutbreak(county: string, disease: string, decision: "confirmed" | "dismissed", reviewer: string, note: string) {
  const onset = decision === "confirmed" ? (() => {
    const rows = db.prepare("SELECT day, count FROM cases WHERE county=? AND disease=? ORDER BY day DESC LIMIT 21").all(county, disease) as any[];
    const base = mean(rows.slice(14).map((r) => r.count));
    const firstHigh = [...rows].reverse().find((r) => r.count > base * 1.5 + 1);
    return firstHigh?.day || dayStr(new Date());
  })() : null;
  db.prepare("INSERT INTO outbreak_reviews (county, disease, decision, onset_day, reviewer, note, ts) VALUES (?,?,?,?,?,?,?)").run(county, disease, decision, onset, reviewer, note, Date.now());
}
export const reviewLog = () => db.prepare("SELECT * FROM outbreak_reviews ORDER BY ts DESC LIMIT 30").all();
export { COUNTIES, DISEASES };
