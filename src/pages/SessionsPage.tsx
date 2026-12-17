import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Plus, Trash2, Volume2, X } from 'lucide-react';
import {
  BELL_TONE_OPTIONS,
  type BellToneId,
  getSelectedBellTone,
  playLoudSessionBell,
  setSelectedBellTone,
} from '../hooks/useSessionAlarm.ts';
import { api } from '../services/api.ts';
import type { Session, SessionStatus } from '../types/index.ts';

export const SessionsPage: React.FC = () => {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [bellTone, setBellTone] = useState<BellToneId>(() => getSelectedBellTone());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Session | null>(null);
  const [idSesi, setIdSesi] = useState('');
  const [namaSesi, setNamaSesi] = useState('');
  const [jamMulai, setJamMulai] = useState('08:00');
  const [jamSelesai, setJamSelesai] = useState('10:00');
  const [status, setStatus] = useState<SessionStatus>('Aktif');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getSessions();
      setSessions(res.sessions);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar sesi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const openAddModal = () => {
    setEditing(null);
    setIdSesi(`SESI-${sessions.length + 1}`);
    setNamaSesi(`Sesi ${sessions.length + 1}`);
    setJamMulai('08:00');
    setJamSelesai('10:00');
    setStatus('Aktif');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (s: Session) => {
    setEditing(s);
    setIdSesi(s.idSesi);
    setNamaSesi(s.namaSesi);
    setJamMulai(s.jamMulai);
    setJamSelesai(s.jamSelesai);
    setStatus(s.status);
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (editing) {
        await api.updateSession(editing.idSesi, {
          namaSesi,
          jamMulai,
          jamSelesai,
          status,
        });
      } else {
        await api.createSession({
          idSesi,
          namaSesi,
          jamMulai,
          jamSelesai,
          status,
        });
      }
      setModalOpen(false);
      await loadSessions();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan sesi.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteSession(deleteTarget.idSesi);
      setDeleteTarget(null);
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus sesi.');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E5DBD5] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#1F1612]">Jadwal Sesi Kursus</h2>
          <p className="text-xs text-[#6B584E] mt-0.5">
            Waktu menggunakan Zona Waktu Indonesia Tengah (WITA / Asia/Makassar).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={bellTone}
            onChange={(e) => {
              const nextTone = e.target.value as BellToneId;
              setBellTone(nextTone);
              setSelectedBellTone(nextTone);
              const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
              if (!AudioCtx) return;
              const ctx = new AudioCtx();
              void ctx.resume().then(() => {
                playLoudSessionBell(ctx, nextTone);
                window.setTimeout(() => void ctx.close(), 2400);
              });
            }}
            aria-label="Pilih nada dering bel"
            className="px-3 py-2.5 text-xs font-semibold border border-[#D8CAC2] rounded-lg bg-white text-[#62260a] focus:outline-none focus:border-[#62260a] cursor-pointer"
          >
            {BELL_TONE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
              if (!AudioCtx) return;
              const ctx = new AudioCtx();
              void ctx.resume().then(() => {
                playLoudSessionBell(ctx, bellTone);
                window.setTimeout(() => void ctx.close(), 2400);
              });
            }}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
            <span>Tes Suara Bel</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Sesi</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
        >
          {error}
        </div>
      )}

      <div className="bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#FAF8F6] border-b border-[#E5DBD5] text-xs font-semibold text-[#6B584E]">
              <tr>
                <th className="px-5 py-3">ID Sesi</th>
                <th className="px-4 py-3">Nama Sesi</th>
                <th className="px-4 py-3">Jam Mulai</th>
                <th className="px-4 py-3">Jam Selesai</th>
                <th className="px-4 py-3 text-right">Jumlah Peserta</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE7E2]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-[#6B584E]">
                    Memuat jadwal sesi kursus...
                  </td>
                </tr>
              ) : sessions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-[#6B584E]">
                    Belum ada sesi kursus terdaftar.
                  </td>
                </tr>
              ) : (
                sessions.map((s) => (
                  <tr key={s.idSesi} className="hover:bg-[#FAF8F6]">
                    <td className="px-5 py-3.5 font-mono font-semibold text-[#62260a] whitespace-nowrap">
                      {s.idSesi}
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-[#1F1612] whitespace-nowrap">
                      {s.namaSesi}
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-[#1F1612] whitespace-nowrap">
                      {s.jamMulai} WITA
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-[#1F1612] whitespace-nowrap">
                      {s.jamSelesai} WITA
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#1F1612]">
                      {s.jumlahPeserta ?? 0}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          s.status === 'Aktif' ? 'text-[#15803D]' : 'text-[#6B584E]'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          aria-label={`Edit ${s.namaSesi}`}
                          className="p-1.5 rounded-lg border border-[#E5DBD5] text-[#62260a] hover:bg-[#FAF5F2] cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          aria-label={`Hapus ${s.namaSesi}`}
                          className="p-1.5 rounded-lg border border-[#E5DBD5] text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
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

      {/* Add/Edit Session Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="session-modal-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-[#E5DBD5] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E5DBD5] flex items-center justify-between">
              <h3 id="session-modal-title" className="text-base font-bold text-[#62260a]">
                {editing ? 'Edit Sesi Kursus' : 'Tambah Sesi Kursus'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup form sesi"
                className="p-1.5 rounded-lg text-[#6B584E] hover:bg-[#FAF5F2]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label htmlFor="id-sesi" className="block text-xs font-semibold text-[#1F1612] mb-1">
                  ID Sesi
                </label>
                <input
                  id="id-sesi"
                  type="text"
                  required
                  disabled={Boolean(editing)}
                  value={idSesi}
                  onChange={(e) => setIdSesi(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg disabled:bg-[#FAF8F6] focus:outline-none focus:border-[#62260a]"
                />
              </div>

              <div>
                <label htmlFor="nama-sesi" className="block text-xs font-semibold text-[#1F1612] mb-1">
                  Nama Sesi
                </label>
                <input
                  id="nama-sesi"
                  type="text"
                  required
                  value={namaSesi}
                  onChange={(e) => setNamaSesi(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="jam-mulai" className="block text-xs font-semibold text-[#1F1612] mb-1">
                    Jam Mulai
                  </label>
                  <input
                    id="jam-mulai"
                    type="time"
                    required
                    value={jamMulai}
                    onChange={(e) => setJamMulai(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                  />
                </div>
                <div>
                  <label htmlFor="jam-selesai" className="block text-xs font-semibold text-[#1F1612] mb-1">
                    Jam Selesai
                  </label>
                  <input
                    id="jam-selesai"
                    type="time"
                    required
                    value={jamSelesai}
                    onChange={(e) => setJamSelesai(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="status-sesi" className="block text-xs font-semibold text-[#1F1612] mb-1">
                  Status
                </label>
                <select
                  id="status-sesi"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as SessionStatus)}
                  className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
                >
                  <option value="Aktif">Aktif</option>
                  <option value="Nonaktif">Nonaktif</option>
                </select>
              </div>

              {formError && (
                <div role="alert" className="p-3 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">
                  {formError}
                </div>
              )}

              <div className="pt-2 flex justify-end gap-3">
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
                  className="px-5 py-2 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-sm font-semibold cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Sesi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white border border-[#E5DBD5] rounded-xl p-6">
            <h3 className="text-base font-bold text-[#1F1612]">Hapus Sesi Kursus?</h3>
            <p className="text-sm text-[#6B584E] mt-2">
              Sesi <strong>{deleteTarget.namaSesi}</strong> ({deleteTarget.idSesi}) akan dihapus dari jadwal.
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-[#D8CAC2] text-sm font-medium text-[#1F1612] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-[#B91C1C] text-white text-sm font-semibold cursor-pointer"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
