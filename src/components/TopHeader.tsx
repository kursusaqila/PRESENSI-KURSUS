import React from 'react';
import { Menu } from 'lucide-react';
import { useWitaClock } from '../hooks/useWitaClock.ts';

interface TopHeaderProps {
  pageTitle: string;
  adminName: string;
  logoUrl: string;
  onOpenMobileMenu: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = React.memo(
  ({ pageTitle, adminName, logoUrl, onOpenMobileMenu }) => {
    const clock = useWitaClock();

    return (
      <header className="bg-white border-b border-[#E5DBD5] px-4 sm:px-6 py-3 flex items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Buka menu navigasi"
            className="lg:hidden p-2 rounded-lg border border-[#E5DBD5] text-[#62260a] hover:bg-[#FAF5F2]"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="hidden sm:flex items-center gap-3 min-w-0">
            <img
              src={logoUrl || '/assets/aistudio/LOGO_5ccaf27f.jpg'}
              alt="Logo LKP Aqila Sa-Ijaan"
              className="h-9 w-auto object-contain shrink-0"
              referrerPolicy="no-referrer"
            />
            <div className="h-6 w-px bg-[#E5DBD5] shrink-0" aria-hidden="true" />
          </div>

          <h1 className="text-base sm:text-lg font-bold text-[#1F1612] truncate">
            {pageTitle}
          </h1>
        </div>

        <div className="flex items-center gap-4 sm:gap-6 shrink-0">
          <div className="text-right">
            <div className="flex items-center justify-end gap-2">
              <span
                className="font-mono text-base sm:text-xl font-bold text-[#62260a] tabular-nums tracking-tight"
                aria-label="Jam Digital WITA"
              >
                {clock.timeString}
              </span>
              <span className="text-xs font-semibold text-[#915032]">WITA</span>
            </div>
            <div className="text-xs text-[#6B584E] whitespace-nowrap">
              {clock.dateString}
              <span className="hidden md:inline"> · Waktu Indonesia Tengah</span>
            </div>
          </div>

          <div className="hidden md:block h-8 w-px bg-[#E5DBD5]" aria-hidden="true" />

          <div className="hidden md:block text-right">
            <div className="text-xs text-[#6B584E]">Operator</div>
            <div className="text-sm font-semibold text-[#1F1612] whitespace-nowrap">
              {adminName}
            </div>
          </div>
        </div>
      </header>
    );
  },
);

TopHeader.displayName = 'TopHeader';
