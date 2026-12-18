import type {
  AttendanceRecord,
  DailyReportRow,
  Educator,
  EducatorAttendanceRecord,
  EducatorReportSummaryRow,
  Holiday,
  MonthlyReportRow,
  Session,
  SessionDashboardStats,
  Student,
  WeeklyReportRow,
} from '../types/index.ts';

export const NIS_REGEX = /^\d{4}\.\d{2}\.\d{3}$/;
export const EDUCATOR_CODE_REGEX = /^NAI\.\d{4}\.\d{2}\.\d{2}$/;
export const EDUCATOR_JABATAN_OPTIONS = [
  'Instruktur Utama',
  'Instruktur Pendamping',
  'Internship',
] as const;

export interface EducatorTimeSession {
  idSesi: 'PAGI' | 'SIANG' | 'MALAM';
  namaSesi: 'Pagi' | 'Siang' | 'Malam';
  jamMulai: string;
  jamSelesai: string;
}

export const EDUCATOR_SESSIONS: readonly EducatorTimeSession[] = [
  { idSesi: 'PAGI', namaSesi: 'Pagi', jamMulai: '08:00', jamSelesai: '12:00' },
  { idSesi: 'SIANG', namaSesi: 'Siang', jamMulai: '13:00', jamSelesai: '17:00' },
  { idSesi: 'MALAM', namaSesi: 'Malam', jamMulai: '19:00', jamSelesai: '21:00' },
] as const;

export function getEducatorSessionById(rawId?: string): EducatorTimeSession | null {
  const normalized = (rawId ?? '').trim().toUpperCase();
  if (!normalized) return null;
  if (normalized === 'PAGI' || normalized === 'SESI-1' || normalized === 'SESI-2') {
    return EDUCATOR_SESSIONS[0];
  }
  if (normalized === 'SIANG' || normalized === 'SESI-3' || normalized === 'SESI-4') {
    return EDUCATOR_SESSIONS[1];
  }
  if (normalized === 'MALAM' || normalized === 'SESI-5') {
    return EDUCATOR_SESSIONS[2];
  }
  return null;
}

export function normalizeEducatorSessionIds(ids: string[]): Array<'PAGI' | 'SIANG' | 'MALAM'> {
  const result: Array<'PAGI' | 'SIANG' | 'MALAM'> = [];
  for (const raw of ids) {
    const mapped = getEducatorSessionById(raw);
    if (mapped && !result.includes(mapped.idSesi)) {
      result.push(mapped.idSesi);
    }
  }
  return result;
}

export function formatEducatorSessionIds(ids: string[]): string {
  const normalized = normalizeEducatorSessionIds(ids);
  if (normalized.length === 0) return '—';
  return normalized
    .map((id) => getEducatorSessionById(id)?.namaSesi ?? id)
    .join(', ');
}

export function resolveEducatorTimeSession(timeStr: string): EducatorTimeSession {
  const cleaned = timeStr.replace(/\./g, ':').trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(cleaned);
  if (!match) return EDUCATOR_SESSIONS[0];
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return EDUCATOR_SESSIONS[0];
  const totalMinutes = hours * 60 + minutes;
  if (totalMinutes < 12 * 60 + 30) return EDUCATOR_SESSIONS[0]; // Pagi 08:00–12:00 (including early/transition)
  if (totalMinutes < 18 * 60) return EDUCATOR_SESSIONS[1]; // Siang 13:00–17:00
  return EDUCATOR_SESSIONS[2]; // Malam 19:00–21:00
}

export function resolveEducatorRecordSession(
  record: Pick<EducatorAttendanceRecord, 'idSesi' | 'namaSesi' | 'jamMasuk'>,
): EducatorTimeSession | null {
  const byId = getEducatorSessionById(record.idSesi) ?? getEducatorSessionById(record.namaSesi);
  if (byId) return byId;
  if (record.jamMasuk) return resolveEducatorTimeSession(record.jamMasuk);
  return null;
}

export function normalizeNisInput(raw: string): string {
  return raw.replace(/[\r\n\t\s]+/g, '').trim();
}

export function isValidNis(nis: string): boolean {
  return NIS_REGEX.test(normalizeNisInput(nis));
}

export function normalizeEducatorCodeInput(raw: string): string {
  return raw.replace(/[\r\n\t\s]+/g, '').trim().toUpperCase();
}

export function isValidEducatorCode(code: string): boolean {
  return EDUCATOR_CODE_REGEX.test(normalizeEducatorCodeInput(code));
}

export function normalizeEducatorJabatan(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  const match = EDUCATOR_JABATAN_OPTIONS.find((opt) => opt.toLowerCase() === cleaned);
  return match ?? null;
}

export function parseTimeToMinutes(timeStr: string): number {
  const cleaned = timeStr.replace('.', ':').trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(cleaned);
  if (!match) return -1;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return -1;
  return hours * 60 + minutes;
}

export function formatTimeDisplay(timeStr: string): string {
  return timeStr.replace(':', '.');
}

/**
 * Finds the currently active session for a given HH:mm time in WITA.
 * Includes a 15-minute early check-in grace period before Jam_Mulai,
 * preferring an exact in-window match first.
 */
export function findActiveSessionAtTime(
  sessions: Session[],
  currentTimeHHMM: string,
  earlyGraceMinutes = 15,
): Session | null {
  const activeSessions = sessions.filter((s) => s.status === 'Aktif');
  const nowMinutes = parseTimeToMinutes(currentTimeHHMM);
  if (nowMinutes < 0) return null;

  const exactMatch = activeSessions.find((s) => {
    const start = parseTimeToMinutes(s.jamMulai);
    const end = parseTimeToMinutes(s.jamSelesai);
    return start >= 0 && end >= 0 && nowMinutes >= start && nowMinutes < end;
  });
  if (exactMatch) return exactMatch;

  const graceMatch = activeSessions.find((s) => {
    const start = parseTimeToMinutes(s.jamMulai);
    const end = parseTimeToMinutes(s.jamSelesai);
    return (
      start >= 0 &&
      end >= 0 &&
      nowMinutes >= Math.max(0, start - earlyGraceMinutes) &&
      nowMinutes < end
    );
  });
  return graceMatch ?? null;
}

/**
 * Checks which active sessions just ended at currentTimeHHMM (within maxLateMinutes)
 * and have not yet been notified for the current date. Sessions that already
 * ended earlier in the day are ignored so opening the app mid-day won't flood
 * old notifications.
 */
export function findEndedSessionsToNotify(
  sessions: Session[],
  currentTimeHHMM: string,
  existingNotificationSessionIds: Set<string>,
  maxLateMinutes = 2,
): Session[] {
  const nowMinutes = parseTimeToMinutes(currentTimeHHMM);
  if (nowMinutes < 0) return [];

  return sessions.filter((s) => {
    if (s.status !== 'Aktif') return false;
    if (existingNotificationSessionIds.has(s.idSesi)) return false;
    const end = parseTimeToMinutes(s.jamSelesai);
    return end >= 0 && nowMinutes >= end && nowMinutes <= end + maxLateMinutes;
  });
}

export function buildAttendanceLookupKey(
  tanggal: string,
  nis: string,
): string {
  return `${tanggal}::${normalizeNisInput(nis)}`;
}

/**
 * Parses YYYY-MM-DD safely to UTC day-of-week (0=Sunday .. 6=Saturday).
 */
export function getIsoDateUtcDay(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return -1;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return d.getUTCDay();
}

export function isCourseWeekday(isoDate: string): boolean {
  const day = getIsoDateUtcDay(isoDate);
  return day >= 1 && day <= 5; // Senin (1) s.d. Jumat (5)
}

export function getMonthDateRange(yearMonth: string): { startDate: string; endDate: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) {
    return { startDate: `${yearMonth}-01`, endDate: `${yearMonth}-28` };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    startDate: `${yearMonth}-01`,
    endDate: `${yearMonth}-${String(lastDay).padStart(2, '0')}`,
  };
}

/**
 * Counts effective Monday–Friday course days between startDate and endDate (inclusive),
 * excluding Saturdays, Sundays, and any explicitly configured holiday dates.
 */
export function countEffectiveCourseDays(
  startDate: string,
  endDate: string,
  holidays: Holiday[] | Set<string> = [],
): { effectiveDays: number; weekdayCount: number; holidayCount: number } {
  const holidaySet =
    holidays instanceof Set ? holidays : new Set(holidays.map((h) => h.tanggal));

  const startMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate);
  const endMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDate);
  if (!startMatch || !endMatch || startDate > endDate) {
    return { effectiveDays: 0, weekdayCount: 0, holidayCount: 0 };
  }

  let cursor = Date.UTC(Number(startMatch[1]), Number(startMatch[2]) - 1, Number(startMatch[3]));
  const endMs = Date.UTC(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]));

  let weekdayCount = 0;
  let holidayCount = 0;

  while (cursor <= endMs) {
    const dt = new Date(cursor);
    const dow = dt.getUTCDay();
    if (dow >= 1 && dow <= 5) {
      weekdayCount += 1;
      const iso = dt.toISOString().slice(0, 10);
      if (holidaySet.has(iso)) {
        holidayCount += 1;
      }
    }
    cursor += 86_400_000;
  }

  return {
    effectiveDays: Math.max(0, weekdayCount - holidayCount),
    weekdayCount,
    holidayCount,
  };
}

export function computeSessionStats(
  sessions: Session[],
  students: Student[],
  todayRecords: AttendanceRecord[],
  totalCountByNis: Map<string, number>,
): SessionDashboardStats[] {
  const activeStudents = students.filter((s) => s.status === 'Aktif');
  const presentNisToday = new Set<string>();
  const nonPresentByNis = new Map<string, AttendanceRecord>();

  for (const rec of todayRecords) {
    const nis = normalizeNisInput(rec.nis);
    if (rec.statusKehadiran === 'Hadir') {
      presentNisToday.add(nis);
    } else {
      nonPresentByNis.set(nis, rec);
    }
  }

  return sessions.map((session) => {
    const enrolled = activeStudents.filter((st) => st.sesiId === session.idSesi);
    const jumlahHadir = enrolled.filter((st) =>
      presentNisToday.has(normalizeNisInput(st.nis)),
    ).length;
    const belumHadir = enrolled
      .filter((st) => !presentNisToday.has(normalizeNisInput(st.nis)))
      .map((st) => {
        const excuse = nonPresentByNis.get(normalizeNisInput(st.nis));
        return {
          nis: st.nis,
          namaLengkap: st.namaLengkap,
          jumlahKehadiran: totalCountByNis.get(st.nis) ?? st.totalKehadiran ?? 0,
          statusHariIni: excuse?.statusKehadiran,
          keterangan: excuse?.keterangan,
        };
      });

    return {
      idSesi: session.idSesi,
      namaSesi: session.namaSesi,
      jamMulai: session.jamMulai,
      jamSelesai: session.jamSelesai,
      status: session.status,
      jumlahTerdaftar: enrolled.length,
      jumlahHadir,
      jumlahBelumHadir: belumHadir.length,
      pesertaBelumHadir: belumHadir,
    };
  });
}

export function buildDailyReport(
  records: AttendanceRecord[],
  targetDate: string,
  students: Student[] = [],
  sessions: Session[] = [],
): DailyReportRow[] {
  const studentByNis = new Map(students.map((st) => [normalizeNisInput(st.nis), st]));
  const sessionById = new Map(sessions.map((s) => [s.idSesi, s]));

  return records
    .filter((r) => r.tanggal === targetDate)
    .sort((a, b) => b.waktuScan.localeCompare(a.waktuScan))
    .map((r, idx) => {
      const student = studentByNis.get(normalizeNisInput(r.nis));
      const homeSession = student ? sessionById.get(student.sesiId) : undefined;
      return {
        no: idx + 1,
        nama: r.namaLengkap,
        nis: r.nis,
        sesi: homeSession?.namaSesi ?? r.namaSesi,
        jamHadir: r.waktuScan,
        status: r.statusKehadiran,
        keterangan: r.keterangan ?? '',
      };
    });
}

function summarizeAbsenceReasons(
  studentRecords: AttendanceRecord[],
): {
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  catatan: string;
} {
  let hadir = 0;
  let sakit = 0;
  let izin = 0;
  let alpa = 0;
  const notes: string[] = [];

  for (const r of studentRecords) {
    if (r.statusKehadiran === 'Hadir') {
      hadir += 1;
    } else if (r.statusKehadiran === 'Sakit') {
      sakit += 1;
      notes.push(`${r.tanggal.slice(5)} Sakit${r.keterangan ? `: ${r.keterangan}` : ''}`);
    } else if (r.statusKehadiran === 'Izin') {
      izin += 1;
      notes.push(`${r.tanggal.slice(5)} Izin${r.keterangan ? `: ${r.keterangan}` : ''}`);
    } else {
      alpa += 1;
      notes.push(
        `${r.tanggal.slice(5)} Tanpa Ket.${r.keterangan ? `: ${r.keterangan}` : ''}`,
      );
    }
  }

  return {
    hadir,
    sakit,
    izin,
    alpa,
    catatan: notes.join('; '),
  };
}

export function buildWeeklyReport(
  students: Student[],
  sessions: Session[],
  records: AttendanceRecord[],
  startDate: string,
  endDate: string,
  holidays: Holiday[] = [],
  capTodayIso?: string,
): { rows: WeeklyReportRow[]; effectiveDays: number; holidayCount: number } {
  const sessionMap = new Map(sessions.map((s) => [s.idSesi, s.namaSesi]));
  const recordsByNis = new Map<string, AttendanceRecord[]>();

  for (const r of records) {
    if (r.tanggal >= startDate && r.tanggal <= endDate) {
      const list = recordsByNis.get(r.nis) ?? [];
      list.push(r);
      recordsByNis.set(r.nis, list);
    }
  }

  const effectiveEnd = capTodayIso && capTodayIso < endDate ? capTodayIso : endDate;
  const fullStats = countEffectiveCourseDays(startDate, endDate, holidays);
  const elapsedStats =
    effectiveEnd >= startDate
      ? countEffectiveCourseDays(startDate, effectiveEnd, holidays)
      : { effectiveDays: 0, weekdayCount: 0, holidayCount: 0 };

  const rows = students
    .filter((s) => s.status === 'Aktif')
    .map((st) => {
      const stRecords = recordsByNis.get(st.nis) ?? [];
      const summary = summarizeAbsenceReasons(stRecords);
      const recordedTotal = summary.hadir + summary.sakit + summary.izin + summary.alpa;
      const unrecordedMissed = Math.max(0, elapsedStats.effectiveDays - recordedTotal);
      const tanpaKet = summary.alpa + unrecordedMissed;
      const totalTidakHadir = summary.sakit + summary.izin + tanpaKet;
      const denom = Math.max(1, elapsedStats.effectiveDays);
      const pct =
        elapsedStats.effectiveDays > 0
          ? Math.min(100, Math.round((summary.hadir / denom) * 100))
          : 0;

      return {
        nama: st.namaLengkap,
        nis: st.nis,
        sesi: sessionMap.get(st.sesiId) ?? st.sesiId,
        jumlahHadir: summary.hadir,
        jumlahSakit: summary.sakit,
        jumlahIzin: summary.izin,
        jumlahTanpaKeterangan: tanpaKet,
        jumlahTidakHadir: totalTidakHadir,
        persentaseKehadiran: pct,
        catatan: summary.catatan,
      };
    });

  return {
    rows,
    effectiveDays: fullStats.effectiveDays,
    holidayCount: fullStats.holidayCount,
  };
}

export function buildMonthlyReport(
  students: Student[],
  sessions: Session[],
  records: AttendanceRecord[],
  yearMonth: string, // YYYY-MM
  holidays: Holiday[] = [],
  capTodayIso?: string,
): {
  rows: MonthlyReportRow[];
  effectiveMonthDays: number;
  effectiveElapsedDays: number;
  holidayCount: number;
} {
  const sessionMap = new Map(sessions.map((s) => [s.idSesi, s.namaSesi]));
  const recordsByNis = new Map<string, AttendanceRecord[]>();

  for (const r of records) {
    if (r.tanggal.startsWith(yearMonth)) {
      const list = recordsByNis.get(r.nis) ?? [];
      list.push(r);
      recordsByNis.set(r.nis, list);
    }
  }

  const { startDate, endDate } = getMonthDateRange(yearMonth);
  const fullStats = countEffectiveCourseDays(startDate, endDate, holidays);
  const effectiveEnd = capTodayIso && capTodayIso < endDate ? capTodayIso : endDate;
  const elapsedStats =
    effectiveEnd >= startDate
      ? countEffectiveCourseDays(startDate, effectiveEnd, holidays)
      : { effectiveDays: 0, weekdayCount: 0, holidayCount: 0 };

  const rows = students
    .filter((s) => s.status === 'Aktif')
    .map((st) => {
      const stRecords = recordsByNis.get(st.nis) ?? [];
      const summary = summarizeAbsenceReasons(stRecords);
      const recordedTotal = summary.hadir + summary.sakit + summary.izin + summary.alpa;
      const unrecordedMissed = Math.max(0, elapsedStats.effectiveDays - recordedTotal);
      const tanpaKet = summary.alpa + unrecordedMissed;
      const totalTidakHadir = summary.sakit + summary.izin + tanpaKet;
      const kuota = st.kuotaKehadiran || 70;
      const denom = Math.max(1, elapsedStats.effectiveDays);
      const pct =
        elapsedStats.effectiveDays > 0
          ? Math.min(100, Math.round((summary.hadir / denom) * 100))
          : 0;

      return {
        nama: st.namaLengkap,
        nis: st.nis,
        sesi: sessionMap.get(st.sesiId) ?? st.sesiId,
        jumlahHadir: summary.hadir,
        jumlahSakit: summary.sakit,
        jumlahIzin: summary.izin,
        jumlahTanpaKeterangan: tanpaKet,
        jumlahTidakHadir: totalTidakHadir,
        kuotaKehadiran: kuota,
        persentaseKehadiran: pct,
        catatan: summary.catatan,
      };
    });

  return {
    rows,
    effectiveMonthDays: fullStats.effectiveDays,
    effectiveElapsedDays: elapsedStats.effectiveDays,
    holidayCount: fullStats.holidayCount,
  };
}

export function computeDurationMinutes(jamMasuk: string, jamPulang: string): number {
  const parseSeconds = (val: string): number => {
    const cleaned = val.replace(/\./g, ':').trim();
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(cleaned);
    if (!m) return -1;
    const h = Number(m[1]);
    const min = Number(m[2]);
    const sec = Number(m[3] ?? '0');
    if (h < 0 || h > 23 || min < 0 || min > 59 || sec < 0 || sec > 59) return -1;
    return h * 3600 + min * 60 + sec;
  };
  const startSec = parseSeconds(jamMasuk);
  const endSec = parseSeconds(jamPulang);
  if (startSec < 0 || endSec < 0 || endSec < startSec) return 0;
  return Math.round((endSec - startSec) / 60);
}

export function formatDurationLabel(minutes: number): string {
  if (!minutes || minutes <= 0) return '—';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins} mnt`;
  if (mins === 0) return `${hrs} jam`;
  return `${hrs}j ${mins}m`;
}

export function buildEducatorReport(
  educators: Educator[],
  _sessions: Session[],
  records: EducatorAttendanceRecord[],
  startDate: string,
  endDate: string,
  educatorIdFilter = 'ALL',
  sesiIdFilter = 'ALL',
): {
  summaryRows: EducatorReportSummaryRow[];
  detailRows: EducatorAttendanceRecord[];
} {
  const targetSession = sesiIdFilter !== 'ALL' ? getEducatorSessionById(sesiIdFilter) : null;

  const filteredRecords = records
    .filter((r) => {
      if (r.tanggal < startDate || r.tanggal > endDate) return false;
      if (educatorIdFilter !== 'ALL' && r.educatorId !== educatorIdFilter) return false;
      if (sesiIdFilter !== 'ALL') {
        const recSession = resolveEducatorRecordSession(r);
        if (targetSession) {
          if (recSession?.idSesi !== targetSession.idSesi) return false;
        } else if (r.idSesi !== sesiIdFilter) {
          return false;
        }
      }
      return true;
    })
    .map((r) => {
      const recSession = resolveEducatorRecordSession(r);
      return recSession
        ? {
            ...r,
            idSesi: recSession.idSesi,
            namaSesi: recSession.namaSesi,
          }
        : r;
    })
    .sort((a, b) =>
      `${b.tanggal} ${b.jamMasuk || '00:00'}`.localeCompare(
        `${a.tanggal} ${a.jamMasuk || '00:00'}`,
      ),
    );

  const educatorIdsWithRecords = new Set(filteredRecords.map((r) => r.educatorId));
  const targetEducators = educators.filter((e) => {
    if (educatorIdFilter !== 'ALL' && e.id !== educatorIdFilter) return false;
    if (sesiIdFilter !== 'ALL') {
      if (educatorIdsWithRecords.has(e.id)) return true;
      if (targetSession) {
        return normalizeEducatorSessionIds(e.sesiIds).includes(targetSession.idSesi);
      }
      return e.sesiIds.includes(sesiIdFilter);
    }
    return true;
  });

  const summaryRows: EducatorReportSummaryRow[] = targetEducators.map((ed) => {
    const edRecords = filteredRecords.filter((r) => r.educatorId === ed.id);
    const totalHadir = edRecords.filter((r) => r.statusKehadiran === 'Hadir').length;
    const totalHariHadir = new Set(
      edRecords.filter((r) => r.statusKehadiran === 'Hadir').map((r) => r.tanggal),
    ).size;
    const totalSakit = edRecords.filter((r) => r.statusKehadiran === 'Sakit').length;
    const totalIzin = edRecords.filter((r) => r.statusKehadiran === 'Izin').length;
    const totalTanpaKeterangan = edRecords.filter(
      (r) => r.statusKehadiran === 'Tanpa Keterangan',
    ).length;
    const totalSesiTercatat = edRecords.length;
    const totalMenitMengajar = edRecords.reduce(
      (acc, r) =>
        acc + (r.durasiMenit > 0 ? r.durasiMenit : computeDurationMinutes(r.jamMasuk, r.jamPulang)),
      0,
    );
    const persentaseKehadiran =
      totalSesiTercatat > 0 ? Math.min(100, Math.round((totalHadir / totalSesiTercatat) * 100)) : 0;

    return {
      educatorId: ed.id,
      kodePendidik: ed.kodePendidik,
      namaLengkap: ed.namaLengkap,
      jabatan: ed.jabatan,
      sesiLabels: formatEducatorSessionIds(ed.sesiIds),
      totalHadir,
      totalHariHadir,
      totalSakit,
      totalIzin,
      totalTanpaKeterangan,
      totalSesiTercatat,
      totalMenitMengajar,
      persentaseKehadiran,
    };
  });

  return {
    summaryRows,
    detailRows: filteredRecords,
  };
}

