import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aqila-test-'));
const originalCwd = process.cwd();
process.chdir(tmpDir);

const { dataStore } = await import('./dataStore.ts');

test.after(() => {
  process.chdir(originalCwd);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('profile institution name and fast attendance scan lifecycle', async () => {
  const profile = await dataStore.getProfile();
  assert.equal(profile.namaLembaga, 'LKP AQILA SA-IJAAN');

  // Scan Sesi 1 student while Mode Sesi is SESI-2 -> allowed, and MUST remain recorded under SESI-1
  const okScan = await dataStore.scanAttendance({
    nis: '2026.01.001',
    idempotencyKey: 'idem-1',
    sessionIdOverride: 'SESI-2',
  });
  assert.equal(okScan.statusHttp, 200);
  assert.equal(okScan.body.ok, true);
  assert.equal(okScan.body.code, 'BERHASIL_ABSEN');
  assert.equal(okScan.body.record?.idSesi, 'SESI-1');
  assert.equal(okScan.body.record?.namaSesi, 'Sesi 1');
  assert.equal(okScan.body.session?.idSesi, 'SESI-1');

  // Idempotent retry returns same BERHASIL_ABSEN without duplicating
  const retryScan = await dataStore.scanAttendance({
    nis: '2026.01.001',
    idempotencyKey: 'idem-1',
    sessionIdOverride: 'SESI-2',
  });
  assert.equal(retryScan.body.code, 'BERHASIL_ABSEN');

  // Second scan on the same day in the same session OR back in SESI-1 is blocked (1x per day)
  const dupSameSession = await dataStore.scanAttendance({
    nis: '2026.01.001',
    idempotencyKey: 'idem-2',
    sessionIdOverride: 'SESI-2',
  });
  assert.equal(dupSameSession.body.code, 'SUDAH_ABSEN');
  assert.equal(dupSameSession.body.message, 'ANDA SUDAH PRESENSI HARI INI.');

  const dupOtherSession = await dataStore.scanAttendance({
    nis: '2026.01.001',
    idempotencyKey: 'idem-3',
    sessionIdOverride: 'SESI-1',
  });
  assert.equal(dupOtherSession.body.code, 'SUDAH_ABSEN');
  assert.equal(dupOtherSession.body.message, 'ANDA SUDAH PRESENSI HARI INI.');

  // Unknown NIS
  const missingScan = await dataStore.scanAttendance({
    nis: '9999.99.999',
    sessionIdOverride: 'SESI-1',
  });
  assert.equal(missingScan.statusHttp, 404);
  assert.equal(missingScan.body.code, 'TIDAK_DITEMUKAN');

  // Sesi 2 student scanning in Sesi 1 is allowed on first scan and stays recorded under SESI-2
  const crossScanOtherWay = await dataStore.scanAttendance({
    nis: '2026.02.001',
    sessionIdOverride: 'SESI-1',
  });
  assert.equal(crossScanOtherWay.statusHttp, 200);
  assert.equal(crossScanOtherWay.body.code, 'BERHASIL_ABSEN');
  assert.equal(crossScanOtherWay.body.record?.idSesi, 'SESI-2');
  assert.equal(crossScanOtherWay.body.record?.namaSesi, 'Sesi 2');

  const dash = await dataStore.getDashboardData();
  const s1Stat = dash.sessionStats.find((s) => s.idSesi === 'SESI-1');
  const s2Stat = dash.sessionStats.find((s) => s.idSesi === 'SESI-2');
  assert.ok(s1Stat && s2Stat);
  assert.equal(s1Stat.jumlahHadir + s1Stat.jumlahBelumHadir, s1Stat.jumlahTerdaftar);
  assert.equal(s2Stat.jumlahHadir + s2Stat.jumlahBelumHadir, s2Stat.jumlahTerdaftar);
  const auliaInToday = dash.hadirHariIniList.find((r) => r.nis === '2026.01.001');
  assert.equal(auliaInToday?.idSesi, 'SESI-1');
  assert.equal(auliaInToday?.namaSesi, 'Sesi 1');
});

test('1000+ students scale benchmark keeps scan lookup & write under 50ms locally', async () => {
  for (let i = 1; i <= 1000; i++) {
    const block = String(10 + Math.floor((i - 1) / 100)).padStart(2, '0');
    const num = String(((i - 1) % 100) + 1).padStart(3, '0');
    await dataStore.createStudent({
      nis: `2027.${block}.${num}`,
      namaLengkap: `Peserta Uji ${i}`,
      sesiId: 'SESI-1',
      kuotaKehadiran: 70,
    });
  }

  const list = await dataStore.getStudents({ page: 1, limit: 20 });
  assert.ok(list.total >= 1010);

  const t0 = performance.now();
  const res = await dataStore.scanAttendance({
    nis: '2027.19.100',
    sessionIdOverride: 'SESI-1',
  });
  const elapsed = performance.now() - t0;

  assert.equal(res.body.code, 'BERHASIL_ABSEN');
  assert.ok(elapsed < 50, `Expected scan under 50ms for 1010 students, took ${elapsed.toFixed(2)}ms`);
});

test('manual attendance statuses, upgrade on scan, and monthly holiday management', async () => {
  const holiday = await dataStore.addHoliday({
    tanggal: '2026-12-25',
    keterangan: 'Hari Raya Natal',
  });
  assert.equal(holiday.tanggal, '2026-12-25');
  const decHolidays = await dataStore.getHolidays('2026-12');
  assert.equal(decHolidays.length, 1);

  // Mark student Sakit on a past date -> must NOT increase Hadir quota
  const beforeList = await dataStore.getStudents({ page: 1, limit: 20, search: '2026.03.001' });
  const beforeQuotaCount = beforeList.items[0]?.totalKehadiran ?? 0;

  const sakitRec = await dataStore.recordManualAttendance({
    tanggal: '2025-11-10',
    nis: '2026.03.001',
    statusKehadiran: 'Sakit',
    keterangan: 'Flu ringan',
  });
  assert.equal(sakitRec.statusKehadiran, 'Sakit');
  assert.equal(sakitRec.keterangan, 'Flu ringan');

  const afterList = await dataStore.getStudents({ page: 1, limit: 20, search: '2026.03.001' });
  assert.equal(afterList.items[0]?.totalKehadiran ?? 0, beforeQuotaCount);

  // Mark another student Tanpa Keterangan today, then scan their barcode -> upgrades cleanly to Hadir
  await dataStore.recordManualAttendance({
    tanggal: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date()),
    nis: '2026.04.001',
    statusKehadiran: 'Tanpa Keterangan',
    keterangan: 'Belum datang',
  });
  const upgradedScan = await dataStore.scanAttendance({
    nis: '2026.04.001',
    sessionIdOverride: 'SESI-4',
  });
  assert.equal(upgradedScan.body.code, 'BERHASIL_ABSEN');

  await dataStore.deleteHoliday(holiday.idLibur);
  const remainingHolidays = await dataStore.getHolidays('2026-12');
  assert.equal(remainingHolidays.length, 0);
});

test('serverless VERCEL=1 environment does not attempt to create .data inside cwd', async () => {
  const prevVercel = process.env.VERCEL;
  process.env.VERCEL = '1';
  const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aqila-ro-check-'));
  const prevCwd = process.cwd();
  process.chdir(isolatedDir);
  try {
    dataStore.invalidateCache();
    const dash = await dataStore.getDashboardData();
    assert.ok(dash.stats.totalPesertaAktif >= 1);
    assert.equal(fs.existsSync(path.join(isolatedDir, '.data')), false);
  } finally {
    process.chdir(prevCwd);
    if (prevVercel === undefined) {
      delete process.env.VERCEL;
    } else {
      process.env.VERCEL = prevVercel;
    }
    fs.rmSync(isolatedDir, { recursive: true, force: true });
    dataStore.invalidateCache();
  }
});

test('batch student import and permanent student deletion with attendance cleanup', async () => {
  const importRes = await dataStore.importStudentsBatch(
    [
      {
        nis: '2028.01.001',
        namaLengkap: 'Batch Satu',
        sesiId: 'SESI-1',
        kuotaKehadiran: 70,
        nomorHp: '081200001111',
      },
      {
        nis: '2028.01.002',
        namaLengkap: 'Batch Dua',
        sesiId: 'SESI-2',
        kuotaKehadiran: 60,
      },
    ],
    { updateExisting: false },
  );
  assert.equal(importRes.importedCount, 2);
  assert.equal(importRes.skippedCount, 0);

  // Re-import with updateExisting=true updates existing name & quota
  const updateRes = await dataStore.importStudentsBatch(
    [
      {
        nis: '2028.01.001',
        namaLengkap: 'Batch Satu Diperbarui',
        sesiId: 'SESI-2',
        kuotaKehadiran: 80,
      },
    ],
    { updateExisting: true },
  );
  assert.equal(updateRes.updatedCount, 1);

  const found = await dataStore.getStudents({ page: 1, limit: 10, search: '2028.01.001' });
  assert.equal(found.items[0]?.namaLengkap, 'Batch Satu Diperbarui');
  assert.equal(found.items[0]?.kuotaKehadiran, 80);

  // Record attendance then delete student -> both student and attendance removed cleanly
  await dataStore.recordManualAttendance({
    tanggal: '2025-11-12',
    nis: '2028.01.001',
    statusKehadiran: 'Izin',
    keterangan: 'Acara keluarga',
  });
  const delRes = await dataStore.deleteStudent(found.items[0]!.id);
  assert.equal(delRes.deletedStudent.nis, '2028.01.001');
  assert.equal(delRes.removedAttendanceCount, 1);

  const afterDel = await dataStore.getStudents({ page: 1, limit: 10, search: '2028.01.001' });
  assert.equal(afterDel.total, 0);
});
