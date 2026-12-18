import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ScanBarcode } from 'lucide-react';
import type { Session } from '../types/index.ts';
import {
  isValidEducatorCode,
  isValidNis,
  normalizeNisInput,
} from '../utils/attendanceLogic.ts';

interface BarcodeScannerHeroProps {
  onScan: (nis: string) => void;
  sessions: Session[];
  activeSession: Session | null;
  selectedSessionMode: string;
  onChangeSessionMode: (mode: string) => void;
  onOpenCamera: () => void;
  disabled?: boolean;
}

export const BarcodeScannerHero: React.FC<BarcodeScannerHeroProps> = ({
  onScan,
  sessions,
  activeSession,
  selectedSessionMode,
  onChangeSessionMode,
  onOpenCamera,
  disabled = false,
}) => {
  const [value, setValue] = useState('');
  const [isFocused, setIsFocused] = useState(true);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastDispatchedRef = useRef<{ nis: string; time: number }>({ nis: '', time: 0 });

  const focusInput = useCallback(() => {
    if (disabled) return;
    window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
  }, [disabled]);

  // Auto-focus when dashboard mounts or modal closes
  useEffect(() => {
    focusInput();
  }, [focusInput]);

  // Keep scanner focused when clicking non-interactive background areas on dashboard
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      if (disabled) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'SELECT' ||
        tag === 'TEXTAREA' ||
        tag === 'BUTTON' ||
        target.closest('button') ||
        target.closest('select') ||
        target.closest('[role="dialog"]') ||
        target.closest('[role="alertdialog"]')
      ) {
        return;
      }
      focusInput();
    };
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, [disabled, focusInput]);

  const dispatchScan = useCallback(
    (rawText: string) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const cleaned = normalizeNisInput(rawText);
      if (!cleaned) return;

      // Prevent duplicate immediate trigger from Enter following auto-complete within 300ms
      const now = Date.now();
      if (
        lastDispatchedRef.current.nis === cleaned &&
        now - lastDispatchedRef.current.time < 300
      ) {
        setValue('');
        focusInput();
        return;
      }

      lastDispatchedRef.current = { nis: cleaned, time: now };
      setValue('');
      onScan(cleaned);
      focusInput();
    },
    [focusInput, onScan],
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    setValue(nextVal);

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const cleaned = normalizeNisInput(nextVal);
    if (!cleaned) return;

    // Instant dispatch as soon as complete NIS XXXX.XX.XXX or NAI.0000.00.00 is received
    if (isValidNis(cleaned) || isValidEducatorCode(cleaned)) {
      dispatchScan(cleaned);
      return;
    }

    // Fallback pause detection for USB HID scanners without trailing Enter/Tab or partial barcodes
    timerRef.current = window.setTimeout(() => {
      if (cleaned.length >= 4) {
        dispatchScan(cleaned);
      }
    }, 300);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      if (value.trim().length > 0) {
        e.preventDefault();
        dispatchScan(value);
      }
    }
  };

  return (
    <section
      aria-label="Area Scan Barcode ID Card"
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (!target.closest('select') && !target.closest('button')) {
          focusInput();
        }
      }}
      className="h-full bg-[#62260a] text-white rounded-xl p-4 flex flex-col justify-between gap-3 cursor-text"
    >
      <div className="flex items-center gap-2">
        <ScanBarcode className="w-4 h-4 text-white/90 shrink-0" />
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-white tracking-wide leading-tight">
            SCAN ID CARD
          </h2>
          <p className="text-[11px] text-white/75 truncate">
            Pindai barcode NIS peserta atau kode pendidik.
          </p>
        </div>
      </div>

      <div className="relative">
        <label htmlFor="nis-barcode-input" className="sr-only">
          Input Scan Barcode NIS atau Kode Pendidik
        </label>
        <input
          id="nis-barcode-input"
          ref={inputRef}
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          placeholder="2026.01.001 / NAI.2026.01.01"
          className={`w-full pl-3 pr-14 py-2.5 rounded-lg bg-white text-[#1F1612] placeholder:text-[#8C7A70] placeholder:text-xs placeholder:tracking-normal font-mono text-sm sm:text-base font-semibold tracking-wider border-2 transition-colors focus:outline-none ${
            isFocused ? 'border-[#915032] ring-2 ring-white/20' : 'border-white/60'
          }`}
        />
        <span
          className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-wide ${
            isFocused ? 'text-[#15803D]' : 'text-[#915032]'
          }`}
        >
          {isFocused ? 'Siap' : 'Fokus'}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <label htmlFor="session-mode-select" className="sr-only">
            Mode Sesi Scan
          </label>
          <select
            id="session-mode-select"
            value={selectedSessionMode}
            onChange={(e) => {
              onChangeSessionMode(e.target.value);
              focusInput();
            }}
            className="w-full px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#915032] text-white border border-white/20 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer truncate"
          >
            <option value="AUTO">
              {activeSession
                ? `Otomatis (${activeSession.namaSesi})`
                : 'Otomatis (Jadwal WITA)'}
            </option>
            {sessions
              .filter((s) => s.status === 'Aktif')
              .map((s) => (
                <option key={s.idSesi} value={s.idSesi}>
                  {s.namaSesi} ({s.jamMulai}–{s.jamSelesai})
                </option>
              ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onOpenCamera}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold border border-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Camera className="w-3.5 h-3.5 shrink-0" />
          <span>Kamera</span>
        </button>
      </div>
    </section>
  );
};
