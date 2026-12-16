import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { readSheet } from 'read-excel-file/browser';
import writeXlsxFile, { type Row } from 'write-excel-file/browser';
import { api } from '../services/api.ts';
import type { Session } from '../types/index.ts';
import {
  type ParsedImportResult,
  parseCsvTextToRows,
  parseStudentImportRows,
} from '../utils/studentImport.ts';

interface StudentImportModalProps {
  open: boolean;
  sessions: Session[];
  onClose: () => void;
  onImported: (summaryMessage: string) => void;
}

export const StudentImportModal: React.FC<StudentImportModalProps> = ({
  open,
  sessions,
  onClose,
  onImported,
}) => {
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedImportResult | null>(null);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setFileName('');
    setParsed(null);
    setUpdateExisting(false);
    setError('');
  }, [open]);

  if (!open) return null;

  const handleDownloadTemplate = async () => {
    try {
      const headerCell = (value: string) => ({
        value,
        fontWeight: 'bold' as const,
        backgroundColor: '#62260a',
        color: '#FFFFFF',
      });
      const firstSession = sessions[0]?.namaSesi ?? 'Sesi 1';
      const secondSession = sessions[1]?.namaSesi ?? firstSession;
      const rows: Row[] = [
        [
          headerCell('NIS'),
          headerCell('Nama Lengkap'),
          headerCell('Sesi'),
          headerCell('Kuota'),
          headerCell('Nomor HP'),
          headerCell('Status'),
        ],
        [
          { type: String, value: '2026.01.011' },
          { type: String, value: 'Contoh Peserta Satu' },
          { type: String, value: firstSession },
          { type: Number, value: 70 },
          { type: String, value: '081251001199' },
          { type: String, value: 'Aktif' },
        ],
        [
          { type: String, value: '2026.02.012' },
          { type: String, value: 'Contoh Peserta Dua' },
          { type: String, value: secondSession },
          { type: Number, value: 70 },
          { type: String, value: '081344556677' },
          { type: String, value: 'Aktif' },
        ],
      ];
      await writeXlsxFile(rows, {
        sheet: 'Template Peserta',
      }).toFile('TEMPLATE-IMPORT-PESERTA.xlsx');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat template Excel.');
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setParsing(true);
    setFileName(file.name);
    try {
      const lower = file.name.toLowerCase();
      let rawRows;
      if (lower.endsWith('.csv')) {
        const text = await file.text();
        rawRows = parseCsvTextToRows(text);
      } else if (lower.endsWith('.xlsx')) {
        rawRows = await readSheet(file);
      } else {
        throw new Error('Format file harus .xlsx (Excel) atau .csv.');
      }
      const result = parseStudentImportRows(rawRows, sessions);
      if (result.totalDataRows === 0) {
        throw new Error('File tidak berisi baris data peserta.');
      }
      setParsed(result);
    } catch (err) {
      setParsed(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file Excel. Pastikan file berformat .xlsx atau .csv yang valid.',
      );
    } finally {
      setParsing(false);
    }
  };

  const handleSubmitImport = async () => {
    if (!parsed || parsed.validRows.length === 0) return;
    setError('');
    setImporting(true);
    try {
      const res = await api.importStudentsBatch({
        items: parsed.validRows.map((r) => ({
          nis: r.nis,
          namaLengkap: r.namaLengkap,
          sesiId: r.sesiId,
          kuotaKehadiran: r.kuotaKehadiran,
          nomorHp: r.nomorHp,
          status: r.status,
        })),
        updateExisting,
      });

      const parts: string[] = [];
      if (res.importedCount > 0) parts.push(`${res.importedCount} peserta baru ditambahkan`);
      if (res.updatedCount > 0) parts.push(`${res.updatedCount} peserta diperbarui`);
      if (res.skippedCount > 0) parts.push(`${res.skippedCount} baris dilewati (NIS sudah ada)`);

      onImported(parts.join(' · ') || 'Import batch selesai.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor data peserta.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
    >
      <div className="w-full max-w-2xl bg-white border border-[#E5DBD5] rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E5DBD5] flex items-center justify-between">
          <div>
            <h2 id="import-modal-title" className="text-base font-bold text-[#62260a]">
              Upload Batch Peserta Didik (Excel)
            </h2>
            <p className="text-xs text-[#6B584E] mt-0.5">
              Unggah file .xlsx atau .csv untuk menambahkan banyak peserta sekaligus.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal import"
            className="p-1.5 rounded-lg text-[#6B584E] hover:bg-[#FAF5F2] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {/* Step 1: Download template */}
          <div className="p-4 rounded-xl bg-[#FAF8F6] border border-[#E5DBD5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-bold text-[#1F1612]">
                1. Gunakan Format Kolom Template
              </div>
              <p className="text-xs text-[#6B584E]">
                Kolom wajib: <strong>NIS</strong> (format{' '}
                <code className="font-mono">XXXX.XX.XXX</code>) dan <strong>Nama Lengkap</strong>.
                Opsional: Sesi, Kuota, Nomor HP, Status.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D8CAC2] bg-white hover:bg-[#FAF5F2] text-xs font-semibold text-[#62260a] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download Template .xlsx</span>
            </button>
          </div>

          {/* Step 2: Upload Excel/CSV */}
          <div className="space-y-3">
            <div className="text-xs font-bold text-[#1F1612]">2. Pilih File Excel (.xlsx / .csv)</div>
            <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border-2 border-dashed border-[#D8CAC2] bg-[#FAF8F6] hover:border-[#62260a] hover:bg-[#FAF5F2] transition-colors cursor-pointer text-center">
              <FileSpreadsheet className="w-8 h-8 text-[#62260a]" />
              <div className="text-sm font-semibold text-[#1F1612]">
                {parsing
                  ? 'Membaca file Excel...'
                  : fileName || 'Klik untuk memilih file .xlsx atau .csv'}
              </div>
              <div className="text-xs text-[#6B584E]">
                File hasil Export Excel aplikasi ini juga bisa langsung diunggah kembali.
              </div>
              <input
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                onChange={handleFileSelected}
                className="sr-only"
                aria-label="Pilih file Excel peserta didik"
              />
            </label>

            <label className="flex items-center gap-2.5 text-xs text-[#1F1612] cursor-pointer">
              <input
                type="checkbox"
                checked={updateExisting}
                onChange={(e) => setUpdateExisting(e.target.checked)}
                className="rounded border-[#D8CAC2] text-[#62260a] focus:ring-[#62260a]"
              />
              <span>
                Perbarui data peserta jika NIS sudah terdaftar (jika tidak dicentang, NIS yang sudah
                ada akan dilewati)
              </span>
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 3: Preview */}
          {parsed && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#1F1612]">
                  3. Pratinjau Data ({parsed.totalDataRows} baris terbaca)
                </div>
                <div className="flex items-center gap-3 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1 text-[#15803D]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {parsed.validRows.length} Siap Diimpor
                  </span>
                  {parsed.invalidRows.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#B91C1C]">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {parsed.invalidRows.length} Perlu Diperbaiki
                    </span>
                  )}
                </div>
              </div>

              {parsed.invalidRows.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1 max-h-28 overflow-y-auto">
                  {parsed.invalidRows.map((inv) => (
                    <div key={`${inv.rowNumber}-${inv.rawNis}`}>
                      <strong>Baris {inv.rowNumber}</strong> ({inv.rawNis || 'NIS kosong'} —{' '}
                      {inv.rawNama || 'Tanpa nama'}): {inv.reason}
                    </div>
                  ))}
                </div>
              )}

              {parsed.validRows.length > 0 && (
                <div className="border border-[#E5DBD5] rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#FAF8F6] border-b border-[#E5DBD5] text-[#6B584E] sticky top-0">
                      <tr>
                        <th className="px-3 py-2">NIS</th>
                        <th className="px-3 py-2">Nama Lengkap</th>
                        <th className="px-3 py-2">Sesi</th>
                        <th className="px-3 py-2 text-right">Kuota</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE7E2]">
                      {parsed.validRows.slice(0, 50).map((row) => (
                        <tr key={`${row.rowNumber}-${row.nis}`}>
                          <td className="px-3 py-2 font-mono font-semibold text-[#62260a]">
                            {row.nis}
                          </td>
                          <td className="px-3 py-2 text-[#1F1612]">{row.namaLengkap}</td>
                          <td className="px-3 py-2 text-[#6B584E]">{row.sesiLabel}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {row.kuotaKehadiran}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={
                                row.status === 'Aktif' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                              }
                            >
                              {row.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {parsed.validRows.length > 50 && (
                    <div className="px-3 py-2 text-[11px] text-[#6B584E] bg-[#FAF8F6] border-t border-[#E5DBD5]">
                      Menampilkan 50 baris pertama dari {parsed.validRows.length} data siap impor.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#E5DBD5] bg-[#FAF8F6] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#1F1612] hover:bg-white cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={importing || parsing || !parsed || parsed.validRows.length === 0}
            onClick={handleSubmitImport}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>
              {importing
                ? 'Mengimpor...'
                : `Import ${parsed?.validRows.length ?? 0} Peserta`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
