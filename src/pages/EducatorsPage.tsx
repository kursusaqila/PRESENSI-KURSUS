import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  FileSpreadsheet,
  GraduationCap,
  LogIn,
  LogOut,
  Plus,
  Printer,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import writeXlsxFile, { type Row } from 'write-excel-file/browser';
import { DeleteConfirmModal } from '../components/DeleteConfirmModal.tsx';
import { EducatorFormModal } from '../components/EducatorFormModal.tsx';
import { StudentAvatar } from '../components/StudentAvatar.tsx';
import { useWitaClock } from '../hooks/useWitaClock.ts';
import { api } from '../services/api.ts';
import type {
  AttendanceStatus,
  CourseProfile,
  Educator,
  EducatorAttendanceRecord,
  EducatorReportSummaryRow,
  Holiday,
  Session,
} from '../types/index.ts';
import {
  EDUCATOR_SESSIONS,
  formatDurationLabel,
  formatEducatorSessionIds,
  normalizeEducatorSessionIds,
  resolveEducatorRecordSession,
  resolveEducatorTimeSession,
} from '../utils/attendanceLogic.ts';

type EducatorTab = 'absensi' | 'data' | 'rekap';

interface EducatorsPageProps {
  profile: CourseProfile | null;
}

function statusTextColor(status?: AttendanceStatus): string {
  switch (status) {
    case 'Hadir':
      return 'text-[#15803D]';
    case 'Sakit':
      return 'text-[#1D4ED8]';
    case 'Izin':
      return 'text-[#B45309]';
    case 'Tanpa Keterangan':
      return 'text-[#B91C1C]';
    default:
      return 'text-[#6B584E]';
  }
}

export const EducatorsPage: React.FC<EducatorsPageProps> = ({ profile }) => {
  const clock = useWitaClock();
  const [tab, setTab] = useState<EducatorTab>('absensi');

  const [sessions, setSessions] = useState<Session[]>([]);
  const [educators, setEducators] = useState<Educator[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Tab 1: Daftar Hadir Harian (Datang & Pulang dalam 3 Sesi Waktu)
  const [attDate, setAttDate] = useState(() => clock.isoDate);
  const [attSessionFilter, setAttSessionFilter] = useState<'ALL' | 'PAGI' | 'SIANG' | 'MALAM'>('ALL');
  const [attSearch, setAttSearch] = useState('');
  const [attRecords, setAttRecords] = useState<EducatorAttendanceRecord[]>([]);
  const [attHoliday, setAttHoliday] = useState<Holiday | null>(null);
  const [attIsWeekday, setAttIsWeekday] = useState(true);
  const [attLoading, setAttLoading] = useState(true);
  const [quickCode, setQuickCode] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [busyRowKey, setBusyRowKey] = useState<string | null>(null);

  // Manual Entry Modal
  const [manualModal, setManualModal] = useState<{
    educator: Educator;
    existing: EducatorAttendanceRecord | null;
  } | null>(null);
  const [manualSessionId, setManualSessionId] = useState<'PAGI' | 'SIANG' | 'MALAM'>('PAGI');
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>('Hadir');
  const [manualMasuk, setManualMasuk] = useState('');
  const [manualPulang, setManualPulang] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualSaving, setManualSaving] = useState(false);

  // Tab 2: Data Tim Pendidik
  const [search, setSearch] = useState('');
  const [sesiFilter, setSesiFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [formOpen, setFormOpen] = useState(false);
  const [editingEducator, setEditingEducator] = useState<Educator | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Educator | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteAttTarget, setDeleteAttTarget] = useState<EducatorAttendanceRecord | null>(null);
  const [deletingAtt, setDeletingAtt] = useState(false);
  const [deleteAttError, setDeleteAttError] = useState<string | null>(null);

  // Tab 3: Rekap Absensi
  const [rekapStart, setRekapStart] = useState(() => {
    const d = new Date(Date.now() - 6 * 86_400_000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(d);
  });
  const [rekapEnd, setRekapEnd] = useState(() => clock.isoDate);
  const [rekapEducatorId, setRekapEducatorId] = useState('ALL');
  const [rekapSessionId, setRekapSessionId] = useState<'ALL' | 'PAGI' | 'SIANG' | 'MALAM'>('ALL');
  const [summaryRows, setSummaryRows] = useState<EducatorReportSummaryRow[]>([]);
  const [detailRows, setDetailRows] = useState<EducatorAttendanceRecord[]>([]);
  const [rekapLoading, setRekapLoading] = useState(false);

  const loadAttendance = useCallback(async () => {
    setAttLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getEducatorAttendanceByDate(attDate);
      setEducators(res.educators);
      setSessions(res.sessions);
      setAttRecords(res.records);
      setAttHoliday(res.holiday);
      setAttIsWeekday(res.isWeekday);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar hadir instruktur.');
    } finally {
      setAttLoading(false);
    }
  }, [attDate]);

  const loadRekap = useCallback(async () => {
    setRekapLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getEducatorReports({
        startDate: rekapStart,
        endDate: rekapEnd,
        educatorId: rekapEducatorId,
        sesiId: rekapSessionId,
      });
      setSummaryRows(res.summaryRows);
      setDetailRows(res.detailRows);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat rekap absensi instruktur.');
    } finally {
      setRekapLoading(false);
    }
  }, [rekapStart, rekapEnd, rekapEducatorId, rekapSessionId]);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance]);

  useEffect(() => {
    if (tab === 'rekap') {
      loadRekap();
    }
  }, [tab, loadRekap]);

  // Daily rows per active educator across the 3 sessions (Pagi, Siang, Malam), allowing multi-shift ("datang lagi")
  const attendanceRows = useMemo(() => {
    const recordsByEducator = new Map<string, EducatorAttendanceRecord[]>();
    for (const r of attRecords) {
      const list = recordsByEducator.get(r.educatorId) ?? [];
      list.push(r);
      recordsByEducator.set(r.educatorId, list);
    }

    const q = attSearch.trim().toLowerCase();
    const activeEducators = educators
      .filter((e) => e.status === 'Aktif')
      .filter(
        (e) =>
          !q ||
          e.namaLengkap.toLowerCase().includes(q) ||
          e.kodePendidik.toLowerCase().includes(q) ||
          e.jabatan.toLowerCase().includes(q),
      );

    const rows: Array<{
      key: string;
      educator: Educator;
      record: EducatorAttendanceRecord | null;
      shiftIndex: number;
      shiftCount: number;
      hasOpenShift: boolean;
      isLastForEducator: boolean;
    }> = [];

    for (const ed of activeEducators) {
      const allEduList = [...(recordsByEducator.get(ed.id) ?? [])].sort((a, b) =>
        (a.jamMasuk || a.createdAt).localeCompare(b.jamMasuk || b.createdAt),
      );
      const hasOpenShift = allEduList.some(
        (r) => r.statusKehadiran === 'Hadir' && Boolean(r.jamMasuk) && !r.jamPulang,
      );
      const visibleList =
        attSessionFilter === 'ALL'
          ? allEduList
          : allEduList.filter((r) => resolveEducatorRecordSession(r)?.idSesi === attSessionFilter);

      if (visibleList.length === 0) {
        rows.push({
          key: `${ed.id}-${attSessionFilter}`,
          educator: ed,
          record: null,
          shiftIndex: 0,
          shiftCount: 0,
          hasOpenShift,
          isLastForEducator: true,
        });
      } else {
        visibleList.forEach((rec, idx) => {
          rows.push({
            key: rec.idAbsensi,
            educator: ed,
            record: rec,
            shiftIndex: idx + 1,
            shiftCount: visibleList.length,
            hasOpenShift,
            isLastForEducator: idx === visibleList.length - 1,
          });
        });
      }
    }
    return rows;
  }, [attRecords, educators, attSearch, attSessionFilter]);

  const dailySummary = useMemo(() => {
    const activeCount = educators.filter((e) => e.status === 'Aktif').length;
    const filteredRecords =
      attSessionFilter === 'ALL'
        ? attRecords
        : attRecords.filter((r) => resolveEducatorRecordSession(r)?.idSesi === attSessionFilter);
    const openEducatorIds = new Set(
      filteredRecords
        .filter((r) => r.statusKehadiran === 'Hadir' && Boolean(r.jamMasuk) && !r.jamPulang)
        .map((r) => r.educatorId),
    );
    const completedCount = filteredRecords.filter(
      (r) => r.statusKehadiran === 'Hadir' && Boolean(r.jamPulang),
    ).length;
    return {
      activeCount,
      openCount: openEducatorIds.size,
      completedCount,
    };
  }, [educators, attRecords, attSessionFilter]);

  const suggestedCode = useMemo(() => {
    const year = clock.isoDate.slice(0, 4) || '2026';
    const maxNum = educators.reduce((max, ed) => {
      const m = /^NAI\.\d{4}\.\d{2}\.(\d{2})$/i.exec(ed.kodePendidik.trim());
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    return `NAI.${year}.01.${String(maxNum + 1).padStart(2, '0')}`;
  }, [educators, clock.isoDate]);

  const handleQuickScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickCode.trim().toUpperCase();
    if (!cleaned) return;
    setQuickSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await api.quickScanEducatorCode({
        kodePendidik: cleaned,
        idSesi: attSessionFilter !== 'ALL' ? attSessionFilter : undefined,
        tanggal: attDate,
      });
      setQuickCode('');
      const sesiText = resolveEducatorRecordSession(res.record)?.namaSesi ?? res.record.namaSesi;
      if (res.action === 'masuk') {
        setSuccessMsg(
          `Jam Datang (${sesiText}) tercatat untuk ${res.record.namaLengkap} pukul ${res.record.jamMasuk} WITA.`,
        );
      } else {
        const durText =
          res.record.durasiMenit > 0 ? ` · Durasi ${formatDurationLabel(res.record.durasiMenit)}` : '';
        setSuccessMsg(
          `Jam Pulang (${sesiText}) tercatat untuk ${res.record.namaLengkap} pukul ${res.record.jamPulang} WITA${durText}.`,
        );
      }
      await loadAttendance();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencatat presensi kode instruktur.');
    } finally {
      setQuickSubmitting(false);
    }
  };

  const handleCheckInOut = async (
    action: 'masuk' | 'pulang',
    educator: Educator,
    idAbsensi?: string,
  ) => {
    const rowKey = idAbsensi || `${educator.id}-${attSessionFilter}`;
    setBusyRowKey(rowKey);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await api.checkInOutEducator({
        action,
        educatorId: educator.id,
        idSesi: attSessionFilter !== 'ALL' ? attSessionFilter : undefined,
        idAbsensi,
        tanggal: attDate,
      });
      const sesiText = resolveEducatorRecordSession(res.record)?.namaSesi ?? res.record.namaSesi;
      const durSuffix =
        res.record.durasiMenit > 0 ? ` (${formatDurationLabel(res.record.durasiMenit)})` : '';
      setSuccessMsg(
        action === 'masuk'
          ? `Jam Datang (${sesiText}) ${educator.namaLengkap} tercatat pukul ${res.record.jamMasuk} WITA.`
          : `Jam Pulang (${sesiText}) ${educator.namaLengkap} tercatat pukul ${res.record.jamPulang} WITA${durSuffix}.`,
      );
      await loadAttendance();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mencatat jam presensi instruktur.');
    } finally {
      setBusyRowKey(null);
    }
  };

  const openManualModal = (
    educator: Educator,
    existing: EducatorAttendanceRecord | null,
  ) => {
    setManualModal({ educator, existing });
    const existingSession = existing ? resolveEducatorRecordSession(existing) : null;
    const defaultSession =
      existingSession ??
      (attSessionFilter !== 'ALL'
        ? EDUCATOR_SESSIONS.find((s) => s.idSesi === attSessionFilter) ??
          resolveEducatorTimeSession(clock.timeString)
        : resolveEducatorTimeSession(clock.timeString));
    setManualSessionId(defaultSession.idSesi);
    setManualStatus(existing?.statusKehadiran ?? 'Hadir');
    setManualMasuk(
      existing?.jamMasuk
        ? existing.jamMasuk.slice(0, 5)
        : attSessionFilter !== 'ALL'
          ? defaultSession.jamMulai
          : clock.timeString.slice(0, 5) || defaultSession.jamMulai,
    );
    setManualPulang(existing?.jamPulang ? existing.jamPulang.slice(0, 5) : '');
    setManualNote(existing?.keterangan || '');
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualModal) return;
    setManualSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.recordManualEducatorAttendance({
        idAbsensi: manualModal.existing?.idAbsensi,
        createNew: !manualModal.existing,
        tanggal: attDate,
        educatorId: manualModal.educator.id,
        idSesi: manualSessionId,
        statusKehadiran: manualStatus,
        jamMasuk: manualStatus === 'Hadir' ? manualMasuk.trim() : '',
        jamPulang: manualStatus === 'Hadir' ? manualPulang.trim() : '',
        keterangan: manualNote.trim(),
      });
      setSuccessMsg(`Presensi manual ${manualModal.educator.namaLengkap} berhasil disimpan.`);
      setManualModal(null);
      await loadAttendance();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan presensi manual instruktur.');
    } finally {
      setManualSaving(false);
    }
  };

  const handleConfirmDeleteAttendance = async (adminPassword: string) => {
    if (!deleteAttTarget) return;
    setDeletingAtt(true);
    setDeleteAttError(null);
    setBusyRowKey(deleteAttTarget.idAbsensi);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.deleteEducatorAttendance(deleteAttTarget.idAbsensi, adminPassword);
      setSuccessMsg(
        `Catatan presensi ${deleteAttTarget.namaLengkap} tanggal ${deleteAttTarget.tanggal} dihapus.`,
      );
      setDeleteAttTarget(null);
      await loadAttendance();
    } catch (err) {
      setDeleteAttError(
        err instanceof Error ? err.message : 'Gagal menghapus catatan presensi.',
      );
    } finally {
      setBusyRowKey(null);
      setDeletingAtt(false);
    }
  };

  // Tab 2 helpers
  const filteredEducators = useMemo(() => {
    const q = search.trim().toLowerCase();
    return educators.filter((ed) => {
      if (
        sesiFilter !== 'ALL' &&
        !normalizeEducatorSessionIds(ed.sesiIds).includes(sesiFilter as 'PAGI' | 'SIANG' | 'MALAM')
      ) {
        return false;
      }
      if (statusFilter !== 'ALL' && ed.status !== statusFilter) return false;
      if (
        q &&
        !ed.namaLengkap.toLowerCase().includes(q) &&
        !ed.kodePendidik.toLowerCase().includes(q) &&
        !ed.jabatan.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [educators, search, sesiFilter, statusFilter]);

  const handleToggleEducatorStatus = async (ed: Educator) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const nextStatus = ed.status === 'Aktif' ? 'Tidak Aktif' : 'Aktif';
      await api.updateEducator(ed.id, { status: nextStatus });
      setSuccessMsg(`Status ${ed.namaLengkap} diubah menjadi ${nextStatus}.`);
      await loadAttendance();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status pendidik.');
    }
  };

  const handleConfirmDeleteEducator = async (adminPassword: string) => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.deleteEducator(deleteTarget.id, adminPassword);
      setSuccessMsg(`Pendidik "${deleteTarget.namaLengkap}" (${deleteTarget.kodePendidik}) dihapus.`);
      setDeleteTarget(null);
      await loadAttendance();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus pendidik.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportEducatorsExcel = async () => {
    const headerCell = (value: string) => ({
      value,
      fontWeight: 'bold' as const,
      backgroundColor: '#62260a',
      color: '#FFFFFF',
    });
    const rows: Row[] = [
      [
        headerCell('No'),
        headerCell('Kode Pendidik'),
        headerCell('Nama Lengkap'),
        headerCell('Jabatan'),
        headerCell('Sesi Mengajar'),
        headerCell('Nomor HP'),
        headerCell('Status'),
      ],
      ...filteredEducators.map((ed, idx): Row => [
        { type: Number, value: idx + 1 },
        { type: String, value: ed.kodePendidik },
        { type: String, value: ed.namaLengkap },
        { type: String, value: ed.jabatan },
        {
          type: String,
          value: formatEducatorSessionIds(ed.sesiIds),
        },
        { type: String, value: ed.nomorHp || '-' },
        { type: String, value: ed.status },
      ]),
    ];
    await writeXlsxFile(rows, { sheet: 'Tim Pendidik' }).toFile('DATA-TIM-PENDIDIK-LKP-AQILA.xlsx');
  };

  const handleExportRekapExcel = async () => {
    const headerCell = (value: string) => ({
      value,
      fontWeight: 'bold' as const,
      backgroundColor: '#62260a',
      color: '#FFFFFF',
    });
    const rows: Row[] = [
      [{ value: profile?.namaLembaga ?? 'LKP AQILA SA-IJAAN', fontWeight: 'bold', fontSize: 13 }],
      [{ value: `Rekap Absensi Tim Pendidik (${rekapStart} s.d. ${rekapEnd})`, fontWeight: 'bold' }],
      [{ value: `Dicetak: ${clock.dateString} · ${clock.timeString} WITA` }],
      [],
      [{ value: 'RINGKASAN PER PENDIDIK', fontWeight: 'bold' }],
      [
        headerCell('Kode'),
        headerCell('Nama Pendidik'),
        headerCell('Jabatan'),
        headerCell('Total Datang'),
        headerCell('Hari Hadir'),
        headerCell('Sakit'),
        headerCell('Izin'),
        headerCell('Tanpa Ket.'),
        headerCell('Total Jam'),
        headerCell('Persentase (%)'),
      ],
      ...summaryRows.map((r): Row => [
        { type: String, value: r.kodePendidik },
        { type: String, value: r.namaLengkap },
        { type: String, value: r.jabatan },
        { type: Number, value: r.totalHadir },
        { type: Number, value: r.totalHariHadir ?? r.totalHadir },
        { type: Number, value: r.totalSakit },
        { type: Number, value: r.totalIzin },
        { type: Number, value: r.totalTanpaKeterangan },
        { type: String, value: formatDurationLabel(r.totalMenitMengajar) },
        { type: Number, value: r.persentaseKehadiran },
      ]),
      [],
      [{ value: 'LOG JAM DATANG & PULANG', fontWeight: 'bold' }],
      [
        headerCell('Tanggal'),
        headerCell('Kode'),
        headerCell('Nama Pendidik'),
        headerCell('Jabatan'),
        headerCell('Sesi'),
        headerCell('Jam Datang'),
        headerCell('Jam Pulang'),
        headerCell('Durasi'),
        headerCell('Status'),
        headerCell('Keterangan'),
      ],
      ...detailRows.map((d): Row => [
        { type: String, value: d.tanggal },
        { type: String, value: d.kodePendidik },
        { type: String, value: d.namaLengkap },
        { type: String, value: d.jabatan },
        { type: String, value: resolveEducatorRecordSession(d)?.namaSesi ?? (d.namaSesi || '-') },
        { type: String, value: d.jamMasuk || '-' },
        { type: String, value: d.jamPulang || '-' },
        { type: String, value: formatDurationLabel(d.durasiMenit) },
        { type: String, value: d.statusKehadiran },
        { type: String, value: d.keterangan || '-' },
      ]),
    ];
    await writeXlsxFile(rows, { sheet: 'Rekap Pendidik' }).toFile(
      `REKAP-PENDIDIK-${clock.isoDate}.xlsx`,
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Sub-Navigation Tabs */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="inline-flex flex-wrap gap-1 p-1 bg-[#F3EBE6] rounded-lg">
          {(
            [
              { id: 'absensi', label: 'Daftar Hadir', icon: Clock },
              { id: 'data', label: 'Data Tim Pendidik', icon: GraduationCap },
              { id: 'rekap', label: 'Rekap Absensi', icon: ClipboardCheck },
            ] as Array<{ id: EducatorTab; label: string; icon: React.FC<{ className?: string }> }>
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#62260a] text-white'
                    : 'text-[#62260a] hover:bg-white/70'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="text-xs text-[#6B584E] font-mono tabular-nums">
          {dailySummary.activeCount} instruktur aktif · Pagi 08:00–12:00 · Siang 13:00–17:00 · Malam 19:00–21:00
        </div>
      </div>

      {successMsg && (
        <div className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-xs underline cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3 no-print">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={tab === 'rekap' ? loadRekap : loadAttendance}
            className="px-3 py-1 rounded-md bg-white border border-red-300 font-semibold hover:bg-red-100 cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* ==================== TAB 1: DAFTAR HADIR HARIAN ==================== */}
      {tab === 'absensi' && (
        <div className="space-y-5">
          {/* Controls & Quick Code Scan */}
          <div className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-3">
              <label htmlFor="ed-att-date" className="block text-xs font-semibold text-[#6B584E] mb-1">
                Tanggal Presensi
              </label>
              <input
                id="ed-att-date"
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
              />
            </div>

            <div className="lg:col-span-3">
              <label htmlFor="ed-att-session" className="block text-xs font-semibold text-[#6B584E] mb-1">
                Sesi Waktu
              </label>
              <select
                id="ed-att-session"
                value={attSessionFilter}
                onChange={(e) =>
                  setAttSessionFilter(e.target.value as 'ALL' | 'PAGI' | 'SIANG' | 'MALAM')
                }
                className="w-full px-3 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
              >
                <option value="ALL">Semua Sesi (Otomatis WITA)</option>
                {EDUCATOR_SESSIONS.map((s) => (
                  <option key={s.idSesi} value={s.idSesi}>
                    {s.namaSesi} ({s.jamMulai}–{s.jamSelesai})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-6">
              <label htmlFor="ed-att-search" className="block text-xs font-semibold text-[#6B584E] mb-1">
                Cari Instruktur
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-[#915032] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="ed-att-search"
                  type="search"
                  value={attSearch}
                  onChange={(e) => setAttSearch(e.target.value)}
                  placeholder="Nama, kode, atau jabatan..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                />
              </div>
            </div>

            <form
              onSubmit={handleQuickScan}
              className="sm:col-span-2 lg:col-span-12 pt-3 border-t border-[#EFE7E2] flex flex-col sm:flex-row sm:items-end gap-2.5"
            >
              <div className="flex-1 min-w-0">
                <label
                  htmlFor="ed-quick-code"
                  className="block text-xs font-semibold text-[#6B584E] mb-1"
                >
                  Kode Instruktur (Datang / Pulang / Datang Lagi)
                </label>
                <input
                  id="ed-quick-code"
                  type="text"
                  value={quickCode}
                  onChange={(e) => setQuickCode(e.target.value)}
                  placeholder="Misal: NAI.2026.01.01 lalu Enter"
                  className="w-full px-3.5 py-2 text-sm font-mono uppercase placeholder:normal-case border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                />
              </div>
              <button
                type="submit"
                disabled={quickSubmitting || !quickCode.trim()}
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] disabled:opacity-50 text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {quickSubmitting ? 'Memproses...' : 'Catat Datang / Pulang'}
              </button>
            </form>
          </div>

          {(attHoliday || !attIsWeekday) && (
            <div className="bg-[#FAF5F2] border border-[#E5DBD5] rounded-xl px-4 py-3 text-xs text-[#62260a]">
              {attHoliday
                ? `Tanggal ${attDate} tercatat sebagai hari libur: ${attHoliday.keterangan}.`
                : `Tanggal ${attDate} adalah akhir pekan (Sabtu/Minggu). Kehadiran tetap dapat dicatat apabila instruktur bertugas.`}
            </div>
          )}

          {/* Simple Arrival / Departure Attendance Table */}
          <div className="bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E5DBD5] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B584E]">
              <span>
                Daftar Hadir Instruktur{' '}
                <strong className="text-[#1F1612] font-mono tabular-nums">{attDate}</strong>
              </span>
              <span className="font-mono tabular-nums">
                {dailySummary.openCount} sedang hadir · {dailySummary.completedCount} catatan selesai
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#FAF8F6] border-b border-[#E5DBD5] text-xs font-semibold text-[#6B584E]">
                  <tr>
                    <th className="px-5 py-3">Instruktur</th>
                    <th className="px-4 py-3">Sesi</th>
                    <th className="px-4 py-3">Jam Datang</th>
                    <th className="px-4 py-3">Jam Pulang</th>
                    <th className="px-4 py-3">Durasi</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE7E2]">
                  {attLoading ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-[#6B584E]">
                        Memuat daftar hadir instruktur...
                      </td>
                    </tr>
                  ) : attendanceRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-[#6B584E]">
                        Belum ada instruktur aktif yang sesuai pencarian. Tambahkan melalui tab Data
                        Tim Pendidik.
                      </td>
                    </tr>
                  ) : (
                    attendanceRows.map(
                      ({
                        key,
                        educator,
                        record,
                        shiftIndex,
                        shiftCount,
                        hasOpenShift,
                        isLastForEducator,
                      }) => {
                        const isBusy = busyRowKey === key;
                        const canCheckInFirst = !record && !hasOpenShift;
                        const canCheckInAgain =
                          Boolean(record) && !hasOpenShift && isLastForEducator;
                        const canCheckOut =
                          record &&
                          record.statusKehadiran === 'Hadir' &&
                          Boolean(record.jamMasuk) &&
                          !record.jamPulang;
                        const recSession = record ? resolveEducatorRecordSession(record) : null;

                        const statusLabel = !record
                          ? hasOpenShift
                            ? 'Sedang Hadir (Sesi lain)'
                            : 'Belum Datang'
                          : record.statusKehadiran === 'Hadir'
                            ? record.jamPulang
                              ? 'Hadir · Pulang'
                              : 'Sedang Hadir'
                            : record.statusKehadiran;

                        return (
                          <tr key={key} className="hover:bg-[#FAF8F6]">
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <StudentAvatar
                                  src={educator.fotoUrl}
                                  name={educator.namaLengkap}
                                  sizeClass="w-9 h-9"
                                />
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#1F1612] truncate">
                                    {educator.namaLengkap}
                                    {shiftCount > 1 && (
                                      <span className="ml-2 text-xs font-mono font-medium text-[#915032]">
                                        · Datang ke-{shiftIndex}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#6B584E] truncate">
                                    <span className="font-mono font-semibold text-[#62260a]">
                                      {educator.kodePendidik}
                                    </span>
                                    <span className="mx-1.5">·</span>
                                    <span>{educator.jabatan}</span>
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {recSession ? (
                                <div>
                                  <div className="text-xs font-semibold text-[#62260a]">
                                    {recSession.namaSesi}
                                  </div>
                                  <div className="text-[11px] font-mono text-[#6B584E] tabular-nums">
                                    {recSession.jamMulai}–{recSession.jamSelesai}
                                  </div>
                                </div>
                              ) : record?.namaSesi ? (
                                <span className="text-xs text-[#4A3B34]">{record.namaSesi}</span>
                              ) : (
                                <span className="text-xs text-[#6B584E]">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap text-[#15803D] font-semibold">
                              {record?.jamMasuk || '—'}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap text-[#62260a] font-semibold">
                              {record?.jamPulang || '—'}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap text-xs text-[#1F1612]">
                              {record ? formatDurationLabel(record.durasiMenit) : '—'}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div
                                className={`text-xs font-semibold ${statusTextColor(
                                  record?.statusKehadiran,
                                )}`}
                              >
                                {statusLabel}
                              </div>
                              {record?.keterangan && (
                                <div className="text-[11px] text-[#6B584E] max-w-[180px] truncate">
                                  {record.keterangan}
                                </div>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {canCheckInFirst && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleCheckInOut('masuk', educator)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                                  >
                                    <LogIn className="w-3.5 h-3.5" />
                                    <span>Datang</span>
                                  </button>
                                )}
                                {canCheckInAgain && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleCheckInOut('masuk', educator)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                                  >
                                    <LogIn className="w-3.5 h-3.5" />
                                    <span>Datang Lagi</span>
                                  </button>
                                )}
                                {canCheckOut && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      handleCheckInOut('pulang', educator, record.idAbsensi)
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                                  >
                                    <LogOut className="w-3.5 h-3.5" />
                                    <span>Pulang</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => openManualModal(educator, record)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Manual</span>
                                </button>
                                {record && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setDeleteAttError(null);
                                      setDeleteAttTarget(record);
                                    }}
                                    aria-label={`Hapus presensi ${educator.namaLengkap}`}
                                    title="Hapus Catatan Presensi"
                                    className="p-1.5 rounded-lg border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      },
                    )
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: DATA TIM PENDIDIK ==================== */}
      {tab === 'data' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-1 flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-[#915032] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, kode, atau jabatan..."
                  aria-label="Cari pendidik"
                  className="w-full pl-10 pr-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                />
              </div>

              <select
                value={sesiFilter}
                onChange={(e) => setSesiFilter(e.target.value)}
                aria-label="Filter berdasarkan sesi mengajar"
                className="px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
              >
                <option value="ALL">Semua Sesi</option>
                {EDUCATOR_SESSIONS.map((s) => (
                  <option key={s.idSesi} value={s.idSesi}>
                    {s.namaSesi} ({s.jamMulai}–{s.jamSelesai})
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter berdasarkan status pendidik"
                className="px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
              >
                <option value="ALL">Semua Status</option>
                <option value="Aktif">Aktif</option>
                <option value="Tidak Aktif">Tidak Aktif</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleExportEducatorsExcel}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#15803D] text-[#15803D] hover:bg-emerald-50 text-sm font-semibold whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Export Excel</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingEducator(null);
                  setFormOpen(true);
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Pendidik</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E5DBD5] flex items-center justify-between text-xs text-[#6B584E]">
              <span>
                Menampilkan <strong className="text-[#1F1612] font-mono tabular-nums">{filteredEducators.length}</strong> pendidik
              </span>
              <span>Jadwal pendidik dibagi menjadi Pagi, Siang, dan Malam</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#FAF8F6] border-b border-[#E5DBD5] text-xs font-semibold text-[#6B584E]">
                  <tr>
                    <th className="px-5 py-3">Pendidik</th>
                    <th className="px-4 py-3">Kode</th>
                    <th className="px-4 py-3">Jabatan</th>
                    <th className="px-4 py-3">Sesi Mengajar</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE7E2]">
                  {attLoading ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-[#6B584E]">
                        Memuat data tim pendidik...
                      </td>
                    </tr>
                  ) : filteredEducators.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-[#6B584E]">
                        Belum ada data pendidik yang sesuai pencarian atau filter.
                      </td>
                    </tr>
                  ) : (
                    filteredEducators.map((ed) => (
                      <tr key={ed.id} className="hover:bg-[#FAF8F6]">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <StudentAvatar
                              src={ed.fotoUrl}
                              name={ed.namaLengkap}
                              sizeClass="w-10 h-10"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-[#1F1612] truncate">
                                {ed.namaLengkap}
                              </div>
                              {ed.nomorHp && (
                                <div className="text-xs font-mono text-[#6B584E] tabular-nums">
                                  {ed.nomorHp}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-[#62260a] tabular-nums whitespace-nowrap">
                          {ed.kodePendidik}
                        </td>
                        <td className="px-4 py-3 text-[#1F1612] whitespace-nowrap">
                          {ed.jabatan}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#4A3B34]">
                          {formatEducatorSessionIds(ed.sesiIds)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold ${
                              ed.status === 'Aktif' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {ed.status}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEducator(ed);
                                setFormOpen(true);
                              }}
                              aria-label={`Edit ${ed.namaLengkap}`}
                              title="Edit Pendidik"
                              className="p-1.5 rounded-lg border border-[#E5DBD5] text-[#62260a] hover:bg-[#FAF5F2] cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleEducatorStatus(ed)}
                              aria-label={
                                ed.status === 'Aktif'
                                  ? `Nonaktifkan ${ed.namaLengkap}`
                                  : `Aktifkan ${ed.namaLengkap}`
                              }
                              title={ed.status === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}
                              className="p-1.5 rounded-lg border border-[#E5DBD5] text-[#915032] hover:bg-[#FAF5F2] cursor-pointer"
                            >
                              {ed.status === 'Aktif' ? (
                                <UserX className="w-4 h-4" />
                              ) : (
                                <UserCheck className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteTarget(ed);
                              }}
                              aria-label={`Hapus ${ed.namaLengkap}`}
                              title="Hapus Pendidik"
                              className="p-1.5 rounded-lg border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: REKAP ABSENSI PENDIDIK ==================== */}
      {tab === 'rekap' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4 no-print">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor="ed-rep-start" className="block text-xs font-semibold text-[#6B584E] mb-1">
                  Dari Tanggal
                </label>
                <input
                  id="ed-rep-start"
                  type="date"
                  value={rekapStart}
                  onChange={(e) => setRekapStart(e.target.value)}
                  className="px-3 py-1.5 text-sm font-mono border border-[#D8CAC2] rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="ed-rep-end" className="block text-xs font-semibold text-[#6B584E] mb-1">
                  Sampai Tanggal
                </label>
                <input
                  id="ed-rep-end"
                  type="date"
                  value={rekapEnd}
                  onChange={(e) => setRekapEnd(e.target.value)}
                  className="px-3 py-1.5 text-sm font-mono border border-[#D8CAC2] rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="ed-rep-person" className="block text-xs font-semibold text-[#6B584E] mb-1">
                  Instruktur
                </label>
                <select
                  id="ed-rep-person"
                  value={rekapEducatorId}
                  onChange={(e) => setRekapEducatorId(e.target.value)}
                  className="px-3 py-1.5 text-sm border border-[#D8CAC2] rounded-lg bg-white"
                >
                  <option value="ALL">Semua Instruktur</option>
                  {educators.map((ed) => (
                    <option key={ed.id} value={ed.id}>
                      {ed.kodePendidik} — {ed.namaLengkap}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ed-rep-session" className="block text-xs font-semibold text-[#6B584E] mb-1">
                  Sesi Waktu
                </label>
                <select
                  id="ed-rep-session"
                  value={rekapSessionId}
                  onChange={(e) =>
                    setRekapSessionId(e.target.value as 'ALL' | 'PAGI' | 'SIANG' | 'MALAM')
                  }
                  className="px-3 py-1.5 text-sm border border-[#D8CAC2] rounded-lg bg-white"
                >
                  <option value="ALL">Semua Sesi</option>
                  {EDUCATOR_SESSIONS.map((s) => (
                    <option key={s.idSesi} value={s.idSesi}>
                      {s.namaSesi} ({s.jamMulai}–{s.jamSelesai})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak A4</span>
              </button>
              <button
                type="button"
                onClick={handleExportRekapExcel}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#15803D] text-xs font-semibold text-[#15803D] hover:bg-emerald-50 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>

          <div className="print-area bg-white border border-[#E5DBD5] rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between gap-4 pb-4 border-b-2 border-[#62260a]">
              <div className="flex items-center gap-4">
                <img
                  src={profile?.logoUrl || '/assets/aistudio/LOGO_5ccaf27f.jpg'}
                  alt="Logo Kursus Aqila"
                  className="w-16 h-12 object-contain shrink-0"
                  referrerPolicy="no-referrer"
                />
                <div>
                  <div className="text-lg font-bold text-[#62260a]">
                    {profile?.namaLembaga ?? 'LKP AQILA SA-IJAAN'}
                  </div>
                  <div className="text-xs text-[#6B584E]">
                    {profile?.alamat ?? 'Kotabaru, Kalimantan Selatan'} · Telp:{' '}
                    {profile?.nomorHp ?? '—'}
                  </div>
                </div>
              </div>
              <div className="text-right text-xs text-[#6B584E]">
                <div className="font-semibold text-[#1F1612]">
                  Rekap Absensi Tim Pendidik ({rekapStart} s.d. {rekapEnd})
                </div>
                <div className="mt-0.5">
                  Dicetak: {clock.dateString} · {clock.timeString} WITA
                </div>
              </div>
            </div>

            {rekapLoading ? (
              <div className="py-10 text-center text-sm text-[#6B584E]">
                Menyiapkan rekap absensi tim pendidik...
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-[#1F1612]">
                    Ringkasan Kehadiran & Total Jam
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="bg-[#FAF8F6] border-y border-[#E5DBD5] text-xs font-semibold text-[#62260a]">
                          <th className="px-3 py-2.5">Instruktur</th>
                          <th className="px-3 py-2.5">Jabatan</th>
                          <th className="px-2.5 py-2.5 text-right">Datang</th>
                          <th className="px-2.5 py-2.5 text-right">Hari</th>
                          <th className="px-2.5 py-2.5 text-right">Sakit</th>
                          <th className="px-2.5 py-2.5 text-right">Izin</th>
                          <th className="px-2.5 py-2.5 text-right">Tanpa Ket.</th>
                          <th className="px-3 py-2.5 text-right">Total Jam</th>
                          <th className="px-3 py-2.5 text-right">Persentase</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE7E2]">
                        {summaryRows.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="px-3 py-6 text-center text-[#6B584E]">
                              Belum ada data instruktur pada filter ini.
                            </td>
                          </tr>
                        ) : (
                          summaryRows.map((row) => (
                            <tr key={row.educatorId}>
                              <td className="px-3 py-2.5">
                                <div className="font-semibold text-[#1F1612]">{row.namaLengkap}</div>
                                <div className="text-xs font-mono text-[#62260a]">
                                  {row.kodePendidik}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-xs text-[#4A3B34]">{row.jabatan}</td>
                              <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-[#15803D]">
                                {row.totalHadir}
                              </td>
                              <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#1F1612]">
                                {row.totalHariHadir ?? row.totalHadir}
                              </td>
                              <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#1D4ED8]">
                                {row.totalSakit}
                              </td>
                              <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#B45309]">
                                {row.totalIzin}
                              </td>
                              <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#B91C1C]">
                                {row.totalTanpaKeterangan}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#62260a]">
                                {formatDurationLabel(row.totalMenitMengajar)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold">
                                {row.persentaseKehadiran}%
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  <h3 className="text-sm font-bold text-[#1F1612]">Log Jam Datang & Pulang</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="bg-[#FAF8F6] border-y border-[#E5DBD5] text-xs font-semibold text-[#62260a]">
                          <th className="px-3 py-2.5">Tanggal</th>
                          <th className="px-3 py-2.5">Instruktur</th>
                          <th className="px-3 py-2.5">Sesi</th>
                          <th className="px-3 py-2.5">Jam Datang</th>
                          <th className="px-3 py-2.5">Jam Pulang</th>
                          <th className="px-3 py-2.5">Durasi</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE7E2]">
                        {detailRows.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-3 py-6 text-center text-[#6B584E]">
                              Belum ada riwayat absensi instruktur pada rentang tanggal ini.
                            </td>
                          </tr>
                        ) : (
                          detailRows.map((d) => {
                            const recSession = resolveEducatorRecordSession(d);
                            return (
                              <tr key={d.idAbsensi}>
                                <td className="px-3 py-2.5 font-mono tabular-nums text-xs">
                                  {d.tanggal}
                                </td>
                                <td className="px-3 py-2.5">
                                  <span className="font-medium text-[#1F1612]">{d.namaLengkap}</span>
                                  <span className="ml-1.5 text-xs font-mono text-[#6B584E]">
                                    ({d.kodePendidik})
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-xs font-semibold text-[#62260a] whitespace-nowrap">
                                  {recSession ? recSession.namaSesi : d.namaSesi || '—'}
                                </td>
                                <td className="px-3 py-2.5 font-mono tabular-nums text-xs text-[#15803D]">
                                  {d.jamMasuk || '—'}
                                </td>
                                <td className="px-3 py-2.5 font-mono tabular-nums text-xs text-[#62260a]">
                                  {d.jamPulang || '—'}
                                </td>
                                <td className="px-3 py-2.5 font-mono tabular-nums text-xs">
                                  {formatDurationLabel(d.durasiMenit)}
                                </td>
                                <td className={`px-3 py-2.5 text-xs font-semibold ${statusTextColor(d.statusKehadiran)}`}>
                                  {d.statusKehadiran}
                                </td>
                                <td className="px-3 py-2.5 text-xs text-[#6B584E]">
                                  {d.keterangan || '—'}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            <div className="pt-8 flex justify-end">
              <div className="text-center text-xs text-[#1F1612] min-w-[200px]">
                <div>{clock.dateString}</div>
                <div className="mt-0.5 text-[#6B584E]">Mengetahui, Pimpinan Lembaga</div>
                <div className="h-16" />
                <div className="font-bold border-t border-[#1F1612] pt-1">
                  {profile?.namaPimpinan ?? 'Pimpinan LKP Aqila Sa-Ijaan'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODALS ==================== */}
      <EducatorFormModal
        open={formOpen}
        editingEducator={editingEducator}
        sessions={sessions}
        suggestedCode={suggestedCode}
        onClose={() => setFormOpen(false)}
        onSaved={() => loadAttendance()}
      />

      {manualModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-educator-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
        >
          <div className="w-full max-w-md bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E5DBD5] flex items-center justify-between">
              <h2 id="manual-educator-title" className="text-base font-bold text-[#62260a]">
                Input Presensi Manual Pendidik
              </h2>
              <button
                type="button"
                onClick={() => setManualModal(null)}
                aria-label="Tutup modal presensi manual"
                className="p-1.5 rounded-lg text-[#6B584E] hover:bg-[#FAF5F2] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveManual} className="p-6 space-y-4">
              <div className="text-xs text-[#4A3B34] pb-3 border-b border-[#EFE7E2]">
                <div className="font-bold text-sm text-[#1F1612]">
                  {manualModal.educator.namaLengkap}
                </div>
                <div className="mt-0.5 font-mono text-[#6B584E]">
                  {manualModal.educator.kodePendidik} · {manualModal.educator.jabatan} · {attDate}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="ed-manual-session"
                    className="block text-xs font-semibold text-[#1F1612] mb-1"
                  >
                    Sesi Waktu
                  </label>
                  <select
                    id="ed-manual-session"
                    value={manualSessionId}
                    onChange={(e) =>
                      setManualSessionId(e.target.value as 'PAGI' | 'SIANG' | 'MALAM')
                    }
                    className="w-full px-3 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
                  >
                    {EDUCATOR_SESSIONS.map((s) => (
                      <option key={s.idSesi} value={s.idSesi}>
                        {s.namaSesi} ({s.jamMulai}–{s.jamSelesai})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="ed-manual-status"
                    className="block text-xs font-semibold text-[#1F1612] mb-1"
                  >
                    Status Kehadiran
                  </label>
                  <select
                    id="ed-manual-status"
                    value={manualStatus}
                    onChange={(e) => setManualStatus(e.target.value as AttendanceStatus)}
                    className="w-full px-3 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
                  >
                    <option value="Hadir">Hadir</option>
                    <option value="Sakit">Sakit</option>
                    <option value="Izin">Izin</option>
                    <option value="Tanpa Keterangan">Tanpa Keterangan</option>
                  </select>
                </div>
              </div>

              {manualStatus === 'Hadir' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="ed-manual-in"
                      className="block text-xs font-semibold text-[#1F1612] mb-1"
                    >
                      Jam Datang (HH:mm)
                    </label>
                    <input
                      id="ed-manual-in"
                      type="text"
                      value={manualMasuk}
                      onChange={(e) => setManualMasuk(e.target.value)}
                      placeholder="08:00"
                      className="w-full px-3 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ed-manual-out"
                      className="block text-xs font-semibold text-[#1F1612] mb-1"
                    >
                      Jam Pulang (opsional)
                    </label>
                    <input
                      id="ed-manual-out"
                      type="text"
                      value={manualPulang}
                      onChange={(e) => setManualPulang(e.target.value)}
                      placeholder="17:00"
                      className="w-full px-3 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                    />
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="ed-manual-note"
                  className="block text-xs font-semibold text-[#1F1612] mb-1"
                >
                  Keterangan (opsional)
                </label>
                <input
                  id="ed-manual-note"
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Contoh: Digantikan sementara / izin urusan keluarga"
                  className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setManualModal(null)}
                  className="px-4 py-2 rounded-lg border border-[#D8CAC2] text-sm font-medium text-[#1F1612] hover:bg-[#FAF5F2] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={manualSaving}
                  className="px-5 py-2 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {manualSaving ? 'Menyimpan...' : 'Simpan Presensi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DeleteConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Pendidik?"
        description={
          deleteTarget ? (
            <>
              Anda yakin ingin menghapus <strong>{deleteTarget.namaLengkap}</strong> (Kode{' '}
              <span className="font-mono font-semibold text-[#62260a]">
                {deleteTarget.kodePendidik}
              </span>
              )? Seluruh riwayat absensi pendidik ini juga akan ikut dihapus permanen dan tidak
              dapat dikembalikan.
            </>
          ) : null
        }
        deleting={deleting}
        error={deleteError}
        onCancel={() => {
          setDeleteError(null);
          setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDeleteEducator}
      />

      <DeleteConfirmModal
        open={Boolean(deleteAttTarget)}
        title="Hapus Catatan Presensi Pendidik?"
        description={
          deleteAttTarget ? (
            <>
              Anda yakin ingin menghapus catatan presensi{' '}
              <strong>{deleteAttTarget.namaLengkap}</strong> pada tanggal{' '}
              <strong className="font-mono">{deleteAttTarget.tanggal}</strong> (
              <span>{deleteAttTarget.statusKehadiran}</span>
              {deleteAttTarget.jamMasuk ? `, datang ${deleteAttTarget.jamMasuk}` : ''})?
            </>
          ) : null
        }
        deleting={deletingAtt}
        error={deleteAttError}
        onCancel={() => {
          setDeleteAttError(null);
          setDeleteAttTarget(null);
        }}
        onConfirm={handleConfirmDeleteAttendance}
      />
    </div>
  );
};
