import React from 'react';
import { BellRing, Volume2 } from 'lucide-react';
import { useSessionAlarm } from '../hooks/useSessionAlarm.ts';
import type { SessionNotification } from '../types/index.ts';

interface SessionEndModalProps {
  notification: SessionNotification | null;
  onConfirm: (idNotifikasi: string) => void;
  confirming: boolean;
}

export const SessionEndModal: React.FC<SessionEndModalProps> = ({
  notification,
  onConfirm,
  confirming,
}) => {
  const { ringNow, audioBlocked } = useSessionAlarm(Boolean(notification));

  if (!notification) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-end-title"
      aria-describedby="session-end-desc"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 no-print"
    >
      <div
        className="w-full max-w-md bg-white border border-[#62260a] rounded-xl p-6 sm:p-7 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-12 h-12 rounded-full bg-[#FAF5F2] border border-[#E5D3C8] text-[#62260a] flex items-center justify-center mx-auto mb-4">
          <BellRing className="w-6 h-6" />
        </div>

        <h2 id="session-end-title" className="text-lg font-bold text-[#62260a] tracking-tight">
          SESI KURSUS TELAH BERAKHIR
        </h2>

        <p id="session-end-desc" className="mt-3 text-sm text-[#1F1612] leading-relaxed">
          Perhatian! Sesi <span className="font-semibold">{notification.namaSesi}</span> telah
          berakhir. Silakan pastikan kegiatan pembelajaran telah selesai.
        </p>

        <div className="mt-2 text-xs text-[#6B584E]">
          Waktu Notifikasi:{' '}
          <span className="font-mono tabular-nums">{notification.waktuNotifikasi} WITA</span>
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            disabled={confirming}
            onClick={() => onConfirm(notification.idNotifikasi)}
            className="w-full py-3 px-5 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] disabled:opacity-60 text-white text-sm font-bold tracking-wide transition-colors cursor-pointer"
          >
            {confirming ? 'MENYIMPAN...' : 'MENGERTI'}
          </button>

          <button
            type="button"
            onClick={() => {
              void ringNow();
            }}
            className="inline-flex items-center justify-center gap-2 w-full py-2 px-4 rounded-lg border border-[#E5DBD5] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] transition-colors cursor-pointer"
          >
            <Volume2 className="w-4 h-4 shrink-0" />
            <span>{audioBlocked ? 'Aktifkan & Bunyikan Bel' : 'Bunyikan Ulang Bel'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
