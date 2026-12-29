import { Link } from "wouter";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import { Truck, Trash2, Plus, AlertTriangle } from "lucide-react";
import { PageHeader, Tile, Kpi, Pill, Loading, AiNote, Empty, selectCls, inputCls } from "@/components/bits";
import { HospitalSelect } from "@/components/Shell";
import { useApp, fmtNum, fmtKES } from "@/lib/app";
import { apiJson, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

const ORDER: Record<string, number> = { "Stock-out": 0, "Not available": 0, Critical: 1, Low: 2, Overstock: 3, OK: 4 };

function Spark({ series }: { series: number[] }) {
  if (!series?.length) return null;
  const max = Math.max(...series, 1);
  const pts = series.map((v, i) => `${(i / (series.length - 1)) * 80},${22 - (v / max) * 20}`).join(" ");
  return <svg width="80" height="24" aria-hidden><polyline points={pts} fill="none" stroke="#20808D" strokeWidth="1.5" /></svg>;
}

export default function Supplies() {
  const { hospitalId, user } = useApp();
  const { toast } = useToast();
  const [scope, setScope] = useState<number>(hospitalId);
  const [cat, setCat] = useState("All");
  const [status, setStatus] = useState("All");
  const [q, setQ] = useState("");
  const { data, isLoading } = useQuery<any[]>({ queryKey: ["/api/inventory", scope ? { hospitalId: scope } : undefined] });
  const { data: redis } = useQuery<any[]>({ queryKey: ["/api/redistribution"] });
  const [txItem, setTxItem] = useState<any>(null);
  const [tx, setTx] = useState({ type: "dispensed", qty: 1, note: "" });
  const [addOpen, setAddOpen] = useState(false);
  const [nf, setNf] = useState({ name: "", category: "Medicine", unit: "packs", quantity: 100, reorder_level: 50, unit_cost: 100, funded_by: "National (KEMSA)", expiry: "" });

  const canStaff = (hid: number) => user && (user.role === "officer" || (["admin", "nurse", "doctor"].includes(user.role) && user.hospital_id === hid));
  const canAdmin = (hid: number) => user && (user.role === "officer" || (user.role === "admin" && user.hospital_id === hid));
  const inv = () => queryClient.invalidateQueries({ predicate: (qq) => ["/api/inventory", "/api/overview", "/api/redistribution", "/api/funding"].includes(String(qq.queryKey[0])) });
  const record = useMutation({ mutationFn: () => apiJson("POST", `/api/inventory/${txItem.id}/tx`, { ...tx, qty: Number(tx.qty) }), onSuccess: () => { setTxItem(null); inv(); toast({ title: "Recorded", description: "Stock levels updated for everyone." }); }, onError: (e: any) => toast({ title: "Not recorded", description: e.message, variant: "destructive" }) });
  const remove = useMutation({ mutationFn: (id: number) => apiJson("DELETE", `/api/inventory/${id}`), onSuccess: inv });
  const add = useMutation({ mutationFn: () => apiJson("POST", "/api/inventory", { ...nf, hospital_id: scope || hospitalId, quantity: Number(nf.quantity), reorder_level: Number(nf.reorder_level), unit_cost: Number(nf.unit_cost), expiry: nf.expiry || null, functional: nf.category === "Equipment" ? Number(nf.quantity) : null }), onSuccess: () => { setAddOpen(false); inv(); toast({ title: "Item added to register" }); }, onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }) });

  const rows = (data || []).filter((i) => (cat === "All" || i.category === cat || (cat === "Medicines & vaccines" && ["Medicine", "Vaccine"].includes(i.category))) && (status === "All" || i.status === status || (status === "Shortage" && ["Stock-out", "Critical", "Low", "Not available"].includes(i.status))) && i.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name));
  const all = data || [];
  const meds = all.filter((i) => i.category !== "Equipment");
  const eq = all.filter((i) => i.category === "Equipment");
  const byStatus = ["Stock-out", "Critical", "Low", "OK", "Overstock"].map((s) => ({ s, n: meds.filter((i) => i.status === s).length }));
  const needValue = meds.reduce((a, i) => a + i.reorderQty * i.unit_cost, 0);

  return (
    <div className="space-y-4">
      <PageHeader title="Medicines & equipment" desc="Every medicine, vaccine, supply and piece of equipment sponsored by national and county government, with live shortages and AI stock-out forecasts." actions={<>
        <HospitalSelect allowAll value={scope} onChange={setScope} testid="select-supplies-hospital" />
        {scope !== 0 && canStaff(scope) && <Button onClick={() => setAddOpen(true)} data-testid="button-add-item"><Plus className="w-4 h-4 mr-1" />Add item</Button>}
      </>} />
      {isLoading ? <Loading rows={8} /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Kpi testid="kpi-stockout" label="Stock-outs" value={meds.filter((i) => i.status === "Stock-out").length} tone="bad" hint="Zero stock today" />
            <Kpi label="Critical (< 7 days)" value={meds.filter((i) => i.status === "Critical").length} tone="warn" hint="Will run out within a week" />
            <Kpi label="Equipment not working" value={fmtNum(eq.reduce((a, i) => a + (i.quantity - i.functional), 0))} tone="warn" hint={`${eq.filter((i) => i.status === "Not available").length} types not available at all`} />
            <Kpi label="Usage anomalies" value={all.filter((i) => i.anomaly).length} tone="warn" hint="Possible leakage – verify" />
            <Kpi label="Value needed to restock" value={fmtKES(needValue)} hint="60 days of cover" />
          </div>

          <div className="grid lg:grid-cols-3 gap-4">
            <Tile className="lg:col-span-2" title="Stock register" subtitle="Sorted by urgency · days of cover = stock ÷ 14-day average use"
              actions={<div className="flex flex-wrap gap-2">
                <input aria-label="Search items" placeholder="Search" className={inputCls.replace("w-full", "w-32")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-search-item" />
                <select aria-label="Category" className={selectCls} value={cat} onChange={(e) => setCat(e.target.value)} data-testid="select-category">{["All", "Medicines & vaccines", "Medicine", "Vaccine", "Diagnostic kit", "Supply", "Equipment"].map((c) => <option key={c}>{c}</option>)}</select>
                <select aria-label="Status" className={selectCls} value={status} onChange={(e) => setStatus(e.target.value)} data-testid="select-status">{["All", "Shortage", "Stock-out", "Critical", "Low", "OK", "Overstock", "Not available"].map((c) => <option key={c}>{c}</option>)}</select>
              </div>}>
              <div className="overflow-x-auto -mx-4 px-4 max-h-[620px] overflow-y-auto">
                <table className="w-full text-sm min-w-[760px]">
                  <thead className="text-left text-xs text-muted-foreground border-b border-border sticky top-0 bg-card z-10">
                    <tr><th className="py-2 font-medium">Item</th><th className="font-medium">Status</th><th className="font-medium text-right">Stock</th><th className="font-medium text-right">Days left</th><th className="font-medium">30-day use</th><th className="font-medium text-right">Reorder</th><th className="font-medium">Funded by</th><th></th></tr>
                  </thead>
                  <tbody className="tnum">
                    {rows.map((i) => (
                      <tr key={i.id} className="border-b border-border last:border-0 align-top" data-testid={`row-item-${i.id}`}>
                        <td className="py-2 pr-2"><div className="font-medium">{i.name}</div><div className="text-xs text-muted-foreground">{scope === 0 ? i.hospital + " · " : ""}{i.category}{i.expiry ? " · exp " + i.expiry : ""}</div>
                          {i.anomaly && <div className="text-xs text-[#8F3A27] flex gap-1 mt-0.5"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{i.anomaly.why}</div>}
                          {i.expiryRisk > 0 && <div className="text-xs text-[#7E5320]">≈{fmtNum(i.expiryRisk)} {i.unit} may expire before use – redistribute</div>}
                        </td>
                        <td><Pill>{i.status}</Pill></td>
                        <td className="text-right">{i.category === "Equipment" ? `${i.functional}/${i.quantity} working` : `${fmtNum(i.quantity)} ${i.unit}`}</td>
                        <td className="text-right" title={i.why}>{i.daysLeft ?? "—"}</td>
                        <td>{i.series ? <Spark series={i.series} /> : <span className="text-xs text-muted-foreground">—</span>}</td>
                        <td className="text-right">{i.reorderQty ? fmtNum(i.reorderQty) : "—"}</td>
                        <td className="text-xs">{i.funded_by}</td>
                        <td className="whitespace-nowrap text-right">
                          {canStaff(i.hospital_id) && <Button size="sm" variant="outline" onClick={() => { setTxItem(i); setTx({ type: i.category === "Equipment" ? "broken" : "dispensed", qty: 1, note: "" }); }} data-testid={`button-record-${i.id}`}>Record</Button>}
                          {canAdmin(i.hospital_id) && <Button size="icon" variant="ghost" aria-label={`Remove ${i.name}`} onClick={() => remove.mutate(i.id)} data-testid={`button-remove-${i.id}`}><Trash2 className="w-4 h-4" /></Button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rows.length && <Empty>No items match these filters.</Empty>}
              </div>
              {!user && <p className="text-xs text-muted-foreground">Pharmacy and stores staff sign in to record deliveries, dispensing, expiries and equipment faults.</p>}
            </Tile>
            <div className="space-y-4">
              <Tile title="Medicine stock status" subtitle="Number of items in each status">
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={byStatus} margin={{ left: -20, right: 4 }}>
                      <XAxis dataKey="s" tick={{ fontSize: 11 }} interval={0} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="n" name="Items" fill="#20808D" isAnimationActive={false} radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Tile>
              <Tile title="AI redistribution suggestions" subtitle="From the medicine sharing engine — suppliers always keep enough for their own patients" actions={<Link href="/sharing" className="text-xs text-primary font-medium hover:underline" data-testid="link-open-sharing">Open sharing engine →</Link>}>
                <ul className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {(redis || []).slice(0, 8).map((r, k) => (
                    <li key={k} className="text-sm border border-border rounded-md p-2.5 bg-secondary" data-testid={`card-redistribution-${k}`}>
                      <div className="font-medium flex gap-1.5 items-center"><Truck className="w-4 h-4 text-primary shrink-0" />{fmtNum(r.qty)} {r.unit} · {r.item}</div>
                      <div className="text-xs mt-0.5">{r.from} → {r.to} · {r.km} km</div>
                      <p className="text-xs text-muted-foreground mt-1">{r.why}</p>
                    </li>
                  ))}
                  {!redis?.length && <Empty>No transfers needed right now.</Empty>}
                </ul>
                <AiNote>Suggestions are reviewed by the county pharmacist before any transfer.</AiNote>
              </Tile>
            </div>
          </div>
        </>
      )}

      <Dialog open={!!txItem} onOpenChange={(o) => !o && setTxItem(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record stock movement</DialogTitle><DialogDescription>{txItem?.name} · {txItem?.hospital}. Every entry is audit-logged.</DialogDescription></DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); record.mutate(); }}>
            <label className="block text-sm font-medium">Type
              <select className={selectCls + " w-full mt-1"} value={tx.type} onChange={(e) => setTx({ ...tx, type: e.target.value })} data-testid="select-tx-type">
                {(txItem?.category === "Equipment" ? ["received", "broken", "repaired", "transferred"] : ["dispensed", "received", "expired", "transferred"]).map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
              </select></label>
            <label className="block text-sm font-medium">Quantity
              <input type="number" min={1} className={inputCls + " mt-1"} value={tx.qty} onChange={(e) => setTx({ ...tx, qty: Number(e.target.value) })} data-testid="input-tx-qty" /></label>
            <label className="block text-sm font-medium">Note / reference
              <input className={inputCls + " mt-1"} placeholder="e.g. KEMSA delivery note, ward, reason" value={tx.note} onChange={(e) => setTx({ ...tx, note: e.target.value })} data-testid="input-tx-note" /></label>
            <Button type="submit" className="w-full" disabled={record.isPending} data-testid="button-submit-tx">Save</Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add item to register</DialogTitle><DialogDescription>New medicines or equipment become visible to the public immediately.</DialogDescription></DialogHeader>
          <form className="grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <input required minLength={2} className={inputCls + " col-span-2"} placeholder="Item name" value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} data-testid="input-item-name" />
            <select className={selectCls} value={nf.category} onChange={(e) => setNf({ ...nf, category: e.target.value, unit: e.target.value === "Equipment" ? "units" : nf.unit })} data-testid="select-item-category">{["Medicine", "Vaccine", "Diagnostic kit", "Supply", "Equipment"].map((c) => <option key={c}>{c}</option>)}</select>
            <input className={inputCls} placeholder="Unit" value={nf.unit} onChange={(e) => setNf({ ...nf, unit: e.target.value })} />
            <label className="text-xs">Quantity<input type="number" min={0} className={inputCls} value={nf.quantity} onChange={(e) => setNf({ ...nf, quantity: Number(e.target.value) })} data-testid="input-item-qty" /></label>
            <label className="text-xs">Reorder level<input type="number" min={0} className={inputCls} value={nf.reorder_level} onChange={(e) => setNf({ ...nf, reorder_level: Number(e.target.value) })} /></label>
            <label className="text-xs">Unit cost (KES)<input type="number" min={0} className={inputCls} value={nf.unit_cost} onChange={(e) => setNf({ ...nf, unit_cost: Number(e.target.value) })} /></label>
            <label className="text-xs">Expiry<input type="date" className={inputCls} value={nf.expiry} onChange={(e) => setNf({ ...nf, expiry: e.target.value })} /></label>
            <select className={selectCls + " col-span-2"} value={nf.funded_by} onChange={(e) => setNf({ ...nf, funded_by: e.target.value })}>{["National (KEMSA)", "National (MES)", "County", "Donor (Global Fund)", "Donor (GAVI)", "Facility Improvement Fund"].map((c) => <option key={c}>{c}</option>)}</select>
            <Button type="submit" className="col-span-2" disabled={add.isPending} data-testid="button-save-item">Add item</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
