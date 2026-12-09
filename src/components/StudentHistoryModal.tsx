import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../services/api.ts';
import type { AttendanceRecord, Student } from '../types/index.ts';
import { StudentAvatar } from './StudentAvatar.tsx';

interface StudentHistoryModalProps {
  student: Student | null;
  onClose: () => void;
}

export const StudentHistoryModal: React.FC<StudentHistoryModalProps> = ({
  student,
  onClose,
}) => {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!student) return;
    setLoading(true);
    api
      .getStudentAttendance(student.id)
      .then((res) => setRecords(res.records))
      .catch(() => setRecords([]))
      .finally(() => setLoading(false));
  }, [student]);

  if (!student) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-modal-title"
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
    >
      <div className="w-full max-w-xl bg-white border border-[#E5DBD5] rounded-xl overflow-hidden max-h-[85vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E5DBD5] flex items-center justify-between">
          <h2 id="history-modal-title" className="text-base font-bold text-[#62260a]">
            Riwayat Kehadiran Peserta
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup riwayat kehadiran"
            className="p-1.5 rounded-lg text-[#6B584E] hover:bg-[#FAF5F2]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-4 bg-[#FAF8F6] border-b border-[#E5DBD5] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <StudentAvatar src={student.fotoUrl} name={student.namaLengkap} sizeClass="w-12 h-12" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#1F1612] truncate">{student.namaLengkap}</div>
              <div className="text-xs font-mono text-[#62260a] tabular-nums">{student.nis}</div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-xs text-[#6B584E]">Total Kehadiran</div>
            <div className="text-base font-bold font-mono text-[#62260a] tabular-nums">
              {records.length} / {student.kuotaKehadiran}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="p-6 text-sm text-[#6B584E]">Memuat riwayat kehadiran...</div>
          ) : records.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#6B584E]">
              Belum ada catatan kehadiran untuk peserta ini.
            </div>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className="bg-[#FAF8F6] border-b border-[#E5DBD5] text-xs text-[#6B584E]">
                <tr>
                  <th className="px-5 py-3 font-semibold">Tanggal</th>
                  <th className="px-5 py-3 font-semibold">Jam Scan (WITA)</th>
                  <th className="px-5 py-3 font-semibold">Sesi</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7E2]">
                {records.map((r) => (
                  <tr key={r.idAbsensi}>
                    <td className="px-5 py-3 font-mono tabular-nums text-[#1F1612]">{r.tanggal}</td>
                    <td className="px-5 py-3 font-mono tabular-nums text-[#1F1612]">{r.waktuScan}</td>
                    <td className="px-5 py-3 text-[#1F1612]">{r.namaSesi}</td>
                    <td className="px-5 py-3 font-semibold text-[#15803D]">{r.statusKehadiran}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
