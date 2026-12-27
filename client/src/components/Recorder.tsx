import { useEffect, useRef, useState } from "react";
import { Mic, Video, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export const blobToBase64 = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(b); });

export function Recorder({ onDone, compact }: { onDone: (b: Blob, kind: "audio" | "video") => void; compact?: boolean }) {
  const [mode, setMode] = useState<"audio" | "video" | null>(null);
  const [err, setErr] = useState("");
  const [secs, setSecs] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const timer = useRef<any>(null);

  const stopAll = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; clearInterval(timer.current); setMode(null); setSecs(0); };
  useEffect(() => () => stopAll(), []);

  const start = async (kind: "audio" | "video") => {
    setErr("");
    try {
      const s = await navigator.mediaDevices.getUserMedia(kind === "video" ? { video: { width: 640, height: 360 }, audio: true } : { audio: true });
      stream.current = s; setMode(kind);
      if (kind === "video" && vid.current) { vid.current.srcObject = s; vid.current.play().catch(() => {}); }
      const chunks: BlobPart[] = [];
      const mt = kind === "video" ? (MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "video/mp4") : (MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4");
      const r = new MediaRecorder(s, { mimeType: mt, videoBitsPerSecond: 600000, audioBitsPerSecond: 48000 });
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => { onDone(new Blob(chunks, { type: mt }), kind); stopAll(); };
      r.start(); rec.current = r;
      timer.current = setInterval(() => setSecs((x) => { if (x >= 89) r.stop(); return x + 1; }), 1000);
    } catch (e: any) {
      setErr("Camera or microphone unavailable: " + (e?.message || "permission denied") + ". Open the site in its own browser tab and allow access.");
      stopAll();
    }
  };

  return (
    <div className="space-y-2">
      <div className={mode === "video" ? "block" : "hidden"}><video ref={vid} muted playsInline className="w-full max-h-56 rounded-md bg-black" /></div>
      <div className="flex flex-wrap items-center gap-2">
        {!mode ? (
          <>
            <Button type="button" size="sm" variant="outline" onClick={() => start("audio")} data-testid="button-record-audio"><Mic className="w-4 h-4 mr-1" />{compact ? "Voice" : "Record voice note"}</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => start("video")} data-testid="button-record-video"><Video className="w-4 h-4 mr-1" />{compact ? "Video" : "Record video"}</Button>
          </>
        ) : (
          <>
            <span className="text-sm flex items-center gap-1.5 tnum"><span className="w-2 h-2 rounded-full bg-[#B5533C] animate-pulse" />Recording {mode} · {secs}s / 90s</span>
            <Button type="button" size="sm" onClick={() => rec.current?.stop()} data-testid="button-stop-recording"><Square className="w-4 h-4 mr-1" />Stop & attach</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { if (rec.current) rec.current.onstop = null; rec.current?.stop(); stopAll(); }} aria-label="Cancel recording"><X className="w-4 h-4" /></Button>
          </>
        )}
      </div>
      {err && <p className="text-xs text-[#8F3A27]">{err}</p>}
    </div>
  );
}
