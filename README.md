# AfyaLink Kenya

An open, real-time monitoring platform for Kenya's Level 5 and county referral hospitals. Anyone can open it in a browser (Chrome, phone or desktop). It uses AI, simulated IoT devices and data analytics to make public hospitals transparent, accountable and easier to reach, especially in rural areas.

> Prototype for Challenge 6: AI, IoT and data analytics for healthcare access in Kenya. **All data is illustrative sample data.** It is not connected to any real hospital system.

**Live demo:** https://afyalink-kenya.pplx.app (demo accounts use PIN `1234`)

## Problem

- Patients in rural counties (Turkana, Garissa, Kitui) travel long distances only to find that a service is down or a medicine is out of stock.
- Government-funded medicines and equipment are hard to trace, so leakage and stock-outs go unnoticed.
- Ministry of Health and county officers assess hospitals on paper, so results are slow to reach the public and hard to act on.
- Outbreaks such as cholera, measles and malaria are detected late, and patients have few ways to give feedback or follow up remotely.

## What the platform does

| Area | Features |
|---|---|
| National overview | Hospital scorecard (ratings, assessment score, stock-outs, equipment down, bed occupancy, queue) and a live activity feed from every hospital |
| Hospitals | Profile for each Level 4/5 hospital: services, doctors, stock, funding, assessments and reviews |
| Services & procedures | Every service offered (OPD, maternity, theatre, dialysis, CCC and more) with live availability, plus step-by-step patient pathways (registration, triage, consultation, lab, pharmacy, admission, referral, SHA claims) |
| Live hospital monitor | Simulated IoT bedside monitors stream vitals every 5 s. AI calculates a NEWS2 early-warning score, and the page also shows the patient queue and online check-in. Public views are de-identified |
| Medicines & equipment | Every government-sponsored item with stock, days left, 30-day usage, reorder quantity, expiry and funding source. Staff record deliveries, dispensing and faults, and the page updates instantly |
| AI redistribution | Suggests transfers from overstocked to short hospitals, nearest first |
| Government funding | Allocation vs. spending by source (national/KEMSA, county, SHA, donors), plus usage of every item bought |
| Disease surveillance | Outbreak early warning (EARS z-score and growth trend) by county and disease, with a 7-day forecast |
| Ratings & feedback | Patients rate doctors and the hospital (Poor, Medium, Good, Better, Excellent). AI reads sentiment and topics in English and Kiswahili, and the hospital replies publicly |
| AI symptom checker | Gives urgency, likely causes, the right service, and the nearest facility that has the service and the medicine in stock |
| Care hub | Doctors and staff publish lessons (text, video, voice). Patients and clinicians track recovery (pain, mobility, adherence, mood) on a chart |
| Messages & calls | Chat, voice notes, video messages, photos and live WebRTC video/voice calls between patients, doctors, staff and officers |
| Government assessments | Officers score hospitals across 10 KQMH areas. Results include a radar chart, history, findings and corrective actions |
| Security & responsible AI | Model cards, security controls and a tamper-evident audit trail with integrity check |

Every change (stock movement, feedback, assessment, vitals alert) is pushed to all open browsers in real time using Server-Sent Events. If the connection drops, the app falls back to polling.

## AI / ML, IoT and security

- **NEWS2** deterioration scoring from IoT vitals (respiration, SpO₂, BP, pulse, temperature, consciousness)
- **Demand forecasting**: exponentially weighted usage gives days of stock left and reorder quantity, and flags expiry risk
- **Anomaly detection**: z-score > 3 on dispensing flags possible leakage or theft
- **Outbreak detection**: EARS-style z-score against a 28-day baseline, plus log-linear growth and a forecast
- **Sentiment and topic analysis**: an explainable bilingual (English/Kiswahili) lexicon
- **Rule-based triage**: Kenya Clinical Guidelines danger signs and IMCI
- **Security**: salted scrypt PIN hashes with constant-time compare; in-memory session tokens; 15-minute idle sign-out; role-based access; login rate limit; zod validation and input sanitization; de-identified public views; consent for published feedback; SHA-256 hash-chained audit log; peer-to-peer encrypted calls (DTLS-SRTP)
- **Responsible AI**: a human stays in the loop for every alert, every alert explains why it fired, and limitations are documented on the Trust page. Designed with the Kenya Data Protection Act 2019 and Digital Health Act 2023 in mind

## Medicine sharing engine (`/sharing`)

When a hospital runs short of a medicine, AfyaLink automatically:

1. Identifies the shortage (stock below the reorder level or under 14 days of cover).
2. Searches every connected hospital for the **same generic, dosage form and strength** — look-alike products (e.g. dispersible vs. tablet, NPH vs. soluble insulin) are rejected.
3. Counts only **unexpired batches** (FEFO) that still leave at least 30 days of shelf life after the receiver uses them.
4. Calculates a **protected reserve** for each potential supplier: daily demand (raised 50% for an outbreak Alert, 25% for Watch) × (resupply lead time + safety buffer), never below the reorder level or emergency floor, minus stock already committed. Only stock above that reserve can be released.
5. Compares road distance, transport time and storage needs (cold-chain items have a maximum transit time).
6. Scores and recommends the best supplier (fulfilment 40%, transport time 30%, donor margin 15%, waste avoided 15%), splitting across up to two hospitals and sending any gap to KEMSA.

**Safety rule:** AfyaLink never recommends medicine a supplier needs for its own patients. The rule is enforced when the plan is built and re-checked at approval and dispatch, and a self-test reports any violation. Transfers follow Requested → Approved → Dispatched → Received, with inventory and audit records updated at each step.

## Cybersecurity engine (`/security`)

- Authentication: account + PIN (salted scrypt, constant-time check), random server-side session tokens, idle timeout, lockout after 5 wrong PINs.
- Encryption: AES-256-GCM with HKDF sub-keys for chat messages, recovery notes and voice/video/image media at rest.
- Role- and county-scoped access control enforced on the server.
- Tamper-evident SHA-256 hash-chained audit log.
- Intrusion detection: signature rules (SQL injection, XSS, path traversal, command injection) and behaviour rules (brute force, credential spraying, privilege probing, forged tokens, flooding) with automatic blocking; a labelled attack simulation for demos.

## AI surveillance engine (`/ai`)

Disease prediction and outbreak detection per county, officer validation of alerts (confirm/dismiss), backtested model performance and a model registry. All model calls go through a privacy gateway that only passes de-identified, aggregated data and logs every access.

## Central monitoring (`/command`)

One dashboard for authorized users with a Kenya map and Red/Amber/Green status per hospital: hospital managers see their hospital, county health officers their county, the Ministry the whole country. Press Ctrl/⌘+K anywhere for quick search.

## Architecture

```
Browser (React + Vite + Tailwind + Recharts)
   │  REST (JSON)  +  SSE /api/stream (live updates, messages, WebRTC signalling)
   ▼
Node.js / Express API  ── server/ai.ts (NEWS2, forecasting, outbreaks, sentiment, triage)
   │                    ── IoT + operations simulator (vitals every 5 s, dispensing/queue every 12 s)
   ▼
SQLite (better-sqlite3) – hospitals, services, inventory, transactions, funds, assessments,
                          patients, vitals, cases, feedback, messages, media, education, recovery, audit
```

## Demo accounts (PIN `1234` for all)

| Role | Account |
|---|---|
| Patient | Amina Wanjiru, John Kamau (Nakuru CRTH) |
| Doctor | Dr. Peter Otieno (Nakuru), plus two doctors per hospital |
| Nurse | Mary Njeri |
| Pharmaceutical technologist | Kevin Mutiso |
| Medical superintendent (admin) | Sarah Mutua (Nakuru), Halima Abdullahi (Garissa) |
| MoH health officer (national) | James Kiprono |
| County health officer (Kisumu) | Rose Adhiambo |

Public pages need no sign-in.

## Run locally

```bash
npm install
npm run dev          # http://localhost:5000
# production
npm run build && npm start
```

The database `data.db` is created and seeded automatically on first start. Delete it to reset the data.

## Future improvements

- Integrate with KHIS/DHIS2, KEMSA LMIS, SHA claims and the Kenya Master Health Facility List
- Connect real IoT devices over MQTT (bedside monitors, cold-chain fridge sensors, oxygen plant meters)
- USSD/SMS access and a Kiswahili interface for feature phones
- Train ML models on real historical data, validate them clinically, and run fairness audits
- Postgres with row-level security, OAuth/eHealth ID login, end-to-end encrypted messaging and TURN servers

## License

MIT
