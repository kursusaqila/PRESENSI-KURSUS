import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Megaphone } from 'lucide-react';
import { api } from '../services/api.ts';
import type {
  DashboardData,
  ScanResponse,
  Session,
  SessionNotification,
} from '../types/index.ts';
import { BarcodeScannerHero } from '../components/BarcodeScannerHero.tsx';
import { CameraBarcodeModal } from '../components/CameraBarcodeModal.tsx';
import { ScanResultPanel } from '../components/ScanResultPanel.tsx';
import { StudentAvatar } from '../components/StudentAvatar.tsx';

interface DashboardPageProps {
  onPendingNotifications: (items: SessionNotification[]) => void;
  hasBlockingModal: boolean;
  onOpenAnnouncements?: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onPendingNotifications,
  hasBlockingModal,
  onOpenAnnouncements,
}) => {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanResult, setScanResult] = useState<ScanResponse | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [selectedSessionMode, setSelectedSessionMode] = useState('AUTO');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [announcementIdx, setAnnouncementIdx] = useState(0);

  const fetchDashboard = useCallback(async () => {
    try {
      const [dash, sessRes] = await Promise.all([api.getDashboard(), api.getSessions()]);
      setDashboard(dash);
      setSessions(sessRes.sessions);
      onPendingNotifications(dash.pendingNotifications);
    } catch {
      // Keep previous data on transient poll error
    } finally {
      setLoading(false);
    }
  }, [onPendingNotifications]);

  useEffect(() => {
    fetchDashboard();
    const pollId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchDashboard();
      }
    }, 12_000);
    return () => window.clearInterval(pollId);
  }, [fetchDashboard]);

  const activeAnnouncements = dashboard?.activeAnnouncements ?? [];
  const announcementCount = activeAnnouncements.length;

  useEffect(() => {
    if (announcementCount <= 1) return;
    const rotateId = window.setInterval(() => {
      setAnnouncementIdx((prev) => (prev + 1) % announcementCount);
    }, 30_000);
    return () => window.clearInterval(rotateId);
  }, [announcementCount]);

  const safeAnnouncementIdx =
    announcementCount > 0 ? announcementIdx % announcementCount : 0;
  const currentAnnouncement =
    announcementCount > 0 ? activeAnnouncements[safeAnnouncementIdx] : null;

  const handleScan = useCallback(
    async (nis: string) => {
      setScanBusy(true);
      const idempotencyKey = `${nis}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      try {
        const res = await api.scanBarcode({
          nis,
          idempotencyKey,
          sessionIdOverride: selectedSessionMode,
        });
        setScanResult(res);

        // Immediately update local dashboard counts & list on confirmed BERHASIL_ABSEN
        if (res.ok && res.code === 'BERHASIL_ABSEN' && res.record) {
          const newRec = res.record;
          const isEducatorScan = res.subjectType === 'educator' || Boolean(res.educator);
          setDashboard((prev) => {
            if (!prev) return prev;
            const existingIdx = prev.hadirHariIniList.findIndex(
              (r) => r.idAbsensi === newRec.idAbsensi,
            );
            if (existingIdx >= 0 && prev.hadirHariIniList[existingIdx].statusKehadiran === 'Hadir') {
              return prev;
            }

            const updatedList = [
              newRec,
              ...prev.hadirHariIniList.filter((r) => r.idAbsensi !== newRec.idAbsensi),
            ];
            if (isEducatorScan) {
              return {
                ...prev,
                hadirHariIniList: updatedList,
              };
            }

            const targetSesiId = res.student?.sesiId ?? newRec.idSesi;
            const updatedSessionStats = prev.sessionStats.map((st) => {
              const wasAbsentHere = st.pesertaBelumHadir.some((a) => a.nis === newRec.nis);
              const nextAbsent = st.pesertaBelumHadir.filter((a) => a.nis !== newRec.nis);
              return {
                ...st,
                jumlahHadir:
                  st.idSesi === targetSesiId || wasAbsentHere
                    ? st.jumlahHadir + 1
                    : st.jumlahHadir,
                jumlahBelumHadir: nextAbsent.length,
                pesertaBelumHadir: nextAbsent,
              };
            });

            return {
              ...prev,
              stats: {
                ...prev.stats,
                hadirHariIni: prev.stats.hadirHariIni + 1,
              },
              hadirHariIniList: updatedList,
              sessionStats: updatedSessionStats,
            };
          });
        }
      } catch {
        setScanResult({
          ok: false,
          code: 'SERVER_ERROR',
          message: 'KONEKSI TERGANGGU. PRESENSI BELUM TERCATAT.',
          subMessage: 'Periksa jaringan atau server backend lalu pindai kembali.',
        });
      } finally {
        setScanBusy(false);
      }
    },
    [selectedSessionMode],
  );

  return (
    <div className="space-y-5">
      {/* Top Row: Compact Scanner + Eye-Catching Announcements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-4">
          <BarcodeScannerHero
            onScan={handleScan}
            sessions={sessions}
            activeSession={dashboard?.activeSession ?? null}
            selectedSessionMode={selectedSessionMode}
            onChangeSessionMode={setSelectedSessionMode}
            onOpenCamera={() => setCameraOpen(true)}
            disabled={cameraOpen || hasBlockingModal}
          />
        </div>

        <section
          aria-label="Pengumuman Lembaga"
          className={`lg:col-span-8 relative overflow-hidden rounded-xl px-5 py-4 flex flex-col justify-between min-h-[168px] ${
            currentAnnouncement
              ? 'border-2 animate-announcement-pulse'
              : 'bg-white border border-[#E5DBD5]'
          }`}
        >
          {currentAnnouncement && (
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-1 animate-announcement-shimmer"
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E5CFC2]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className={`inline-flex items-center justify-center w-6 h-6 rounded-lg shrink-0 ${
                  currentAnnouncement
                    ? 'bg-[#62260a] text-[#FDE68A] animate-announcement-icon'
                    : 'bg-[#FAF5F2] text-[#62260a]'
                }`}
              >
                <Megaphone className="w-3.5 h-3.5" />
              </span>
              <span className="text-xs font-bold text-[#62260a] uppercase tracking-wide">
                Pengumuman
              </span>
              {announcementCount > 1 && (
                <span className="text-xs font-mono text-[#6B584E] tabular-nums">
                  {safeAnnouncementIdx + 1} / {announcementCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {announcementCount > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setAnnouncementIdx(
                        (prev) => (prev - 1 + announcementCount) % announcementCount,
                      )
                    }
                    aria-label="Pengumuman sebelumnya"
                    className="p-1 rounded border border-[#D8CAC2] bg-white/80 text-[#62260a] hover:bg-white cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setAnnouncementIdx((prev) => (prev + 1) % announcementCount)
                    }
                    aria-label="Pengumuman berikutnya"
                    className="p-1 rounded border border-[#D8CAC2] bg-white/80 text-[#62260a] hover:bg-white cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              {onOpenAnnouncements && (
                <button
                  type="button"
                  onClick={onOpenAnnouncements}
                  className="ml-1 px-2.5 py-1 rounded border border-[#D8CAC2] bg-white/85 text-xs font-semibold text-[#62260a] hover:bg-white whitespace-nowrap cursor-pointer"
                >
                  Kelola
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="py-4 text-xs text-[#6B584E]">Memuat pengumuman...</div>
          ) : currentAnnouncement ? (
            <div
              className="pt-3 flex-1 flex flex-col justify-center space-y-1.5 animate-announcement-slide"
              key={`${currentAnnouncement.id}-${safeAnnouncementIdx}`}
            >
              <div className="text-sm sm:text-base font-bold text-[#62260a] break-words">
                {currentAnnouncement.judul}
              </div>
              <p className="text-xs sm:text-sm text-[#3B2C25] leading-relaxed whitespace-pre-line break-words min-h-[3.75rem]">
                {currentAnnouncement.isi}
              </p>
            </div>
          ) : (
            <div className="py-4 text-xs sm:text-sm text-[#6B584E]">
              Belum ada pengumuman aktif. Tambahkan informasi baru melalui menu Pengumuman.
            </div>
          )}

          {currentAnnouncement && announcementCount > 1 && (
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-0.5 bg-[#EBD7CA]"
            >
              <div
                key={`progress-${currentAnnouncement.id}-${safeAnnouncementIdx}`}
                className="h-full bg-[#D97706] animate-announcement-progress"
              />
            </div>
          )}
        </section>
      </div>

      {/* Second Row: 3 Stats aligned under Scanner (lg:col-span-4) + Immediate Scan Result Panel (lg:col-span-8) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <section
          aria-label="Ringkasan Statistik Hari Ini"
          className="lg:col-span-4 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-2.5"
        >
          <div className="bg-white border border-[#E5DBD5] rounded-xl px-4 py-2.5 flex sm:flex-col lg:flex-row sm:items-start lg:items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#6B584E] uppercase tracking-wide whitespace-nowrap">
                Peserta Aktif
              </div>
              <div className="text-[11px] text-[#6B584E] truncate">Terdaftar aktif</div>
            </div>
            <div className="text-2xl font-bold text-[#62260a] font-mono tabular-nums shrink-0">
              {loading ? '—' : dashboard?.stats.totalPesertaAktif ?? 0}
            </div>
          </div>

          <div className="bg-white border border-[#E5DBD5] rounded-xl px-4 py-2.5 flex sm:flex-col lg:flex-row sm:items-start lg:items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#6B584E] uppercase tracking-wide whitespace-nowrap">
                Hadir Hari Ini
              </div>
              <div className="text-[11px] text-[#6B584E] font-mono tabular-nums truncate">
                {dashboard?.tanggal ?? '—'}
              </div>
            </div>
            <div className="text-2xl font-bold text-[#15803D] font-mono tabular-nums shrink-0">
              {loading ? '—' : dashboard?.stats.hadirHariIni ?? 0}
            </div>
          </div>

          <div className="bg-white border border-[#E5DBD5] rounded-xl px-4 py-2.5 flex sm:flex-col lg:flex-row sm:items-start lg:items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#6B584E] uppercase tracking-wide whitespace-nowrap">
                Sesi Kursus Aktif
              </div>
              <div className="text-[11px] text-[#6B584E] font-mono tabular-nums truncate">
                {dashboard?.activeSession
                  ? `${dashboard.activeSession.jamMulai}–${dashboard.activeSession.jamSelesai} WITA`
                  : 'Di luar jam sesi'}
              </div>
            </div>
            <div className="text-base font-bold text-[#915032] leading-tight text-left lg:text-right shrink-0">
              {loading
                ? '—'
                : dashboard?.activeSession
                  ? dashboard.activeSession.namaSesi
                  : 'Jeda / Tutup'}
            </div>
          </div>
        </section>

        <div className="lg:col-span-8">
          <ScanResultPanel result={scanResult} processing={scanBusy} />
        </div>
      </div>

      {/* Two-Column Attendance Lists: Today Present & Per-Session Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Daftar Hadir Hari Ini */}
        <section
          aria-label="Daftar Hadir Hari Ini"
          className="xl:col-span-7 bg-white border border-[#E5DBD5] rounded-xl overflow-hidden"
        >
          {(() => {
            const list = dashboard?.hadirHariIniList ?? [];
            const studentOnlyList = list.filter((r) => r.subjectType !== 'educator');
            const hadirCount = studentOnlyList.filter((r) => r.statusKehadiran === 'Hadir').length;
            const izinCount = studentOnlyList.filter((r) => r.statusKehadiran === 'Izin').length;
            const sakitCount = studentOnlyList.filter((r) => r.statusKehadiran === 'Sakit').length;
            return (
              <>
                <div className="px-5 py-4 border-b border-[#E5DBD5] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#1F1612]">Daftar Hadir Hari Ini</h3>
                    <p className="text-xs text-[#6B584E]">
                      Urutan scan terbaru · termasuk izin dan sakit
                    </p>
                  </div>
                  <div className="text-xs sm:text-sm font-bold font-mono tabular-nums flex flex-wrap items-center gap-1.5">
                    <span className="text-[#62260a]">{hadirCount} Hadir</span>
                    {izinCount > 0 && (
                      <>
                        <span className="text-[#C7B7AE]">·</span>
                        <span className="text-[#B45309]">{izinCount} Izin</span>
                      </>
                    )}
                    {sakitCount > 0 && (
                      <>
                        <span className="text-[#C7B7AE]">·</span>
                        <span className="text-[#1D4ED8]">{sakitCount} Sakit</span>
                      </>
                    )}
                  </div>
                </div>

                {loading ? (
                  <div className="p-6 text-sm text-[#6B584E]">Memuat data kehadiran hari ini...</div>
                ) : list.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#6B584E]">
                    Belum ada peserta atau pendidik yang melakukan presensi hari ini.
                  </div>
                ) : (
                  <div className="divide-y divide-[#EFE7E2] max-h-[460px] overflow-y-auto">
                    {list.map((rec) => {
                      const isSakit = rec.statusKehadiran === 'Sakit';
                      const isIzin = rec.statusKehadiran === 'Izin';
                      const isAbsentExcuse = isSakit || isIzin;
                      const isManualTime = rec.waktuScan === 'MANUAL';
                      return (
                        <div
                          key={rec.idAbsensi}
                          className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF8F6] transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <StudentAvatar
                              src={rec.fotoUrl}
                              name={rec.namaLengkap}
                              sizeClass="w-10 h-10"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-sm font-semibold text-[#1F1612] truncate">
                                  {rec.namaLengkap}
                                </span>
                                {isAbsentExcuse && (
                                  <span
                                    className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                      isSakit
                                        ? 'bg-blue-50 text-[#1D4ED8] border-blue-200'
                                        : 'bg-amber-50 text-[#B45309] border-amber-200'
                                    }`}
                                  >
                                    {rec.statusKehadiran}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-[#6B584E] flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono tabular-nums">{rec.nis}</span>
                                {rec.subjectType === 'educator' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-medium text-[#915032]">
                                      {rec.jabatan || 'Pendidik'}
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>{rec.namaSesi}</span>
                                {isAbsentExcuse && rec.keterangan && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="italic text-[#6B584E]">{rec.keterangan}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            {isAbsentExcuse ? (
                              <>
                                <div
                                  className={`text-sm font-semibold ${
                                    isSakit ? 'text-[#1D4ED8]' : 'text-[#B45309]'
                                  }`}
                                >
                                  {rec.statusKehadiran}
                                </div>
                                <div className="text-xs text-[#6B584E]">
                                  {isManualTime ? 'Manual' : `${rec.waktuScan} WITA`}
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="text-sm font-mono font-semibold text-[#15803D] tabular-nums">
                                  {rec.waktuScan}
                                </div>
                                <div className="text-xs text-[#6B584E]">WITA</div>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}
        </section>

        {/* Statistik Sesi */}
        <section
          aria-label="Statistik Sesi Kursus"
          className="xl:col-span-5 bg-white border border-[#E5DBD5] rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-[#E5DBD5]">
            <h3 className="text-base font-bold text-[#1F1612]">Statistik Sesi</h3>
            <p className="text-xs text-[#6B584E]">Kehadiran dan daftar peserta belum hadir per sesi</p>
          </div>

          {loading ? (
            <div className="p-6 text-sm text-[#6B584E]">Memuat statistik sesi...</div>
          ) : (
            <div className="divide-y divide-[#EFE7E2]">
              {dashboard?.sessionStats.map((s) => {
                const isExpanded = expandedSessionId === s.idSesi;
                return (
                  <div key={s.idSesi} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold text-[#1F1612]">{s.namaSesi}</div>
                        <div className="text-xs font-mono text-[#6B584E] tabular-nums">
                          {s.jamMulai} – {s.jamSelesai} WITA
                        </div>
                      </div>
                      <div className="text-right text-xs tabular-nums">
                        <span className="font-semibold text-[#1F1612]">
                          {s.jumlahTerdaftar} Terdaftar
                        </span>
                        <span className="mx-1.5 text-[#C7B7AE]">·</span>
                        <span className="font-semibold text-[#15803D]">
                          {s.jumlahHadir} Hadir
                        </span>
                        <span className="mx-1.5 text-[#C7B7AE]">·</span>
                        <span className="font-semibold text-[#915032]">
                          {s.jumlahBelumHadir} Belum
                        </span>
                      </div>
                    </div>

                    {s.pesertaBelumHadir.length > 0 && (
                      <div className="mt-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSessionId(isExpanded ? null : s.idSesi)
                          }
                          aria-expanded={isExpanded}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#62260a] hover:text-[#915032] cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isExpanded
                              ? 'Sembunyikan daftar belum hadir'
                              : `Lihat ${s.pesertaBelumHadir.length} peserta belum hadir`}
                          </span>
                        </button>

                        {isExpanded && (
                          <div className="mt-2 border border-[#EFE7E2] rounded-lg divide-y divide-[#EFE7E2] bg-[#FAF8F6]">
                            {s.pesertaBelumHadir.map((absent) => (
                              <div
                                key={absent.nis}
                                className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-medium text-[#1F1612] truncate">
                                      {absent.namaLengkap}
                                    </span>
                                    {absent.statusHariIni && (
                                      <span
                                        className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                          absent.statusHariIni === 'Sakit'
                                            ? 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
                                            : absent.statusHariIni === 'Izin'
                                              ? 'bg-amber-50 text-[#B45309] border border-amber-200'
                                              : 'bg-red-50 text-[#B91C1C] border border-red-200'
                                        }`}
                                      >
                                        {absent.statusHariIni === 'Tanpa Keterangan'
                                          ? 'Tanpa Ket.'
                                          : absent.statusHariIni}
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono text-[#6B584E] tabular-nums truncate">
                                    {absent.nis}
                                    {absent.keterangan ? ` · ${absent.keterangan}` : ''}
                                  </div>
                                </div>
                                <div className="text-right shrink-0 font-mono tabular-nums text-[#6B584E]">
                                  {absent.jumlahKehadiran}x hadir
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <CameraBarcodeModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onDetected={handleScan}
      />
    </div>
  );
};
