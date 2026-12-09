import React, { useEffect, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { api } from '../services/api.ts';
import type { Session, Student, StudentStatus } from '../types/index.ts';
import { isValidNis, normalizeNisInput } from '../utils/attendanceLogic.ts';
import { StudentAvatar } from './StudentAvatar.tsx';

interface StudentFormModalProps {
  open: boolean;
  editingStudent: Student | null;
  sessions: Session[];
  onClose: () => void;
  onSaved: (student: Student) => void;
}

async function compressImageToBase64(file: File): Promise<{ base64Data: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak dapat diproses.'));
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
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve({ base64Data: dataUrl, mimeType: 'image/jpeg' });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const StudentFormModal: React.FC<StudentFormModalProps> = ({
  open,
  editingStudent,
  sessions,
  onClose,
  onSaved,
}) => {
  const [nis, setNis] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [sesiId, setSesiId] = useState('');
  const [kuotaKehadiran, setKuotaKehadiran] = useState(70);
  const [nomorHp, setNomorHp] = useState('');
  const [fotoUrl, setFotoUrl] = useState('');
  const [status, setStatus] = useState<StudentStatus>('Aktif');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingStudent) {
      setNis(editingStudent.nis);
      setNamaLengkap(editingStudent.namaLengkap);
      setSesiId(editingStudent.sesiId);
      setKuotaKehadiran(editingStudent.kuotaKehadiran || 70);
      setNomorHp(editingStudent.nomorHp || '');
      setFotoUrl(editingStudent.fotoUrl || '');
      setStatus(editingStudent.status);
    } else {
      setNis('');
      setNamaLengkap('');
      setSesiId(sessions[0]?.idSesi ?? 'SESI-1');
      setKuotaKehadiran(70);
      setNomorHp('');
      setFotoUrl('');
      setStatus('Aktif');
    }
  }, [open, editingStudent, sessions]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploading(true);
    try {
      const compressed = await compressImageToBase64(file);
      const uploaded = await api.uploadPhoto(compressed);
      setFotoUrl(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanNis = normalizeNisInput(nis);
    if (!isValidNis(cleanNis)) {
      setError('Format NIS harus XXXX.XX.XXX (contoh: 2026.01.001).');
      return;
    }
    if (!namaLengkap.trim()) {
      setError('Nama lengkap wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        nis: cleanNis,
        namaLengkap: namaLengkap.trim(),
        sesiId,
        kuotaKehadiran: Number(kuotaKehadiran) || 70,
        nomorHp: nomorHp.trim(),
        fotoUrl: fotoUrl.trim(),
        status,
      };
      const res = editingStudent
        ? await api.updateStudent(editingStudent.id, payload)
        : await api.createStudent(payload);
      onSaved(res.student);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data peserta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-modal-title"
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
    >
      <div className="w-full max-w-lg bg-white border border-[#E5DBD5] rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E5DBD5] flex items-center justify-between">
          <h2 id="student-modal-title" className="text-base font-bold text-[#62260a]">
            {editingStudent ? 'Edit Peserta Didik' : 'Tambah Peserta Didik'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form peserta"
            className="p-1.5 rounded-lg text-[#6B584E] hover:bg-[#FAF5F2]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          <div className="flex items-center gap-4 pb-2 border-b border-[#EFE7E2]">
            <StudentAvatar
              src={fotoUrl}
              name={namaLengkap || 'Peserta'}
              sizeClass="w-16 h-16"
            />
            <div className="flex-1 min-w-0">
              <label
                htmlFor="student-photo-upload"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{uploading ? 'Mengunggah...' : 'Upload Foto Peserta'}</span>
              </label>
              <input
                id="student-photo-upload"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
              <p className="text-xs text-[#6B584E] mt-1.5">
                JPG/PNG/WebP terkompresi otomatis (disimpan ke Cloudinary / server).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="student-nis" className="block text-xs font-semibold text-[#1F1612] mb-1">
                NIS (XXXX.XX.XXX)
              </label>
              <input
                id="student-nis"
                type="text"
                required
                value={nis}
                onChange={(e) => setNis(e.target.value)}
                placeholder="2026.01.001"
                className="w-full px-3.5 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
              />
            </div>

            <div>
              <label htmlFor="student-sesi" className="block text-xs font-semibold text-[#1F1612] mb-1">
                Sesi Kursus
              </label>
              <select
                id="student-sesi"
                value={sesiId}
                onChange={(e) => setSesiId(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
              >
                {sessions.map((s) => (
                  <option key={s.idSesi} value={s.idSesi}>
                    {s.namaSesi} ({s.jamMulai}–{s.jamSelesai})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="student-name" className="block text-xs font-semibold text-[#1F1612] mb-1">
              Nama Lengkap
            </label>
            <input
              id="student-name"
              type="text"
              required
              value={namaLengkap}
              onChange={(e) => setNamaLengkap(e.target.value)}
              placeholder="Nama lengkap peserta didik"
              className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="student-quota" className="block text-xs font-semibold text-[#1F1612] mb-1">
                Kuota Kehadiran
              </label>
              <input
                id="student-quota"
                type="number"
                min={1}
                max={999}
                value={kuotaKehadiran}
                onChange={(e) => setKuotaKehadiran(Number(e.target.value))}
                className="w-full px-3.5 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
              />
            </div>

            <div>
              <label htmlFor="student-phone" className="block text-xs font-semibold text-[#1F1612] mb-1">
                Nomor HP
              </label>
              <input
                id="student-phone"
                type="tel"
                value={nomorHp}
                onChange={(e) => setNomorHp(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="w-full px-3.5 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
              />
            </div>

            <div>
              <label htmlFor="student-status" className="block text-xs font-semibold text-[#1F1612] mb-1">
                Status
              </label>
              <select
                id="student-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as StudentStatus)}
                className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg bg-white focus:outline-none focus:border-[#62260a]"
              >
                <option value="Aktif">Aktif</option>
                <option value="Tidak Aktif">Tidak Aktif</option>
              </select>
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
              {saving ? 'Menyimpan...' : 'Simpan Peserta'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
