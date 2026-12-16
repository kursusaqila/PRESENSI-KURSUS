import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Edit3,
  FileSpreadsheet,
  History,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserX,
} from 'lucide-react';
import writeXlsxFile, { type Row } from 'write-excel-file/browser';
import { api } from '../services/api.ts';
import type { Session, Student } from '../types/index.ts';
import { IdCardModal } from '../components/IdCardModal.tsx';
import { StudentAvatar } from '../components/StudentAvatar.tsx';
import { StudentFormModal } from '../components/StudentFormModal.tsx';
import { StudentHistoryModal } from '../components/StudentHistoryModal.tsx';
import { StudentImportModal } from '../components/StudentImportModal.tsx';

interface StudentsPageProps {
  logoUrl: string;
}

export const StudentsPage: React.FC<StudentsPageProps> = ({ logoUrl }) => {
  const [students, setStudents] = useState<Student[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [sesiFilter, setSesiFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [idCardStudent, setIdCardStudent] = useState<Student | null>(null);
  const [historyStudent, setHistoryStudent] = useState<Student | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [deleting, setDeleting] = useState(false);

  const limit = 20;

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [studRes, sessRes] = await Promise.all([
        api.getStudents({
          page,
          limit,
          search,
          sesiId: sesiFilter,
          status: statusFilter,
        }),
        api.getSessions(),
      ]);
      setStudents(studRes.items);
      setTotal(studRes.total);
      setTotalPages(studRes.totalPages);
      setSessions(sessRes.sessions);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data peserta.');
    } finally {
      setLoading(false);
    }
  }, [page, search, sesiFilter, statusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadData();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  const sessionMap = new Map(sessions.map((s) => [s.idSesi, s.namaSesi]));

  const handleToggleStatus = async (student: Student) => {
    try {
      setSuccessMsg(null);
      const nextStatus = student.status === 'Aktif' ? 'Tidak Aktif' : 'Aktif';
      await api.updateStudent(student.id, { status: nextStatus });
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status peserta.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.deleteStudent(deleteTarget.id);
      if (idCardStudent?.id === deleteTarget.id) setIdCardStudent(null);
      if (historyStudent?.id === deleteTarget.id) setHistoryStudent(null);
      setSuccessMsg(`Peserta "${deleteTarget.namaLengkap}" (${deleteTarget.nis}) berhasil dihapus.`);
      setDeleteTarget(null);
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus peserta.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      const res = await api.getAllStudentsBasic();
      const headerCell = (value: string) => ({
        value,
        fontWeight: 'bold' as const,
        backgroundColor: '#62260a',
        color: '#FFFFFF',
      });
      const rows: Row[] = [
        [
          headerCell('No'),
          headerCell('NIS'),
          headerCell('Nama Lengkap'),
          headerCell('Sesi'),
          headerCell('Total Hadir'),
          headerCell('Kuota'),
          headerCell('Nomor HP'),
          headerCell('Status'),
          headerCell('Tanggal Daftar'),
        ],
        ...res.items.map((st, idx): Row => [
          { type: Number, value: idx + 1 },
          { type: String, value: st.nis },
          { type: String, value: st.namaLengkap },
          { type: String, value: sessionMap.get(st.sesiId) ?? st.sesiId },
          { type: Number, value: st.totalKehadiran ?? 0 },
          { type: Number, value: st.kuotaKehadiran },
          { type: String, value: st.nomorHp || '-' },
          { type: String, value: st.status },
          { type: String, value: st.tanggalDaftar },
        ]),
      ];
      await writeXlsxFile(rows, {
        sheet: 'Peserta Didik',
      }).toFile('DATA-PESERTA-LKP-AQILA.xlsx');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor data peserta.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#915032] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama atau NIS peserta..."
              aria-label="Cari peserta berdasarkan nama atau NIS"
              className="w-full pl-10 pr-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>

          <select
            value={sesiFilter}
            onChange={(e) => {
              setSesiFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter berdasarkan sesi kursus"
            className="px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
          >
            <option value="ALL">Semua Sesi</option>
            {sessions.map((s) => (
              <option key={s.idSesi} value={s.idSesi}>
                {s.namaSesi}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter berdasarkan status peserta"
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
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#D8CAC2] text-[#62260a] hover:bg-[#FAF5F2] text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Import Excel</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#15803D] text-[#15803D] hover:bg-emerald-50 text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export Excel</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingStudent(null);
              setFormOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Peserta</span>
          </button>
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
            onClick={loadData}
            className="px-3 py-1 rounded-md bg-white border border-red-300 font-semibold hover:bg-red-100 cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* Directory Table */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl overflow-hidden no-print">
        <div className="px-5 py-3.5 border-b border-[#E5DBD5] flex items-center justify-between text-xs text-[#6B584E]">
          <span>
            Menampilkan <strong className="text-[#1F1612] font-mono tabular-nums">{students.length}</strong> dari{' '}
            <strong className="text-[#1F1612] font-mono tabular-nums">{total}</strong> peserta terdaftar
          </span>
          <span className="font-mono tabular-nums">
            Halaman {page} / {totalPages}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#FAF8F6] border-b border-[#E5DBD5] text-xs font-semibold text-[#6B584E]">
              <tr>
                <th className="px-5 py-3">Peserta Didik</th>
                <th className="px-4 py-3">NIS</th>
                <th className="px-4 py-3">Sesi Kursus</th>
                <th className="px-4 py-3 text-right">Kehadiran</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE7E2]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-[#6B584E]">
                    Memuat data peserta didik...
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-[#6B584E]">
                    Tidak ada peserta yang sesuai dengan pencarian atau filter.
                  </td>
                </tr>
              ) : (
                students.map((st) => (
                  <tr key={st.id} className="hover:bg-[#FAF8F6]">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <StudentAvatar src={st.fotoUrl} name={st.namaLengkap} sizeClass="w-10 h-10" />
                        <div className="min-w-0">
                          <div className="font-semibold text-[#1F1612] truncate">
                            {st.namaLengkap}
                          </div>
                          {st.nomorHp && (
                            <div className="text-xs font-mono text-[#6B584E] tabular-nums">
                              {st.nomorHp}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#62260a] tabular-nums whitespace-nowrap">
                      {st.nis}
                    </td>
                    <td className="px-4 py-3 text-[#1F1612] whitespace-nowrap">
                      {sessionMap.get(st.sesiId) ?? st.sesiId}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#1F1612] whitespace-nowrap">
                      {st.totalKehadiran ?? 0} / {st.kuotaKehadiran}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          st.status === 'Aktif' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {st.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setIdCardStudent(st)}
                          aria-label={`Cetak ID Card ${st.namaLengkap}`}
                          title="Cetak ID Card & Barcode"
                          className="p-1.5 rounded-lg border border-[#E5DBD5] text-[#62260a] hover:bg-[#FAF5F2] cursor-pointer"
                        >
                          <CreditCard className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryStudent(st)}
                          aria-label={`Lihat riwayat kehadiran ${st.namaLengkap}`}
                          title="Lihat Record Kehadiran"
                          className="p-1.5 rounded-lg border border-[#E5DBD5] text-[#62260a] hover:bg-[#FAF5F2] cursor-pointer"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStudent(st);
                            setFormOpen(true);
                          }}
                          aria-label={`Edit ${st.namaLengkap}`}
                          title="Edit Peserta"
                          className="p-1.5 rounded-lg border border-[#E5DBD5] text-[#62260a] hover:bg-[#FAF5F2] cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(st)}
                          aria-label={
                            st.status === 'Aktif'
                              ? `Nonaktifkan ${st.namaLengkap}`
                              : `Aktifkan ${st.namaLengkap}`
                          }
                          title={st.status === 'Aktif' ? 'Nonaktifkan Peserta' : 'Aktifkan Peserta'}
                          className="p-1.5 rounded-lg border border-[#E5DBD5] text-[#915032] hover:bg-[#FAF5F2] cursor-pointer"
                        >
                          {st.status === 'Aktif' ? (
                            <UserX className="w-4 h-4" />
                          ) : (
                            <UserCheck className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(st)}
                          aria-label={`Hapus ${st.namaLengkap}`}
                          title="Hapus Peserta"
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

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-[#E5DBD5] flex items-center justify-between">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D8CAC2] text-xs font-medium text-[#1F1612] disabled:opacity-40 hover:bg-[#FAF5F2] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Sebelumnya</span>
            </button>
            <span className="text-xs font-mono text-[#6B584E] tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D8CAC2] text-xs font-medium text-[#1F1612] disabled:opacity-40 hover:bg-[#FAF5F2] cursor-pointer"
            >
              <span>Berikutnya</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      <StudentFormModal
        open={formOpen}
        editingStudent={editingStudent}
        sessions={sessions}
        onClose={() => setFormOpen(false)}
        onSaved={() => loadData()}
      />

      <StudentImportModal
        open={importOpen}
        sessions={sessions}
        onClose={() => setImportOpen(false)}
        onImported={(summary) => {
          setSuccessMsg(summary);
          setPage(1);
          loadData();
        }}
      />

      <IdCardModal
        student={idCardStudent}
        sessions={sessions}
        logoUrl={logoUrl}
        onClose={() => setIdCardStudent(null)}
      />

      <StudentHistoryModal
        student={historyStudent}
        onClose={() => setHistoryStudent(null)}
      />

      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-student-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
        >
          <div className="w-full max-w-md bg-white border border-[#E5DBD5] rounded-xl p-6 space-y-4">
            <h2 id="delete-student-title" className="text-base font-bold text-[#B91C1C]">
              Hapus Peserta Didik?
            </h2>
            <p className="text-sm text-[#1F1612] leading-relaxed">
              Anda yakin ingin menghapus <strong>{deleteTarget.namaLengkap}</strong> (NIS{' '}
              <span className="font-mono font-semibold text-[#62260a]">{deleteTarget.nis}</span>)?
              Seluruh riwayat kehadiran peserta ini juga akan dihapus permanen.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#1F1612] hover:bg-[#FAF5F2] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
