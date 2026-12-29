import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard, Building2, ClipboardList, Activity, Package, Landmark, Bug, MessageSquareHeart, Stethoscope, BookOpenCheck, MessagesSquare, ShieldCheck, ClipboardCheck, Menu, X, LogIn, LogOut, KeyRound, ArrowLeft } from "lucide-react";
import { useApp, timeAgo } from "@/lib/app";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { selectCls, inputCls } from "./bits";
import { useToast } from "@/hooks/use-toast";

const NAV = [
  { group: "Public transparency", items: [
    { href: "/", label: "National overview", icon: LayoutDashboard },
    { href: "/hospitals", label: "Hospitals", icon: Building2 },
    { href: "/procedures", label: "Services & procedures", icon: ClipboardList },
    { href: "/monitor", label: "Live hospital monitor", icon: Activity },
    { href: "/supplies", label: "Medicines & equipment", icon: Package },
    { href: "/funding", label: "Government funding", icon: Landmark },
    { href: "/surveillance", label: "Disease surveillance", icon: Bug },
    { href: "/feedback", label: "Ratings & feedback", icon: MessageSquareHeart },
    { href: "/triage", label: "AI symptom checker", icon: Stethoscope },
  ]},
  { group: "Care & oversight", items: [
    { href: "/care", label: "Care hub", icon: BookOpenCheck },
    { href: "/messages", label: "Messages & calls", icon: MessagesSquare },
    { href: "/assessments", label: "Government assessments", icon: ClipboardCheck },
    { href: "/trust", label: "Security & responsible AI", icon: ShieldCheck },
  ]},
];

export const HOSPITAL_OPTIONS = [
  [1, "Nakuru CRTH"], [2, "Machakos L5"], [3, "JOOTRH Kisumu"], [4, "Coast General"], [5, "Kakamega CGTRH"], [6, "Embu L5"], [7, "Garissa CRH"], [8, "Thika L5"], [9, "Lodwar CRH"], [10, "Kitui CRH"],
] as const;

export function HospitalSelect({ testid = "select-hospital", allowAll = false, value, onChange }: { testid?: string; allowAll?: boolean; value?: number; onChange?: (v: number) => void }) {
  const { hospitalId, setHospitalId } = useApp();
  const v = value ?? hospitalId;
  return (
    <select aria-label="Hospital" data-testid={testid} className={selectCls} value={v} onChange={(e) => (onChange || setHospitalId)(Number(e.target.value))}>
      {allowAll && <option value={0}>All hospitals</option>}
      {HOSPITAL_OPTIONS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
    </select>
  );
}

function Logo() {
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 32 32" width="28" height="28" aria-label="AfyaLink logo" className="text-primary shrink-0">
        <rect x="1" y="1" width="30" height="30" rx="7" fill="currentColor" />
        <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="#fff" />
        <path d="M5 17h5l2-4 3 8 2-5h10" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinejoin="round" strokeLinecap="round" opacity=".0" />
      </svg>
      <div className="leading-tight">
        <div className="font-semibold text-[15px]">AfyaLink Kenya</div>
        <div className="text-[11px] text-muted-foreground">County hospital platform</div>
      </div>
    </div>
  );
}

function LiveBadge() {
  const { live } = useApp();
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground" data-testid="status-live" title="Real-time connection to hospital systems">
      {live.connected ? <span className="live-dot" /> : <span className="w-2 h-2 rounded-full bg-[#B27632]" />}
      <span>{live.connected ? `Live${live.last ? " · update " + timeAgo(live.last) : ""}` : "Reconnecting…"}</span>
    </div>
  );
}

// Back button: steps back through pages visited inside the app; falls back to the overview
function BackButton() {
  const [loc, navigate] = useLocation();
  const stack = useRef<string[]>([]);
  useEffect(() => {
    const st = stack.current;
    if (st[st.length - 1] === loc) return;
    if (st.length > 1 && st[st.length - 2] === loc) st.pop(); else st.push(loc);
  }, [loc]);
  if (loc === "/") return null;
  const goBack = () => {
    if (stack.current.length > 1) window.history.back();
    else navigate("/");
  };
  return (
    <Button size="sm" variant="ghost" onClick={goBack} aria-label="Go back" title="Go back" data-testid="button-back" className="px-2 shrink-0">
      <ArrowLeft className="w-4 h-4 sm:mr-1" /><span className="hidden sm:inline">Back</span>
    </Button>
  );
}

export function LoginDialog() {
  const { loginOpen, setLoginOpen, login } = useApp();
  const { data: accounts } = useQuery<any[]>({ queryKey: ["/api/auth/accounts"] });
  const [uid, setUid] = useState<number | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const { toast } = useToast();
  const roles: Record<string, string> = { patient: "Patients", doctor: "Doctors", nurse: "Nurses & pharmacy", admin: "Hospital administrators", officer: "Government health officers" };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const id = uid ?? accounts?.[0]?.id; if (!id) return;
    setBusy(true);
    try { await login(id, pin); setLoginOpen(false); setPin(""); toast({ title: "Signed in", description: "Your session ends after 15 minutes of inactivity." }); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={loginOpen} onOpenChange={setLoginOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Sign in to AfyaLink</DialogTitle>
          <DialogDescription>Public pages need no account. Sign in to message your care team, record recovery, manage stock or submit assessments.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm font-medium">Demo account
            <select data-testid="select-account" className={cn(selectCls, "w-full mt-1")} value={uid ?? ""} onChange={(e) => setUid(Number(e.target.value))}>
              {Object.keys(roles).map((r) => (
                <optgroup key={r} label={roles[r]}>
                  {accounts?.filter((a) => a.role === r).map((a) => <option key={a.id} value={a.id}>{a.name} — {a.title}{a.hospital_id ? ", " + a.hospital : ""}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium">PIN
            <input data-testid="input-pin" type="password" inputMode="numeric" autoComplete="off" className={cn(inputCls, "mt-1")} value={pin} onChange={(e) => setPin(e.target.value)} placeholder="4-digit PIN" />
          </label>
          <p className="text-xs text-muted-foreground flex items-center gap-1"><KeyRound className="w-3 h-3" /> Prototype demo PIN for every account: <b>1234</b>. PINs are stored as salted scrypt hashes.</p>
          {err && <p className="text-sm text-[#8F3A27]" data-testid="text-login-error">{err}</p>}
          <Button type="submit" className="w-full" disabled={busy || pin.length < 4} data-testid="button-login-submit">{busy ? "Signing in…" : "Sign in"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const [open, setOpen] = useState(false);
  const { user, logout, setLoginOpen } = useApp();
  const nav = (
    <nav className="flex flex-col gap-4" aria-label="Main">
      {NAV.map((g) => (
        <div key={g.group}>
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground px-2 mb-1">{g.group}</div>
          {g.items.map((it) => {
            const active = it.href === "/" ? loc === "/" : loc.startsWith(it.href);
            return (
              <Link key={it.href} href={it.href} onClick={() => setOpen(false)} data-testid={`link-nav-${it.href.slice(1) || "home"}`}
                className={cn("flex items-center gap-2.5 px-2 py-1.5 rounded-md text-sm", active ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium" : "text-foreground/80 hover:bg-muted")}>
                <it.icon className="w-4 h-4 shrink-0" />{it.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
  return (
    <div className="min-h-dvh flex">
      <aside className="hidden lg:flex w-60 shrink-0 flex-col gap-5 border-r border-sidebar-border bg-sidebar p-4 sticky top-0 h-dvh overflow-y-auto">
        <Logo />{nav}
        <div className="mt-auto text-[11px] text-muted-foreground leading-snug">Prototype with sample data for demonstration. Not connected to live hospital systems.</div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-72 bg-sidebar p-4 overflow-y-auto flex flex-col gap-5">
            <div className="flex justify-between items-center"><Logo /><button aria-label="Close menu" onClick={() => setOpen(false)} data-testid="button-close-menu"><X className="w-5 h-5" /></button></div>
            {nav}
          </aside>
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-background/95 backdrop-blur border-b border-border">
          <div className="flex items-center gap-3 px-4 lg:px-6 h-14">
            <button className="lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)} data-testid="button-open-menu"><Menu className="w-5 h-5" /></button>
            <BackButton />
            <div className="lg:hidden"><Logo /></div>
            <div className="hidden sm:block"><LiveBadge /></div>
            <div className="ml-auto flex items-center gap-2 min-w-0">
              {user ? (
                <>
                  <div className="hidden md:block text-right leading-tight min-w-0">
                    <div className="text-sm font-medium truncate" data-testid="text-user-name">{user.name}</div>
                    <div className="text-xs text-muted-foreground truncate">{user.title}{user.hospital_id ? " · " + user.hospital : ""}</div>
                  </div>
                  <Button size="sm" variant="outline" onClick={logout} data-testid="button-logout"><LogOut className="w-4 h-4 mr-1" />Sign out</Button>
                </>
              ) : (
                <Button size="sm" onClick={() => setLoginOpen(true)} data-testid="button-login"><LogIn className="w-4 h-4 mr-1" />Sign in</Button>
              )}
            </div>
          </div>
          <div className="sm:hidden px-4 pb-2"><LiveBadge /></div>
        </header>
        <main className="flex-1 p-4 lg:p-6 max-w-[1400px] w-full">{children}</main>
        <footer className="px-4 lg:px-6 py-4 text-xs text-muted-foreground border-t border-border">
          AfyaLink Kenya prototype · Emergency: call 999 / 1199 · Data shown is illustrative sample data for demonstration.
        </footer>
      </div>
      <LoginDialog />
    </div>
  );
}

export function RequireLogin({ roles, children, message }: { roles?: string[]; children: ReactNode; message?: string }) {
  const { user, setLoginOpen } = useApp();
  if (!user || (roles && !roles.includes(user.role))) {
    return (
      <div className="bg-card border border-card-border rounded-md p-6 text-center max-w-lg mx-auto mt-6">
        <ShieldCheck className="w-8 h-8 mx-auto text-primary" />
        <h2 className="text-base font-semibold mt-2">{user ? "Your role can't open this area" : "Sign in required"}</h2>
        <p className="text-sm text-muted-foreground mt-1">{message || "This area contains personal health information and is limited to the patient and their care team."}</p>
        {!user && <Button className="mt-3" onClick={() => setLoginOpen(true)} data-testid="button-require-login">Sign in</Button>}
      </div>
    );
  }
  return <>{children}</>;
}
