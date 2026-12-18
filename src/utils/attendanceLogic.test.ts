import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AttendanceRecord,
  Educator,
  EducatorAttendanceRecord,
  Holiday,
  Session,
  Student,
} from '../types/index.ts';
import {
  EDUCATOR_SESSIONS,
  buildAttendanceLookupKey,
  buildDailyReport,
  buildEducatorReport,
  buildMonthlyReport,
  buildWeeklyReport,
  computeDurationMinutes,
  computeSessionStats,
  countEffectiveCourseDays,
  findActiveSessionAtTime,
  findEndedSessionsToNotify,
  formatDurationLabel,
  formatEducatorSessionIds,
  getEducatorSessionById,
  isCourseWeekday,
  isValidEducatorCode,
  isValidNis,
  normalizeEducatorJabatan,
  normalizeEducatorSessionIds,
  normalizeNisInput,
  resolveEducatorTimeSession,
} from './attendanceLogic.ts';

const SAMPLE_SESSIONS: Session[] = [
  {
    idSesi: 'SESI-1',
    namaSesi: 'Sesi 1',
    jamMulai: '08:00',
    jamSelesai: '10:00',
    status: 'Aktif',
    createdAt: '2026-01-01T00:00:00+08:00',
    updatedAt: '2026-01-01T00:00:00+08:00',
  },
  {
    idSesi: 'SESI-2',
    namaSesi: 'Sesi 2',
    jamMulai: '10:00',
    jamSelesai: '12:00',
    status: 'Aktif',
    createdAt: '2026-01-01T00:00:00+08:00',
    updatedAt: '2026-01-01T00:00:00+08:00',
  },
];

const SAMPLE_STUDENTS: Student[] = [
  {
    id: 'STD-1',
    nis: '2026.01.001',
    namaLengkap: 'Aulia Rahmawati',
    sesiId: 'SESI-1',
    kuotaKehadiran: 70,
    nomorHp: '0812',
    fotoUrl: '/photo1.jpg',
    status: 'Aktif',
    tanggalDaftar: '2026-01-01',
    updatedAt: '2026-01-01T00:00:00+08:00',
  },
  {
    id: 'STD-2',
    nis: '2026.01.002',
    namaLengkap: 'Muhammad Rizky',
    sesiId: 'SESI-1',
    kuotaKehadiran: 70,
    nomorHp: '0813',
    fotoUrl: '/photo2.jpg',
    status: 'Aktif',
    tanggalDaftar: '2026-01-01',
    updatedAt: '2026-01-01T00:00:00+08:00',
  },
  {
    id: 'STD-3',
    nis: '2026.02.001',
    namaLengkap: 'Nadia Safitri',
    sesiId: 'SESI-2',
    kuotaKehadiran: 70,
    nomorHp: '0814',
    fotoUrl: '/photo3.jpg',
    status: 'Aktif',
    tanggalDaftar: '2026-01-01',
    updatedAt: '2026-01-01T00:00:00+08:00',
  },
];

test('validates and normalizes NIS strings strictly as XXXX.XX.XXX', () => {
  assert.equal(isValidNis('2026.01.001'), true);
  assert.equal(isValidNis(' 2026.01.001\r\n'), true);
  assert.equal(normalizeNisInput('2026.01.001\t'), '2026.01.001');
  assert.equal(isValidNis('202601001'), false);
  assert.equal(isValidNis('2026.1.001'), false);
  assert.equal(isValidNis('ABCD.01.001'), false);
});

test('finds active session at given WITA time including 15-minute early grace', () => {
  assert.equal(findActiveSessionAtTime(SAMPLE_SESSIONS, '08:30')?.idSesi, 'SESI-1');
  assert.equal(findActiveSessionAtTime(SAMPLE_SESSIONS, '07:50')?.idSesi, 'SESI-1');
  assert.equal(findActiveSessionAtTime(SAMPLE_SESSIONS, '10:00')?.idSesi, 'SESI-2');
  assert.equal(findActiveSessionAtTime(SAMPLE_SESSIONS, '12:30'), null);
});

test('identifies only sessions that just ended and ignores sessions from earlier in the day', () => {
  const existing = new Set<string>(['SESI-1']);
  const dueJustEnded = findEndedSessionsToNotify(SAMPLE_SESSIONS, '12:01', existing);
  assert.equal(dueJustEnded.length, 1);
  assert.equal(dueJustEnded[0].idSesi, 'SESI-2');

  const dueMidDay = findEndedSessionsToNotify(SAMPLE_SESSIONS, '14:44', new Set<string>());
  assert.equal(dueMidDay.length, 0);
});

test('counts only Monday-Friday course days and subtracts holidays', () => {
  // Dec 7 (Mon) to Dec 13 (Sun) 2026 = 5 weekdays (Sat 12 & Sun 13 skipped)
  assert.equal(isCourseWeekday('2026-12-07'), true);
  assert.equal(isCourseWeekday('2026-12-12'), false);
  assert.equal(isCourseWeekday('2026-12-13'), false);

  const holidays: Holiday[] = [
    { idLibur: 'HOL-1', tanggal: '2026-12-09', keterangan: 'Libur Nasional', createdAt: '' },
    { idLibur: 'HOL-2', tanggal: '2026-12-12', keterangan: 'Sabtu (weekend)', createdAt: '' },
  ];
  const weekStats = countEffectiveCourseDays('2026-12-07', '2026-12-13', holidays);
  assert.equal(weekStats.weekdayCount, 5);
  assert.equal(weekStats.holidayCount, 1); // Saturday holiday doesn't double-subtract
  assert.equal(weekStats.effectiveDays, 4);
});

test('computes session stats accurately and keeps Sakit/Izin students out of present count', () => {
  const todayRecords: AttendanceRecord[] = [
    {
      idAbsensi: 'ABS-1',
      tanggal: '2026-12-08',
      waktuScan: '08:05:00',
      nis: '2026.01.001',
      namaLengkap: 'Aulia Rahmawati',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Hadir',
      createdAt: '2026-12-08T08:05:00+08:00',
    },
    {
      idAbsensi: 'ABS-2',
      tanggal: '2026-12-08',
      waktuScan: 'MANUAL',
      nis: '2026.01.002',
      namaLengkap: 'Muhammad Rizky',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Sakit',
      keterangan: 'Demam',
      createdAt: '2026-12-08T08:10:00+08:00',
    },
  ];
  const counts = new Map<string, number>([
    ['2026.01.001', 5],
    ['2026.01.002', 3],
    ['2026.02.001', 2],
  ]);

  const stats = computeSessionStats(SAMPLE_SESSIONS, SAMPLE_STUDENTS, todayRecords, counts);
  assert.equal(stats[0].jumlahTerdaftar, 2);
  assert.equal(stats[0].jumlahHadir, 1);
  assert.equal(stats[0].jumlahBelumHadir, 1);
  assert.equal(stats[0].pesertaBelumHadir[0].nis, '2026.01.002');
  assert.equal(stats[0].pesertaBelumHadir[0].statusHariIni, 'Sakit');
  assert.equal(stats[0].pesertaBelumHadir[0].keterangan, 'Demam');
  assert.equal(
    buildAttendanceLookupKey('2026-12-08', '2026.01.001'),
    '2026-12-08::2026.01.001',
  );

  // Even if a legacy record from earlier today has idSesi = 'SESI-2' for a Sesi 1 student,
  // Statistik Sesi and Laporan Harian still attribute them to their original session ('SESI-1').
  const crossSessionRecords: AttendanceRecord[] = [
    {
      ...todayRecords[0],
      idSesi: 'SESI-2',
      namaSesi: 'Sesi 2',
    },
  ];
  const crossStats = computeSessionStats(
    SAMPLE_SESSIONS,
    SAMPLE_STUDENTS,
    crossSessionRecords,
    counts,
  );
  assert.equal(crossStats[0].jumlahHadir, 1);
  assert.equal(crossStats[0].jumlahBelumHadir, 1);
  assert.equal(crossStats[1].jumlahHadir, 0);
  assert.equal(crossStats[1].jumlahBelumHadir, 1);

  const dailyCross = buildDailyReport(
    crossSessionRecords,
    '2026-12-08',
    SAMPLE_STUDENTS,
    SAMPLE_SESSIONS,
  );
  assert.equal(dailyCross[0].sesi, 'Sesi 1');
});

test('builds daily, weekly (5-day Mon-Fri), and monthly reports with holidays and absence reasons', () => {
  const holidays: Holiday[] = [
    { idLibur: 'HOL-1', tanggal: '2026-12-10', keterangan: 'Libur Lembaga', createdAt: '' },
  ];
  const records: AttendanceRecord[] = [
    {
      idAbsensi: 'ABS-1',
      tanggal: '2026-12-07',
      waktuScan: '08:01:00',
      nis: '2026.01.001',
      namaLengkap: 'Aulia Rahmawati',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Hadir',
      createdAt: '2026-12-07T08:01:00+08:00',
    },
    {
      idAbsensi: 'ABS-2',
      tanggal: '2026-12-08',
      waktuScan: '08:02:00',
      nis: '2026.01.001',
      namaLengkap: 'Aulia Rahmawati',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Hadir',
      createdAt: '2026-12-08T08:02:00+08:00',
    },
    {
      idAbsensi: 'ABS-3',
      tanggal: '2026-12-09',
      waktuScan: 'MANUAL',
      nis: '2026.01.001',
      namaLengkap: 'Aulia Rahmawati',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Izin',
      keterangan: 'Urusan keluarga',
      createdAt: '2026-12-09T08:30:00+08:00',
    },
  ];

  const daily = buildDailyReport(records, '2026-12-09');
  assert.equal(daily.length, 1);
  assert.equal(daily[0].status, 'Izin');
  assert.equal(daily[0].keterangan, 'Urusan keluarga');

  // Mon 2026-12-07 to Fri 2026-12-11 (5 weekdays - 1 holiday Dec 10 = 4 effective days)
  const weekly = buildWeeklyReport(
    SAMPLE_STUDENTS,
    SAMPLE_SESSIONS,
    records,
    '2026-12-07',
    '2026-12-11',
    holidays,
    '2026-12-11',
  );
  assert.equal(weekly.effectiveDays, 4);
  assert.equal(weekly.holidayCount, 1);
  const auliaWeekly = weekly.rows.find((r) => r.nis === '2026.01.001');
  assert.equal(auliaWeekly?.jumlahHadir, 2);
  assert.equal(auliaWeekly?.jumlahIzin, 1);
  assert.equal(auliaWeekly?.jumlahSakit, 0);
  assert.equal(auliaWeekly?.jumlahTanpaKeterangan, 1); // Dec 11 unrecorded
  assert.equal(auliaWeekly?.jumlahTidakHadir, 2); // 1 Izin + 1 Tanpa Keterangan
  assert.equal(auliaWeekly?.persentaseKehadiran, 50);

  // Dec 2026 up to 2026-12-11: Dec 1..11 has 9 weekdays (1-4, 7-11) minus Dec 10 holiday = 8 elapsed days
  const monthly = buildMonthlyReport(
    SAMPLE_STUDENTS,
    SAMPLE_SESSIONS,
    records,
    '2026-12',
    holidays,
    '2026-12-11',
  );
  assert.equal(monthly.effectiveElapsedDays, 8);
  const auliaMonthly = monthly.rows.find((r) => r.nis === '2026.01.001');
  assert.equal(auliaMonthly?.jumlahHadir, 2);
  assert.equal(auliaMonthly?.jumlahIzin, 1);
  assert.equal(auliaMonthly?.jumlahTanpaKeterangan, 5);
  assert.equal(auliaMonthly?.kuotaKehadiran, 70);
});

test('computes educator session duration, validates NAI.0000.00.00 & jabatan, and builds per-session educator report', () => {
  assert.equal(isValidEducatorCode('NAI.2026.01.01'), true);
  assert.equal(isValidEducatorCode('nai.0000.00.00'), true);
  assert.equal(isValidEducatorCode('PND-001'), false);
  assert.equal(isValidEducatorCode('NAI.2026.1.1'), false);
  assert.equal(normalizeEducatorJabatan('instruktur utama'), 'Instruktur Utama');
  assert.equal(normalizeEducatorJabatan('Instruktur Pendamping'), 'Instruktur Pendamping');
  assert.equal(normalizeEducatorJabatan('internship'), 'Internship');
  assert.equal(normalizeEducatorJabatan('Lainnya'), null);

  assert.equal(computeDurationMinutes('08:00:00', '10:15:00'), 135);
  assert.equal(computeDurationMinutes('10:00', '12:00'), 120);
  assert.equal(computeDurationMinutes('12:00', '10:00'), 0);
  assert.equal(formatDurationLabel(135), '2j 15m');
  assert.equal(formatDurationLabel(120), '2 jam');
  assert.equal(formatDurationLabel(45), '45 mnt');
  assert.equal(formatDurationLabel(0), '—');

  const educators: Educator[] = [
    {
      id: 'EDU-1',
      kodePendidik: 'NAI.2026.01.01',
      namaLengkap: 'Siti Rahmah, S.Pd',
      jabatan: 'Instruktur Utama',
      sesiIds: ['PAGI', 'SIANG'],
      nomorHp: '0812',
      fotoUrl: '',
      status: 'Aktif',
      tanggalBergabung: '2026-01-01',
      updatedAt: '',
    },
  ];
  const eduRecords: EducatorAttendanceRecord[] = [
    {
      idAbsensi: 'EA-1',
      tanggal: '2026-12-08',
      educatorId: 'EDU-1',
      kodePendidik: 'NAI.2026.01.01',
      namaLengkap: 'Siti Rahmah, S.Pd',
      jabatan: 'Instruktur Utama',
      idSesi: 'PAGI',
      namaSesi: 'Pagi',
      jamMasuk: '08:05:00',
      jamPulang: '11:55:00',
      durasiMenit: 230,
      statusKehadiran: 'Hadir',
      keterangan: '',
      createdAt: '',
      updatedAt: '',
    },
    {
      idAbsensi: 'EA-2',
      tanggal: '2026-12-08',
      educatorId: 'EDU-1',
      kodePendidik: 'NAI.2026.01.01',
      namaLengkap: 'Siti Rahmah, S.Pd',
      jabatan: 'Instruktur Utama',
      idSesi: 'SIANG',
      namaSesi: 'Siang',
      jamMasuk: '',
      jamPulang: '',
      durasiMenit: 0,
      statusKehadiran: 'Izin',
      keterangan: 'Rapat dinas',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const report = buildEducatorReport(
    educators,
    SAMPLE_SESSIONS,
    eduRecords,
    '2026-12-01',
    '2026-12-31',
  );
  assert.equal(report.summaryRows.length, 1);
  assert.equal(report.summaryRows[0].sesiLabels, 'Pagi, Siang');
  assert.equal(report.summaryRows[0].totalHadir, 1);
  assert.equal(report.summaryRows[0].totalIzin, 1);
  assert.equal(report.summaryRows[0].totalMenitMengajar, 230);
  assert.equal(report.summaryRows[0].persentaseKehadiran, 50);
  assert.equal(report.detailRows.length, 2);

  // Filter strictly by PAGI
  const pagiReport = buildEducatorReport(
    educators,
    SAMPLE_SESSIONS,
    eduRecords,
    '2026-12-01',
    '2026-12-31',
    'ALL',
    'PAGI',
  );
  assert.equal(pagiReport.detailRows.length, 1);
  assert.equal(pagiReport.detailRows[0].namaSesi, 'Pagi');
});

test('divides educator schedule into 3 time sessions (Pagi 08:00-12:00, Siang 13:00-17:00, Malam 19:00-21:00)', () => {
  assert.equal(EDUCATOR_SESSIONS.length, 3);
  assert.deepEqual(
    EDUCATOR_SESSIONS.map((s) => `${s.idSesi}:${s.jamMulai}-${s.jamSelesai}`),
    ['PAGI:08:00-12:00', 'SIANG:13:00-17:00', 'MALAM:19:00-21:00'],
  );

  assert.equal(resolveEducatorTimeSession('08:00').idSesi, 'PAGI');
  assert.equal(resolveEducatorTimeSession('12:00').idSesi, 'PAGI');
  assert.equal(resolveEducatorTimeSession('13:00').idSesi, 'SIANG');
  assert.equal(resolveEducatorTimeSession('17:00').idSesi, 'SIANG');
  assert.equal(resolveEducatorTimeSession('19:00').idSesi, 'MALAM');
  assert.equal(resolveEducatorTimeSession('21:00').idSesi, 'MALAM');

  assert.equal(getEducatorSessionById('pagi')?.namaSesi, 'Pagi');
  assert.equal(getEducatorSessionById('SESI-4')?.idSesi, 'SIANG');
  assert.deepEqual(normalizeEducatorSessionIds(['SESI-1', 'SESI-2', 'MALAM']), ['PAGI', 'MALAM']);
  assert.equal(formatEducatorSessionIds(['PAGI', 'MALAM']), 'Pagi, Malam');
});
