import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { PageHeader, Tile, Pill, Loading, inputCls, selectCls } from "@/components/bits";
import { fmtNum } from "@/lib/app";

const PROCEDURES: { title: string; who: string; steps: [string, string][] }[] = [
  { title: "Outpatient (OPD) patient journey", who: "All walk-in and referred patients", steps: [
    ["Registration", "Health records officer opens or retrieves the file, verifies identity and Social Health Authority (SHA) membership with the national ID or birth certificate."],
    ["Triage", "Nurse takes vital signs (temperature, pulse, BP, SpO₂, weight) and assigns a priority: Red (emergency), Yellow (urgent), Green (routine)."],
    ["Consultation", "Clinical officer or doctor takes history, examines and documents a working diagnosis in the EMR."],
    ["Investigations", "Laboratory and imaging requests (malaria test, full blood count, X-ray, ultrasound) with results returned to the clinician."],
    ["Review & treatment plan", "Diagnosis is confirmed, the patient is counselled and an e-prescription or admission is issued."],
    ["Pharmacy", "Pharmacist checks and dispenses medicine, explains dosage and records the issue on the stock card (FEFO)."],
    ["Billing & SHA claim", "Services are billed to SHA/Linda Mama or the patient; Facility Improvement Fund (FIF) receipts issued."],
    ["Follow-up", "Next appointment booked; chronic patients enrolled in clinic and telemedicine follow-up."],
  ]},
  { title: "Accident & Emergency (ETAT / trauma)", who: "Critically ill or injured patients", steps: [
    ["Rapid triage", "Emergency Triage Assessment & Treatment (ETAT+) within minutes of arrival."],
    ["Resuscitation", "ABCDE approach: airway, breathing, circulation, disability, exposure; oxygen and IV fluids."],
    ["Stabilisation & diagnostics", "Point-of-care tests, imaging, blood transfusion if needed."],
    ["Disposition", "Admit to ward, take to theatre, transfer to ICU/HDU, or refer to Level 6 hospital."],
  ]},
  { title: "Admission & inpatient care", who: "Patients needing ward care", steps: [
    ["Admission", "Admission orders, consent, bed allocation and wristband identification."],
    ["Nursing care plan", "Vitals monitored at least 4-hourly – in AfyaLink this is continuous through IoT monitors with a NEWS2 early-warning score."],
    ["Ward rounds", "Daily consultant and MO reviews; multidisciplinary input (nutrition, physiotherapy, social work)."],
    ["Discharge", "Discharge summary, medicines, education material and a recovery plan shared to the patient's Care Hub."],
  ]},
  { title: "Maternity & newborn (Linda Mama)", who: "Pregnant women and newborns", steps: [
    ["Antenatal care", "At least 8 ANC contacts: screening for HIV, syphilis, anaemia, pre-eclampsia; IPTp and tetanus vaccine."],
    ["Labour & delivery", "Monitoring with the partograph; skilled birth attendance; caesarean section when indicated."],
    ["Active management of 3rd stage", "Oxytocin 10 IU within one minute of birth to prevent post-partum haemorrhage."],
    ["Essential newborn care", "Drying, skin-to-skin, early breastfeeding, BCG and OPV-0, vitamin K, tetracycline eye ointment."],
    ["Postnatal care", "Reviews at 48 hours, 1–2 weeks and 6 weeks; family planning counselling."],
  ]},
  { title: "Surgery & theatre", who: "Elective and emergency surgical patients", steps: [
    ["Pre-operative assessment", "Informed consent, anaesthetic review, fasting, investigations, blood cross-match."],
    ["WHO Surgical Safety Checklist", "Sign-in, time-out and sign-out to prevent wrong-site surgery and retained instruments."],
    ["Anaesthesia & procedure", "Sterile technique with autoclaved instruments; theatre register updated."],
    ["Recovery", "Post-anaesthesia monitoring, pain control and transfer to ward."],
  ]},
  { title: "Referral system (Kenya Health Sector Referral Strategy)", who: "Patients moving between facility levels", steps: [
    ["Decide to refer", "When a service is unavailable at the current level (KEPH levels 1–6)."],
    ["Communicate", "Call the receiving facility; complete the national referral form; share records digitally."],
    ["Transport", "County ambulance with a trained escort; patient stabilised before departure."],
    ["Counter-referral", "Receiving hospital sends feedback so the patient is followed up close to home."],
  ]},
  { title: "Medicines & supply chain", who: "Pharmacy, stores and procurement", steps: [
    ["Quantification", "Forecast needs from consumption – AfyaLink's AI calculates days of cover and reorder quantities automatically."],
    ["Ordering", "Order from KEMSA or approved suppliers using county funds and conditional grants."],
    ["Receiving & inspection", "Goods received note (GRN), batch and expiry checks, inspection committee sign-off."],
    ["Storage & issue", "First-expiry-first-out (FEFO), cold chain for vaccines, stock cards and bin cards."],
    ["Reporting & accountability", "Monthly consumption reports to KHIS; usage of government-funded items visible publicly in AfyaLink."],
  ]},
  { title: "Infection prevention & control (IPC)", who: "All staff", steps: [
    ["Hand hygiene", "WHO 5 moments of hand hygiene; alcohol rub at every bedside."],
    ["Personal protective equipment", "Gloves, masks, gowns according to risk."],
    ["Sterilisation", "Instruments decontaminated and autoclaved; logs kept."],
    ["Waste segregation", "Colour-coded bins (black, yellow, red, sharps) and incineration."],
  ]},
  { title: "Health records, reporting & surveillance", who: "Health records and public-health officers", steps: [
    ["Documentation", "Every encounter recorded in the EMR with confidentiality (Data Protection Act 2019, Health Act 2017)."],
    ["Monthly reporting", "MOH 705/717 summaries uploaded to KHIS (DHIS2)."],
    ["Disease surveillance", "Immediately notifiable diseases (cholera, measles, anthrax…) reported through IDSR within 24 hours."],
    ["Quality assessment", "Periodic support supervision using the Kenya Quality Model for Health (KQMH)."],
  ]},
];

export default function Procedures() {
  const { data, isLoading } = useQuery<any[]>({ queryKey: ["/api/services"] });
  const [q, setQ] = useState("");
  const [only, setOnly] = useState("available");
  const rows = (data || []).filter((s) => (s.name + s.department + s.hospital).toLowerCase().includes(q.toLowerCase()) && (only === "all" || s.available));
  const grouped = new Map<string, any[]>();
  rows.forEach((s) => { if (!grouped.has(s.name)) grouped.set(s.name, []); grouped.get(s.name)!.push(s); });
  return (
    <div className="space-y-4">
      <PageHeader title="Services & procedures" desc="Standard procedures followed in Kenya's Level 4 and Level 5 county hospitals, and a live directory showing which hospital offers each service right now." />
      <div className="grid lg:grid-cols-5 gap-4">
        <Tile className="lg:col-span-3" title="Standard hospital procedures" subtitle="Based on Kenya Clinical Guidelines, KEPH levels and KQMH standards">
          <Accordion type="multiple" defaultValue={["0"]}>
            {PROCEDURES.map((p, i) => (
              <AccordionItem key={p.title} value={String(i)}>
                <AccordionTrigger className="text-sm text-left" data-testid={`button-procedure-${i}`}>{p.title}</AccordionTrigger>
                <AccordionContent>
                  <p className="text-xs text-muted-foreground mb-2">For: {p.who}</p>
                  <ol className="space-y-2">
                    {p.steps.map(([t, d], k) => (
                      <li key={t} className="flex gap-3 text-sm">
                        <span className="w-6 h-6 shrink-0 rounded-full bg-accent text-accent-foreground text-xs font-semibold grid place-items-center tnum">{k + 1}</span>
                        <div><div className="font-medium">{t}</div><div className="text-muted-foreground">{d}</div></div>
                      </li>
                    ))}
                  </ol>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Tile>
        <Tile className="lg:col-span-2" title="Where can I get this service?" subtitle="Live across all connected hospitals"
          actions={<select aria-label="Filter" className={selectCls} value={only} onChange={(e) => setOnly(e.target.value)} data-testid="select-service-filter"><option value="available">Available now</option><option value="all">All</option></select>}>
          <input placeholder="Search: dialysis, CT scan, maternity…" className={inputCls + " mb-3"} value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-search-service" />
          {isLoading ? <Loading /> : (
            <ul className="divide-y divide-border max-h-[640px] overflow-y-auto pr-1">
              {Array.from(grouped.entries()).map(([name, list]) => (
                <li key={name} className="py-2.5">
                  <div className="flex justify-between gap-2"><span className="font-medium text-sm">{name}</span><span className="text-xs text-muted-foreground">{list[0].cost ? "KES " + fmtNum(list[0].cost) : "Free"}{list[0].sha_covered ? " · SHA" : ""}</span></div>
                  <div className="flex flex-wrap gap-1 mt-1">{list.map((s) => <Pill key={s.id} tone={s.available ? "good" : "bad"}>{s.hospital}</Pill>)}</div>
                </li>
              ))}
            </ul>
          )}
        </Tile>
      </div>
    </div>
  );
}
