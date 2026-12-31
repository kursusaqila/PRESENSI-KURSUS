import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarOff, CalendarPlus, Info, Trash2 } from 'lucide-react';
import { DeleteConfirmModal } from '../components/DeleteConfirmModal.tsx';
import { useWitaClock } from '../hooks/useWitaClock.ts';
import { api } from '../services/api.ts';
import type { Holiday } from '../types/index.ts';
import {
  countEffectiveCourseDays,
  getIsoDateUtcDay,
  getMonthDateRange,
  isCourseWeekday,
} from '../utils/attendanceLogic.ts';

const WEEKDAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function formatIndonesianDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export const HolidaysPage: React.FC = () => {
  const clock = useWitaClock();
  const [month, setMonth] = useState(() => clock.isoDate.slice(0, 7));
  const [showAll, setShowAll] = useState(false);

  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);

  const [newTanggal, setNewTanggal] = useState(() => clock.isoDate);
  const [deleteTarget, setDeleteTarget] = useState<Holiday | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [newKeterangan, setNewKeterangan] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadHolidays = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getHolidays();
      setHolidays(res.holidays);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar tanggal libur.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHolidays();
  }, [loadHolidays]);

  const monthHolidays = useMemo(
    () => holidays.filter((h) => h.tanggal.startsWith(month)),
    [holidays, month],
  );

  const displayedHolidays = showAll ? holidays : monthHolidays;

  const monthStats = useMemo(() => {
    const { startDate, endDate } = getMonthDateRange(month);
    return countEffectiveCourseDays(startDate, endDate, monthHolidays);
  }, [month, monthHolidays]);

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!newTanggal || !newKeterangan.trim()) {
      setErrorMsg('Tanggal dan keterangan hari libur wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.addHoliday({
        tanggal: newTanggal,
        keterangan: newKeterangan.trim(),
      });
      setHolidays((prev) => {
        const filtered = prev.filter((h) => h.tanggal !== res.holiday.tanggal);
        return [...filtered, res.holiday].sort((a, b) => a.tanggal.localeCompare(b.tanggal));
      });
      if (newTanggal.slice(0, 7) !== month && !showAll) {
        setMonth(newTanggal.slice(0, 7));
      }
      setNewKeterangan('');
      setSuccessMsg(`Tanggal libur ${res.holiday.tanggal} (${res.holiday.keterangan}) disimpan.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambahkan tanggal libur.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteHoliday = async (adminPassword: string) => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.deleteHoliday(deleteTarget.idLibur, adminPassword);
      setHolidays((prev) => prev.filter((h) => h.idLibur !== deleteTarget.idLibur));
      setSuccessMsg(`Tanggal libur ${deleteTarget.tanggal} dihapus.`);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus tanggal libur.');
    } finally {
      setDeleting(false);
    }
  };

  const newDateIsWeekend = Boolean(newTanggal) && !isCourseWeekday(newTanggal);

  return (
    <div className="space-y-5">
      {/* Month Selector & Summary Cards */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#1F1612]">
              Pengaturan Hari Libur & Jadwal Efektif (Senin–Jumat)
            </h2>
            <p className="text-xs text-[#6B584E] mt-0.5">
              Jadwal kursus reguler adalah 5 hari seminggu (Senin–Jumat). Tanggal libur nasional
              atau libur lembaga di bawah ini otomatis mengurangi hari efektif di Rekap Kehadiran.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="holiday-month" className="text-xs font-semibold text-[#6B584E]">
                Bulan:
              </label>
              <input
                id="holiday-month"
                type="month"
                value={month}
                disabled={showAll}
                onChange={(e) => setMonth(e.target.value)}
                className="px-3 py-1.5 text-sm font-mono border border-[#D8CAC2] rounded-lg bg-white disabled:opacity-50"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                showAll
                  ? 'bg-[#62260a] text-white border-[#62260a]'
                  : 'bg-white text-[#62260a] border-[#D8CAC2] hover:bg-[#FAF5F2]'
              }`}
            >
              {showAll ? 'Tampilkan Per Bulan' : 'Semua Bulan'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div className="bg-[#FAF8F6] border border-[#E5DBD5] rounded-xl p-4">
            <div className="text-xs font-semibold text-[#6B584E] uppercase">
              Hari Kerja Senin–Jumat ({month})
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#1F1612]">
              {monthStats.weekdayCount} <span className="text-sm font-normal">hari</span>
            </div>
          </div>

          <div className="bg-[#FAF8F6] border border-[#E5DBD5] rounded-xl p-4">
            <div className="text-xs font-semibold text-[#6B584E] uppercase">
              Libur pada Hari Kerja ({month})
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#B45309]">
              {monthStats.holidayCount} <span className="text-sm font-normal">hari</span>
            </div>
          </div>

          <div className="bg-[#FAF8F6] border border-[#E5DBD5] rounded-xl p-4">
            <div className="text-xs font-semibold text-[#6B584E] uppercase">
              Hari Efektif Kursus ({month})
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#62260a]">
              {monthStats.effectiveDays} <span className="text-sm font-normal">hari</span>
            </div>
          </div>
        </div>
      </div>

      {/* Add Holiday Form */}
      <form
        onSubmit={handleAddHoliday}
        className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 space-y-4"
      >
        <div className="text-sm font-bold text-[#1F1612]">Tambah Tanggal Libur</div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label htmlFor="new-holiday-date" className="block text-xs font-semibold text-[#6B584E] mb-1">
              Tanggal Libur
            </label>
            <input
              id="new-holiday-date"
              type="date"
              required
              value={newTanggal}
              onChange={(e) => setNewTanggal(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg bg-white"
            />
          </div>

          <div className="md:col-span-6">
            <label htmlFor="new-holiday-note" className="block text-xs font-semibold text-[#6B584E] mb-1">
              Keterangan Libur
            </label>
            <input
              id="new-holiday-note"
              type="text"
              required
              value={newKeterangan}
              onChange={(e) => setNewKeterangan(e.target.value)}
              placeholder="Contoh: Hari Raya Natal / Cuti Bersama / Libur Lembaga"
              className="w-full px-3 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Libur'}</span>
            </button>
          </div>
        </div>

        {newDateIsWeekend && (
          <div className="flex items-center gap-2 text-xs text-[#6B584E] bg-[#FAF5F2] border border-[#E5DBD5] rounded-lg px-3 py-2">
            <Info className="w-4 h-4 text-[#915032] shrink-0" />
            <span>
              Tanggal yang dipilih jatuh pada akhir pekan (Sabtu/Minggu) dan sudah otomatis
              dikecualikan dari hitungan Senin–Jumat.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="text-xs font-medium text-red-900 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
            {successMsg}
          </div>
        )}
      </form>

      {/* Holiday List */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E5DBD5] flex items-center justify-between gap-3">
          <div className="text-sm font-bold text-[#1F1612]">
            {showAll
              ? `Semua Tanggal Libur (${displayedHolidays.length})`
              : `Daftar Libur Bulan ${month} (${displayedHolidays.length})`}
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#6B584E]">Memuat daftar tanggal libur...</div>
        ) : displayedHolidays.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6B584E] flex flex-col items-center gap-2">
            <CalendarOff className="w-8 h-8 text-[#C7B7AE]" />
            <span>
              Belum ada tanggal libur yang dicatat{showAll ? '' : ` pada bulan ${month}`}.
            </span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF8F6] border-b border-[#E5DBD5] text-xs font-semibold text-[#62260a]">
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-3 py-3">Hari</th>
                  <th className="px-3 py-3">Keterangan</th>
                  <th className="px-3 py-3">Kategori Hari</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7E2]">
                {displayedHolidays.map((h) => {
                  const dow = getIsoDateUtcDay(h.tanggal);
                  const weekdayName = dow >= 0 ? WEEKDAY_NAMES[dow] : '—';
                  const isWorkday = dow >= 1 && dow <= 5;

                  return (
                    <tr key={h.idLibur} className="hover:bg-[#FAF8F6]/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1F1612]">
                          {formatIndonesianDate(h.tanggal)}
                        </div>
                        <div className="text-xs font-mono text-[#6B584E] tabular-nums">
                          {h.tanggal}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[#1F1612]">{weekdayName}</td>
                      <td className="px-3 py-3 font-medium text-[#1F1612]">{h.keterangan}</td>
                      <td className="px-3 py-3">
                        {isWorkday ? (
                          <span className="inline-flex px-2 py-0.5 rounded border bg-amber-50 text-[#B45309] border-amber-200 text-xs font-semibold">
                            Mengurangi Hari Efektif
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded border bg-[#FAF8F6] text-[#6B584E] border-[#E5DBD5] text-xs font-medium">
                            Akhir Pekan
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(h);
                          }}
                          aria-label={`Hapus libur ${h.tanggal}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E5DBD5] text-xs font-semibold text-[#B91C1C] hover:bg-red-50 hover:border-red-200 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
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
        title="Hapus Tanggal Libur?"
        description={
          deleteTarget ? (
            <>
              Anda yakin ingin menghapus tanggal libur{' '}
              <strong className="font-mono">{deleteTarget.tanggal}</strong> (
              <strong>{deleteTarget.keterangan}</strong>)? Hari efektif di Rekap Kehadiran akan
              dihitung ulang.
            </>
          ) : null
        }
        deleting={deleting}
        error={deleteError}
        onCancel={() => {
          setDeleteError(null);
          setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDeleteHoliday}
      />
    </div>
  );
};
