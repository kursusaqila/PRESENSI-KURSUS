import React from 'react';
import {
  Building2,
  CalendarClock,
  CalendarOff,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  Megaphone,
  Users,
  X,
} from 'lucide-react';

export type NavKey =
  | 'dashboard'
  | 'manual'
  | 'students'
  | 'educators'
  | 'sessions'
  | 'holidays'
  | 'announcements'
  | 'reports'
  | 'profile';

interface SidebarProps {
  activeNav: NavKey;
  onSelectNav: (nav: NavKey) => void;
  logoUrl: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.FC<{ className?: string }> }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'manual', label: 'Presensi Manual', icon: ClipboardCheck },
  { key: 'students', label: 'Peserta Didik', icon: Users },
  { key: 'educators', label: 'Tim Pendidik', icon: GraduationCap },
  { key: 'sessions', label: 'Sesi Kursus', icon: CalendarClock },
  { key: 'holidays', label: 'Tanggal Libur', icon: CalendarOff },
  { key: 'announcements', label: 'Pengumuman', icon: Megaphone },
  { key: 'reports', label: 'Rekap Kehadiran', icon: FileSpreadsheet },
  { key: 'profile', label: 'Profil Kursus', icon: Building2 },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeNav,
  onSelectNav,
  logoUrl,
  mobileOpen,
  onCloseMobile,
}) => {
  const navContent = (
    <div className="flex flex-col h-full bg-[#62260a] text-white w-64 shrink-0 select-none">
      <div className="px-5 py-5 border-b border-white/15 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-lg bg-white p-1 flex items-center justify-center shrink-0">
            <img
              src={logoUrl || '/assets/aistudio/LOGO_5ccaf27f.jpg'}
              alt="Logo LKP Aqila Sa-Ijaan"
              className="w-full h-full object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-white truncate">
              LKP AQILA SA-IJAAN
            </div>
            <div className="text-xs text-white/75 truncate">Presensi Digital</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup menu navigasi"
          className="lg:hidden p-1.5 rounded-md text-white/80 hover:text-white hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Navigasi Utama" className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                onSelectNav(item.key);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-white text-[#62260a] font-semibold'
                  : 'text-white/85 hover:bg-[#915032] hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:flex lg:shrink-0 lg:sticky lg:top-0 lg:h-screen no-print">
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full">{navContent}</aside>
        </div>
      )}
    </>
  );
};
