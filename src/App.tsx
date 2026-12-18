import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { SessionEndModal } from './components/SessionEndModal.tsx';
import { type NavKey, Sidebar } from './components/Sidebar.tsx';
import { TopHeader } from './components/TopHeader.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { api } from './services/api.ts';
import type { CourseProfile, SessionNotification } from './types/index.ts';

// Lazy-load secondary administration pages so Dashboard & Barcode Scanner load immediately
const ManualAttendancePage = lazy(() =>
  import('./pages/ManualAttendancePage.tsx').then((m) => ({ default: m.ManualAttendancePage })),
);
const StudentsPage = lazy(() =>
  import('./pages/StudentsPage.tsx').then((m) => ({ default: m.StudentsPage })),
);
const EducatorsPage = lazy(() =>
  import('./pages/EducatorsPage.tsx').then((m) => ({ default: m.EducatorsPage })),
);
const SessionsPage = lazy(() =>
  import('./pages/SessionsPage.tsx').then((m) => ({ default: m.SessionsPage })),
);
const HolidaysPage = lazy(() =>
  import('./pages/HolidaysPage.tsx').then((m) => ({ default: m.HolidaysPage })),
);
const AnnouncementsPage = lazy(() =>
  import('./pages/AnnouncementsPage.tsx').then((m) => ({ default: m.AnnouncementsPage })),
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage.tsx').then((m) => ({ default: m.ReportsPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage.tsx').then((m) => ({ default: m.ProfilePage })),
);

const PAGE_TITLES: Record<NavKey, string> = {
  dashboard: 'Dashboard Presensi',
  manual: 'Presensi Manual',
  students: 'Peserta Didik',
  educators: 'Tim Pendidik',
  sessions: 'Sesi Kursus',
  holidays: 'Tanggal Libur',
  announcements: 'Pengumuman',
  reports: 'Rekap Kehadiran',
  profile: 'Profil Kursus',
};

export default function App() {
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profile, setProfile] = useState<CourseProfile | null>(null);
  const [pendingNotifications, setPendingNotifications] = useState<SessionNotification[]>([]);
  const [confirmingNotif, setConfirmingNotif] = useState(false);

  useEffect(() => {
    api
      .getProfile()
      .then((res) => setProfile(res.profile))
      .catch(() => {});
    api
      .getNotifications()
      .then((res) => setPendingNotifications(res.notifications))
      .catch(() => {});
  }, []);

  // Lightweight local check every 15s for pending end-of-session notifications across all pages
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        api
          .getNotifications()
          .then((res) => setPendingNotifications(res.notifications))
          .catch(() => {});
      }
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  const handleConfirmNotification = useCallback(async (idNotifikasi: string) => {
    setConfirmingNotif(true);
    try {
      await api.confirmNotification(idNotifikasi);
      setPendingNotifications((prev) => prev.filter((n) => n.idNotifikasi !== idNotifikasi));
    } finally {
      setConfirmingNotif(false);
    }
  }, []);

  const activeNotif = pendingNotifications[0] ?? null;
  const logoUrl = profile?.logoUrl || '/assets/aistudio/LOGO_5ccaf27f.jpg';

  return (
    <div className="min-h-screen flex bg-[#FAF8F6] text-[#1F1612]">
      <Sidebar
        activeNav={activeNav}
        onSelectNav={setActiveNav}
        logoUrl={logoUrl}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopHeader
          pageTitle={PAGE_TITLES[activeNav]}
          adminName={profile?.namaOperator || 'Operator Administrasi'}
          logoUrl={logoUrl}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">
          {activeNav === 'dashboard' && (
            <DashboardPage
              onPendingNotifications={setPendingNotifications}
              hasBlockingModal={Boolean(activeNotif)}
              onOpenAnnouncements={() => setActiveNav('announcements')}
            />
          )}

          {activeNav !== 'dashboard' && (
            <Suspense
              fallback={
                <div className="bg-white border border-[#E5DBD5] rounded-xl p-8 text-sm text-[#6B584E]">
                  Memuat halaman...
                </div>
              }
            >
              {activeNav === 'manual' && <ManualAttendancePage />}
              {activeNav === 'students' && <StudentsPage logoUrl={logoUrl} />}
              {activeNav === 'educators' && <EducatorsPage profile={profile} />}
              {activeNav === 'sessions' && <SessionsPage />}
              {activeNav === 'holidays' && <HolidaysPage />}
              {activeNav === 'announcements' && <AnnouncementsPage />}
              {activeNav === 'reports' && (
                <ReportsPage
                  profile={profile}
                  onManageHolidays={() => setActiveNav('holidays')}
                />
              )}
              {activeNav === 'profile' && (
                <ProfilePage onProfileUpdated={(p) => setProfile(p)} />
              )}
            </Suspense>
          )}
        </main>
      </div>

      <SessionEndModal
        notification={activeNotif}
        onConfirm={handleConfirmNotification}
        confirming={confirmingNotif}
      />
    </div>
  );
}
