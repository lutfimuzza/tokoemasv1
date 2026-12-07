"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

interface Props {
  open: boolean;
  token: string;
  title?: string;
  onClose: () => void;
  onCaptured: (url: string) => void;
}

/** Ambil foto langsung dari webcam desktop / kamera HP, lalu unggah ke server. */
export function CameraCaptureDialog({ open, token, title = "Foto Barang Penjualan", onClose, onCaptured }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [camError, setCamError] = useState<string | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setCamError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError("Browser tidak mendukung akses kamera langsung. Gunakan tombol Pilih / Kamera HP di bawah.");
      return;
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => {
        if (active) setCamError("Kamera tidak dapat diakses. Pastikan izin kamera diberikan atau pilih foto dari perangkat.");
      });

    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [open, facing]);

  async function uploadBlob(blob: Blob, filename = "photo.jpg") {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("photo", blob, filename);
      const res = await apiFetch<{ data: { url: string } }>("/pos/upload-photo", token, {
        method: "POST",
        body: fd,
      });
      toast.success("Foto barang tersimpan");
      onCaptured(res.data.url);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function snap() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    canvas.toBlob((blob) => {
      if (blob) uploadBlob(blob, "capture.jpg");
    }, "image/jpeg", 0.85);
  }

  return (
    <Dialog open={open} onClose={onClose} title={title} description="Ambil foto barang dengan kamera webcam / HP (opsional).">
      <div className="space-y-4">
        {!camError ? (
          <div className="relative overflow-hidden rounded-2xl border bg-black">
            <video ref={videoRef} autoPlay playsInline muted className="aspect-[4/3] w-full object-cover" />
            <Button
              type="button"
              size="icon"
              variant="secondary"
              onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
              className="absolute right-2 top-2"
              title="Putar kamera"
              aria-label="Putar kamera"
            >
              <RefreshCw />
            </Button>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{camError}</div>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) uploadBlob(f, f.name);
            e.target.value = "";
          }}
        />

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
            <Upload /> Kamera HP / File
          </Button>
          {!camError && (
            <Button type="button" disabled={uploading} onClick={snap}>
              {uploading ? <Loader2 className="animate-spin" /> : <Camera />}
              Ambil Foto
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
