import React, { useEffect, useState } from 'react';
import { CheckCircle2, Upload, X } from 'lucide-react';
import { api } from '../services/api.ts';
import type { Educator, EducatorStatus, Session } from '../types/index.ts';
import {
  EDUCATOR_JABATAN_OPTIONS,
  isValidEducatorCode,
  normalizeEducatorCodeInput,
  normalizeEducatorJabatan,
} from '../utils/attendanceLogic.ts';
import { StudentAvatar } from './StudentAvatar.tsx';

interface EducatorFormModalProps {
  open: boolean;
  editingEducator: Educator | null;
  sessions: Session[];
  suggestedCode: string;
  onClose: () => void;
  onSaved: (educator: Educator) => void;
}

function resolveInitialJabatan(raw?: string): string {
  if (!raw) return EDUCATOR_JABATAN_OPTIONS[0];
  const exact = normalizeEducatorJabatan(raw);
  if (exact) return exact;
  const lower = raw.toLowerCase();
  if (lower.includes('utama')) return 'Instruktur Utama';
  if (lower.includes('pendamping')) return 'Instruktur Pendamping';
  if (lower.includes('intern')) return 'Internship';
  return EDUCATOR_JABATAN_OPTIONS[0];
}

async function compressImageToBase64(file: File): Promise<{ base64Data: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () =>
        reject(new Error('Format gambar tidak didukung browser. Gunakan JPG, PNG, atau WebP.'));
      img.onload = () => {
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve({ base64Data: dataUrl, mimeType: 'image/jpeg' });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const EducatorFormModal: React.FC<EducatorFormModalProps> = ({
  open,
  editingEducator,
  sessions,
  suggestedCode,
  onClose,
  onSaved,
}) => {
  const [kodePendidik, setKodePendidik] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [jabatan, setJabatan] = useState('');
  const [sesiIds, setSesiIds] = useState<string[]>([]);
  const [nomorHp, setNomorHp] = useState('');
  const [fotoUrl, setFotoUrl] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [photoSavedNotice, setPhotoSavedNotice] = useState('');
  const [status, setStatus] = useState<EducatorStatus>('Aktif');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setPhotoSavedNotice('');
    setPreviewUrl('');
    if (editingEducator) {
      setKodePendidik(editingEducator.kodePendidik);
      setNamaLengkap(editingEducator.namaLengkap);
      setJabatan(resolveInitialJabatan(editingEducator.jabatan));
      setSesiIds([...editingEducator.sesiIds]);
      setNomorHp(editingEducator.nomorHp || '');
      setFotoUrl(editingEducator.fotoUrl || '');
      setStatus(editingEducator.status);
    } else {
      setKodePendidik(suggestedCode);
      setNamaLengkap('');
      setJabatan(EDUCATOR_JABATAN_OPTIONS[0]);
      setSesiIds(sessions[0] ? [sessions[0].idSesi] : []);
      setNomorHp('');
      setFotoUrl('');
      setStatus('Aktif');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingEducator?.id]);

  if (!open) return null;

  const toggleSession = (idSesi: string) => {
    setSesiIds((prev) =>
      prev.includes(idSesi) ? prev.filter((id) => id !== idSesi) : [...prev, idSesi],
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setPhotoSavedNotice('');
    setUploading(true);
    try {
      const compressed = await compressImageToBase64(file);
      setPreviewUrl(compressed.base64Data);
      const uploaded = await api.uploadPhoto(compressed);
      setFotoUrl(uploaded.url);
      setPreviewUrl(uploaded.url);

      if (editingEducator) {
        const res = await api.updateEducator(editingEducator.id, { fotoUrl: uploaded.url });
        onSaved(res.educator);
        setPhotoSavedNotice('Foto berhasil diunggah dan langsung tersimpan ke profil pendidik.');
      } else {
        setPhotoSavedNotice('Foto berhasil diunggah — silakan klik Simpan Pendidik.');
      }
    } catch (err) {
      setPreviewUrl('');
      setError(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const normalizedKode = normalizeEducatorCodeInput(kodePendidik);
    if (!isValidEducatorCode(normalizedKode)) {
      setError('Format nomor pendidik harus NAI.0000.00.00 (contoh: NAI.2026.01.01).');
      return;
    }
    if (!namaLengkap.trim()) {
      setError('Nama lengkap pendidik wajib diisi.');
      return;
    }
    const normalizedJabatan = normalizeEducatorJabatan(jabatan);
    if (!normalizedJabatan) {
      setError('Pilih jabatan pendidik.');
      return;
    }
    if (sesiIds.length === 0) {
      setError('Pilih minimal 1 sesi mengajar untuk pendidik ini.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        kodePendidik: normalizedKode,
        namaLengkap: namaLengkap.trim(),
        jabatan: normalizedJabatan,
        sesiIds,
        nomorHp: nomorHp.trim(),
        fotoUrl: fotoUrl.trim(),
        status,
      };
      const res = editingEducator
        ? await api.updateEducator(editingEducator.id, payload)
        : await api.createEducator(payload);
      onSaved(res.educator);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data pendidik.');
    } finally {
      setSaving(false);
    }
  };

  const activeAvatarSrc = previewUrl || fotoUrl;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="educator-modal-title"
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
    >
      <div className="w-full max-w-lg bg-white border border-[#E5DBD5] rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E5DBD5] flex items-center justify-between">
          <h2 id="educator-modal-title" className="text-base font-bold text-[#62260a]">
            {editingEducator ? 'Edit Data Pendidik' : 'Tambah Tim Pendidik'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form pendidik"
            className="p-1.5 rounded-lg text-[#6B584E] hover:bg-[#FAF5F2] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div className="flex items-center gap-4 pb-3 border-b border-[#EFE7E2]">
            <StudentAvatar
              src={activeAvatarSrc}
              name={namaLengkap || 'Pendidik'}
              sizeClass="w-16 h-16"
              priority={true}
            />
            <div className="flex-1 min-w-0">
              <label
                htmlFor="educator-photo-upload"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{uploading ? 'Mengunggah...' : 'Upload Foto Pendidik'}</span>
              </label>
              <input
                id="educator-photo-upload"
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="sr-only"
              />
              {photoSavedNotice ? (
                <p className="text-xs font-semibold text-[#15803D] mt-1.5 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{photoSavedNotice}</span>
                </p>
              ) : (
                <p className="text-xs text-[#6B584E] mt-1.5">
                  JPG/PNG/WebP terkompresi otomatis dan disimpan ke Cloud.
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="educator-code" className="block text-xs font-semibold text-[#1F1612] mb-1">
                Nomor Pendidik (NAI.0000.00.00)
              </label>
              <input
                id="educator-code"
                type="text"
                required
                value={kodePendidik}
                onChange={(e) => setKodePendidik(e.target.value)}
                placeholder="NAI.2026.01.01"
                className="w-full px-3.5 py-2 text-sm font-mono uppercase border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
              />
            </div>

            <div>
              <label htmlFor="educator-status" className="block text-xs font-semibold text-[#1F1612] mb-1">
                Status
              </label>
              <select
                id="educator-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as EducatorStatus)}
                className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
              >
                <option value="Aktif">Aktif</option>
                <option value="Tidak Aktif">Tidak Aktif</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="educator-name" className="block text-xs font-semibold text-[#1F1612] mb-1">
              Nama Lengkap & Gelar
            </label>
            <input
              id="educator-name"
              type="text"
              required
              value={namaLengkap}
              onChange={(e) => setNamaLengkap(e.target.value)}
              placeholder="Contoh: Siti Rahmah, S.Pd"
              className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="educator-role" className="block text-xs font-semibold text-[#1F1612] mb-1">
                Jabatan
              </label>
              <select
                id="educator-role"
                required
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
              >
                {EDUCATOR_JABATAN_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="educator-phone" className="block text-xs font-semibold text-[#1F1612] mb-1">
                Nomor HP / WhatsApp
              </label>
              <input
                id="educator-phone"
                type="tel"
                value={nomorHp}
                onChange={(e) => setNomorHp(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="w-full px-3.5 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-[#1F1612]">
                Pembagian Sesi Mengajar (pilih satu atau lebih)
              </span>
              <span className="text-[11px] font-mono text-[#6B584E] tabular-nums">
                {sesiIds.length} sesi dipilih
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {sessions.map((s) => {
                const checked = sesiIds.includes(s.idSesi);
                return (
                  <label
                    key={s.idSesi}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#62260a] bg-[#FAF5F2] text-[#62260a] font-semibold'
                        : 'border-[#E5DBD5] bg-white text-[#1F1612] hover:bg-[#FAF8F6]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSession(s.idSesi)}
                      className="rounded border-[#D8CAC2] text-[#62260a] focus:ring-[#62260a]"
                    />
                    <span className="truncate">{s.namaSesi}</span>
                    <span className="ml-auto font-mono text-[11px] text-[#6B584E] shrink-0">
                      {s.jamMulai}–{s.jamSelesai}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
            >
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#D8CAC2] text-sm font-medium text-[#1F1612] hover:bg-[#FAF5F2] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || uploading}
              className="px-5 py-2 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Pendidik'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
