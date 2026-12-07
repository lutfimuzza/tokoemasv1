"use client";

import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { CameraOff, Loader2, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

interface Props {
  open: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
}

export function MemberScanDialog({ open, onClose, onScan }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [manualCode, setManualCode] = useState("");

  useEffect(() => {
    if (!open) return;
    setError(null);
    setManualCode("");
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let lastTick = 0;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Kamera tidak didukung di browser/koneksi ini. Gunakan input kode di bawah.");
        return;
      }
      setStarting(true);
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStarting(false);

        const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (src: HTMLVideoElement) => Promise<{ rawValue?: string }[]> } }).BarcodeDetector;
        const detector = Detector
          ? new Detector({ formats: ["qr_code", "code_128", "code_39", "ean_13"] })
          : null;

        const tick = async (now: number) => {
          if (!active) return;
          if (now - lastTick >= 150 && video.readyState >= 2 && video.videoWidth > 0) {
            lastTick = now;
            try {
              if (detector) {
                const hits = await detector.detect(video);
                const val = hits.find((h) => h.rawValue)?.rawValue?.trim();
                if (val) {
                  onScanRef.current(val);
                  return;
                }
              }
            } catch {
              // Fallback ke jsQR
            }

            const canvas = canvasRef.current;
            if (canvas) {
              const w = Math.min(640, video.videoWidth);
              const h = Math.round((video.videoHeight / video.videoWidth) * w);
              if (canvas.width !== w) canvas.width = w;
              if (canvas.height !== h) canvas.height = h;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, w, h);
                const img = ctx.getImageData(0, 0, w, h);
                const qr = jsQR(img.data, w, h, { inversionAttempts: "dontInvert" });
                if (qr?.data?.trim()) {
                  onScanRef.current(qr.data.trim());
                  return;
                }
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        setStarting(false);
        setError("Tidak dapat mengakses kamera. Pastikan izin kamera aktif atau gunakan HTTPS.");
      }
    }

    startCamera();

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open]);

  function submitManual(e: React.FormEvent) {
    e.preventDefault();
    const val = manualCode.trim();
    if (!val) return;
    onScan(val);
  }

  return (
    <Dialog open={open} onClose={onClose} title="Scan Kartu Member" description="Arahkan kamera ke QR / barcode kartu member">
      <div className="space-y-4">
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black/90">
          {!error ? (
            <>
              <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              <div className="pointer-events-none absolute inset-0 grid place-items-center">
                <div className="size-48 rounded-2xl border-2 border-amber-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] sm:size-56" />
              </div>
              {starting && (
                <div className="absolute inset-0 grid place-items-center bg-black/60 text-white">
                  <div className="flex items-center gap-2 text-sm">
                    <Loader2 className="size-4 animate-spin" /> Membuka kamera...
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-white/80">
              <CameraOff className="size-8 text-amber-400" />
              <p className="text-xs sm:text-sm">{error}</p>
            </div>
          )}
        </div>

        <form onSubmit={submitManual} className="space-y-2 border-t border-border pt-3">
          <Label>Atau masukkan / scan kode member</Label>
          <div className="flex gap-2">
            <Input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Contoh: MBR-000001"
              className="h-10"
            />
            <Button type="submit" className="h-10 shrink-0">
              <QrCode className="size-4" /> Pakai
            </Button>
          </div>
        </form>
      </div>
    </Dialog>
  );
}
