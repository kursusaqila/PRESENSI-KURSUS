import type { Session, StudentStatus } from '../types/index.ts';
import { isValidNis, normalizeNisInput } from './attendanceLogic.ts';

export type RawCell = string | number | boolean | Date | null | undefined;
export type RawSheetRow = RawCell[];

export interface ParsedImportCandidate {
  rowNumber: number;
  nis: string;
  namaLengkap: string;
  sesiId: string;
  sesiLabel: string;
  kuotaKehadiran: number;
  nomorHp: string;
  status: StudentStatus;
}

export interface InvalidImportRow {
  rowNumber: number;
  rawNis: string;
  rawNama: string;
  reason: string;
}

export interface ParsedImportResult {
  validRows: ParsedImportCandidate[];
  invalidRows: InvalidImportRow[];
  totalDataRows: number;
}

function normalizeHeader(cell: RawCell): string {
  return String(cell ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cellToString(cell: RawCell): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) {
    return cell.toISOString().slice(0, 10);
  }
  return String(cell).trim();
}

function normalizePhoneCell(cell: RawCell): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'number' && Number.isFinite(cell)) {
    const raw = String(Math.trunc(cell));
    return raw.startsWith('8') ? `0${raw}` : raw;
  }
  return String(cell).trim();
}

export function resolveSessionIdFromInput(
  rawSession: string,
  sessions: Session[],
): Session | undefined {
  if (sessions.length === 0) return undefined;
  const cleaned = rawSession.trim().toLowerCase();
  if (!cleaned) return sessions[0];

  const exactId = sessions.find((s) => s.idSesi.toLowerCase() === cleaned);
  if (exactId) return exactId;

  const exactName = sessions.find((s) => s.namaSesi.toLowerCase() === cleaned);
  if (exactName) return exactName;

  const compact = cleaned.replace(/[^a-z0-9]/g, '');
  const compactMatch = sessions.find(
    (s) =>
      s.idSesi.toLowerCase().replace(/[^a-z0-9]/g, '') === compact ||
      s.namaSesi.toLowerCase().replace(/[^a-z0-9]/g, '') === compact,
  );
  if (compactMatch) return compactMatch;

  if (/^\d+$/.test(cleaned)) {
    const byNum = sessions.find(
      (s) =>
        s.idSesi.toLowerCase() === `sesi-${cleaned}` ||
        s.namaSesi.toLowerCase() === `sesi ${cleaned}`,
    );
    if (byNum) return byNum;
  }

  return sessions.find(
    (s) =>
      cleaned.startsWith(s.idSesi.toLowerCase()) || cleaned.startsWith(s.namaSesi.toLowerCase()),
  );
}

export function parseCsvTextToRows(csvText: string): RawSheetRow[] {
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const firstLine = lines[0];
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const semiCount = (firstLine.match(/;/g) ?? []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  return lines.map((line) => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

interface ColumnMap {
  nis: number;
  nama: number;
  sesi: number;
  kuota: number;
  hp: number;
  status: number;
}

function detectHeaderRow(rows: RawSheetRow[]): { headerIdx: number; cols: ColumnMap } {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const row = rows[i] ?? [];
    const normalized = row.map(normalizeHeader);
    const nisIdx = normalized.findIndex(
      (h) => h === 'nis' || h === 'nomor induk' || h === 'no induk',
    );
    const namaIdx = normalized.findIndex(
      (h) => h === 'nama lengkap' || h === 'nama' || h === 'nama peserta',
    );

    if (nisIdx >= 0 && namaIdx >= 0) {
      return {
        headerIdx: i,
        cols: {
          nis: nisIdx,
          nama: namaIdx,
          sesi: normalized.findIndex(
            (h) => h === 'sesi' || h === 'id sesi' || h === 'sesi id' || h === 'sesi kursus',
          ),
          kuota: normalized.findIndex((h) => h === 'kuota' || h === 'kuota kehadiran'),
          hp: normalized.findIndex(
            (h) =>
              h === 'nomor hp' ||
              h === 'no hp' ||
              h === 'hp' ||
              h === 'telepon' ||
              h === 'no wa' ||
              h === 'whatsapp',
          ),
          status: normalized.findIndex((h) => h === 'status'),
        },
      };
    }
  }

  // Fallback positional mapping if no header row detected: [NIS, Nama Lengkap, Sesi, Kuota, Nomor HP, Status]
  return {
    headerIdx: -1,
    cols: { nis: 0, nama: 1, sesi: 2, kuota: 3, hp: 4, status: 5 },
  };
}

export function parseStudentImportRows(
  rows: RawSheetRow[],
  sessions: Session[],
): ParsedImportResult {
  const nonEmptyRows = rows
    .map((r, originalIdx) => ({ r, rowNumber: originalIdx + 1 }))
    .filter(({ r }) => r.some((cell) => cellToString(cell) !== ''));

  if (nonEmptyRows.length === 0) {
    return { validRows: [], invalidRows: [], totalDataRows: 0 };
  }

  const { headerIdx, cols } = detectHeaderRow(nonEmptyRows.map((x) => x.r));
  const dataEntries = headerIdx >= 0 ? nonEmptyRows.slice(headerIdx + 1) : nonEmptyRows;

  const validRows: ParsedImportCandidate[] = [];
  const invalidRows: InvalidImportRow[] = [];
  const seenNis = new Set<string>();

  for (const { r, rowNumber } of dataEntries) {
    const rawNis = cellToString(r[cols.nis]);
    const rawNama = cellToString(r[cols.nama]);
    if (!rawNis && !rawNama) continue;

    const nis = normalizeNisInput(rawNis);
    if (!isValidNis(nis)) {
      invalidRows.push({
        rowNumber,
        rawNis,
        rawNama,
        reason: 'Format NIS wajib XXXX.XX.XXX (contoh: 2026.01.011).',
      });
      continue;
    }

    if (seenNis.has(nis)) {
      invalidRows.push({
        rowNumber,
        rawNis: nis,
        rawNama,
        reason: `NIS ${nis} duplikat di dalam file.`,
      });
      continue;
    }

    if (!rawNama) {
      invalidRows.push({
        rowNumber,
        rawNis: nis,
        rawNama: '',
        reason: 'Nama lengkap peserta wajib diisi.',
      });
      continue;
    }

    const rawSesi = cols.sesi >= 0 ? cellToString(r[cols.sesi]) : '';
    const resolvedSession = resolveSessionIdFromInput(rawSesi, sessions);
    if (!resolvedSession) {
      invalidRows.push({
        rowNumber,
        rawNis: nis,
        rawNama,
        reason: `Sesi "${rawSesi}" tidak ditemukan di daftar sesi kursus.`,
      });
      continue;
    }

    const rawKuota = cols.kuota >= 0 ? Number(r[cols.kuota]) : 70;
    const kuotaKehadiran = Number.isFinite(rawKuota) && rawKuota > 0 ? Math.round(rawKuota) : 70;

    const nomorHp = cols.hp >= 0 ? normalizePhoneCell(r[cols.hp]) : '';
    const cleanHp = nomorHp === '-' ? '' : nomorHp;

    const rawStatus = cols.status >= 0 ? cellToString(r[cols.status]).toLowerCase() : '';
    const status: StudentStatus =
      rawStatus === 'tidak aktif' || rawStatus === 'nonaktif' ? 'Tidak Aktif' : 'Aktif';

    seenNis.add(nis);
    validRows.push({
      rowNumber,
      nis,
      namaLengkap: rawNama,
      sesiId: resolvedSession.idSesi,
      sesiLabel: resolvedSession.namaSesi,
      kuotaKehadiran,
      nomorHp: cleanHp,
      status,
    });
  }

  return {
    validRows,
    invalidRows,
    totalDataRows: validRows.length + invalidRows.length,
  };
}
