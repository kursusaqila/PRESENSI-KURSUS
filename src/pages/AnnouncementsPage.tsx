import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Megaphone,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../services/api.ts';
import type { Announcement, AnnouncementStatus } from '../types/index.ts';

function formatShortTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Makassar',
  }).format(d);
}

export const AnnouncementsPage: React.FC = () => {
  const [items, setItems] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AnnouncementStatus>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [judul, setJudul] = useState('');
  const [isi, setIsi] = useState('');
  const [status, setStatus] = useState<AnnouncementStatus>('Aktif');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<Announcement | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getAnnouncements();
      setItems(res.items);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar pengumuman.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (q && !item.judul.toLowerCase().includes(q) && !item.isi.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, search, statusFilter]);

  const activeCount = useMemo(
    () => items.filter((i) => i.status === 'Aktif').length,
    [items],
  );

  const openCreateModal = () => {
    setEditing(null);
    setJudul('');
    setIsi('');
    setStatus('Aktif');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (item: Announcement) => {
    setEditing(item);
    setJudul(item.judul);
    setIsi(item.isi);
    setStatus(item.status);
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!judul.trim()) {
      setFormError('Judul pengumuman wajib diisi.');
      return;
    }
    if (!isi.trim()) {
      setFormError('Isi pengumuman wajib diisi.');
      return;
    }

    setSaving(true);
    setSuccessMsg(null);
    try {
      if (editing) {
        await api.updateAnnouncement(editing.id, {
          judul: judul.trim(),
          isi: isi.trim(),
          status,
        });
        setSuccessMsg(`Pengumuman "${judul.trim()}" berhasil diperbarui.`);
      } else {
        await api.createAnnouncement({
          judul: judul.trim(),
          isi: isi.trim(),
          status,
        });
        setSuccessMsg(`Pengumuman "${judul.trim()}" berhasil ditambahkan.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan pengumuman.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (item: Announcement) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const nextStatus: AnnouncementStatus = item.status === 'Aktif' ? 'Nonaktif' : 'Aktif';
      await api.updateAnnouncement(item.id, { status: nextStatus });
      setSuccessMsg(
        `Pengumuman "${item.judul}" diubah menjadi ${nextStatus === 'Aktif' ? 'Aktif' : 'Nonaktif'}.`,
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status pengumuman.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.deleteAnnouncement(deleteTarget.id);
      setSuccessMsg(`Pengumuman "${deleteTarget.judul}" berhasil dihapus.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus pengumuman.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#915032] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul atau isi pengumuman..."
              aria-label="Cari pengumuman"
              className="w-full pl-10 pr-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AnnouncementStatus)}
            aria-label="Filter status pengumuman"
            className="px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
          >
            <option value="ALL">Semua Status</option>
            <option value="Aktif">Aktif</option>
            <option value="Nonaktif">Nonaktif</option>
          </select>

          <span className="text-xs text-[#6B584E] whitespace-nowrap font-mono tabular-nums">
            {activeCount} aktif ditampilkan bergantian tiap 30 detik di Dashboard
          </span>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Pengumuman</span>
        </button>
      </div>

      {successMsg && (
        <div className="bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3">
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
        <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3">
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

      {/* Announcements List */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E5DBD5] flex items-center justify-between text-xs text-[#6B584E]">
          <span>
            Daftar Pengumuman Lembaga (<strong className="text-[#1F1612] font-mono tabular-nums">{filteredItems.length}</strong>)
          </span>
          <span className="hidden sm:inline">
            Urutan terbaru tampil pertama dalam rotasi Dashboard
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#6B584E]">Memuat pengumuman...</div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="w-10 h-10 rounded-lg bg-[#FAF5F2] border border-[#E5DBD5] text-[#915032] flex items-center justify-center mx-auto">
              <Megaphone className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-[#1F1612]">
              Belum ada pengumuman yang sesuai filter
            </p>
            <p className="text-xs text-[#6B584E]">
              Klik Tambah Pengumuman untuk membuat informasi penting yang tampil otomatis di Dashboard.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EFE7E2]">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-[#FAF8F6] transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h3 className="text-sm font-bold text-[#1F1612]">{item.judul}</h3>
                    <span aria-hidden="true" className="text-[#C7B7AE]">·</span>
                    <span
                      className={`text-xs font-semibold ${
                        item.status === 'Aktif' ? 'text-[#15803D]' : 'text-[#6B584E]'
                      }`}
                    >
                      {item.status === 'Aktif' ? 'Aktif di Dashboard' : 'Nonaktif'}
                    </span>
                    <span aria-hidden="true" className="text-[#C7B7AE]">·</span>
                    <span className="text-xs font-mono text-[#6B584E] tabular-nums">
                      Diperbarui {formatShortTimestamp(item.updatedAt)} WITA
                    </span>
                  </div>
                  <p className="text-sm text-[#4A3B34] leading-relaxed whitespace-pre-line">
                    {item.isi}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    aria-label={`Edit pengumuman ${item.judul}`}
                    title="Edit Pengumuman"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5DBD5] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] cursor-pointer whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(item)}
                    aria-label={
                      item.status === 'Aktif'
                        ? `Nonaktifkan pengumuman ${item.judul}`
                        : `Aktifkan pengumuman ${item.judul}`
                    }
                    title={item.status === 'Aktif' ? 'Sembunyikan dari Dashboard' : 'Tampilkan di Dashboard'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5DBD5] text-xs font-semibold text-[#915032] hover:bg-[#FAF5F2] cursor-pointer whitespace-nowrap"
                  >
                    {item.status === 'Aktif' ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Nonaktifkan</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Aktifkan</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(item)}
                    aria-label={`Hapus pengumuman ${item.judul}`}
                    title="Hapus Pengumuman"
                    className="p-1.5 rounded-lg border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Announcement Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="announcement-modal-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E5DBD5] flex items-center justify-between">
              <h2 id="announcement-modal-title" className="text-base font-bold text-[#62260a]">
                {editing ? 'Edit Pengumuman' : 'Tambah Pengumuman'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup form pengumuman"
                className="p-1.5 rounded-lg text-[#6B584E] hover:bg-[#FAF5F2] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label
                  htmlFor="announcement-judul"
                  className="block text-xs font-semibold text-[#1F1612] mb-1"
                >
                  Judul Pengumuman
                </label>
                <input
                  id="announcement-judul"
                  type="text"
                  required
                  maxLength={140}
                  value={judul}
                  onChange={(e) => setJudul(e.target.value)}
                  placeholder="Contoh: Jadwal Evaluasi Bulanan"
                  className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                />
              </div>

              <div>
                <label
                  htmlFor="announcement-isi"
                  className="block text-xs font-semibold text-[#1F1612] mb-1"
                >
                  Isi Pengumuman
                </label>
                <textarea
                  id="announcement-isi"
                  required
                  rows={4}
                  maxLength={600}
                  value={isi}
                  onChange={(e) => setIsi(e.target.value)}
                  placeholder="Tulis informasi yang akan tampil bergantian di Dashboard..."
                  className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                />
                <div className="mt-1 text-[11px] text-[#6B584E] text-right font-mono tabular-nums">
                  {isi.length} / 600 karakter
                </div>
              </div>

              <div>
                <label
                  htmlFor="announcement-status"
                  className="block text-xs font-semibold text-[#1F1612] mb-1"
                >
                  Status Tampil di Dashboard
                </label>
                <select
                  id="announcement-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AnnouncementStatus)}
                  className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
                >
                  <option value="Aktif">Aktif (tampil di Dashboard)</option>
                  <option value="Nonaktif">Nonaktif (disimpan sebagai arsip)</option>
                </select>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
                >
                  {formError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D8CAC2] text-sm font-medium text-[#1F1612] hover:bg-[#FAF5F2] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Pengumuman'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-announcement-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-[#E5DBD5] rounded-xl p-6 space-y-4">
            <h2 id="delete-announcement-title" className="text-base font-bold text-[#B91C1C]">
              Hapus Pengumuman?
            </h2>
            <p className="text-sm text-[#1F1612] leading-relaxed">
              Anda yakin ingin menghapus pengumuman <strong>{deleteTarget.judul}</strong>? Pengumuman
              ini tidak akan tampil lagi di Dashboard.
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
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
