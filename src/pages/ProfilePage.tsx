import React, { useEffect, useState } from 'react';
import { CheckCircle2, Database, HelpCircle, Save } from 'lucide-react';
import { api } from '../services/api.ts';
import type { CourseProfile } from '../types/index.ts';

interface ProfilePageProps {
  onProfileUpdated: (profile: CourseProfile) => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ onProfileUpdated }) => {
  const [profile, setProfile] = useState<CourseProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    api
      .getProfile()
      .then((res) => setProfile(res.profile))
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat profil.'))
      .finally(() => setLoading(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setSavedNotice('');
    setError('');
    try {
      const res = await api.updateProfile(profile);
      setProfile(res.profile);
      onProfileUpdated(res.profile);
      setSavedNotice('Profil LKP Aqila Sa-Ijaan berhasil disimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan profil.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !profile) {
    return (
      <div className="bg-white border border-[#E5DBD5] rounded-xl p-8 text-sm text-[#6B584E]">
        {error || 'Memuat profil kursus...'}
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Database & Cloud Connection Status */}
      <section className="bg-white border border-[#E5DBD5] rounded-xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#FAF5F2] border border-[#E5DBD5] flex items-center justify-center text-[#62260a] shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#1F1612]">Status Koneksi Database & Media</h2>
              <p className="text-xs text-[#6B584E] mt-1">
                Database:{' '}
                <strong
                  className={
                    (profile.databaseMode === 'postgres' || profile.databaseMode === 'sheets') &&
                    profile.databaseConnected
                      ? 'text-[#15803D]'
                      : 'text-[#915032]'
                  }
                >
                  {profile.databaseStatusMessage}
                </strong>
              </p>
              <p className="text-xs text-[#6B584E] mt-0.5">
                {profile.databaseMode === 'postgres' ? (
                  <>
                    Penyimpanan:{' '}
                    <span className="font-mono text-[#1F1612]">PostgreSQL (Neon / Vercel)</span>
                  </>
                ) : (
                  <>
                    Spreadsheet ID:{' '}
                    <span className="font-mono text-[#1F1612]">{profile.spreadsheetId}</span>
                  </>
                )}
                <span className="mx-2">·</span>
                Foto:{' '}
                <span className="font-semibold text-[#1F1612]">
                  {profile.cloudinaryConfigured
                    ? 'Cloudinary Aktif'
                    : profile.databaseMode === 'postgres' && profile.databaseConnected
                      ? 'PostgreSQL Cloud (Tersinkron Antar Komputer)'
                      : 'Penyimpanan Lokal Server (Sementara)'}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HelpCircle className="w-4 h-4" />
            <span>{showGuide ? 'Tutup Panduan Deploy' : 'Panduan Database Vercel'}</span>
          </button>
        </div>

        {showGuide && (
          <div className="mt-5 pt-5 border-t border-[#EFE7E2] text-xs text-[#1F1612] space-y-2 leading-relaxed">
            <div className="font-bold text-[#62260a]">
              Cara Paling Mudah Menghubungkan Database Permanen di Vercel (Neon Postgres 1-Klik):
            </div>
            <ol className="list-decimal pl-5 space-y-1 text-[#6B584E]">
              <li>Buka Project Anda di <strong>vercel.com</strong>, lalu klik tab <strong>Storage</strong>.</li>
              <li>Klik <strong>Create Database</strong> → pilih <strong>Neon (Serverless Postgres)</strong> → pilih paket <strong>Free</strong>.</li>
              <li>Klik <strong>Create / Connect</strong> — Vercel otomatis menambahkan variabel <code className="font-mono">DATABASE_URL</code> ke project Anda tanpa perlu salin kunci manual.</li>
              <li>Buka tab <strong>Deployments</strong> → klik ikon <strong>⋮</strong> pada baris paling atas → klik <strong>Redeploy</strong>.</li>
              <li>Setelah selesai, tabel database otomatis terbuat sendiri dan status di halaman ini langsung berubah menjadi <strong>Terhubung ke Database PostgreSQL (Neon)</strong>.</li>
            </ol>
          </div>
        )}
      </section>

      {/* Profile Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-[#E5DBD5] rounded-xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-center gap-4 pb-4 border-b border-[#EFE7E2]">
          <div className="w-20 h-16 rounded-lg border border-[#E5DBD5] bg-white p-1.5 flex items-center justify-center shrink-0">
            <img
              src={profile.logoUrl || '/assets/aistudio/LOGO_5ccaf27f.jpg'}
              alt="Logo LKP Aqila Sa-Ijaan"
              className="max-h-full max-w-full object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#62260a]">Identitas Lembaga Kursus</h3>
            <p className="text-xs text-[#6B584E]">
              Data ini ditampilkan pada header aplikasi, ID Card peserta, dan kop laporan A4.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-lembaga" className="block text-xs font-semibold text-[#1F1612] mb-1">
              Nama Lembaga
            </label>
            <input
              id="prof-lembaga"
              type="text"
              required
              value={profile.namaLembaga}
              onChange={(e) => setProfile({ ...profile, namaLembaga: e.target.value })}
              className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>

          <div>
            <label htmlFor="prof-zona" className="block text-xs font-semibold text-[#1F1612] mb-1">
              Zona Waktu
            </label>
            <input
              id="prof-zona"
              type="text"
              readOnly
              value={profile.zonaWaktu}
              className="w-full px-3.5 py-2 text-sm font-mono bg-[#FAF8F6] border border-[#D8CAC2] rounded-lg text-[#6B584E]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="prof-alamat" className="block text-xs font-semibold text-[#1F1612] mb-1">
              Alamat Lembaga
            </label>
            <input
              id="prof-alamat"
              type="text"
              value={profile.alamat}
              onChange={(e) => setProfile({ ...profile, alamat: e.target.value })}
              className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>

          <div>
            <label htmlFor="prof-hp" className="block text-xs font-semibold text-[#1F1612] mb-1">
              Nomor HP
            </label>
            <input
              id="prof-hp"
              type="text"
              value={profile.nomorHp}
              onChange={(e) => setProfile({ ...profile, nomorHp: e.target.value })}
              className="w-full px-3.5 py-2 text-sm font-mono border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>

          <div>
            <label htmlFor="prof-email" className="block text-xs font-semibold text-[#1F1612] mb-1">
              Email Lembaga
            </label>
            <input
              id="prof-email"
              type="email"
              value={profile.email}
              onChange={(e) => setProfile({ ...profile, email: e.target.value })}
              className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>

          <div>
            <label htmlFor="prof-pimpinan" className="block text-xs font-semibold text-[#1F1612] mb-1">
              Nama Pimpinan
            </label>
            <input
              id="prof-pimpinan"
              type="text"
              value={profile.namaPimpinan}
              onChange={(e) => setProfile({ ...profile, namaPimpinan: e.target.value })}
              className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>

          <div>
            <label htmlFor="prof-operator" className="block text-xs font-semibold text-[#1F1612] mb-1">
              Nama Operator
            </label>
            <input
              id="prof-operator"
              type="text"
              value={profile.namaOperator}
              onChange={(e) => setProfile({ ...profile, namaOperator: e.target.value })}
              className="w-full px-3.5 py-2 text-sm border border-[#D8CAC2] rounded-lg focus:outline-none focus:border-[#62260a]"
            />
          </div>
        </div>

        {savedNotice && (
          <div className="p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs font-semibold text-[#15803D] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        {error && (
          <div role="alert" className="p-3 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">
            {error}
          </div>
        )}

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Profil'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
