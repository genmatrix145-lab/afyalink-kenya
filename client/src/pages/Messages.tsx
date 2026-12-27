import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Send, Phone, Video, Paperclip, ArrowLeft } from "lucide-react";
import { PageHeader, Pill, Empty, Loading } from "@/components/bits";
import { RequireLogin } from "@/components/Shell";
import { Recorder, blobToBase64 } from "@/components/Recorder";
import { startCall } from "@/components/CallManager";
import { Media } from "@/pages/Care";
import { useApp } from "@/lib/app";
import { apiJson, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const MIME: Record<string, string> = { audio: "audio/webm", video: "video/webm", image: "image/jpeg" };

function Thread({ other, onBack }: { other: any; onBack: () => void }) {
  const { user } = useApp();
  const { toast } = useToast();
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const { data, isLoading } = useQuery<any[]>({ queryKey: [`/api/messages/${other.id}`] });
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); queryClient.invalidateQueries({ queryKey: ["/api/contacts"] }); }, [data?.length]);
  const send = useMutation({
    mutationFn: async (p: { kind: string; body?: string; blob?: Blob }) =>
      apiJson("POST", "/api/messages", { to: other.id, kind: p.kind, body: p.body || "", ...(p.blob ? { media: await blobToBase64(p.blob), mime: p.blob.type } : {}) }),
    onSuccess: () => { setText(""); queryClient.invalidateQueries({ queryKey: [`/api/messages/${other.id}`] }); },
    onError: (e: any) => toast({ title: "Message not sent", description: e.message, variant: "destructive" }),
  });
  return (
    <div className="flex flex-col h-[70vh] min-h-[420px]">
      <div className="flex items-center gap-2 border-b border-border p-3">
        <button className="md:hidden" onClick={onBack} aria-label="Back to contacts"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0"><div className="font-semibold text-sm truncate">{other.name}</div><div className="text-xs text-muted-foreground truncate">{other.title || other.role} {other.department ? "· " + other.department : ""}</div></div>
        <Button size="sm" variant="outline" onClick={() => startCall(other.id, other.name, false)} aria-label="Voice call" data-testid="button-voice-call"><Phone className="w-4 h-4" /></Button>
        <Button size="sm" variant="outline" onClick={() => startCall(other.id, other.name, true)} aria-label="Video call" data-testid="button-video-call"><Video className="w-4 h-4" /></Button>
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-secondary/50" data-testid="list-messages">
        {isLoading ? <Loading /> : !data?.length ? <Empty>No messages yet. Say hello, send a voice note, or start a video call.</Empty> : data.map((m) => {
          const mine = m.from_id === user!.id;
          return (
            <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[80%] rounded-lg px-3 py-2 text-sm space-y-1", mine ? "bg-primary text-primary-foreground" : "bg-card border border-border")}>
                {m.media_id && <Media id={m.media_id} mime={MIME[m.kind]} />}
                {m.body && <p className="whitespace-pre-line break-words">{m.body}</p>}
                <div className={cn("text-[11px]", mine ? "text-primary-foreground/75" : "text-muted-foreground")}>{new Date(m.ts).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{mine && (m.read ? " · Read" : " · Sent")}</div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <div className="border-t border-border p-3 space-y-2">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate({ kind: "text", body: text.trim() }); }}>
          <input className="flex-1 h-9 rounded-md border border-input bg-background px-3 text-sm" placeholder="Type a message…" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} data-testid="input-message" />
          <Button type="submit" size="sm" disabled={!text.trim() || send.isPending} data-testid="button-send-message"><Send className="w-4 h-4" /></Button>
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <Recorder compact onDone={(b, kind) => send.mutate({ kind, blob: b, body: text.trim() })} />
          <label className="inline-flex items-center gap-1 text-sm border border-border rounded-md px-2.5 h-8 cursor-pointer hover:bg-secondary"><Paperclip className="w-4 h-4" />Photo<input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) { if (f.size > 9e6) return toast({ title: "Image too large", variant: "destructive" }); send.mutate({ kind: "image", blob: f, body: text.trim() }); } e.target.value = ""; }} data-testid="input-photo" /></label>
        </div>
      </div>
    </div>
  );
}

function Inbox() {
  const { data, isLoading } = useQuery<any[]>({ queryKey: ["/api/contacts"] });
  const [sel, setSel] = useState<any>(null);
  useEffect(() => { if (!sel && data?.length && window.innerWidth >= 768) setSel(data.find((c) => c.unread) || data[0]); }, [data]);
  return (
    <div className="bg-card border border-border rounded-lg grid md:grid-cols-[260px_1fr] overflow-hidden">
      <aside className={cn("border-r border-border max-h-[70vh] overflow-y-auto", sel && "hidden md:block")}>
        {isLoading ? <Loading /> : data?.map((c) => (
          <button key={c.id} onClick={() => setSel(c)} data-testid={`button-contact-${c.id}`} className={cn("w-full text-left px-3 py-2.5 border-b border-border hover:bg-secondary flex items-center gap-2", sel?.id === c.id && "bg-accent")}>
            <span className="w-8 h-8 rounded-full bg-[#E9F3F3] text-[#1B707B] grid place-items-center text-xs font-semibold shrink-0">{c.name.replace(/^Dr\.\s*/, "").split(" ").map((x: string) => x[0]).slice(0, 2).join("")}</span>
            <span className="flex-1 min-w-0"><span className="block text-sm font-medium truncate">{c.name}</span><span className="block text-xs text-muted-foreground truncate">{c.title || c.role}</span></span>
            {c.unread > 0 && <Pill tone="info">{c.unread}</Pill>}
          </button>
        ))}
      </aside>
      <section className={cn(!sel && "hidden md:block")}>{sel ? <Thread key={sel.id} other={sel} onBack={() => setSel(null)} /> : <Empty>Choose a contact.</Empty>}</section>
    </div>
  );
}

export default function Messages() {
  return (
    <div className="space-y-4">
      <PageHeader title="Messages & calls" desc="Secure chat, voice notes, video messages, photos and live video calls between patients, doctors, staff and health officers. Patients can report how they feel without travelling." />
      <RequireLogin><Inbox /></RequireLogin>
    </div>
  );
}
