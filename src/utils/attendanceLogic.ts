import type {
  AttendanceRecord,
  DailyReportRow,
  MonthlyReportRow,
  Session,
  SessionDashboardStats,
  Student,
  WeeklyReportRow,
} from '../types/index.ts';

export const NIS_REGEX = /^\d{4}\.\d{2}\.\d{3}$/;

export function normalizeNisInput(raw: string): string {
  return raw.replace(/[\r\n\t\s]+/g, '').trim();
}

export function isValidNis(nis: string): boolean {
  return NIS_REGEX.test(normalizeNisInput(nis));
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

export function computeSessionStats(
  sessions: Session[],
  students: Student[],
  todayRecords: AttendanceRecord[],
  totalCountByNis: Map<string, number>,
): SessionDashboardStats[] {
  const activeStudents = students.filter((s) => s.status === 'Aktif');
  const presentNisToday = new Set<string>();
  const presentCountBySession = new Map<string, number>();

  for (const rec of todayRecords) {
    presentNisToday.add(rec.nis);
    presentCountBySession.set(
      rec.idSesi,
      (presentCountBySession.get(rec.idSesi) ?? 0) + 1,
    );
  }

  return sessions.map((session) => {
    const enrolled = activeStudents.filter((st) => st.sesiId === session.idSesi);
    const belumHadir = enrolled
      .filter((st) => !presentNisToday.has(st.nis))
      .map((st) => ({
        nis: st.nis,
        namaLengkap: st.namaLengkap,
        jumlahKehadiran: totalCountByNis.get(st.nis) ?? st.totalKehadiran ?? 0,
      }));

    const jumlahHadir = presentCountBySession.get(session.idSesi) ?? 0;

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
): DailyReportRow[] {
  return records
    .filter((r) => r.tanggal === targetDate)
    .sort((a, b) => b.waktuScan.localeCompare(a.waktuScan))
    .map((r, idx) => ({
      no: idx + 1,
      nama: r.namaLengkap,
      nis: r.nis,
      sesi: r.namaSesi,
      jamHadir: r.waktuScan,
      status: r.statusKehadiran,
    }));
}

export function countDistinctDatesInRange(
  records: AttendanceRecord[],
  startDate: string,
  endDate: string,
): number {
  const dates = new Set<string>();
  for (const r of records) {
    if (r.tanggal >= startDate && r.tanggal <= endDate) {
      dates.add(r.tanggal);
    }
  }
  return Math.max(dates.size, 1);
}

export function buildWeeklyReport(
  students: Student[],
  sessions: Session[],
  records: AttendanceRecord[],
  startDate: string,
  endDate: string,
  expectedClassDays = 6,
): WeeklyReportRow[] {
  const sessionMap = new Map(sessions.map((s) => [s.idSesi, s.namaSesi]));
  const countMap = new Map<string, number>();

  for (const r of records) {
    if (r.tanggal >= startDate && r.tanggal <= endDate) {
      countMap.set(r.nis, (countMap.get(r.nis) ?? 0) + 1);
    }
  }

  const effectiveDays = Math.max(
    expectedClassDays,
    countDistinctDatesInRange(records, startDate, endDate),
  );

  return students
    .filter((s) => s.status === 'Aktif')
    .map((st) => {
      const hadir = countMap.get(st.nis) ?? 0;
      const tidakHadir = Math.max(0, effectiveDays - hadir);
      const pct = Math.min(100, Math.round((hadir / effectiveDays) * 100));
      return {
        nama: st.namaLengkap,
        nis: st.nis,
        sesi: sessionMap.get(st.sesiId) ?? st.sesiId,
        jumlahHadir: hadir,
        jumlahTidakHadir: tidakHadir,
        persentaseKehadiran: pct,
      };
    });
}

export function buildMonthlyReport(
  students: Student[],
  sessions: Session[],
  records: AttendanceRecord[],
  yearMonth: string, // YYYY-MM
  expectedMonthlyDays = 24,
): MonthlyReportRow[] {
  const sessionMap = new Map(sessions.map((s) => [s.idSesi, s.namaSesi]));
  const countMap = new Map<string, number>();

  for (const r of records) {
    if (r.tanggal.startsWith(yearMonth)) {
      countMap.set(r.nis, (countMap.get(r.nis) ?? 0) + 1);
    }
  }

  return students
    .filter((s) => s.status === 'Aktif')
    .map((st) => {
      const hadir = countMap.get(st.nis) ?? 0;
      const tidakHadir = Math.max(0, expectedMonthlyDays - hadir);
      const kuota = st.kuotaKehadiran || 70;
      const pct = Math.min(100, Math.round((hadir / expectedMonthlyDays) * 100));
      return {
        nama: st.namaLengkap,
        nis: st.nis,
        sesi: sessionMap.get(st.sesiId) ?? st.sesiId,
        jumlahHadir: hadir,
        jumlahTidakHadir: tidakHadir,
        kuotaKehadiran: kuota,
        persentaseKehadiran: pct,
      };
    });
}
