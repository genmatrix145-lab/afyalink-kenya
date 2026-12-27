import { useEffect, useRef, useState } from "react";
import { Phone, PhoneOff, Video, Mic, MicOff } from "lucide-react";
import { useApp } from "@/lib/app";
import { apiJson } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";

// Peer-to-peer video/voice calls using WebRTC. Signalling goes through the
// authenticated server (/api/rtc → SSE); media flows directly between browsers (DTLS-SRTP encrypted).
let startRef: ((id: number, name: string, video: boolean) => void) | null = null;
export const startCall = (id: number, name: string, video = true) => startRef?.(id, name, video);

type CallState = { peer: number; name: string; status: "calling" | "ringing" | "connected"; video: boolean; offer?: any } | null;

export function CallManager() {
  const { user, onRtc } = useApp();
  const [call, setCall] = useState<CallState>(null);
  const [muted, setMuted] = useState(false);
  const [err, setErr] = useState("");
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const lv = useRef<HTMLVideoElement>(null);
  const rv = useRef<HTMLVideoElement>(null);
  const pendingIce = useRef<any[]>([]);
  const callRef = useRef<CallState>(null);
  callRef.current = call;

  const signal = (to: number, data: any) => apiJson("POST", "/api/rtc", { to, data }).catch(() => {});

  const cleanup = () => {
    pc.current?.close(); pc.current = null;
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null;
    pendingIce.current = []; setCall(null); setMuted(false);
  };

  const makePc = (peer: number) => {
    const p = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    p.onicecandidate = (e) => e.candidate && signal(peer, { type: "ice", candidate: e.candidate });
    p.ontrack = (e) => { if (rv.current) { rv.current.srcObject = e.streams[0]; rv.current.play().catch(() => {}); } };
    p.onconnectionstatechange = () => { if (["failed", "disconnected", "closed"].includes(p.connectionState)) cleanup(); };
    pc.current = p; return p;
  };

  const getMedia = async (video: boolean) => {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { width: 640, height: 360 } : false });
    local.current = s;
    setTimeout(() => { if (lv.current) { lv.current.srcObject = s; lv.current.play().catch(() => {}); } }, 50);
    return s;
  };

  startRef = async (peer, name, video) => {
    if (callRef.current) return;
    setErr("");
    try {
      setCall({ peer, name, status: "calling", video });
      const s = await getMedia(video);
      const p = makePc(peer);
      s.getTracks().forEach((t) => p.addTrack(t, s));
      const offer = await p.createOffer(); await p.setLocalDescription(offer);
      signal(peer, { type: "offer", sdp: offer, video });
    } catch (e: any) { setErr("Could not start the call: " + (e?.message || "camera/microphone blocked")); cleanup(); }
  };

  const accept = async () => {
    const c = callRef.current; if (!c?.offer) return;
    try {
      const s = await getMedia(c.video);
      const p = makePc(c.peer);
      s.getTracks().forEach((t) => p.addTrack(t, s));
      await p.setRemoteDescription(c.offer);
      for (const ic of pendingIce.current) await p.addIceCandidate(ic).catch(() => {});
      pendingIce.current = [];
      const ans = await p.createAnswer(); await p.setLocalDescription(ans);
      signal(c.peer, { type: "answer", sdp: ans });
      setCall({ ...c, status: "connected" });
    } catch (e: any) { setErr("Could not answer: " + (e?.message || "")); signal(c.peer, { type: "hangup" }); cleanup(); }
  };

  const hangup = () => { if (callRef.current) signal(callRef.current.peer, { type: "hangup" }); cleanup(); };

  useEffect(() => {
    onRtc(async ({ from, name, data }: any) => {
      const c = callRef.current;
      if (data.type === "offer") {
        if (c) return signal(from, { type: "busy" });
        setCall({ peer: from, name, status: "ringing", video: !!data.video, offer: data.sdp });
      } else if (data.type === "answer" && pc.current && c && c.peer === from) {
        await pc.current.setRemoteDescription(data.sdp);
        for (const ic of pendingIce.current) await pc.current.addIceCandidate(ic).catch(() => {});
        pendingIce.current = [];
        setCall({ ...c, status: "connected" });
      } else if (data.type === "ice") {
        if (pc.current?.remoteDescription) pc.current.addIceCandidate(data.candidate).catch(() => {});
        else pendingIce.current.push(data.candidate);
      } else if ((data.type === "hangup" || data.type === "busy") && c?.peer === from) {
        if (data.type === "busy") setErr(`${name} is on another call.`);
        cleanup();
      }
    });
    return () => onRtc(null);
  }, [user?.id]);

  useEffect(() => { if (!user) cleanup(); }, [user?.id]);

  if (!call) return err ? <div role="alert" className="fixed bottom-4 right-4 z-50 bg-card border border-border rounded-md p-3 text-sm shadow-lg max-w-xs">{err}<button className="ml-2 underline" onClick={() => setErr("")}>Close</button></div> : null;
  return (
    <div className="fixed bottom-4 right-4 z-50 w-[min(92vw,380px)] bg-card border border-border rounded-lg shadow-xl p-3 space-y-2" data-testid="panel-call">
      <div className="flex items-center justify-between">
        <div><div className="font-semibold text-sm">{call.name}</div><div className="text-xs text-muted-foreground">{call.status === "ringing" ? `Incoming ${call.video ? "video" : "voice"} call…` : call.status === "calling" ? "Calling…" : "Connected · end-to-end encrypted (DTLS-SRTP)"}</div></div>
        {call.video ? <Video className="w-4 h-4 text-primary" /> : <Phone className="w-4 h-4 text-primary" />}
      </div>
      <div className="relative bg-black rounded-md overflow-hidden aspect-video">
        <video ref={rv} playsInline className="w-full h-full object-cover" />
        {call.status !== "ringing" && <video ref={lv} muted playsInline className="absolute bottom-2 right-2 w-24 rounded border border-white/40" />}
        {call.status !== "connected" && <div className="absolute inset-0 grid place-items-center text-white/80 text-sm">{call.status === "ringing" ? "Ringing" : "Waiting for answer"}</div>}
      </div>
      <div className="flex gap-2 justify-center">
        {call.status === "ringing" ? (
          <>
            <Button size="sm" onClick={accept} data-testid="button-accept-call"><Phone className="w-4 h-4 mr-1" />Answer</Button>
            <Button size="sm" variant="destructive" onClick={hangup} data-testid="button-decline-call"><PhoneOff className="w-4 h-4 mr-1" />Decline</Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="outline" onClick={() => { local.current?.getAudioTracks().forEach((t) => (t.enabled = muted)); setMuted(!muted); }} aria-label={muted ? "Unmute" : "Mute"}>{muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}</Button>
            <Button size="sm" variant="destructive" onClick={hangup} data-testid="button-hangup"><PhoneOff className="w-4 h-4 mr-1" />End call</Button>
          </>
        )}
      </div>
    </div>
  );
}
