import assert from 'node:assert/strict';
import test from 'node:test';
import type { AttendanceRecord, Session, Student } from '../types/index.ts';
import {
  buildAttendanceLookupKey,
  buildDailyReport,
  buildMonthlyReport,
  buildWeeklyReport,
  computeSessionStats,
  findActiveSessionAtTime,
  findEndedSessionsToNotify,
  isValidNis,
  normalizeNisInput,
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
  // At 12:01 WITA, SESI-2 (ended 12:00) triggers immediately
  const dueJustEnded = findEndedSessionsToNotify(SAMPLE_SESSIONS, '12:01', existing);
  assert.equal(dueJustEnded.length, 1);
  assert.equal(dueJustEnded[0].idSesi, 'SESI-2');

  // At 14:44 WITA (during Sesi 3), neither Sesi 1 (10:00) nor Sesi 2 (12:00) pops up
  const dueMidDay = findEndedSessionsToNotify(SAMPLE_SESSIONS, '14:44', new Set<string>());
  assert.equal(dueMidDay.length, 0);
});

test('computes session stats accurately and excludes present students from absent list', () => {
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
  assert.equal(stats[0].pesertaBelumHadir[0].jumlahKehadiran, 3);
  assert.equal(
    buildAttendanceLookupKey('2026-12-08', '2026.01.001'),
    '2026-12-08::2026.01.001',
  );

  // Cross-session scan: Sesi 1 student scanning in Sesi 2 removes them from Sesi 1 absent list
  const crossStats = computeSessionStats(
    SAMPLE_SESSIONS,
    SAMPLE_STUDENTS,
    [
      {
        ...todayRecords[0],
        idSesi: 'SESI-2',
        namaSesi: 'Sesi 2',
      },
    ],
    counts,
  );
  assert.equal(crossStats[0].jumlahHadir, 0);
  assert.equal(crossStats[0].jumlahBelumHadir, 1);
  assert.equal(crossStats[1].jumlahHadir, 1);
});

test('builds daily, weekly, and monthly attendance reports correctly', () => {
  const records: AttendanceRecord[] = [
    {
      idAbsensi: 'ABS-1',
      tanggal: '2026-12-08',
      waktuScan: '08:01:00',
      nis: '2026.01.001',
      namaLengkap: 'Aulia Rahmawati',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Hadir',
      createdAt: '2026-12-08T08:01:00+08:00',
    },
    {
      idAbsensi: 'ABS-2',
      tanggal: '2026-12-07',
      waktuScan: '08:02:00',
      nis: '2026.01.001',
      namaLengkap: 'Aulia Rahmawati',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Hadir',
      createdAt: '2026-12-07T08:02:00+08:00',
    },
  ];

  const daily = buildDailyReport(records, '2026-12-08');
  assert.equal(daily.length, 1);
  assert.equal(daily[0].nis, '2026.01.001');

  const weekly = buildWeeklyReport(
    SAMPLE_STUDENTS,
    SAMPLE_SESSIONS,
    records,
    '2026-12-02',
    '2026-12-08',
    6,
  );
  const auliaWeekly = weekly.find((r) => r.nis === '2026.01.001');
  assert.equal(auliaWeekly?.jumlahHadir, 2);
  assert.equal(auliaWeekly?.jumlahTidakHadir, 4);

  const monthly = buildMonthlyReport(SAMPLE_STUDENTS, SAMPLE_SESSIONS, records, '2026-12', 24);
  const auliaMonthly = monthly.find((r) => r.nis === '2026.01.001');
  assert.equal(auliaMonthly?.jumlahHadir, 2);
  assert.equal(auliaMonthly?.kuotaKehadiran, 70);
});
