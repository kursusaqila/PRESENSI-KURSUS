import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { Download, Printer, X } from 'lucide-react';
import type { Session, Student } from '../types/index.ts';
import { StudentAvatar } from './StudentAvatar.tsx';

interface IdCardModalProps {
  student: Student | null;
  sessions: Session[];
  logoUrl: string;
  onClose: () => void;
}

export const IdCardModal: React.FC<IdCardModalProps> = ({
  student,
  sessions,
  logoUrl,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!student || !svgRef.current) return;
    try {
      JsBarcode(svgRef.current, student.nis, {
        format: 'CODE128',
        width: 2,
        height: 54,
        displayValue: true,
        fontSize: 13,
        font: 'JetBrains Mono, monospace',
        margin: 6,
        lineColor: '#1F1612',
        background: '#ffffff',
      });
    } catch {
      // Ignore invalid barcode render
    }
  }, [student]);

  if (!student) return null;

  const sessionName =
    sessions.find((s) => s.idSesi === student.sesiId)?.namaSesi ?? student.sesiId;

  const handleDownloadPng = () => {
    const canvas = document.createElement('canvas');
    JsBarcode(canvas, student.nis, {
      format: 'CODE128',
      width: 3,
      height: 80,
      displayValue: true,
      fontSize: 16,
      margin: 14,
      lineColor: '#000000',
      background: '#ffffff',
    });
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `BARCODE-${student.nis}.png`;
    a.click();
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="idcard-modal-title"
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5DBD5] flex items-center justify-between no-print">
          <h2 id="idcard-modal-title" className="text-base font-bold text-[#62260a]">
            ID Card & Barcode Code 128
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup ID Card"
            className="p-1.5 rounded-lg text-[#6B584E] hover:bg-[#FAF5F2]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 flex flex-col items-center">
          {/* Printable ID Card Frame */}
          <div className="print-area w-[320px] bg-white border-2 border-[#62260a] rounded-xl overflow-hidden">
            <div className="bg-[#62260a] text-white px-4 py-3 flex items-center gap-3">
              <div className="w-10 h-10 rounded-md bg-white p-1 flex items-center justify-center shrink-0">
                <img
                  src={logoUrl || '/assets/aistudio/LOGO_5ccaf27f.jpg'}
                  alt="Logo Kursus Aqila"
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div>
                <div className="text-sm font-bold tracking-wide">LKP AQILA SA-IJAAN</div>
                <div className="text-[11px] text-white/85">KARTU IDENTITAS PESERTA DIDIK</div>
              </div>
            </div>

            <div className="p-5 flex flex-col items-center text-center">
              <StudentAvatar
                src={student.fotoUrl}
                name={student.namaLengkap}
                sizeClass="w-24 h-24"
                roundedClass="rounded-xl"
                priority={true}
              />

              <div className="mt-3 text-base font-bold text-[#1F1612] leading-snug">
                {student.namaLengkap}
              </div>
              <div className="mt-0.5 text-sm font-mono font-semibold text-[#62260a] tabular-nums">
                {student.nis}
              </div>
              <div className="mt-1 text-xs text-[#6B584E]">{sessionName}</div>

              <div className="mt-4 pt-3 border-t border-[#E5DBD5] w-full flex justify-center">
                <svg ref={svgRef} className="max-w-full h-auto" aria-label={`Barcode ${student.nis}`} />
              </div>
            </div>
          </div>

          <div className="mt-5 w-full flex flex-wrap items-center justify-center gap-2.5 no-print">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download PNG</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak ID Card / Barcode</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
