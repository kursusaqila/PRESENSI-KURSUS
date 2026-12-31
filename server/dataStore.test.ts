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

test('announcements CRUD and Dashboard activeAnnouncements filtering', async () => {
  const created = await dataStore.createAnnouncement({
    judul: 'Ujian Kompetensi',
    isi: 'Dilaksanakan hari Jumat pukul 08:00 WITA.',
    status: 'Aktif',
  });
  assert.equal(created.judul, 'Ujian Kompetensi');

  const dashWithActive = await dataStore.getDashboardData();
  assert.ok(dashWithActive.activeAnnouncements.some((a) => a.id === created.id));

  await dataStore.updateAnnouncement(created.id, { status: 'Nonaktif' });
  const dashAfterPause = await dataStore.getDashboardData();
  assert.equal(
    dashAfterPause.activeAnnouncements.some((a) => a.id === created.id),
    false,
  );

  await dataStore.deleteAnnouncement(created.id);
  const allAfterDelete = await dataStore.getAnnouncements();
  assert.equal(
    allAfterDelete.some((a) => a.id === created.id),
    false,
  );
});

test('educators CRUD, per-session check-in/out, quick scan, manual override, and rekap', async () => {
  await assert.rejects(
    () =>
      dataStore.createEducator({
        kodePendidik: 'PND-099',
        namaLengkap: 'Invalid Format',
        jabatan: 'Instruktur Utama',
        sesiIds: ['SESI-1'],
      }),
    /NAI\.0000\.00\.00/,
  );

  await assert.rejects(
    () =>
      dataStore.createEducator({
        kodePendidik: 'NAI.2026.01.98',
        namaLengkap: 'Invalid Role',
        jabatan: 'Pengajar Tamu',
        sesiIds: ['SESI-1'],
      }),
    /Jabatan pendidik/,
  );

  // Educator uses 3 sessions: PAGI, SIANG, MALAM
  const createdEdu = await dataStore.createEducator({
    kodePendidik: 'NAI.2026.01.99',
    namaLengkap: 'Ustadz Ahmad Fauzi',
    jabatan: 'Instruktur Utama',
    sesiIds: ['PAGI', 'MALAM'],
    nomorHp: '0812555666',
    status: 'Aktif',
  });
  assert.equal(createdEdu.kodePendidik, 'NAI.2026.01.99');
  assert.deepEqual(createdEdu.sesiIds, ['PAGI', 'MALAM']);

  // Quick scan 1 -> Check-in (Datang) under PAGI
  const scanIn = await dataStore.quickScanEducatorCode({
    kodePendidik: 'NAI.2026.01.99',
    idSesi: 'PAGI',
    tanggal: '2026-12-15',
  });
  assert.equal(scanIn.action, 'masuk');
  assert.equal(scanIn.record.idSesi, 'PAGI');
  assert.equal(scanIn.record.namaSesi, 'Pagi');
  assert.ok(scanIn.record.jamMasuk);
  assert.equal(scanIn.record.jamPulang, '');

  // Quick scan 2 -> Check-out (Pulang)
  const scanOut = await dataStore.quickScanEducatorCode({
    kodePendidik: 'NAI.2026.01.99',
    tanggal: '2026-12-15',
  });
  assert.equal(scanOut.action, 'pulang');
  assert.ok(scanOut.record.jamPulang);

  // Quick scan 3 -> Educator returns later ("turun lagi") in MALAM -> new check-in!
  const scanInAgain = await dataStore.quickScanEducatorCode({
    kodePendidik: 'NAI.2026.01.99',
    idSesi: 'MALAM',
    tanggal: '2026-12-15',
  });
  assert.equal(scanInAgain.action, 'masuk');
  assert.equal(scanInAgain.record.idSesi, 'MALAM');
  assert.equal(scanInAgain.record.namaSesi, 'Malam');
  assert.notEqual(scanInAgain.record.idAbsensi, scanOut.record.idAbsensi);

  const scanOutAgain = await dataStore.quickScanEducatorCode({
    kodePendidik: 'NAI.2026.01.99',
    tanggal: '2026-12-15',
  });
  assert.equal(scanOutAgain.action, 'pulang');

  // Manual Izin on same date under SIANG (createNew=true)
  const manualIzin = await dataStore.recordManualEducatorAttendance({
    createNew: true,
    tanggal: '2026-12-15',
    educatorId: createdEdu.id,
    idSesi: 'SIANG',
    statusKehadiran: 'Izin',
    keterangan: 'Pelatihan eksternal',
  });
  assert.equal(manualIzin.idSesi, 'SIANG');
  assert.equal(manualIzin.namaSesi, 'Siang');
  assert.equal(manualIzin.statusKehadiran, 'Izin');
  assert.equal(manualIzin.durasiMenit, 0);

  // Report includes all 3 records (Pagi, Malam, Siang) and supports session filter
  const report = await dataStore.getEducatorReports({
    startDate: '2026-12-15',
    endDate: '2026-12-15',
    educatorId: createdEdu.id,
  });
  assert.equal(report.summaryRows.length, 1);
  assert.equal(report.summaryRows[0].totalHadir, 2);
  assert.equal(report.summaryRows[0].totalHariHadir, 1);
  assert.equal(report.summaryRows[0].totalIzin, 1);
  assert.equal(report.detailRows.length, 3);

  const malamReport = await dataStore.getEducatorReports({
    startDate: '2026-12-15',
    endDate: '2026-12-15',
    educatorId: createdEdu.id,
    sesiId: 'MALAM',
  });
  assert.equal(malamReport.detailRows.length, 1);
  assert.equal(malamReport.detailRows[0].namaSesi, 'Malam');

  // Delete educator cleans up all 3 attendance records
  const delEdu = await dataStore.deleteEducator(createdEdu.id);
  assert.equal(delEdu.removedAttendanceCount, 3);
});

test('dashboard scanAttendance checks in educator with photo, prevents duplicate across sessions while open, and allows Datang Lagi after manual Pulang', async () => {
  const edu = await dataStore.createEducator({
    kodePendidik: 'NAI.2026.01.77',
    namaLengkap: 'Ibu Siti Rahmawati',
    jabatan: 'Instruktur Pendamping',
    sesiIds: [],
    fotoUrl: '/assets/aistudio/LOGO_5ccaf27f.jpg',
    status: 'Aktif',
  });

  // 1. Scan NAI.2026.01.77 via Dashboard scanner -> Check-in BERHASIL_ABSEN with photo & Pagi/Siang/Malam session
  const scan1 = await dataStore.scanAttendance({
    nis: 'nai.2026.01.77',
    idempotencyKey: 'edu-dash-1',
    sessionIdOverride: 'SESI-1',
  });
  assert.equal(scan1.statusHttp, 200);
  assert.equal(scan1.body.ok, true);
  assert.equal(scan1.body.code, 'BERHASIL_ABSEN');
  assert.equal(scan1.body.subjectType, 'educator');
  assert.equal(scan1.body.educator?.kodePendidik, 'NAI.2026.01.77');
  assert.equal(scan1.body.educator?.fotoUrl, '/assets/aistudio/LOGO_5ccaf27f.jpg');
  assert.ok(['PAGI', 'SIANG', 'MALAM'].includes(scan1.body.session?.idSesi ?? ''));
  assert.ok((scan1.body.record?.namaSesi ?? '').endsWith('Datang'));

  // Appears in Dashboard hadirHariIniList with photo
  const dash1 = await dataStore.getDashboardData();
  const inList = dash1.hadirHariIniList.find((r) => r.nis === 'NAI.2026.01.77');
  assert.ok(inList);
  assert.equal(inList.subjectType, 'educator');
  assert.equal(inList.fotoUrl, '/assets/aistudio/LOGO_5ccaf27f.jpg');
  assert.equal(inList.jabatan, 'Instruktur Pendamping');
  assert.ok(inList.namaSesi.endsWith('Datang'));

  // 2. Scan NAI.2026.01.77 again on Dashboard even under a DIFFERENT session while shift is open -> SUDAH_ABSEN!
  const scan2 = await dataStore.scanAttendance({
    nis: 'NAI.2026.01.77',
    idempotencyKey: 'edu-dash-2',
    sessionIdOverride: 'SESI-2',
  });
  assert.equal(scan2.statusHttp, 200);
  assert.equal(scan2.body.ok, false);
  assert.equal(scan2.body.code, 'SUDAH_ABSEN');
  assert.equal(scan2.body.educator?.fotoUrl, '/assets/aistudio/LOGO_5ccaf27f.jpg');

  // Verify Jam Pulang is still empty
  const eduDayBefore = await dataStore.getEducatorAttendanceByDate(dash1.tanggal);
  const shift1 = eduDayBefore.records.find((r) => r.educatorId === edu.id);
  assert.ok(shift1);
  assert.equal(shift1.jamPulang, '');

  // 3. Manual Pulang in Tim Pendidik closes shift
  await dataStore.checkInOutEducator({
    action: 'pulang',
    educatorId: edu.id,
    idAbsensi: shift1.idAbsensi,
    tanggal: dash1.tanggal,
  });

  // 4. Scan NAI.2026.01.77 again on Dashboard after manual Pulang -> starts a new Check-In ("turun lagi")!
  const scan3 = await dataStore.scanAttendance({
    nis: 'NAI.2026.01.77',
    idempotencyKey: 'edu-dash-3',
    sessionIdOverride: 'SESI-1',
  });
  assert.equal(scan3.statusHttp, 200);
  assert.equal(scan3.body.ok, true);
  assert.equal(scan3.body.code, 'BERHASIL_ABSEN');
  assert.notEqual(scan3.body.record?.idAbsensi, shift1.idAbsensi);

  await dataStore.deleteEducator(edu.id);
});

test('getStudents and getAllStudentsBasic keep accurate totalKehadiran after reload, manual Hadir, and delete', async () => {
  const testNis = '2026.05.001';
  const beforeReload = await dataStore.getStudents({ page: 1, limit: 20, search: testNis });
  assert.equal(beforeReload.items.length, 1);
  const initialCount = beforeReload.items[0].totalKehadiran ?? 0;

  // Force full reload from local storage so rebuildIndexes() runs from raw rows without totalKehadiran
  await dataStore.ensureLoaded(true);

  const afterReloadList = await dataStore.getStudents({ page: 1, limit: 20, search: testNis });
  const afterReloadAll = await dataStore.getAllStudentsBasic();
  const afterReloadOne = afterReloadAll.find((s) => s.nis === testNis);
  assert.equal(afterReloadList.items[0].totalKehadiran, initialCount);
  assert.equal(afterReloadOne?.totalKehadiran, initialCount);

  // Add a manual Hadir record -> count increments in both getStudents and getAllStudentsBasic
  const hadirRec = await dataStore.recordManualAttendance({
    tanggal: '2025-10-01',
    nis: testNis,
    statusKehadiran: 'Hadir',
    keterangan: 'Tes hitung hadir',
  });
  const afterManualList = await dataStore.getStudents({ page: 1, limit: 20, search: testNis });
  const afterManualAll = await dataStore.getAllStudentsBasic();
  assert.equal(afterManualList.items[0].totalKehadiran, initialCount + 1);
  assert.equal(
    afterManualAll.find((s) => s.nis === testNis)?.totalKehadiran,
    initialCount + 1,
  );

  // Reload again -> count stays accurate
  await dataStore.ensureLoaded(true);
  const afterSecondReload = await dataStore.getStudents({ page: 1, limit: 20, search: testNis });
  assert.equal(afterSecondReload.items[0].totalKehadiran, initialCount + 1);

  // Delete that Hadir record -> count returns to initialCount
  await dataStore.deleteAttendanceRecord(hadirRec.idAbsensi);
  const afterDelete = await dataStore.getStudents({ page: 1, limit: 20, search: testNis });
  assert.equal(afterDelete.items[0].totalKehadiran, initialCount);
});

test('dashboard hadirHariIniList includes Izin and Sakit for students and educators without inflating Hadir count', async () => {
  const dashBefore = await dataStore.getDashboardData();
  const today = dashBefore.tanggal;
  const beforeHadirStat = dashBefore.stats.hadirHariIni;

  const izinStudent = await dataStore.recordManualAttendance({
    tanggal: today,
    nis: '2026.03.002',
    statusKehadiran: 'Izin',
    keterangan: 'Acara keluarga',
  });
  const sakitStudent = await dataStore.recordManualAttendance({
    tanggal: today,
    nis: '2026.04.002',
    statusKehadiran: 'Sakit',
    keterangan: 'Demam',
  });
  const edu = await dataStore.createEducator({
    kodePendidik: 'NAI.2026.09.01',
    namaLengkap: 'Uji Sakit Pendidik',
    jabatan: 'Instruktur Pendamping',
    sesiIds: ['PAGI'],
    nomorHp: '081200009999',
    fotoUrl: '',
    status: 'Aktif',
  });
  const sakitEdu = await dataStore.recordManualEducatorAttendance({
    tanggal: today,
    educatorId: edu.id,
    idSesi: 'PAGI',
    statusKehadiran: 'Sakit',
    keterangan: 'Istirahat',
  });

  const dashAfter = await dataStore.getDashboardData();
  // Hadir KPI stays strictly Hadir-only
  assert.equal(dashAfter.stats.hadirHariIni, beforeHadirStat);

  const izinEntry = dashAfter.hadirHariIniList.find((r) => r.nis === '2026.03.002');
  const sakitEntry = dashAfter.hadirHariIniList.find((r) => r.nis === '2026.04.002');
  const eduSakitEntry = dashAfter.hadirHariIniList.find((r) => r.nis === 'NAI.2026.09.01');
  assert.equal(izinEntry?.statusKehadiran, 'Izin');
  assert.equal(izinEntry?.keterangan, 'Acara keluarga');
  assert.equal(sakitEntry?.statusKehadiran, 'Sakit');
  assert.equal(sakitEntry?.keterangan, 'Demam');
  assert.equal(eduSakitEntry?.statusKehadiran, 'Sakit');
  assert.equal(eduSakitEntry?.subjectType, 'educator');

  // Timed scans remain sorted ahead of MANUAL entries
  const firstManualIdx = dashAfter.hadirHariIniList.findIndex((r) => r.waktuScan === 'MANUAL');
  if (firstManualIdx > 0) {
    assert.ok(/^\d{2}:\d{2}/.test(dashAfter.hadirHariIniList[0].waktuScan));
  }

  await dataStore.deleteAttendanceRecord(izinStudent.idAbsensi);
  await dataStore.deleteAttendanceRecord(sakitStudent.idAbsensi);
  await dataStore.deleteEducatorAttendance(sakitEdu.idAbsensi);
  await dataStore.deleteEducator(edu.id);
});

test('all DELETE endpoints require exact admin password "Yes"', async () => {
  const { createApiApp } = await import('./app.ts');
  const app = createApiApp();
  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const ann = await dataStore.createAnnouncement({
      judul: 'Tes Proteksi Hapus',
      isi: 'Hanya admin yang bisa menghapus.',
      status: 'Aktif',
    });

    // Missing password -> 403
    const resMissing = await fetch(`${baseUrl}/api/announcements/${ann.id}`, {
      method: 'DELETE',
    });
    assert.equal(resMissing.status, 403);

    // Wrong password (wrong case) -> 403
    const resWrongCase = await fetch(`${baseUrl}/api/announcements/${ann.id}`, {
      method: 'DELETE',
      headers: { 'x-admin-delete-password': 'yes' },
    });
    assert.equal(resWrongCase.status, 403);

    // Other endpoints also enforce 403 without password
    for (const ep of [
      '/api/students/nonexistent',
      '/api/sessions/nonexistent',
      '/api/holidays/nonexistent',
      '/api/attendance/manual/nonexistent',
      '/api/educators/nonexistent',
      '/api/educator-attendance/nonexistent',
    ]) {
      const r = await fetch(`${baseUrl}${ep}`, { method: 'DELETE' });
      assert.equal(r.status, 403, `Expected 403 on ${ep} without password`);
    }

    // Correct password "Yes" -> 200 and deletes record
    const resOk = await fetch(`${baseUrl}/api/announcements/${ann.id}`, {
      method: 'DELETE',
      headers: { 'x-admin-delete-password': 'Yes' },
    });
    assert.equal(resOk.status, 200);
    const allAnn = await dataStore.getAnnouncements();
    assert.equal(
      allAnn.some((a) => a.id === ann.id),
      false,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

