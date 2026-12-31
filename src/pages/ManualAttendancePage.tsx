import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarOff, CheckCircle2, Info, Search, Trash2 } from 'lucide-react';
import { DeleteConfirmModal } from '../components/DeleteConfirmModal.tsx';
import { StudentAvatar } from '../components/StudentAvatar.tsx';
import { useWitaClock } from '../hooks/useWitaClock.ts';
import { api } from '../services/api.ts';
import type {
  AttendanceRecord,
  AttendanceStatus,
  Holiday,
  Session,
  Student,
} from '../types/index.ts';

const STATUS_OPTIONS: Array<{
  value: AttendanceStatus;
  shortLabel: string;
  activeClass: string;
}> = [
  {
    value: 'Hadir',
    shortLabel: 'Hadir',
    activeClass: 'bg-[#15803D] text-white border-[#15803D]',
  },
  {
    value: 'Sakit',
    shortLabel: 'Sakit',
    activeClass: 'bg-[#1D4ED8] text-white border-[#1D4ED8]',
  },
  {
    value: 'Izin',
    shortLabel: 'Izin',
    activeClass: 'bg-[#B45309] text-white border-[#B45309]',
  },
  {
    value: 'Tanpa Keterangan',
    shortLabel: 'Tanpa Ket.',
    activeClass: 'bg-[#B91C1C] text-white border-[#B91C1C]',
  },
];

function statusBadgeClass(status: AttendanceStatus): string {
  switch (status) {
    case 'Hadir':
      return 'bg-emerald-50 text-[#15803D] border-emerald-200';
    case 'Sakit':
      return 'bg-blue-50 text-[#1D4ED8] border-blue-200';
    case 'Izin':
      return 'bg-amber-50 text-[#B45309] border-amber-200';
    case 'Tanpa Keterangan':
      return 'bg-red-50 text-[#B91C1C] border-red-200';
  }
}

export const ManualAttendancePage: React.FC = () => {
  const clock = useWitaClock();
  const [date, setDate] = useState(() => clock.isoDate);
  const [sesiFilter, setSesiFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const [sessions, setSessions] = useState<Session[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [isWeekday, setIsWeekday] = useState(true);
  const [holiday, setHoliday] = useState<Holiday | null>(null);
  const [notesByNis, setNotesByNis] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [savingNis, setSavingNis] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    student: Student;
    rec: AttendanceRecord;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadData = useCallback(async (targetDate: string) => {
    setLoading(true);
    try {
      const [dayData, sessRes] = await Promise.all([
        api.getAttendanceByDate(targetDate),
        api.getSessions(),
      ]);
      setSessions(sessRes.sessions);
      setStudents(dayData.students);
      setRecords(dayData.records);
      setIsWeekday(dayData.isWeekday);
      setHoliday(dayData.holiday);

      const initialNotes: Record<string, string> = {};
      for (const rec of dayData.records) {
        if (rec.keterangan) {
          initialNotes[rec.nis] = rec.keterangan;
        }
      }
      setNotesByNis(initialNotes);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat daftar presensi harian.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(date);
  }, [date, loadData]);

  const recordByNis = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of records) {
      map.set(r.nis, r);
    }
    return map;
  }, [records]);

  const sessionMap = useMemo(
    () => new Map(sessions.map((s) => [s.idSesi, s.namaSesi])),
    [sessions],
  );

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((st) => {
      if (sesiFilter !== 'ALL' && st.sesiId !== sesiFilter) return false;
      if (q) {
        const matchName = st.namaLengkap.toLowerCase().includes(q);
        const matchNis = st.nis.toLowerCase().includes(q);
        if (!matchName && !matchNis) return false;
      }
      return true;
    });
  }, [students, sesiFilter, search]);

  const counts = useMemo(() => {
    let hadir = 0;
    let sakit = 0;
    let izin = 0;
    let tanpaKet = 0;
    let belum = 0;

    for (const st of filteredStudents) {
      const rec = recordByNis.get(st.nis);
      if (!rec) {
        belum += 1;
      } else if (rec.statusKehadiran === 'Hadir') {
        hadir += 1;
      } else if (rec.statusKehadiran === 'Sakit') {
        sakit += 1;
      } else if (rec.statusKehadiran === 'Izin') {
        izin += 1;
      } else {
        tanpaKet += 1;
      }
    }

    return { total: filteredStudents.length, hadir, sakit, izin, tanpaKet, belum };
  }, [filteredStudents, recordByNis]);

  const handleSetStatus = async (student: Student, statusKehadiran: AttendanceStatus) => {
    setSavingNis(student.nis);
    setFeedback(null);
    try {
      const note = notesByNis[student.nis] ?? '';
      const res = await api.recordManualAttendance({
        tanggal: date,
        nis: student.nis,
        statusKehadiran,
        keterangan: note,
        sessionId: student.sesiId,
      });
      setRecords((prev) => {
        const idx = prev.findIndex((r) => r.nis === student.nis);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = res.record;
          return next;
        }
        return [res.record, ...prev];
      });
      setFeedback({
        type: 'ok',
        text: `${student.namaLengkap} dicatat ${statusKehadiran}${note ? ` (${note})` : ''}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan presensi manual.',
      });
    } finally {
      setSavingNis(null);
    }
  };

  const handleSaveNoteOnly = async (student: Student, existingRecord: AttendanceRecord) => {
    const nextNote = (notesByNis[student.nis] ?? '').trim();
    const prevNote = (existingRecord.keterangan ?? '').trim();
    if (nextNote === prevNote) return;

    await handleSetStatus(student, existingRecord.statusKehadiran);
  };

  const handleConfirmClearRecord = async (adminPassword: string) => {
    if (!deleteTarget) return;
    const { student, rec } = deleteTarget;
    setDeleting(true);
    setDeleteError(null);
    setSavingNis(student.nis);
    setFeedback(null);
    try {
      await api.deleteManualAttendance(rec.idAbsensi, adminPassword);
      setRecords((prev) => prev.filter((r) => r.idAbsensi !== rec.idAbsensi));
      setNotesByNis((prev) => {
        const next = { ...prev };
        delete next[student.nis];
        return next;
      });
      setFeedback({
        type: 'ok',
        text: `Catatan presensi ${student.namaLengkap} pada ${date} dihapus.`,
      });
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus catatan presensi.');
    } finally {
      setSavingNis(null);
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Filters & Schedule Notice */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#1F1612]">
              Input Presensi Manual & Keterangan Ketidakhadiran
            </h2>
            <p className="text-xs text-[#6B584E] mt-0.5">
              Catat peserta yang sakit, izin, tanpa keterangan, atau hadir secara manual. Semua
              catatan otomatis masuk ke Rekap Kehadiran.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="manual-date" className="text-xs font-semibold text-[#6B584E]">
                Tanggal:
              </label>
              <input
                id="manual-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="px-3 py-1.5 text-sm font-mono border border-[#D8CAC2] rounded-lg bg-white"
              />
            </div>

            <select
              aria-label="Filter sesi"
              value={sesiFilter}
              onChange={(e) => setSesiFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-[#D8CAC2] rounded-lg bg-white"
            >
              <option value="ALL">Semua Sesi</option>
              {sessions.map((s) => (
                <option key={s.idSesi} value={s.idSesi}>
                  {s.namaSesi}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-4 h-4 text-[#8C7A70] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau NIS..."
                className="pl-9 pr-3 py-1.5 text-sm border border-[#D8CAC2] rounded-lg bg-white w-56"
              />
            </div>
          </div>
        </div>

        {/* Schedule Banner */}
        {holiday ? (
          <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <CalendarOff className="w-4 h-4 shrink-0 text-[#B45309]" />
            <span>
              <strong>Hari Libur Terdaftar:</strong> {holiday.keterangan}. Tanggal ini tidak
              dihitung sebagai hari efektif kursus.
            </span>
          </div>
        ) : !isWeekday ? (
          <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#FAF5F2] border border-[#E5DBD5] text-xs text-[#6B584E]">
            <Info className="w-4 h-4 shrink-0 text-[#915032]" />
            <span>
              <strong>Akhir Pekan (Sabtu/Minggu):</strong> Jadwal kursus reguler adalah hari Senin
              s.d. Jumat.
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#15803D]" />
            <span>
              <strong>Hari Kursus Aktif (Senin–Jumat):</strong> Siap mencatat presensi atau alasan
              ketidakhadiran peserta.
            </span>
          </div>
        )}
      </div>

      {/* Summary Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white border border-[#E5DBD5] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold text-[#6B584E] uppercase">Hadir</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#15803D]">
            {counts.hadir}
          </div>
        </div>
        <div className="bg-white border border-[#E5DBD5] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold text-[#6B584E] uppercase">Sakit</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#1D4ED8]">
            {counts.sakit}
          </div>
        </div>
        <div className="bg-white border border-[#E5DBD5] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold text-[#6B584E] uppercase">Izin</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#B45309]">
            {counts.izin}
          </div>
        </div>
        <div className="bg-white border border-[#E5DBD5] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold text-[#6B584E] uppercase">Tanpa Ket.</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#B91C1C]">
            {counts.tanpaKet}
          </div>
        </div>
        <div className="bg-white border border-[#E5DBD5] rounded-xl px-4 py-3 col-span-2 sm:col-span-1">
          <div className="text-[11px] font-semibold text-[#6B584E] uppercase">Belum Dicatat</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#62260a]">
            {counts.belum}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Student Manual Attendance Table */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E5DBD5] flex items-center justify-between gap-3">
          <div className="text-sm font-bold text-[#1F1612]">
            Daftar Peserta Aktif ({filteredStudents.length})
          </div>
          <div className="text-xs text-[#6B584E]">
            Isi catatan lalu klik status (<span className="font-semibold">Sakit / Izin / Tanpa Ket.</span>)
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#6B584E]">Memuat data peserta...</div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6B584E]">
            Tidak ada peserta yang cocok dengan filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF8F6] border-b border-[#E5DBD5] text-xs font-semibold text-[#62260a]">
                  <th className="px-4 py-3">Peserta Didik</th>
                  <th className="px-3 py-3">Sesi</th>
                  <th className="px-3 py-3">Status ({date})</th>
                  <th className="px-3 py-3 min-w-[210px]">Keterangan / Alasan</th>
                  <th className="px-4 py-3 text-right">Ubah Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7E2]">
                {filteredStudents.map((st) => {
                  const rec = recordByNis.get(st.nis);
                  const busy = savingNis === st.nis;
                  const noteValue = notesByNis[st.nis] ?? '';

                  return (
                    <tr key={st.id} className="hover:bg-[#FAF8F6]/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <StudentAvatar src={st.fotoUrl} name={st.namaLengkap} sizeClass="w-9 h-9" />
                          <div className="min-w-0">
                            <div className="font-semibold text-[#1F1612] truncate">
                              {st.namaLengkap}
                            </div>
                            <div className="text-xs font-mono text-[#6B584E] tabular-nums">
                              {st.nis}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3 text-xs text-[#1F1612] whitespace-nowrap">
                        {sessionMap.get(st.sesiId) ?? st.sesiId}
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        {rec ? (
                          <div className="inline-flex flex-col gap-0.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold w-fit ${statusBadgeClass(
                                rec.statusKehadiran,
                              )}`}
                            >
                              {rec.statusKehadiran}
                            </span>
                            <span className="text-[11px] font-mono text-[#6B584E] tabular-nums">
                              {rec.waktuScan === 'MANUAL' ? 'Input Manual' : `Scan ${rec.waktuScan}`}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-[#8C7A70] italic">Belum dicatat</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        <input
                          type="text"
                          aria-label={`Keterangan ${st.namaLengkap}`}
                          value={noteValue}
                          disabled={busy}
                          onChange={(e) =>
                            setNotesByNis((prev) => ({ ...prev, [st.nis]: e.target.value }))
                          }
                          onBlur={() => {
                            if (rec) {
                              handleSaveNoteOnly(st, rec);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && rec) {
                              e.currentTarget.blur();
                            }
                          }}
                          placeholder="Contoh: Demam, urusan keluarga..."
                          className="w-full px-2.5 py-1.5 text-xs border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
                        />
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {STATUS_OPTIONS.map((opt) => {
                            const isCurrent = rec?.statusKehadiran === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={busy}
                                onClick={() => handleSetStatus(st, opt.value)}
                                className={`px-2.5 py-1.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                                  isCurrent
                                    ? opt.activeClass
                                    : 'bg-white text-[#1F1612] border-[#D8CAC2] hover:border-[#62260a] hover:bg-[#FAF5F2]'
                                }`}
                              >
                                {opt.shortLabel}
                              </button>
                            );
                          })}
                          {rec && (
                            <button
                              type="button"
                              disabled={busy}
                              title="Hapus catatan tanggal ini"
                              aria-label={`Hapus catatan ${st.namaLengkap}`}
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteTarget({ student: st, rec });
                              }}
                              className="p-1.5 rounded-md border border-[#E5DBD5] text-[#8C7A70] hover:text-[#B91C1C] hover:border-red-300 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DeleteConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Catatan Presensi?"
        description={
          deleteTarget ? (
            <>
              Anda yakin ingin menghapus catatan presensi{' '}
              <strong>{deleteTarget.student.namaLengkap}</strong> (NIS{' '}
              <span className="font-mono font-semibold text-[#62260a]">
                {deleteTarget.student.nis}
              </span>
              ) pada tanggal <strong className="font-mono">{date}</strong> (
              <span>{deleteTarget.rec.statusKehadiran}</span>)?
            </>
          ) : null
        }
        deleting={deleting}
        error={deleteError}
        onCancel={() => {
          setDeleteError(null);
          setDeleteTarget(null);
        }}
        onConfirm={handleConfirmClearRecord}
      />
    </div>
  );
};
