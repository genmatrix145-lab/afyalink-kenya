import Database from "better-sqlite3";
import crypto from "node:crypto";

export const db = new Database("data.db");
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS hospitals (id INTEGER PRIMARY KEY, name TEXT, short TEXT, county TEXT, level INTEGER, beds INTEGER, lat REAL, lng REAL, rural INTEGER DEFAULT 0, phone TEXT);
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, role TEXT, hospital_id INTEGER, department TEXT, title TEXT, pin_hash TEXT, salt TEXT, patient_id INTEGER);
CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY AUTOINCREMENT, hospital_id INTEGER, name TEXT, department TEXT, description TEXT, cost INTEGER, sha_covered INTEGER, available INTEGER DEFAULT 1, hours TEXT);
CREATE TABLE IF NOT EXISTS inventory (id INTEGER PRIMARY KEY AUTOINCREMENT, hospital_id INTEGER, name TEXT, category TEXT, unit TEXT, quantity INTEGER, functional INTEGER, reorder_level INTEGER, unit_cost INTEGER, funded_by TEXT, expiry TEXT, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS inv_tx (id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER, hospital_id INTEGER, type TEXT, qty INTEGER, note TEXT, actor TEXT, day TEXT, ts INTEGER);
CREATE INDEX IF NOT EXISTS ix_tx_item ON inv_tx(item_id, day);
CREATE TABLE IF NOT EXISTS funds (id INTEGER PRIMARY KEY AUTOINCREMENT, hospital_id INTEGER, source TEXT, purpose TEXT, allocated INTEGER, spent INTEGER, fiscal_year TEXT);
CREATE TABLE IF NOT EXISTS assessments (id INTEGER PRIMARY KEY AUTOINCREMENT, hospital_id INTEGER, officer TEXT, date TEXT, scores TEXT, overall REAL, notes TEXT, actions TEXT, status TEXT);
CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, hospital_id INTEGER, kind TEXT, message TEXT, actor TEXT, severity TEXT, ts INTEGER);
CREATE INDEX IF NOT EXISTS ix_act ON activity(ts);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT, role TEXT, action TEXT, detail TEXT, ts INTEGER, prev_hash TEXT, hash TEXT);
CREATE TABLE IF NOT EXISTS patients (id INTEGER PRIMARY KEY AUTOINCREMENT, hospital_id INTEGER, name TEXT, age INTEGER, sex TEXT, ward TEXT, bed TEXT, condition TEXT, status TEXT, doctor_id INTEGER, admitted_at INTEGER, trend REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS vitals (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id INTEGER, hr REAL, spo2 REAL, temp REAL, rr REAL, sbp REAL, ts INTEGER);
CREATE INDEX IF NOT EXISTS ix_vit ON vitals(patient_id, ts);
CREATE TABLE IF NOT EXISTS cases (id INTEGER PRIMARY KEY AUTOINCREMENT, county TEXT, disease TEXT, day TEXT, count INTEGER);
CREATE INDEX IF NOT EXISTS ix_cases ON cases(county, disease, day);
CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, hospital_id INTEGER, doctor_id INTEGER, service TEXT, doctor_rating INTEGER, hospital_rating INTEGER, comment TEXT, sentiment REAL, author TEXT, ts INTEGER, response TEXT);
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, from_id INTEGER, to_id INTEGER, kind TEXT, body TEXT, media_id TEXT, ts INTEGER, read INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, mime TEXT, data BLOB, owner INTEGER, ts INTEGER);
CREATE TABLE IF NOT EXISTS education (id INTEGER PRIMARY KEY AUTOINCREMENT, author_id INTEGER, hospital_id INTEGER, title TEXT, category TEXT, body TEXT, media_id TEXT, audience TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS recovery (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_user_id INTEGER, author_id INTEGER, author_role TEXT, pain INTEGER, mobility INTEGER, adherence INTEGER, mood INTEGER, recovery_pct INTEGER, notes TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS queue (id INTEGER PRIMARY KEY AUTOINCREMENT, hospital_id INTEGER, ticket TEXT, service TEXT, triage TEXT, status TEXT, arrived_at INTEGER, served_at INTEGER);
`);

// ---------- deterministic PRNG for seed ----------
let seed = 42;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const ri = (a: number, b: number) => Math.floor(a + rnd() * (b - a + 1));
const pick = <T,>(arr: T[]) => arr[Math.floor(rnd() * arr.length)];
const gauss = () => { let u = 0, v = 0; while (u === 0) u = rnd(); while (v === 0) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

export function hashPin(pin: string, salt: string) {
  return crypto.scryptSync(pin, salt, 32).toString("hex");
}
export const dayStr = (d: Date) => d.toISOString().slice(0, 10);
export const DAY = 86400000;

export const HOSPITALS = [
  [1, "Nakuru County Referral & Teaching Hospital", "Nakuru CRTH", "Nakuru", 5, 680, -0.2833, 36.0667, 0, "+254 51 221 5580"],
  [2, "Machakos Level 5 Hospital", "Machakos L5", "Machakos", 5, 450, -1.5177, 37.2634, 0, "+254 44 212 1031"],
  [3, "Jaramogi Oginga Odinga Teaching & Referral Hospital", "JOOTRH Kisumu", "Kisumu", 5, 520, -0.0917, 34.768, 0, "+254 57 202 0801"],
  [4, "Coast General Teaching & Referral Hospital", "Coast General", "Mombasa", 5, 700, -4.0547, 39.6636, 0, "+254 41 231 4201"],
  [5, "Kakamega County General Teaching & Referral Hospital", "Kakamega CGTRH", "Kakamega", 5, 450, 0.2827, 34.7519, 0, "+254 56 203 0081"],
  [6, "Embu Level 5 Hospital", "Embu L5", "Embu", 5, 400, -0.531, 37.45, 0, "+254 68 203 0451"],
  [7, "Garissa County Referral Hospital", "Garissa CRH", "Garissa", 5, 300, -0.4532, 39.6461, 1, "+254 46 210 2001"],
  [8, "Thika Level 5 Hospital", "Thika L5", "Kiambu", 5, 380, -1.0388, 37.0834, 0, "+254 67 222 1040"],
  [9, "Lodwar County Referral Hospital", "Lodwar CRH", "Turkana", 4, 220, 3.1191, 35.5973, 1, "+254 54 21 041"],
  [10, "Kitui County Referral Hospital", "Kitui CRH", "Kitui", 4, 280, -1.3673, 38.0106, 1, "+254 44 422 2001"],
] as const;

const SERVICES: [string, string, string, number, number, string][] = [
  ["Outpatient consultation (OPD)", "Outpatient", "General medical consultation, review and referral to specialist clinics.", 0, 1, "24/7"],
  ["Accident & Emergency", "Emergency", "Resuscitation, trauma care, emergency triage (ETAT) and stabilisation.", 0, 1, "24/7"],
  ["Maternity & delivery (Linda Mama)", "Maternity", "Antenatal care, normal and caesarean delivery, postnatal care under the Linda Mama programme.", 0, 1, "24/7"],
  ["Immunisation (KEPI)", "MCH", "Kenya Expanded Programme on Immunization: BCG, OPV, Penta, PCV, Measles-Rubella, HPV.", 0, 1, "Mon–Fri 8am–5pm"],
  ["Child welfare & nutrition", "MCH", "Growth monitoring, IMNCI, management of acute malnutrition.", 0, 1, "Mon–Fri 8am–5pm"],
  ["Laboratory services", "Diagnostics", "Haematology, biochemistry, microbiology, malaria microscopy, GeneXpert TB.", 500, 1, "24/7"],
  ["X-ray imaging", "Radiology", "Plain radiography for chest, limbs and trauma.", 1000, 1, "24/7"],
  ["Ultrasound", "Radiology", "Obstetric and abdominal ultrasound.", 1500, 1, "Mon–Sat 8am–6pm"],
  ["CT scan", "Radiology", "Computed tomography (MES programme equipment).", 6000, 1, "Mon–Sat 8am–8pm"],
  ["Surgery & theatre", "Surgery", "General, obstetric, orthopaedic and emergency surgery.", 0, 1, "24/7"],
  ["ICU / HDU", "Critical care", "Intensive and high-dependency care with ventilator support.", 0, 1, "24/7"],
  ["Renal dialysis", "Renal", "Haemodialysis for acute and chronic kidney disease (MES programme).", 0, 1, "Mon–Sat 7am–7pm"],
  ["Oncology & palliative care", "Oncology", "Chemotherapy, cancer screening (cervical, breast, prostate) and palliative care.", 0, 1, "Mon–Fri 8am–5pm"],
  ["Comprehensive Care Centre (HIV)", "CCC", "HIV testing, ART initiation and refills, PrEP, viral load monitoring.", 0, 1, "Mon–Fri 8am–5pm"],
  ["TB clinic", "TB", "TB screening, GeneXpert diagnosis, DOTS treatment and contact tracing.", 0, 1, "Mon–Fri 8am–5pm"],
  ["Pharmacy", "Pharmacy", "Dispensing of essential medicines supplied through KEMSA.", 0, 1, "24/7"],
  ["Mental health clinic", "Mental health", "Psychiatric review, counselling and substance-use support.", 0, 1, "Tue & Thu"],
  ["Physiotherapy & rehabilitation", "Rehab", "Post-surgical, stroke and orthopaedic rehabilitation.", 500, 1, "Mon–Fri 8am–5pm"],
  ["Dental clinic", "Dental", "Extractions, fillings and oral health education.", 500, 0, "Mon–Fri 8am–5pm"],
  ["Eye clinic", "Ophthalmology", "Cataract screening and surgery, refraction.", 500, 1, "Mon, Wed, Fri"],
  ["Blood transfusion", "Diagnostics", "Blood grouping, cross-matching and transfusion (KNBTS linked).", 0, 1, "24/7"],
  ["Ambulance & referral", "Referral", "Emergency transport and inter-facility referral under the Kenya referral strategy.", 0, 1, "24/7"],
  ["Telemedicine consultation", "Outpatient", "Video or chat consultation with a clinician for follow-up and rural patients.", 0, 1, "Mon–Sat 8am–8pm"],
  ["Mortuary", "Support", "Body preservation and post-mortem services.", 1000, 0, "24/7"],
];

// name, category, unit, dailyUse (base), reorder, unitCost, fundedBy
const ITEMS: [string, string, string, number, number, number, string][] = [
  ["Artemether-Lumefantrine 20/120mg", "Medicine", "packs", 40, 400, 120, "National (KEMSA)"],
  ["Amoxicillin 500mg capsules", "Medicine", "packs", 55, 500, 90, "National (KEMSA)"],
  ["Paracetamol 500mg tablets", "Medicine", "packs", 90, 800, 40, "County"],
  ["ORS + Zinc co-pack", "Medicine", "packs", 30, 300, 35, "National (KEMSA)"],
  ["Metformin 500mg tablets", "Medicine", "packs", 25, 250, 70, "County"],
  ["Amlodipine 5mg tablets", "Medicine", "packs", 22, 220, 60, "County"],
  ["Soluble insulin 100IU/ml", "Medicine", "vials", 8, 80, 650, "National (KEMSA)"],
  ["Oxytocin 10IU injection", "Medicine", "ampoules", 15, 150, 55, "National (KEMSA)"],
  ["Magnesium sulphate 50%", "Medicine", "ampoules", 5, 60, 110, "National (KEMSA)"],
  ["TLD (TDF/3TC/DTG) ARVs", "Medicine", "packs", 35, 400, 0, "Donor (Global Fund/PEPFAR)"],
  ["RHZE TB fixed-dose", "Medicine", "packs", 10, 120, 0, "Donor (Global Fund)"],
  ["Ceftriaxone 1g injection", "Medicine", "vials", 30, 300, 85, "County"],
  ["Normal saline 500ml", "Medicine", "bags", 60, 600, 75, "County"],
  ["Anti-rabies vaccine", "Vaccine", "doses", 4, 50, 1200, "National (KEMSA)"],
  ["Anti-snake venom", "Medicine", "vials", 1, 15, 9500, "National (KEMSA)"],
  ["Measles-Rubella vaccine", "Vaccine", "doses", 20, 250, 0, "Donor (GAVI)"],
  ["Malaria RDT kits", "Diagnostic kit", "tests", 50, 500, 65, "Donor (Global Fund)"],
  ["HIV rapid test kits", "Diagnostic kit", "tests", 30, 300, 0, "Donor (PEPFAR)"],
  ["Examination gloves", "Supply", "boxes", 12, 120, 650, "County"],
  ["Syringes 5ml", "Supply", "pieces", 150, 1500, 8, "County"],
];
// name, unit cost, base qty, funded by
const EQUIP: [string, number, number, string][] = [
  ["Oxygen concentrator", 180000, 18, "National (MES)"],
  ["Patient monitor (IoT-enabled)", 350000, 30, "National (MES)"],
  ["Mechanical ventilator", 2800000, 8, "National (MES)"],
  ["Haemodialysis machine", 3200000, 6, "National (MES)"],
  ["Infant incubator", 650000, 10, "County"],
  ["Digital X-ray machine", 9500000, 2, "National (MES)"],
  ["Ultrasound machine", 2400000, 3, "National (MES)"],
  ["Hospital beds", 45000, 0, "County"],
  ["Autoclave sterilizer", 1200000, 3, "County"],
  ["Wheelchairs", 18000, 25, "County"],
];

const DOC_NAMES = [
  ["Dr. Peter Otieno", "Internal Medicine"], ["Dr. Grace Achieng", "Paediatrics"], ["Dr. Samuel Mwangi", "Obstetrics & Gynaecology"],
  ["Dr. Faith Chebet", "Surgery"], ["Dr. Hassan Abdi", "Internal Medicine"], ["Dr. Lucy Wairimu", "Paediatrics"],
  ["Dr. Brian Kiptoo", "Emergency Medicine"], ["Dr. Mercy Nyambura", "Obstetrics & Gynaecology"], ["Dr. Ali Mohamed", "Surgery"],
  ["Dr. Ruth Akinyi", "Internal Medicine"], ["Dr. Kevin Omondi", "Orthopaedics"], ["Dr. Esther Mutheu", "Paediatrics"],
  ["Dr. Daniel Ekal", "Internal Medicine"], ["Dr. Naomi Kanini", "Obstetrics & Gynaecology"], ["Dr. Joseph Wekesa", "Emergency Medicine"],
  ["Dr. Halima Noor", "Paediatrics"], ["Dr. Victor Ndungu", "Surgery"], ["Dr. Agnes Lokol", "Internal Medicine"],
  ["Dr. Paul Musyoka", "Internal Medicine"], ["Dr. Janet Mumbua", "Obstetrics & Gynaecology"],
];

export const COUNTIES = ["Nakuru", "Machakos", "Kisumu", "Mombasa", "Kakamega", "Embu", "Garissa", "Kiambu", "Turkana", "Kitui"];
export const DISEASES = ["Malaria", "Cholera", "Measles", "Typhoid", "Acute respiratory infection", "Acute watery diarrhoea"];
const BASE_CASES: Record<string, number> = { Malaria: 12, Cholera: 0.15, Measles: 0.3, Typhoid: 3, "Acute respiratory infection": 18, "Acute watery diarrhoea": 6 };
const MALARIA_W: Record<string, number> = { Kisumu: 3.5, Kakamega: 2.8, Mombasa: 1.6, Turkana: 1.8, Garissa: 0.9, Nakuru: 0.5, Machakos: 0.4, Embu: 0.3, Kiambu: 0.2, Kitui: 0.8 };

const ASSESS_CATS = ["Leadership & governance", "Infrastructure & utilities", "Human resources & staffing", "Infection prevention & control", "Medicines & supplies", "Medical equipment", "Health records & information", "Patient safety & quality", "Service delivery & waiting times", "Financial management"];
export { ASSESS_CATS };

const PAT_NAMES = ["Amina Wanjiru", "John Kamau", "Fatuma Hassan", "Joseph Ochieng", "Mary Wambui", "Ibrahim Aden", "Lilian Atieno", "Moses Kiprotich", "Esther Naliaka", "Peter Ekiru", "Zawadi Mwende", "Collins Barasa", "Rehema Said", "Dennis Kibet", "Purity Gakii"];
const CONDITIONS = ["Severe malaria", "Pneumonia", "Post-caesarean recovery", "Type 2 diabetes – DKA", "Hypertensive crisis", "Road traffic injury – femur fracture", "Acute gastroenteritis", "Sickle cell crisis", "Post-appendectomy", "Pre-eclampsia", "Congestive heart failure", "Neonatal sepsis"];
const WARDS = ["Medical ward", "Surgical ward", "Maternity ward", "Paediatric ward", "ICU", "HDU"];

const COMMENTS_POS = ["The doctor was very attentive and explained my treatment clearly. Asante sana.", "Excellent care in maternity, the nurses were kind and professional.", "Short waiting time and the pharmacy had all my medicine.", "Very good service, clean wards and friendly staff.", "Daktari alikuwa mzuri sana, alinisikiliza vizuri.", "Quick response at emergency, they saved my son's life.", "Good follow-up through the telemedicine chat, I did not need to travel."];
const COMMENTS_NEU = ["Service was okay but the queue at the lab was long.", "Average experience, the doctor was fine but rushed.", "Normal service, nothing special.", "Took some time at registration but treatment was fine."];
const COMMENTS_NEG = ["Waited for six hours at OPD before being seen, very poor.", "Pharmacy had no medicine and I was told to buy outside.", "The ward was dirty and the toilets were not working.", "Staff were rude and did not explain anything. Huduma mbaya.", "X-ray machine was broken so I was referred elsewhere.", "No oxygen available at night, very bad experience."];

export function seedIfEmpty() {
  const n = (db.prepare("SELECT COUNT(*) c FROM hospitals").get() as any).c;
  if (n > 0) return;
  const now = Date.now();
  const tx = db.transaction(() => {
    const insH = db.prepare("INSERT INTO hospitals VALUES (?,?,?,?,?,?,?,?,?,?)");
    HOSPITALS.forEach((h) => insH.run(...h));

    // users
    const insU = db.prepare("INSERT INTO users (name, role, hospital_id, department, title, pin_hash, salt, patient_id) VALUES (?,?,?,?,?,?,?,?)");
    const mk = (name: string, role: string, hid: number | null, dept: string, title: string, pid: number | null = null) => {
      const salt = crypto.randomBytes(8).toString("hex");
      return insU.run(name, role, hid, dept, title, hashPin("1234", salt), salt, pid).lastInsertRowid as number;
    };
    const officer = mk("James Kiprono", "officer", null, "Quality Assurance & Standards", "MoH Health Officer");
    const doctorIds: Record<number, number[]> = {};
    DOC_NAMES.forEach(([nm, dept], i) => {
      const hid = (i % 10) + 1;
      const id = mk(nm, "doctor", hid, dept, "Medical Officer");
      (doctorIds[hid] ||= []).push(id);
    });
    const nurse = mk("Mary Njeri", "nurse", 1, "Medical ward", "Nursing Officer");
    const admin = mk("Sarah Mutua", "admin", 1, "Administration", "Medical Superintendent");
    mk("Halima Abdullahi", "admin", 7, "Administration", "Medical Superintendent");
    const pharm = mk("Kevin Mutiso", "nurse", 1, "Pharmacy", "Pharmaceutical Technologist");
    const patientUsers: number[] = [];

    // services
    const insS = db.prepare("INSERT INTO services (hospital_id, name, department, description, cost, sha_covered, available, hours) VALUES (?,?,?,?,?,?,?,?)");
    for (const h of HOSPITALS) {
      for (const s of SERVICES) {
        const lvl4 = h[4] === 4;
        let available = 1;
        if (lvl4 && ["CT scan", "Renal dialysis", "Oncology & palliative care", "ICU / HDU"].includes(s[0]) && rnd() < 0.6) available = 0;
        if (rnd() < 0.05) available = 0;
        insS.run(h[0], s[0], s[1], s[2], s[3], s[4], available, s[5]);
      }
    }

    // inventory + 30 days of transactions
    const insI = db.prepare("INSERT INTO inventory (hospital_id, name, category, unit, quantity, functional, reorder_level, unit_cost, funded_by, expiry, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
    const insT = db.prepare("INSERT INTO inv_tx (item_id, hospital_id, type, qty, note, actor, day, ts) VALUES (?,?,?,?,?,?,?,?)");
    for (const h of HOSPITALS) {
      const scale = (h[5] as number) / 500;
      for (const [name, cat, unit, du, reorder, cost, fund] of ITEMS) {
        let w = scale;
        if (name.startsWith("Artemether") || name.startsWith("Malaria RDT")) w *= (MALARIA_W[h[3] as string] ?? 1);
        if (name.startsWith("ORS") && (h[3] === "Garissa")) w *= 3;
        const daily = Math.max(1, du * w);
        // stock scenario
        const r = rnd();
        let cover = r < 0.12 ? 0 : r < 0.25 ? ri(2, 6) : r < 0.4 ? ri(8, 18) : r < 0.9 ? ri(25, 90) : ri(200, 320);
        if (h[0] === 7 && name.startsWith("ORS")) cover = 3;
        if (h[0] === 3 && name.startsWith("Artemether")) cover = 4;
        if (h[0] === 9 && name.startsWith("Measles")) cover = 0;
        const qty = Math.round(daily * cover);
        const exp = new Date(now + ri(20, 700) * DAY);
        const id = insI.run(h[0], name, cat, unit, qty, null, Math.round(reorder * w), cost, fund, dayStr(exp), now).lastInsertRowid as number;
        // history
        let received = false;
        for (let d = 30; d >= 1; d--) {
          const ts = now - d * DAY;
          let q = Math.max(0, Math.round(daily * (1 + 0.22 * gauss())));
          if (rnd() < 0.015) q = Math.round(daily * (4 + rnd() * 2)); // anomalies
          insT.run(id, h[0], "dispensed", q, "Daily dispensing", "Pharmacy", dayStr(new Date(ts)), ts);
          if (!received && d < 25 && rnd() < 0.08) {
            received = true;
            insT.run(id, h[0], "received", Math.round(daily * 45), "KEMSA delivery note #" + ri(10000, 99999), "Stores", dayStr(new Date(ts)), ts);
          }
          if (rnd() < 0.01) insT.run(id, h[0], "expired", Math.round(daily * 2), "Expired stock written off", "Stores", dayStr(new Date(ts)), ts);
        }
      }
      // inject an obvious pilferage-type spike for demo
      for (const [name, cost, base, fund] of EQUIP) {
        let q = name === "Hospital beds" ? (h[5] as number) : Math.max(1, Math.round(base * scale));
        let func = q;
        const r = rnd();
        if (name === "Hospital beds") func = q - ri(0, Math.round(q * 0.04));
        else if (r < 0.35) func = Math.max(0, q - ri(1, Math.max(1, Math.round(q * 0.4))));
        if (h[4] === 4 && (name.includes("Haemodialysis") || name.includes("ventilator")) && rnd() < 0.5) { q = 0; func = 0; }
        insI.run(h[0], name, "Equipment", "units", q, func, Math.max(1, Math.round(q * 0.9)), cost, fund, null, now);
      }
    }
    // explicit anomaly spike yesterday at Nakuru Ceftriaxone
    const cef = db.prepare("SELECT id FROM inventory WHERE hospital_id=1 AND name LIKE 'Ceftriaxone%'").get() as any;
    insT.run(cef.id, 1, "dispensed", 260, "Bulk issue to ward (unverified)", "Pharmacy", dayStr(new Date(now - DAY)), now - DAY);

    // funds
    const insF = db.prepare("INSERT INTO funds (hospital_id, source, purpose, allocated, spent, fiscal_year) VALUES (?,?,?,?,?,?)");
    for (const h of HOSPITALS) {
      const s = (h[5] as number) / 500;
      const rows: [string, string, number][] = [
        ["National Government (MoH)", "Managed Equipment Services (MES) lease", 95e6],
        ["National Government (MoH)", "Essential medicines via KEMSA", 60e6],
        ["County Government", "Recurrent: salaries & operations", 140e6],
        ["County Government", "Infrastructure development", 45e6],
        ["Social Health Authority (SHA)", "Claims reimbursement (SHIF/PHC)", 80e6],
        ["Facility Improvement Fund (FIF)", "User-fee retention for operations", 30e6],
        ["Donor (Global Fund / GAVI / PEPFAR)", "HIV, TB, malaria & vaccines", 35e6],
      ];
      for (const [src, p, a] of rows) {
        const alloc = Math.round(a * s * (0.85 + rnd() * 0.3));
        insF.run(h[0], src, p, alloc, Math.round(alloc * (0.35 + rnd() * 0.5)), "2026/27");
      }
    }

    // assessments
    const insA = db.prepare("INSERT INTO assessments (hospital_id, officer, date, scores, overall, notes, actions, status) VALUES (?,?,?,?,?,?,?,?)");
    for (const h of HOSPITALS) {
      for (let k = 2; k >= 0; k--) {
        const base = 2.6 + rnd() * 1.6 + (2 - k) * 0.15;
        const scores: Record<string, number> = {};
        ASSESS_CATS.forEach((c) => (scores[c] = Math.max(1, Math.min(5, Math.round((base + gauss() * 0.7) * 10) / 10))));
        const overall = Math.round((Object.values(scores).reduce((a, b) => a + b, 0) / ASSESS_CATS.length) * 20);
        insA.run(h[0], "James Kiprono", dayStr(new Date(now - (k * 90 + ri(5, 30)) * DAY)), JSON.stringify(scores), overall,
          pick(["Routine quarterly KQMH support supervision.", "Follow-up visit on previous corrective actions.", "Unannounced inspection after public complaints."]),
          pick(["Repair the 2nd theatre autoclave; restock IPC supplies.", "Fill 4 nursing vacancies in maternity; reduce OPD wait times.", "Update stock cards weekly; reconcile KEMSA deliveries.", "Fix water supply in surgical ward; train staff on waste segregation."]),
          k === 0 ? "Corrective actions pending" : "Closed");
      }
    }

    // patients
    const insP = db.prepare("INSERT INTO patients (hospital_id, name, age, sex, ward, bed, condition, status, doctor_id, admitted_at, trend) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
    const insV = db.prepare("INSERT INTO vitals (patient_id, hr, spo2, temp, rr, sbp, ts) VALUES (?,?,?,?,?,?,?)");
    let pn = 0;
    for (const h of HOSPITALS) {
      for (let k = 0; k < 6; k++) {
        const nm = PAT_NAMES[pn % PAT_NAMES.length]; pn++;
        const trend = (h[0] === 1 && k === 1) || (h[0] === 7 && k === 0) ? 1 : 0;
        const pid = insP.run(h[0], nm, ri(2, 78), rnd() < 0.5 ? "F" : "M", pick(WARDS), String.fromCharCode(65 + k) + "-" + ri(1, 30), pick(CONDITIONS), "admitted", pick(doctorIds[h[0] as number]), now - ri(1, 8) * DAY, trend).lastInsertRowid as number;
        for (let t = 20; t >= 1; t--) insV.run(pid, 78 + gauss() * 6, 97 + gauss(), 36.9 + gauss() * 0.3, 16 + gauss() * 1.5, 122 + gauss() * 8, now - t * 5000);
      }
    }
    // patient user accounts (linked to Nakuru admitted patients 1 & 2)
    patientUsers.push(mk("Amina Wanjiru", "patient", 1, "Outpatient", "Patient", 1));
    patientUsers.push(mk("John Kamau", "patient", 1, "Outpatient", "Patient", 2));

    // cases
    const insC = db.prepare("INSERT INTO cases (county, disease, day, count) VALUES (?,?,?,?)");
    for (const c of COUNTIES) {
      for (const d of DISEASES) {
        let base = BASE_CASES[d];
        if (d === "Malaria") base *= MALARIA_W[c] ?? 1;
        for (let k = 55; k >= 0; k--) {
          let lam = base * (1 + 0.15 * Math.sin(k / 6));
          if (c === "Garissa" && d === "Cholera" && k < 14) lam = 0.6 * Math.exp((14 - k) * 0.2);
          if (c === "Garissa" && d === "Acute watery diarrhoea" && k < 14) lam = base * (1 + (14 - k) * 0.18);
          if (c === "Kisumu" && d === "Malaria" && k < 12) lam = base * (1 + (12 - k) * 0.07);
          if (c === "Turkana" && d === "Measles" && k < 10) lam = 0.4 + (10 - k) * 0.5;
          // poisson-ish
          const v = Math.max(0, Math.round(lam + Math.sqrt(Math.max(lam, 0.01)) * gauss()));
          insC.run(c, d, dayStr(new Date(now - k * DAY)), v);
        }
      }
    }

    // feedback
    const insFb = db.prepare("INSERT INTO feedback (hospital_id, doctor_id, service, doctor_rating, hospital_rating, comment, sentiment, author, ts, response) VALUES (?,?,?,?,?,?,?,?,?,?)");
    for (const h of HOSPITALS) {
      const q = 0.35 + rnd() * 0.45;
      for (let k = 0; k < 16; k++) {
        const r = rnd();
        const tone = r < q ? "pos" : r < q + 0.25 ? "neu" : "neg";
        const cm = tone === "pos" ? pick(COMMENTS_POS) : tone === "neu" ? pick(COMMENTS_NEU) : pick(COMMENTS_NEG);
        const dr = tone === "pos" ? ri(4, 5) : tone === "neu" ? 3 : ri(1, 2);
        const hr = Math.max(1, Math.min(5, dr + ri(-1, 0)));
        insFb.run(h[0], pick(doctorIds[h[0] as number]), pick(SERVICES)[0], dr, hr, cm, tone === "pos" ? 0.7 : tone === "neu" ? 0 : -0.7, "Anonymous patient", now - ri(0, 60) * DAY - ri(0, 86400) * 1000, null);
      }
    }

    // education
    const insE = db.prepare("INSERT INTO education (author_id, hospital_id, title, category, body, media_id, audience, ts) VALUES (?,?,?,?,?,?,?,?)");
    const d1 = doctorIds[1][0], d2 = doctorIds[1][1];
    insE.run(d1, 1, "Living well with Type 2 diabetes", "Chronic disease", "Take metformin with meals, check your blood sugar as advised, and walk for at least 30 minutes a day. Reduce sugary drinks and white bread; choose sukuma wiki, beans and whole grains. Attend the diabetes clinic every month and bring your glucose diary.", null, "All patients", now - 6 * DAY);
    insE.run(d2, 1, "Danger signs in children under 5", "Child health", "Bring the child to the hospital immediately if they cannot drink or breastfeed, vomit everything, have convulsions, are very sleepy, or breathe fast. Keep giving ORS and zinc for diarrhoea, and complete all KEPI vaccines.", null, "Parents & caregivers", now - 3 * DAY);
    insE.run(d1, 1, "After your discharge: recovery checklist", "Recovery", "Finish all prescribed medicine, keep your wound clean and dry, and record your pain score daily in AfyaLink. Report fever above 38°C, increasing pain or bleeding through the chat so your doctor can review you.", null, "Discharged patients", now - 1 * DAY);
    insE.run(doctorIds[7][0], 7, "Cholera prevention at home", "Outbreak alert", "Boil or treat drinking water, wash hands with soap after the toilet and before eating, and eat food while hot. Start ORS immediately if anyone has watery diarrhoea and come to the nearest facility.", null, "Community", now - 2 * DAY);

    // recovery
    const insR = db.prepare("INSERT INTO recovery (patient_user_id, author_id, author_role, pain, mobility, adherence, mood, recovery_pct, notes, ts) VALUES (?,?,?,?,?,?,?,?,?,?)");
    const amina = patientUsers[0];
    [[7, 3, 6, 5, 35], [6, 4, 7, 6, 48], [4, 6, 8, 7, 62], [3, 7, 9, 7, 74]].forEach((r, i) =>
      insR.run(amina, i % 2 ? amina : d1, i % 2 ? "patient" : "doctor", r[0], r[1], r[2], r[3], r[4], i % 2 ? "Feeling better, walking around the ward." : "Responding well to treatment; continue current plan.", now - (8 - i * 2) * DAY));

    // messages
    const insM = db.prepare("INSERT INTO messages (from_id, to_id, kind, body, media_id, ts, read) VALUES (?,?,?,?,?,?,1)");
    insM.run(amina, d1, "text", "Good morning daktari, the pain in my side has reduced since yesterday.", null, now - 26 * 3600e3);
    insM.run(d1, amina, "text", "Good to hear, Amina. Please keep taking the medicine after meals and record your pain score today.", null, now - 25 * 3600e3);
    insM.run(amina, d1, "text", "Sawa, I have recorded it. Can I start walking outside?", null, now - 3 * 3600e3);
    insM.run(nurse, d1, "text", "Bed A-12 vitals trending down, please review when you can.", null, now - 2 * 3600e3);

    // queue
    const insQ = db.prepare("INSERT INTO queue (hospital_id, ticket, service, triage, status, arrived_at, served_at) VALUES (?,?,?,?,?,?,?)");
    for (const h of HOSPITALS) for (let k = 0; k < 8; k++) insQ.run(h[0], "Q" + ri(100, 999), pick(["OPD", "Lab", "Pharmacy", "MCH", "CCC"]), pick(["Green", "Green", "Yellow", "Red"]), k < 3 ? "served" : "waiting", now - ri(5, 180) * 60000, k < 3 ? now - ri(1, 60) * 60000 : null);

    // activity
    const insAct = db.prepare("INSERT INTO activity (hospital_id, kind, message, actor, severity, ts) VALUES (?,?,?,?,?,?)");
    for (const h of HOSPITALS) {
      insAct.run(h[0], "system", `${h[2]} connected to AfyaLink national monitoring`, "System", "info", now - 3600e3);
    }
    void officer; void admin; void pharm;
  });
  tx();
}
