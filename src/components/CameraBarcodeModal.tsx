import React, { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

interface CameraBarcodeModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (nis: string) => void;
}

export const CameraBarcodeModal: React.FC<CameraBarcodeModalProps> = ({
  open,
  onClose,
  onDetected,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState<string>('');
  const [manualInput, setManualInput] = useState('');

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;

    async function startCamera() {
      setError('');
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setError('Browser ini tidak mendukung akses kamera.');
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts?: { formats?: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
            };
          }
        ).BarcodeDetector;

        if (!BarcodeDetectorCtor) {
          setError(
            'Pemindaian otomatis kamera (BarcodeDetector) tidak tersedia di browser ini. Gunakan scanner USB HID untuk kecepatan optimal.',
          );
          return;
        }

        const detector = new BarcodeDetectorCtor({ formats: ['code_128', 'code_39', 'qr_code'] });

        const scanFrame = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            if (videoRef.current.readyState >= 2) {
              const results = await detector.detect(videoRef.current);
              const first = results.find((r) => r.rawValue && r.rawValue.trim().length >= 8);
              if (first?.rawValue) {
                onDetected(first.rawValue.trim());
                onClose();
                return;
              }
            }
          } catch {
            // Continue scanning next frame
          }
          rafId = window.requestAnimationFrame(() => {
            window.setTimeout(scanFrame, 150);
          });
        };
        rafId = window.requestAnimationFrame(scanFrame);
      } catch {
        setError('Izin kamera ditolak atau perangkat kamera tidak ditemukan.');
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [open, onClose, onDetected]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-modal-title"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 no-print"
    >
      <div className="w-full max-w-lg bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5DBD5] flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#62260a] font-bold text-base">
            <Camera className="w-5 h-5" />
            <h2 id="camera-modal-title">Scanner Kamera Alternatif</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup kamera"
            className="p-1.5 rounded-lg text-[#6B584E] hover:bg-[#FAF5F2]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="aspect-video w-full rounded-lg bg-[#1F1612] overflow-hidden flex items-center justify-center">
            <video
              ref={videoRef}
              muted
              playsInline
              className="w-full h-full object-cover"
            />
          </div>

          {error && (
            <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-3">
              {error}
            </p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualInput.trim()) {
                onDetected(manualInput.trim());
                setManualInput('');
                onClose();
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Atau ketik NIS (2026.01.001)"
              className="flex-1 px-3.5 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#62260a] text-white text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              Proses
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
