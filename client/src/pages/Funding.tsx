import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from "recharts";
import { PageHeader, Tile, Kpi, Pill, Loading, AiNote, Empty, selectCls } from "@/components/bits";
import { HospitalSelect } from "@/components/Shell";
import { useApp, fmtKES, fmtNum } from "@/lib/app";

export default function Funding() {
  const { hospitalId } = useApp();
  const [scope, setScope] = useState<number>(hospitalId);
  const [src, setSrc] = useState("Government only");
  const { data, isLoading } = useQuery<any>({ queryKey: ["/api/funding", scope ? { hospitalId: scope } : undefined] });
  if (isLoading || !data) return <div><PageHeader title="Government funding & usage" /><Loading rows={6} /></div>;
  const bySource = new Map<string, { source: string; allocated: number; spent: number }>();
  data.funds.forEach((f: any) => { const k = f.source; const e = bySource.get(k) || { source: k, allocated: 0, spent: 0 }; e.allocated += f.allocated; e.spent += f.spent; bySource.set(k, e); });
  const chart = Array.from(bySource.values()).map((r) => ({ ...r, short: r.source.replace(" Government", " Govt").replace("Social Health Authority", "SHA").replace("Facility Improvement Fund", "FIF").replace(/Donor.*/, "Donors").replace(" (MoH)", "") }));
  const alloc = data.funds.reduce((a: number, f: any) => a + f.allocated, 0);
  const spent = data.funds.reduce((a: number, f: any) => a + f.spent, 0);
  const usage = data.usage.filter((u: any) => src === "All sources" || (src === "Government only" ? /National|County/.test(u.funded_by) : u.funded_by.startsWith("Donor")));
  const usedValue = usage.reduce((a: number, u: any) => a + u.value, 0);
  const wasted = usage.reduce((a: number, u: any) => a + u.wastedValue, 0);
  const itemsAgg = new Map<string, any>();
  usage.filter((u: any) => u.category !== "Equipment").forEach((u: any) => { const e = itemsAgg.get(u.name) || { ...u, received: 0, used: 0, wasted: 0, balance: 0, value: 0, wastedValue: 0, transferred: 0 }; ["received", "used", "wasted", "balance", "value", "wastedValue", "transferred"].forEach((k) => (e[k] += u[k] || 0)); itemsAgg.set(u.name, e); });
  const items = Array.from(itemsAgg.values()).sort((a, b) => b.value - a.value);
  const equip = usage.filter((u: any) => u.category === "Equipment");
  return (
    <div className="space-y-4">
      <PageHeader title="Government funding & usage" desc="Where public money goes: budget allocations by source, how every government-funded item was used, what was wasted, and AI flags for unusual consumption." actions={<HospitalSelect allowAll value={scope} onChange={setScope} testid="select-funding-hospital" />} />
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Kpi label="Allocated FY 2026/27" value={fmtKES(alloc)} hint="All funding sources" />
        <Kpi label="Spent to date" value={fmtKES(spent)} hint={Math.round((spent / alloc) * 100) + "% absorption"} />
        <Kpi label="Medicines used (30 days)" value={fmtKES(usedValue)} hint="Value dispensed to patients" />
        <Kpi label="Wasted / expired" value={fmtKES(wasted)} tone={wasted > 0 ? "warn" : "good"} hint={usedValue ? ((wasted / usedValue) * 100).toFixed(1) + "% of usage value" : ""} />
        <Kpi label="Consumption anomalies" value={data.anomalies.length} tone={data.anomalies.length ? "bad" : "good"} hint="Flagged for audit" />
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        <Tile className="lg:col-span-2" title="Allocation vs spending by source" subtitle="KES, fiscal year 2026/27" source="Sample budget figures for demonstration">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ left: 10, right: 6 }}>
                <CartesianGrid stroke="#ECEBE5" vertical={false} />
                <XAxis dataKey="short" tick={{ fontSize: 11 }} interval={0} />
                <YAxis tickFormatter={(v) => fmtKES(v).replace("KES ", "")} tick={{ fontSize: 11 }} width={50} />
                <Tooltip formatter={(v: any) => fmtKES(v)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="allocated" name="Allocated" fill="#77766F" isAnimationActive={false} />
                <Bar dataKey="spent" name="Spent" fill="#20808D" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Tile>
        <Tile title="AI usage anomalies" subtitle="Dispensing far above normal – possible leakage or data error">
          <ul className="space-y-2 max-h-72 overflow-y-auto">
            {data.anomalies.map((a: any, k: number) => (
              <li key={k} className="text-sm border border-[#E8C7BD] bg-[#FBF1EE] rounded-md p-2.5" data-testid={`card-anomaly-${k}`}>
                <div className="font-medium">{a.name}</div><div className="text-xs">{a.hospital} · {a.value} vs normal {a.baseline}/day · z = {a.z}</div>
              </li>
            ))}
            {!data.anomalies.length && <Empty>No anomalies detected.</Empty>}
          </ul>
          <AiNote>Statistical flag (more than 3 standard deviations above the 27-day mean). Auditors verify before any action; a flag is not an accusation.</AiNote>
        </Tile>
      </div>
      <Tile title="Budget lines" subtitle="Purpose of each allocation">
        <div className="overflow-x-auto -mx-4 px-4">
          <table className="w-full text-sm min-w-[640px] tnum">
            <thead className="text-left text-xs text-muted-foreground border-b border-border"><tr><th className="py-2 font-medium">{scope ? "Source" : "Hospital · source"}</th><th className="font-medium">Purpose</th><th className="font-medium text-right">Allocated</th><th className="font-medium text-right">Spent</th><th className="font-medium w-40">Absorption</th></tr></thead>
            <tbody>{data.funds.slice(0, scope ? 50 : 21).map((f: any) => { const p = Math.round((f.spent / f.allocated) * 100); return (
              <tr key={f.id} className="border-b border-border last:border-0"><td className="py-2">{scope ? "" : f.hospital + " · "}{f.source}</td><td className="text-muted-foreground">{f.purpose}</td><td className="text-right">{fmtKES(f.allocated)}</td><td className="text-right">{fmtKES(f.spent)}</td><td><div className="flex items-center gap-2"><div className="flex-1 h-1.5 bg-muted rounded"><div className="h-1.5 bg-[#20808D] rounded" style={{ width: p + "%" }} /></div><span className="text-xs w-9">{p}%</span></div></td></tr>); })}</tbody>
          </table>
        </div>
      </Tile>
      <Tile title="How government-funded items were used" subtitle="Last 30 days: received, dispensed to patients, expired and remaining" actions={<select aria-label="Funding source" className={selectCls} value={src} onChange={(e) => setSrc(e.target.value)} data-testid="select-funding-source">{["Government only", "Donor only", "All sources"].map((s) => <option key={s}>{s}</option>)}</select>}>
        <div className="overflow-x-auto -mx-4 px-4 max-h-[520px] overflow-y-auto">
          <table className="w-full text-sm min-w-[720px] tnum">
            <thead className="text-left text-xs text-muted-foreground border-b border-border sticky top-0 bg-card"><tr><th className="py-2 font-medium">Item</th><th className="font-medium">Funded by</th><th className="font-medium text-right">Received</th><th className="font-medium text-right">Used</th><th className="font-medium text-right">Expired</th><th className="font-medium text-right">Balance</th><th className="font-medium text-right">Value used</th></tr></thead>
            <tbody>{items.map((u: any) => (
              <tr key={u.name} className="border-b border-border last:border-0"><td className="py-2 font-medium">{u.name}</td><td className="text-xs">{u.funded_by}</td><td className="text-right">{fmtNum(u.received)}</td><td className="text-right">{fmtNum(u.used)}</td><td className="text-right">{u.wasted ? <Pill tone="warn">{fmtNum(u.wasted)}</Pill> : 0}</td><td className="text-right">{fmtNum(u.balance)}</td><td className="text-right">{fmtKES(u.value)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </Tile>
      {equip.length > 0 && (
        <Tile title="Government-funded equipment" subtitle="Units delivered vs units working (MES = Managed Equipment Services)">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {equip.slice(0, scope ? 20 : 30).map((e: any, k: number) => { const it = data.usage.find((x: any) => x === e); return (
              <div key={k} className="border border-border rounded-md p-2.5 text-sm bg-secondary"><div className="font-medium">{e.name}</div><div className="text-xs text-muted-foreground">{scope ? "" : e.hospital + " · "}{e.funded_by} · {fmtKES(e.unit_cost)} each · balance {fmtNum(it?.balance ?? e.balance)} units</div></div>
            ); })}
          </div>
        </Tile>
      )}
    </div>
  );
}
