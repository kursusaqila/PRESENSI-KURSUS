import React from 'react';
import { AlertCircle, CheckCircle2, Info, ScanLine, WifiOff } from 'lucide-react';
import type { ScanResponse } from '../types/index.ts';
import { StudentAvatar } from './StudentAvatar.tsx';

interface ScanResultPanelProps {
  result: ScanResponse | null;
  processing: boolean;
}

export const ScanResultPanel: React.FC<ScanResultPanelProps> = ({ result, processing }) => {
  if (!result && !processing) {
    return (
      <section
        aria-label="Hasil Scan Peserta"
        className="h-full bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 flex items-center gap-4"
      >
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-[#FAF5F2] border border-[#E5DBD5] flex items-center justify-center shrink-0 text-[#915032]">
          <ScanLine className="w-8 h-8" />
        </div>
        <div className="min-w-0">
          <h3 className="text-base font-bold text-[#1F1612]">Menunggu Pemindaian Kartu</h3>
          <p className="text-xs sm:text-sm text-[#6B584E] mt-1">
            Identitas dan status presensi peserta akan ditampilkan pada panel ini.
          </p>
        </div>
      </section>
    );
  }

  if (processing && !result) {
    return (
      <section
        aria-label="Memproses Scan"
        className="h-full bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 flex items-center gap-4"
      >
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-[#FAF5F2] border border-[#E5DBD5] shrink-0" />
        <div className="space-y-1">
          <div className="text-sm font-semibold text-[#62260a]">Mencatat kehadiran...</div>
          <div className="text-xs text-[#6B584E]">Memverifikasi data peserta dan menyimpan ke database.</div>
        </div>
      </section>
    );
  }

  if (!result) return null;

  const isSuccess = result.code === 'BERHASIL_ABSEN';
  const isDuplicate = result.code === 'SUDAH_ABSEN';
  const isNetwork = result.code === 'SERVER_ERROR';

  const tone = isSuccess
    ? {
        border: 'border-[#15803D]',
        bg: 'bg-[#F0FDF4]',
        text: 'text-[#15803D]',
        Icon: CheckCircle2,
      }
    : isDuplicate
      ? {
          border: 'border-[#B45309]',
          bg: 'bg-[#FFFBEB]',
          text: 'text-[#B45309]',
          Icon: Info,
        }
      : isNetwork
        ? {
            border: 'border-[#B91C1C]',
            bg: 'bg-[#FEF2F2]',
            text: 'text-[#B91C1C]',
            Icon: WifiOff,
          }
        : {
            border: 'border-[#B91C1C]',
            bg: 'bg-[#FEF2F2]',
            text: 'text-[#B91C1C]',
            Icon: AlertCircle,
          };

  const StatusIcon = tone.Icon;
  const personPhoto = result.student?.fotoUrl ?? result.educator?.fotoUrl;
  const personName = result.student?.namaLengkap ?? result.educator?.namaLengkap;
  const hasPerson = Boolean(result.student || result.educator);

  return (
    <section
      key={`${result.code}-${result.record?.idAbsensi ?? result.student?.nis ?? result.educator?.kodePendidik ?? result.message}`}
      aria-label="Hasil Scan Presensi"
      aria-live="polite"
      className={`animate-scan-in h-full bg-white border-2 ${tone.border} rounded-xl p-4 sm:p-5 flex items-center`}
    >
      <div className="w-full flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-5">
        {hasPerson && personName ? (
          <StudentAvatar
            src={personPhoto}
            name={personName}
            sizeClass="w-24 h-24 sm:w-28 sm:h-28"
            roundedClass="rounded-xl"
            priority={true}
          />
        ) : (
          <div
            className={`w-24 h-24 sm:w-28 sm:h-28 rounded-xl ${tone.bg} flex items-center justify-center shrink-0`}
          >
            <StatusIcon className={`w-10 h-10 ${tone.text}`} />
          </div>
        )}

        <div className="flex-1 min-w-0 text-center sm:text-left">
          <div className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold ${tone.text}`}>
            <StatusIcon className="w-4 h-4 shrink-0" />
            <span>{result.message}</span>
          </div>

          {isSuccess && (
            <div className="mt-1">
              <div className="text-xl sm:text-2xl font-bold text-[#62260a] tracking-tight leading-tight">
                SELAMAT DATANG
              </div>
              <div className="text-xs sm:text-sm font-semibold text-[#915032]">
                {result.educator
                  ? 'SELAMAT BERTUGAS DI LKP AQILA SA-IJAAN'
                  : 'SELAMAT BERLATIH DI LKP AQILA SA-IJAAN'}
              </div>
            </div>
          )}

          {result.student ? (
            <div className="mt-3 pt-3 border-t border-[#E5DBD5] grid grid-cols-2 xl:grid-cols-4 gap-3 text-left">
              <div>
                <div className="text-xs text-[#6B584E]">Nama Lengkap</div>
                <div className="text-base font-bold text-[#1F1612] truncate">
                  {result.student.namaLengkap}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#6B584E]">NIS</div>
                <div className="text-base font-mono font-semibold text-[#62260a] tabular-nums">
                  {result.student.nis}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#6B584E]">Sesi Kursus</div>
                <div className="text-base font-semibold text-[#1F1612]">
                  {result.session?.namaSesi ?? result.student.sesiId}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#6B584E]">Jam Hadir</div>
                <div className="text-base font-mono font-semibold text-[#1F1612] tabular-nums">
                  {result.record ? `${result.record.waktuScan} WITA` : '—'}
                </div>
              </div>
            </div>
          ) : result.educator ? (
            <div className="mt-3 pt-3 border-t border-[#E5DBD5] grid grid-cols-2 xl:grid-cols-4 gap-3 text-left">
              <div>
                <div className="text-xs text-[#6B584E]">Nama Pendidik</div>
                <div className="text-base font-bold text-[#1F1612] truncate">
                  {result.educator.namaLengkap}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#6B584E]">Kode · Jabatan</div>
                <div className="text-sm font-mono font-semibold text-[#62260a] tabular-nums truncate">
                  {result.educator.kodePendidik}
                </div>
                <div className="text-xs text-[#6B584E] truncate">{result.educator.jabatan}</div>
              </div>
              <div>
                <div className="text-xs text-[#6B584E]">Sesi · Status</div>
                <div className="text-base font-semibold text-[#1F1612]">
                  {result.session?.namaSesi ? `${result.session.namaSesi} · ` : ''}
                  {isSuccess ? 'Datang' : isDuplicate ? 'Sudah Datang' : 'Presensi'}
                </div>
                {result.session?.jamMulai && result.session?.jamSelesai && (
                  <div className="text-xs font-mono text-[#6B584E] tabular-nums">
                    {result.session.jamMulai}–{result.session.jamSelesai} WITA
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs text-[#6B584E]">Jam Datang</div>
                <div className="text-base font-mono font-semibold text-[#1F1612] tabular-nums">
                  {result.record ? `${result.record.waktuScan} WITA` : '—'}
                </div>
              </div>
            </div>
          ) : (
            result.subMessage && (
              <p className="mt-3 text-sm text-[#6B584E]">{result.subMessage}</p>
            )
          )}

          {!isSuccess && hasPerson && result.subMessage && (
            <p className="mt-3 text-sm text-[#6B584E]">{result.subMessage}</p>
          )}
        </div>
      </div>
    </section>
  );
};
