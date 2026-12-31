import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Lock } from 'lucide-react';

interface DeleteConfirmModalProps {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  deleting?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (adminPassword: string) => void | Promise<void>;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Ya, Hapus Permanen',
  deleting = false,
  error = null,
  onCancel,
  onConfirm,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const titleId = useId();
  const descId = useId();
  const inputId = useId();

  useEffect(() => {
    if (open) {
      setPassword('');
      setShowPassword(false);
      setLocalError(null);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, deleting, onCancel]);

  if (!open) return null;

  const displayError = localError ?? error;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleting) return;
    if (!password.trim()) {
      setLocalError('Sandi admin wajib dimasukkan untuk menghapus data.');
      inputRef.current?.focus();
      return;
    }
    setLocalError(null);
    await onConfirm(password);
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white border border-[#E5DBD5] rounded-xl p-6 space-y-4 shadow-xl"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-red-50 border border-red-200 text-[#B91C1C] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-[#B91C1C]">
              {title}
            </h2>
            <p className="text-xs font-semibold text-[#991B1B] mt-0.5">
              Peringatan: Data yang sudah dihapus tidak dapat dikembalikan.
            </p>
          </div>
        </div>

        <div id={descId} className="text-sm text-[#1F1612] leading-relaxed">
          {description}
        </div>

        <div className="space-y-1.5 pt-1">
          <label
            htmlFor={inputId}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#62260a]"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Sandi Admin untuk Konfirmasi Hapus</span>
          </label>
          <div className="relative">
            <input
              ref={inputRef}
              id={inputId}
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (localError) setLocalError(null);
              }}
              autoComplete="new-password"
              placeholder="Masukkan sandi admin"
              disabled={deleting}
              className={`w-full pl-3.5 pr-10 py-2.5 text-sm border rounded-lg focus:outline-none ${
                displayError
                  ? 'border-[#DC2626] focus:border-[#B91C1C] bg-red-50/40'
                  : 'border-[#D8CAC2] focus:border-[#B91C1C] bg-white'
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
              tabIndex={-1}
              className="p-1.5 text-[#6B584E] hover:text-[#1F1612] absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {displayError && (
            <p role="alert" className="text-xs font-semibold text-[#B91C1C]">
              {displayError}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="px-4 py-2 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#1F1612] hover:bg-[#FAF5F2] cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={deleting || !password.trim()}
            className="px-4 py-2 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            {deleting ? 'Menghapus...' : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
