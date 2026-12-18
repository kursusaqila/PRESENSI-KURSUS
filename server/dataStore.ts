import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  Announcement,
  AnnouncementStatus,
  AttendanceRecord,
  AttendanceStatus,
  CourseProfile,
  DashboardData,
  Educator,
  EducatorAttendanceRecord,
  EducatorStatus,
  Holiday,
  PaginatedStudentsResponse,
  ScanResponse,
  Session,
  SessionNotification,
  Student,
} from '../src/types/index.ts';
import {
  buildAttendanceLookupKey,
  buildEducatorReport,
  computeDurationMinutes,
  computeSessionStats,
  findActiveSessionAtTime,
  findEndedSessionsToNotify,
  isCourseWeekday,
  isValidEducatorCode,
  isValidNis,
  normalizeEducatorCodeInput,
  normalizeEducatorJabatan,
  normalizeNisInput,
} from '../src/utils/attendanceLogic.ts';
import { isCloudinaryConfigured } from './cloudinary.ts';
import { postgresClient } from './postgresClient.ts';
import { createInitialSeedData, type DatabaseSnapshot, type StoredAdmin } from './seedData.ts';
import { SHEET_SCHEMAS, sheetsClient } from './sheetsClient.ts';
import { getWitaNowParts } from './wita.ts';

function getLocalDbDir(): string {
  const isReadOnlyRoot = Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.cwd() === '/var/task',
  );
  return isReadOnlyRoot
    ? path.join(os.tmpdir(), 'aqila-data')
    : path.resolve(process.cwd(), '.data');
}

function getLocalDbPath(): string {
  return path.join(getLocalDbDir(), 'aqila-db.json');
}

const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME,
);
const CACHE_TTL_MS = IS_SERVERLESS ? 2 * 1000 : 60 * 1000;
const IDEMPOTENCY_TTL_MS = 60 * 1000;

class AttendanceDataStore {
  private loadedAt = 0;
  private initPromise: Promise<void> | null = null;

  private students: Student[] = [];
  private sessions: Session[] = [];
  private attendance: AttendanceRecord[] = [];
  private holidays: Holiday[] = [];
  private profile: CourseProfile = createInitialSeedData().profile;
  private notifications: SessionNotification[] = [];
  private admins: StoredAdmin[] = [];
  private announcements: Announcement[] = [];
  private educators: Educator[] = [];
  private educatorAttendance: EducatorAttendanceRecord[] = [];

  // O(1) Lookup Indexes for ultra-fast barcode scanning
  private studentsByNis = new Map<string, Student>();
  private studentsById = new Map<string, Student>();
  private sessionsById = new Map<string, Session>();
  private attendanceKeySet = new Set<string>();
  private totalCountByNis = new Map<string, number>();
  private educatorsById = new Map<string, Educator>();
  private educatorsByCode = new Map<string, Educator>();

  // Concurrency locks and idempotency guard
  private scanLocks = new Map<string, Promise<unknown>>();
  private idempotencyCache = new Map<string, { expiresAt: number; result: ScanResponse }>();

  private lastSheetsError: string | null = null;
  private sheetsVerified = false;
  private lastPostgresError: string | null = null;
  private postgresVerified = false;

  private isPostgresActive(): boolean {
    return postgresClient.isConfigured() && this.postgresVerified;
  }

  private isSheetsActive(): boolean {
    return !postgresClient.isConfigured() && sheetsClient.isConfigured() && this.sheetsVerified;
  }

  private rebuildIndexes(): void {
    this.studentsByNis.clear();
    this.studentsById.clear();
    this.sessionsById.clear();
    this.attendanceKeySet.clear();
    this.totalCountByNis.clear();

    for (const r of this.attendance) {
      const nis = normalizeNisInput(r.nis);
      if (r.statusKehadiran === 'Hadir') {
        this.attendanceKeySet.add(buildAttendanceLookupKey(r.tanggal, nis));
        this.totalCountByNis.set(nis, (this.totalCountByNis.get(nis) ?? 0) + 1);
      }
    }

    for (const s of this.sessions) {
      this.sessionsById.set(s.idSesi, s);
    }

    for (const st of this.students) {
      const nis = normalizeNisInput(st.nis);
      const enriched: Student = {
        ...st,
        nis,
        totalKehadiran: this.totalCountByNis.get(nis) ?? 0,
      };
      this.studentsByNis.set(nis, enriched);
      this.studentsById.set(enriched.id, enriched);
    }

    this.educatorsById.clear();
    this.educatorsByCode.clear();
    for (const ed of this.educators) {
      const code = ed.kodePendidik.trim().toUpperCase();
      const normalized: Educator = { ...ed, kodePendidik: code };
      this.educatorsById.set(normalized.id, normalized);
      this.educatorsByCode.set(code, normalized);
    }
    this.educators = Array.from(this.educatorsById.values());
  }

  private saveLocalFile(): void {
    try {
      const dbDir = getLocalDbDir();
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }
      const snapshot: DatabaseSnapshot = {
        students: this.students.map(({ totalKehadiran: _omit, ...rest }) => rest),
        sessions: this.sessions,
        attendance: this.attendance,
        holidays: this.holidays,
        profile: this.profile,
        notifications: this.notifications,
        admins: this.admins,
        announcements: this.announcements,
        educators: this.educators,
        educatorAttendance: this.educatorAttendance,
      };
      fs.writeFileSync(getLocalDbPath(), JSON.stringify(snapshot, null, 2), 'utf8');
    } catch {
      // Keep in-memory snapshot working if filesystem is strictly read-only
    }
  }

  private loadFromLocalFile(): void {
    const dbPath = getLocalDbPath();
    if (!fs.existsSync(dbPath)) {
      const seed = createInitialSeedData();
      this.students = seed.students;
      this.sessions = seed.sessions;
      this.attendance = seed.attendance;
      this.holidays = seed.holidays;
      this.profile = seed.profile;
      this.notifications = seed.notifications;
      this.admins = seed.admins;
      this.announcements = seed.announcements;
      this.educators = seed.educators;
      this.educatorAttendance = seed.educatorAttendance;
      this.rebuildIndexes();
      this.saveLocalFile();
      return;
    }
    const raw = fs.readFileSync(dbPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSnapshot>;
    const seed = createInitialSeedData();
    this.students = parsed.students ?? seed.students;
    this.sessions = parsed.sessions ?? seed.sessions;
    this.attendance = parsed.attendance ?? seed.attendance;
    this.holidays = parsed.holidays ?? [];
    this.profile = parsed.profile ?? seed.profile;
    this.notifications = parsed.notifications ?? [];
    this.admins = parsed.admins ?? [];
    this.announcements = parsed.announcements ?? seed.announcements;
    this.educators = parsed.educators ?? seed.educators;
    this.educatorAttendance = parsed.educatorAttendance ?? seed.educatorAttendance;
    this.rebuildIndexes();
  }

  private async loadFromGoogleSheets(): Promise<void> {
    await sheetsClient.ensureSheetsExist();
    const ranges = [
      'PESERTA!A2:J',
      'SESI!A2:G',
      'KEHADIRAN!A2:J',
      'PROFIL!A2:I',
      'NOTIFIKASI!A2:F',
      'ADMIN!A2:F',
      'LIBUR!A2:D',
      'PENGUMUMAN!A2:F',
      'PENDIDIK!A2:J',
      'ABSENSI_PENDIDIK!A2:O',
    ];
    const [
      pesertaRows,
      sesiRows,
      kehadiranRows,
      profilRows,
      notifRows,
      adminRows,
      liburRows,
      pengumumanRows,
      pendidikRows,
      absensiPendidikRows,
    ] = await sheetsClient.batchGet(ranges);

    const seed = createInitialSeedData();

    // If PESERTA and SESI are completely empty on first connect, seed initial sessions & profile cleanly
    if (sesiRows.length === 0) {
      await sheetsClient.clearAndWriteSheet(
        'SESI',
        SHEET_SCHEMAS.SESI,
        seed.sessions.map((s) => [
          s.idSesi,
          s.namaSesi,
          s.jamMulai,
          s.jamSelesai,
          s.status,
          s.createdAt,
          s.updatedAt,
        ]),
      );
      this.sessions = seed.sessions;
    } else {
      this.sessions = sesiRows
        .filter((r) => r[0])
        .map((r) => ({
          idSesi: String(r[0] ?? ''),
          namaSesi: String(r[1] ?? ''),
          jamMulai: String(r[2] ?? ''),
          jamSelesai: String(r[3] ?? ''),
          status: r[4] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
          createdAt: String(r[5] ?? ''),
          updatedAt: String(r[6] ?? ''),
        }));
    }

    if (profilRows.length === 0) {
      const p = seed.profile;
      await sheetsClient.clearAndWriteSheet('PROFIL', SHEET_SCHEMAS.PROFIL, [
        [
          p.id,
          p.namaLembaga,
          p.logoUrl,
          p.alamat,
          p.nomorHp,
          p.email,
          p.namaPimpinan,
          p.namaOperator,
          p.zonaWaktu,
        ],
      ]);
      this.profile = p;
    } else {
      const r = profilRows[0];
      this.profile = {
        id: String(r[0] ?? 'PROFIL-AQILA'),
        namaLembaga: String(r[1] ?? seed.profile.namaLembaga),
        logoUrl: String(r[2] ?? seed.profile.logoUrl),
        alamat: String(r[3] ?? ''),
        nomorHp: String(r[4] ?? ''),
        email: String(r[5] ?? ''),
        namaPimpinan: String(r[6] ?? ''),
        namaOperator: String(r[7] ?? ''),
        zonaWaktu: String(r[8] ?? 'Asia/Makassar'),
      };
    }

    this.students = pesertaRows
      .filter((r) => r[0] && r[1])
      .map((r) => ({
        id: String(r[0] ?? ''),
        nis: normalizeNisInput(String(r[1] ?? '')),
        namaLengkap: String(r[2] ?? ''),
        sesiId: String(r[3] ?? ''),
        kuotaKehadiran: Number(r[4] ?? 70) || 70,
        nomorHp: String(r[5] ?? ''),
        fotoUrl: String(r[6] ?? ''),
        status: r[7] === 'Tidak Aktif' ? 'Tidak Aktif' : 'Aktif',
        tanggalDaftar: String(r[8] ?? ''),
        updatedAt: String(r[9] ?? ''),
      }));

    this.attendance = kehadiranRows
      .filter((r) => r[0] && r[3])
      .map((r) => {
        const rawStatus = String(r[7] ?? 'Hadir');
        const statusKehadiran: AttendanceStatus =
          rawStatus === 'Sakit' || rawStatus === 'Izin' || rawStatus === 'Tanpa Keterangan'
            ? rawStatus
            : 'Hadir';
        return {
          idAbsensi: String(r[0] ?? ''),
          tanggal: String(r[1] ?? ''),
          waktuScan: String(r[2] ?? ''),
          nis: normalizeNisInput(String(r[3] ?? '')),
          namaLengkap: String(r[4] ?? ''),
          idSesi: String(r[5] ?? ''),
          namaSesi: String(r[6] ?? ''),
          statusKehadiran,
          keterangan: String(r[9] ?? ''),
          createdAt: String(r[8] ?? ''),
        };
      });

    this.holidays = (liburRows ?? [])
      .filter((r) => r[0] && r[1])
      .map((r) => ({
        idLibur: String(r[0] ?? ''),
        tanggal: String(r[1] ?? ''),
        keterangan: String(r[2] ?? ''),
        createdAt: String(r[3] ?? ''),
      }));

    this.notifications = notifRows
      .filter((r) => r[0])
      .map((r) => ({
        idNotifikasi: String(r[0] ?? ''),
        tanggal: String(r[1] ?? ''),
        idSesi: String(r[2] ?? ''),
        namaSesi: String(r[3] ?? ''),
        waktuNotifikasi: String(r[4] ?? ''),
        statusKonfirmasi: r[5] === 'Sudah' ? 'Sudah' : 'Belum',
      }));

    this.admins = adminRows
      .filter((r) => r[0] && r[1])
      .map((r) => ({
        idAdmin: String(r[0] ?? ''),
        username: String(r[1] ?? ''),
        passwordHash: String(r[2] ?? ''),
        namaAdmin: String(r[3] ?? 'Administrator'),
        role: String(r[4] ?? 'Admin'),
        status: String(r[5] ?? 'Aktif'),
      }));

    this.announcements = (pengumumanRows ?? [])
      .filter((r) => r[0] && r[1])
      .map((r) => ({
        id: String(r[0] ?? ''),
        judul: String(r[1] ?? ''),
        isi: String(r[2] ?? ''),
        status: r[3] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
        createdAt: String(r[4] ?? ''),
        updatedAt: String(r[5] ?? ''),
      }));

    this.educators = (pendidikRows ?? [])
      .filter((r) => r[0] && r[1])
      .map((r) => {
        let sesiIds: string[] = [];
        try {
          const parsed = JSON.parse(String(r[4] ?? '[]'));
          if (Array.isArray(parsed)) sesiIds = parsed.map((x) => String(x));
        } catch {
          sesiIds = String(r[4] ?? '')
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean);
        }
        return {
          id: String(r[0] ?? ''),
          kodePendidik: String(r[1] ?? '').trim().toUpperCase(),
          namaLengkap: String(r[2] ?? ''),
          jabatan: String(r[3] ?? ''),
          sesiIds,
          nomorHp: String(r[5] ?? ''),
          fotoUrl: String(r[6] ?? ''),
          status: r[7] === 'Tidak Aktif' ? 'Tidak Aktif' : 'Aktif',
          tanggalBergabung: String(r[8] ?? ''),
          updatedAt: String(r[9] ?? ''),
        };
      });

    this.educatorAttendance = (absensiPendidikRows ?? [])
      .filter((r) => r[0] && r[2])
      .map((r) => {
        const rawStatus = String(r[11] ?? 'Hadir');
        const statusKehadiran: AttendanceStatus =
          rawStatus === 'Sakit' || rawStatus === 'Izin' || rawStatus === 'Tanpa Keterangan'
            ? rawStatus
            : 'Hadir';
        return {
          idAbsensi: String(r[0] ?? ''),
          tanggal: String(r[1] ?? ''),
          educatorId: String(r[2] ?? ''),
          kodePendidik: String(r[3] ?? ''),
          namaLengkap: String(r[4] ?? ''),
          jabatan: String(r[5] ?? ''),
          idSesi: String(r[6] ?? ''),
          namaSesi: String(r[7] ?? ''),
          jamMasuk: String(r[8] ?? ''),
          jamPulang: String(r[9] ?? ''),
          durasiMenit: Number(r[10] ?? 0) || 0,
          statusKehadiran,
          keterangan: String(r[12] ?? ''),
          createdAt: String(r[13] ?? ''),
          updatedAt: String(r[14] ?? ''),
        };
      });

    this.sheetsVerified = true;
    this.lastSheetsError = null;
    this.rebuildIndexes();
  }

  private async loadFromPostgres(): Promise<void> {
    const data = await postgresClient.loadAll();
    const seed = createInitialSeedData();

    let sessions = data.sessions;
    let students = data.students;
    let attendance = data.attendance;
    let profile = data.profile;
    let announcements = data.announcements;
    let educators = data.educators;
    let educatorAttendance = data.educatorAttendance;

    if (sessions.length === 0) {
      await Promise.all(seed.sessions.map((s) => postgresClient.upsertSession(s)));
      sessions = seed.sessions;

      if (!profile) {
        await postgresClient.upsertProfile(seed.profile);
        profile = seed.profile;
      }

      if (students.length === 0) {
        await Promise.all(seed.students.map((st) => postgresClient.upsertStudent(st)));
        students = seed.students;

        if (attendance.length === 0) {
          await Promise.all(seed.attendance.map((rec) => postgresClient.upsertAttendance(rec)));
          attendance = seed.attendance;
        }
      }

      if (announcements.length === 0) {
        await Promise.all(seed.announcements.map((a) => postgresClient.upsertAnnouncement(a)));
        announcements = seed.announcements;
      }

      if (educators.length === 0) {
        await Promise.all(seed.educators.map((ed) => postgresClient.upsertEducator(ed)));
        educators = seed.educators;

        if (educatorAttendance.length === 0) {
          await Promise.all(
            seed.educatorAttendance.map((rec) => postgresClient.upsertEducatorAttendance(rec)),
          );
          educatorAttendance = seed.educatorAttendance;
        }
      }
    } else if (!profile) {
      await postgresClient.upsertProfile(seed.profile);
      profile = seed.profile;
    }

    this.students = students;
    this.sessions = sessions;
    this.attendance = attendance;
    this.holidays = data.holidays;
    this.profile = profile ?? seed.profile;
    this.notifications = data.notifications;
    this.admins = data.admins;
    this.announcements = announcements;
    this.educators = educators;
    this.educatorAttendance = educatorAttendance;

    this.postgresVerified = true;
    this.lastPostgresError = null;
    this.rebuildIndexes();
  }

  async ensureLoaded(force = false): Promise<void> {
    const now = Date.now();
    if (!force && this.loadedAt > 0 && now - this.loadedAt < CACHE_TTL_MS) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      try {
        if (postgresClient.isConfigured()) {
          await this.loadFromPostgres();
        } else if (sheetsClient.isConfigured()) {
          await this.loadFromGoogleSheets();
        } else {
          this.loadFromLocalFile();
        }
        this.loadedAt = Date.now();
      } catch (err) {
        if (postgresClient.isConfigured()) {
          this.lastPostgresError =
            err instanceof Error ? err.message : 'Gagal terhubung ke PostgreSQL';
          this.postgresVerified = false;
        } else if (sheetsClient.isConfigured()) {
          this.lastSheetsError =
            err instanceof Error ? err.message : 'Gagal terhubung ke Google Sheets';
          this.sheetsVerified = false;
        }
        if (this.loadedAt === 0) {
          this.loadFromLocalFile();
        }
        this.loadedAt = Date.now();
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  invalidateCache(): void {
    this.loadedAt = 0;
  }

  private async withNisLock<T>(nis: string, task: () => Promise<T>): Promise<T> {
    const previous = this.scanLocks.get(nis) ?? Promise.resolve();
    const current = previous.then(task, task);
    this.scanLocks.set(nis, current);
    try {
      return await current;
    } finally {
      if (this.scanLocks.get(nis) === current) {
        this.scanLocks.delete(nis);
      }
    }
  }

  // ==================== ULTRA-FAST SCAN ENGINE ====================
  async scanAttendance(params: {
    nis: string;
    idempotencyKey?: string;
    sessionIdOverride?: string;
  }): Promise<{ statusHttp: number; body: ScanResponse }> {
    const tStart = performance.now();
    const normalizedInput = normalizeNisInput(params.nis);
    const upperCode = normalizeEducatorCodeInput(params.nis);
    const isNisFormat = isValidNis(normalizedInput);
    const isEducatorCodeCandidate =
      isValidEducatorCode(upperCode) || /^[A-Z0-9][A-Z0-9.-]{1,28}$/.test(upperCode);

    if (!isNisFormat && !isEducatorCodeCandidate) {
      return {
        statusHttp: 400,
        body: {
          ok: false,
          code: 'FORMAT_TIDAK_VALID',
          message:
            'FORMAT KODE TIDAK VALID. GUNAKAN NIS (XXXX.XX.XXX) ATAU KODE PENDIDIK (NAI.0000.00.00).',
          latencyMs: Math.round(performance.now() - tStart),
        },
      };
    }

    // Idempotency shortcut for duplicate network retries
    const idemKey = params.idempotencyKey?.trim();
    if (idemKey) {
      const existing = this.idempotencyCache.get(idemKey);
      if (existing && existing.expiresAt > Date.now()) {
        return { statusHttp: 200, body: existing.result };
      }
    }

    try {
      await this.ensureLoaded();
    } catch {
      return {
        statusHttp: 503,
        body: {
          ok: false,
          code: 'SERVER_ERROR',
          message: 'KONEKSI TERGANGGU. PRESENSI BELUM TERCATAT.',
          latencyMs: Math.round(performance.now() - tStart),
        },
      };
    }

    const lockKey = isNisFormat ? normalizedInput : upperCode;
    return this.withNisLock(lockKey, async () => {
      if (idemKey) {
        const existing = this.idempotencyCache.get(idemKey);
        if (existing && existing.expiresAt > Date.now()) {
          return { statusHttp: 200, body: existing.result };
        }
      }

      // Check student first if valid NIS format, otherwise check educator code
      const student = isNisFormat ? this.studentsByNis.get(normalizedInput) : undefined;
      const educator = !student ? this.educatorsByCode.get(upperCode) : undefined;

      if (educator) {
        const now = getWitaNowParts();
        const eduPayload = {
          id: educator.id,
          kodePendidik: educator.kodePendidik,
          namaLengkap: educator.namaLengkap,
          jabatan: educator.jabatan,
          sesiIds: educator.sesiIds,
          fotoUrl: educator.fotoUrl,
        };

        if (educator.status !== 'Aktif') {
          return {
            statusHttp: 403,
            body: {
              ok: false,
              code: 'PESERTA_NONAKTIF',
              message: 'PENDIDIK BERSTATUS TIDAK AKTIF.',
              subMessage: 'Hubungi administrator untuk mengaktifkan kembali status pendidik.',
              subjectType: 'educator',
              educator: eduPayload,
              latencyMs: Math.round(performance.now() - tStart),
            },
          };
        }

        const override = params.sessionIdOverride?.trim();
        let targetSession: Session | null = null;
        if (override && override !== 'AUTO') {
          targetSession = this.sessionsById.get(override) ?? null;
        } else {
          const activeNow = findActiveSessionAtTime(this.sessions, now.hhmm, 15);
          if (
            activeNow &&
            (educator.sesiIds.length === 0 || educator.sesiIds.includes(activeNow.idSesi))
          ) {
            targetSession = activeNow;
          } else {
            const assignedSessions = educator.sesiIds
              .map((sid) => this.sessionsById.get(sid))
              .filter((s): s is Session => s !== undefined);
            targetSession =
              assignedSessions.find((s) => s.status === 'Aktif') ??
              assignedSessions[0] ??
              activeNow ??
              this.sessions.find((s) => s.status === 'Aktif') ??
              null;
          }
        }

        if (!targetSession) {
          return {
            statusHttp: 409,
            body: {
              ok: false,
              code: 'SESI_TIDAK_SESUAI',
              message: 'BELUM ADA SESI KURSUS AKTIF.',
              subMessage: 'Tambahkan atau aktifkan minimal satu sesi kursus terlebih dahulu.',
              subjectType: 'educator',
              educator: eduPayload,
              latencyMs: Math.round(performance.now() - tStart),
            },
          };
        }

        const toDashboardEduRecord = (rec: EducatorAttendanceRecord): AttendanceRecord => ({
          idAbsensi: rec.idAbsensi,
          tanggal: rec.tanggal,
          waktuScan: rec.jamMasuk,
          nis: educator.kodePendidik,
          namaLengkap: educator.namaLengkap,
          idSesi: rec.idSesi,
          namaSesi: rec.namaSesi,
          statusKehadiran: 'Hadir',
          keterangan: rec.keterangan,
          createdAt: rec.createdAt,
          fotoUrl: educator.fotoUrl,
          subjectType: 'educator',
          jabatan: educator.jabatan,
        });

        // Dashboard scan is strictly Check-In ONLY; Jam Pulang is recorded manually in Tim Pendidik
        const openShift = [...this.educatorAttendance]
          .reverse()
          .find(
            (r) =>
              r.tanggal === now.tanggal &&
              r.educatorId === educator.id &&
              r.idSesi === targetSession.idSesi &&
              r.statusKehadiran === 'Hadir' &&
              Boolean(r.jamMasuk) &&
              !r.jamPulang,
          );

        if (openShift) {
          return {
            statusHttp: 200,
            body: {
              ok: false,
              code: 'SUDAH_ABSEN',
              message: 'PENDIDIK SUDAH SCAN MASUK.',
              subMessage: `Jam Masuk tercatat pukul ${openShift.jamMasuk} WITA (${targetSession.namaSesi}). Catat Jam Pulang secara manual di menu Tim Pendidik.`,
              subjectType: 'educator',
              educator: eduPayload,
              session: {
                idSesi: targetSession.idSesi,
                namaSesi: targetSession.namaSesi,
                jamMulai: targetSession.jamMulai,
                jamSelesai: targetSession.jamSelesai,
              },
              record: toDashboardEduRecord(openShift),
              latencyMs: Math.round(performance.now() - tStart),
            },
          };
        }

        try {
          const eduRec = await this.checkInOutEducator({
            action: 'masuk',
            educatorId: educator.id,
            idSesi: targetSession.idSesi,
            tanggal: now.tanggal,
          });
          const result: ScanResponse = {
            ok: true,
            code: 'BERHASIL_ABSEN',
            message: 'PRESENSI MASUK PENDIDIK BERHASIL',
            subMessage: 'SELAMAT DATANG — SELAMAT BERTUGAS DI LKP AQILA SA-IJAAN',
            subjectType: 'educator',
            educator: eduPayload,
            session: {
              idSesi: targetSession.idSesi,
              namaSesi: targetSession.namaSesi,
              jamMulai: targetSession.jamMulai,
              jamSelesai: targetSession.jamSelesai,
            },
            record: toDashboardEduRecord(eduRec),
            latencyMs: Math.round(performance.now() - tStart),
          };
          if (idemKey) {
            this.idempotencyCache.set(idemKey, {
              expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
              result,
            });
          }
          return { statusHttp: 200, body: result };
        } catch {
          return {
            statusHttp: 503,
            body: {
              ok: false,
              code: 'SERVER_ERROR',
              message: 'KONEKSI TERGANGGU. PRESENSI BELUM TERCATAT.',
              subMessage: 'Gagal menyimpan absensi pendidik ke database.',
              latencyMs: Math.round(performance.now() - tStart),
            },
          };
        }
      }

      if (!student) {
        const looksLikeEducatorCode =
          isValidEducatorCode(upperCode) ||
          /^NAI\./i.test(upperCode) ||
          /^[A-Z]+-\d+/i.test(upperCode);
        if (!isNisFormat && !looksLikeEducatorCode) {
          return {
            statusHttp: 400,
            body: {
              ok: false,
              code: 'FORMAT_TIDAK_VALID',
              message:
                'FORMAT KODE TIDAK VALID. GUNAKAN NIS (XXXX.XX.XXX) ATAU KODE PENDIDIK (NAI.0000.00.00).',
              latencyMs: Math.round(performance.now() - tStart),
            },
          };
        }
        return {
          statusHttp: 404,
          body: {
            ok: false,
            code: 'TIDAK_DITEMUKAN',
            message: isNisFormat ? 'DATA PESERTA TIDAK DITEMUKAN.' : 'DATA PENDIDIK TIDAK DITEMUKAN.',
            subMessage: isNisFormat
              ? `NIS ${normalizedInput} belum terdaftar dalam sistem.`
              : `Kode pendidik ${upperCode} belum terdaftar dalam sistem.`,
            latencyMs: Math.round(performance.now() - tStart),
          },
        };
      }

      if (student.status !== 'Aktif') {
        return {
          statusHttp: 403,
          body: {
            ok: false,
            code: 'PESERTA_NONAKTIF',
            message: 'PESERTA BERSTATUS TIDAK AKTIF.',
            subMessage: 'Hubungi administrator untuk mengaktifkan kembali kepesertaan.',
            student: {
              id: student.id,
              nis: student.nis,
              namaLengkap: student.namaLengkap,
              sesiId: student.sesiId,
              fotoUrl: student.fotoUrl,
              kuotaKehadiran: student.kuotaKehadiran,
              totalKehadiran: this.totalCountByNis.get(student.nis) ?? 0,
            },
            latencyMs: Math.round(performance.now() - tStart),
          },
        };
      }

      const now = getWitaNowParts();
      let targetSession: Session | null = null;
      const override = params.sessionIdOverride?.trim();

      const studentSession = this.sessionsById.get(student.sesiId) ?? null;

      if (override && override !== 'AUTO') {
        targetSession = this.sessionsById.get(override) ?? null;
      } else {
        targetSession =
          findActiveSessionAtTime(this.sessions, now.hhmm, 15) ??
          (studentSession?.status === 'Aktif'
            ? studentSession
            : this.sessions.find((s) => s.status === 'Aktif') ?? null);
      }

      if (!targetSession) {
        return {
          statusHttp: 409,
          body: {
            ok: false,
            code: 'SESI_TIDAK_SESUAI',
            message: 'BELUM ADA SESI KURSUS AKTIF.',
            subMessage: 'Tambahkan atau aktifkan minimal satu sesi kursus terlebih dahulu.',
            student: {
              id: student.id,
              nis: student.nis,
              namaLengkap: student.namaLengkap,
              sesiId: student.sesiId,
              fotoUrl: student.fotoUrl,
              kuotaKehadiran: student.kuotaKehadiran,
              totalKehadiran: this.totalCountByNis.get(student.nis) ?? 0,
            },
            latencyMs: Math.round(performance.now() - tStart),
          },
        };
      }

      const recordedSession = studentSession ?? targetSession;
      const recordedSessionId = recordedSession.idSesi;
      const recordedSessionName = recordedSession.namaSesi;

      // Limit attendance to strictly 1 scan per calendar day per student (across any session)
      const lookupKey = buildAttendanceLookupKey(now.tanggal, student.nis);
      if (this.attendanceKeySet.has(lookupKey)) {
        const existingRec = this.attendance.find(
          (r) => r.tanggal === now.tanggal && r.nis === student.nis,
        );
        return {
          statusHttp: 200,
          body: {
            ok: false,
            code: 'SUDAH_ABSEN',
            message: 'ANDA SUDAH PRESENSI HARI INI.',
            subMessage: existingRec
              ? `Kehadiran dibatasi 1 kali per hari. Tercatat hadir pukul ${existingRec.waktuScan} WITA (${recordedSessionName}).`
              : 'Kehadiran Anda hari ini sudah tercatat (maksimal 1 kali per hari).',
            student: {
              id: student.id,
              nis: student.nis,
              namaLengkap: student.namaLengkap,
              sesiId: student.sesiId,
              fotoUrl: student.fotoUrl,
              kuotaKehadiran: student.kuotaKehadiran,
              totalKehadiran: this.totalCountByNis.get(student.nis) ?? 0,
            },
            session: {
              idSesi: recordedSessionId,
              namaSesi: recordedSessionName,
              jamMulai: recordedSession.jamMulai,
              jamSelesai: recordedSession.jamSelesai,
            },
            record: existingRec
              ? {
                  ...existingRec,
                  idSesi: recordedSessionId,
                  namaSesi: recordedSessionName,
                  fotoUrl: student.fotoUrl,
                }
              : undefined,
            latencyMs: Math.round(performance.now() - tStart),
          },
        };
      }

      const existingManualIdx = this.attendance.findIndex(
        (r) => r.tanggal === now.tanggal && r.nis === student.nis && r.statusKehadiran !== 'Hadir',
      );

      const newRecord: AttendanceRecord = {
        idAbsensi:
          existingManualIdx >= 0
            ? this.attendance[existingManualIdx].idAbsensi
            : `ABS-${now.tanggal.replace(/-/g, '')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        tanggal: now.tanggal,
        waktuScan: now.waktu,
        nis: student.nis,
        namaLengkap: student.namaLengkap,
        idSesi: recordedSessionId,
        namaSesi: recordedSessionName,
        statusKehadiran: 'Hadir',
        keterangan: '',
        createdAt: now.iso,
      };

      // Authoritative persistence BEFORE confirming success
      try {
        if (this.isPostgresActive()) {
          await postgresClient.upsertAttendance(newRecord);
        } else if (this.isSheetsActive()) {
          const rowValues = [
            newRecord.idAbsensi,
            newRecord.tanggal,
            newRecord.waktuScan,
            newRecord.nis,
            newRecord.namaLengkap,
            newRecord.idSesi,
            newRecord.namaSesi,
            newRecord.statusKehadiran,
            newRecord.createdAt,
            newRecord.keterangan ?? '',
          ];
          if (existingManualIdx >= 0) {
            const rowNum = existingManualIdx + 2;
            await sheetsClient.updateRange(`KEHADIRAN!A${rowNum}:J${rowNum}`, [rowValues]);
          } else {
            await sheetsClient.appendRow('KEHADIRAN', rowValues);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Database write error';
        if (this.isPostgresActive()) {
          this.lastPostgresError = msg;
        } else {
          this.lastSheetsError = msg;
        }
        return {
          statusHttp: 503,
          body: {
            ok: false,
            code: 'SERVER_ERROR',
            message: 'KONEKSI TERGANGGU. PRESENSI BELUM TERCATAT.',
            subMessage: 'Gagal menyimpan ke database. Silakan coba pindai ulang.',
            latencyMs: Math.round(performance.now() - tStart),
          },
        };
      }

      // Mutate in-memory state & indexes ONLY after authoritative persistence succeeded
      if (existingManualIdx >= 0) {
        this.attendance[existingManualIdx] = newRecord;
      } else {
        this.attendance.push(newRecord);
      }
      this.attendanceKeySet.add(lookupKey);
      const nextCount = (this.totalCountByNis.get(student.nis) ?? 0) + 1;
      this.totalCountByNis.set(student.nis, nextCount);
      const updatedStudent = { ...student, totalKehadiran: nextCount };
      this.studentsByNis.set(student.nis, updatedStudent);
      this.studentsById.set(student.id, updatedStudent);
      this.students = Array.from(this.studentsById.values());

      if (!this.isPostgresActive() && !this.isSheetsActive()) {
        this.saveLocalFile();
      }

      const result: ScanResponse = {
        ok: true,
        code: 'BERHASIL_ABSEN',
        message: 'PRESENSI BERHASIL',
        subMessage: 'SELAMAT DATANG — SELAMAT BERLATIH DI LKP AQILA SA-IJAAN',
        student: {
          id: updatedStudent.id,
          nis: updatedStudent.nis,
          namaLengkap: updatedStudent.namaLengkap,
          sesiId: updatedStudent.sesiId,
          fotoUrl: updatedStudent.fotoUrl,
          kuotaKehadiran: updatedStudent.kuotaKehadiran,
          totalKehadiran: nextCount,
        },
        session: {
          idSesi: recordedSession.idSesi,
          namaSesi: recordedSession.namaSesi,
          jamMulai: recordedSession.jamMulai,
          jamSelesai: recordedSession.jamSelesai,
        },
        record: { ...newRecord, fotoUrl: updatedStudent.fotoUrl },
        latencyMs: Math.round(performance.now() - tStart),
      };

      if (idemKey) {
        this.idempotencyCache.set(idemKey, {
          expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
          result,
        });
      }

      return { statusHttp: 200, body: result };
    });
  }

  // ==================== DASHBOARD ====================
  async getDashboardData(): Promise<DashboardData> {
    await this.ensureLoaded();
    const now = getWitaNowParts();

    const todayAllRecords: AttendanceRecord[] = this.attendance
      .filter((r) => r.tanggal === now.tanggal)
      .sort((a, b) => b.waktuScan.localeCompare(a.waktuScan))
      .map((r) => {
        const st = this.studentsByNis.get(normalizeNisInput(r.nis));
        const homeSession = st ? this.sessionsById.get(st.sesiId) : undefined;
        return {
          ...r,
          idSesi: st?.sesiId ?? r.idSesi,
          namaSesi: homeSession?.namaSesi ?? (st?.sesiId || r.namaSesi),
          fotoUrl: st?.fotoUrl ?? '',
          subjectType: 'student' as const,
        };
      });

    const todayPresentRecords = todayAllRecords.filter((r) => r.statusKehadiran === 'Hadir');

    const todayPresentEducators: AttendanceRecord[] = this.educatorAttendance
      .filter((r) => r.tanggal === now.tanggal && r.statusKehadiran === 'Hadir' && Boolean(r.jamMasuk))
      .map((r) => {
        const edu = this.educatorsById.get(r.educatorId);
        return {
          idAbsensi: r.idAbsensi,
          tanggal: r.tanggal,
          waktuScan: r.jamMasuk,
          nis: edu?.kodePendidik ?? r.kodePendidik,
          namaLengkap: edu?.namaLengkap ?? r.namaLengkap,
          idSesi: r.idSesi,
          namaSesi: this.sessionsById.get(r.idSesi)?.namaSesi ?? r.namaSesi,
          statusKehadiran: 'Hadir' as const,
          keterangan: r.keterangan,
          createdAt: r.createdAt,
          fotoUrl: edu?.fotoUrl ?? '',
          subjectType: 'educator' as const,
          jabatan: edu?.jabatan ?? r.jabatan,
        };
      });

    const combinedHadirHariIniList = [...todayPresentRecords, ...todayPresentEducators].sort((a, b) =>
      b.waktuScan.localeCompare(a.waktuScan),
    );

    const activeSessions = this.sessions.filter((s) => s.status === 'Aktif');
    const activeStudents = this.students.filter((s) => s.status === 'Aktif');
    const currentSession = findActiveSessionAtTime(this.sessions, now.hhmm, 15);

    const pendingNotifications = await this.syncEndedSessionNotifications(now);

    const sessionStats = computeSessionStats(
      this.sessions,
      this.students,
      todayAllRecords,
      this.totalCountByNis,
    );

    const activeAnnouncements = [...this.announcements]
      .filter((a) => a.status === 'Aktif')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return {
      tanggal: now.tanggal,
      stats: {
        totalPesertaAktif: activeStudents.length,
        hadirHariIni: todayPresentRecords.length,
        sesiKursusAktif: activeSessions.length,
      },
      activeSession: currentSession,
      activeAnnouncements,
      hadirHariIniList: combinedHadirHariIniList,
      sessionStats,
      pendingNotifications,
    };
  }

  // ==================== STUDENTS ====================
  async getStudents(query: {
    page?: number;
    limit?: number;
    search?: string;
    sesiId?: string;
    status?: string;
  }): Promise<PaginatedStudentsResponse> {
    await this.ensureLoaded();
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const search = (query.search ?? '').trim().toLowerCase();
    const sesiId = (query.sesiId ?? '').trim();
    const status = (query.status ?? '').trim();

    const filtered = this.students.filter((st) => {
      if (sesiId && sesiId !== 'ALL' && st.sesiId !== sesiId) return false;
      if (status && status !== 'ALL' && st.status !== status) return false;
      if (search) {
        const matchName = st.namaLengkap.toLowerCase().includes(search);
        const matchNis = st.nis.toLowerCase().includes(search);
        if (!matchName && !matchNis) return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return { items, total, page: safePage, limit, totalPages };
  }

  async getAllStudentsBasic(): Promise<Student[]> {
    await this.ensureLoaded();
    return this.students;
  }

  async getStudentAttendanceHistory(studentId: string): Promise<{
    student: Student;
    records: AttendanceRecord[];
  } | null> {
    await this.ensureLoaded();
    const student = this.studentsById.get(studentId) ?? this.studentsByNis.get(studentId);
    if (!student) return null;
    const records = this.attendance
      .filter((r) => r.nis === student.nis)
      .sort((a, b) => `${b.tanggal} ${b.waktuScan}`.localeCompare(`${a.tanggal} ${a.waktuScan}`));
    return { student, records };
  }

  async createStudent(input: {
    nis: string;
    namaLengkap: string;
    sesiId: string;
    kuotaKehadiran?: number;
    nomorHp?: string;
    fotoUrl?: string;
    status?: 'Aktif' | 'Tidak Aktif';
  }): Promise<Student> {
    await this.ensureLoaded();
    const nis = normalizeNisInput(input.nis);
    if (!isValidNis(nis)) {
      throw new Error('Format NIS harus XXXX.XX.XXX (contoh: 2026.01.001).');
    }
    if (this.studentsByNis.has(nis)) {
      throw new Error(`NIS ${nis} sudah terdaftar.`);
    }
    const nama = input.namaLengkap.trim();
    if (!nama) {
      throw new Error('Nama lengkap wajib diisi.');
    }
    if (!this.sessionsById.has(input.sesiId)) {
      throw new Error('Sesi kursus tidak valid.');
    }

    const now = getWitaNowParts();
    const student: Student = {
      id: `STD-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      nis,
      namaLengkap: nama,
      sesiId: input.sesiId,
      kuotaKehadiran: Number(input.kuotaKehadiran) > 0 ? Number(input.kuotaKehadiran) : 70,
      nomorHp: (input.nomorHp ?? '').trim(),
      fotoUrl: (input.fotoUrl ?? '').trim(),
      status: input.status === 'Tidak Aktif' ? 'Tidak Aktif' : 'Aktif',
      tanggalDaftar: now.tanggal,
      updatedAt: now.iso,
      totalKehadiran: this.totalCountByNis.get(nis) ?? 0,
    };

    if (this.isPostgresActive()) {
      await postgresClient.upsertStudent(student);
    } else if (this.isSheetsActive()) {
      await sheetsClient.appendRow('PESERTA', [
        student.id,
        student.nis,
        student.namaLengkap,
        student.sesiId,
        student.kuotaKehadiran,
        student.nomorHp,
        student.fotoUrl,
        student.status,
        student.tanggalDaftar,
        student.updatedAt,
      ]);
    }

    this.students.push(student);
    this.rebuildIndexes();
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }
    return this.studentsById.get(student.id)!;
  }

  async updateStudent(
    id: string,
    patch: {
      nis?: string;
      namaLengkap?: string;
      sesiId?: string;
      kuotaKehadiran?: number;
      nomorHp?: string;
      fotoUrl?: string;
      status?: 'Aktif' | 'Tidak Aktif';
    },
  ): Promise<Student> {
    await this.ensureLoaded();
    const index = this.students.findIndex((s) => s.id === id);
    if (index < 0) {
      throw new Error('Data peserta tidak ditemukan.');
    }
    const current = this.students[index];
    const nextNis = patch.nis !== undefined ? normalizeNisInput(patch.nis) : current.nis;
    if (!isValidNis(nextNis)) {
      throw new Error('Format NIS harus XXXX.XX.XXX.');
    }
    if (nextNis !== current.nis && this.studentsByNis.has(nextNis)) {
      throw new Error(`NIS ${nextNis} sudah digunakan peserta lain.`);
    }
    const nextSesi = patch.sesiId ?? current.sesiId;
    if (!this.sessionsById.has(nextSesi)) {
      throw new Error('Sesi kursus tidak valid.');
    }

    const now = getWitaNowParts();
    const updated: Student = {
      ...current,
      nis: nextNis,
      namaLengkap: patch.namaLengkap !== undefined ? patch.namaLengkap.trim() : current.namaLengkap,
      sesiId: nextSesi,
      kuotaKehadiran:
        patch.kuotaKehadiran !== undefined && Number(patch.kuotaKehadiran) > 0
          ? Number(patch.kuotaKehadiran)
          : current.kuotaKehadiran,
      nomorHp: patch.nomorHp !== undefined ? patch.nomorHp.trim() : current.nomorHp,
      fotoUrl: patch.fotoUrl !== undefined ? patch.fotoUrl.trim() : current.fotoUrl,
      status: patch.status ?? current.status,
      updatedAt: now.iso,
    };

    if (!updated.namaLengkap) {
      throw new Error('Nama lengkap wajib diisi.');
    }

    this.students[index] = updated;

    if (this.isPostgresActive()) {
      await postgresClient.upsertStudent(updated);
    } else if (this.isSheetsActive()) {
      const rowNumber = index + 2;
      await sheetsClient.updateRange(`PESERTA!A${rowNumber}:J${rowNumber}`, [
        [
          updated.id,
          updated.nis,
          updated.namaLengkap,
          updated.sesiId,
          updated.kuotaKehadiran,
          updated.nomorHp,
          updated.fotoUrl,
          updated.status,
          updated.tanggalDaftar,
          updated.updatedAt,
        ],
      ]);
    } else {
      this.saveLocalFile();
    }

    this.rebuildIndexes();
    return this.studentsById.get(updated.id)!;
  }

  async deleteStudent(id: string): Promise<{
    deletedStudent: Student;
    removedAttendanceCount: number;
  }> {
    await this.ensureLoaded();
    const target = this.students.find((s) => s.id === id);
    if (!target) {
      throw new Error('Data peserta tidak ditemukan.');
    }

    const remainingStudents = this.students.filter((s) => s.id !== id);
    const remainingAttendance = this.attendance.filter((r) => r.nis !== target.nis);
    const removedAttendanceCount = this.attendance.length - remainingAttendance.length;

    const photoId =
      target.fotoUrl.startsWith('/uploads/') || target.fotoUrl.startsWith('/api/photos/')
        ? path.basename(target.fotoUrl)
        : null;

    if (this.isPostgresActive()) {
      await postgresClient.deleteStudent(target.id, target.nis, photoId);
    } else if (this.isSheetsActive()) {
      await sheetsClient.clearAndWriteSheet(
        'PESERTA',
        SHEET_SCHEMAS.PESERTA,
        remainingStudents.map((s) => [
          s.id,
          s.nis,
          s.namaLengkap,
          s.sesiId,
          s.kuotaKehadiran,
          s.nomorHp,
          s.fotoUrl,
          s.status,
          s.tanggalDaftar,
          s.updatedAt,
        ]),
      );
      if (removedAttendanceCount > 0) {
        await sheetsClient.clearAndWriteSheet(
          'KEHADIRAN',
          SHEET_SCHEMAS.KEHADIRAN,
          remainingAttendance.map((r) => [
            r.idAbsensi,
            r.tanggal,
            r.waktuScan,
            r.nis,
            r.namaLengkap,
            r.idSesi,
            r.namaSesi,
            r.statusKehadiran,
            r.createdAt,
            r.keterangan ?? '',
          ]),
        );
      }
    }

    this.students = remainingStudents;
    this.attendance = remainingAttendance;
    this.rebuildIndexes();
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }

    return {
      deletedStudent: target,
      removedAttendanceCount,
    };
  }

  async importStudentsBatch(
    items: Array<{
      nis: string;
      namaLengkap: string;
      sesiId: string;
      kuotaKehadiran?: number;
      nomorHp?: string;
      status?: 'Aktif' | 'Tidak Aktif';
    }>,
    options: { updateExisting?: boolean } = {},
  ): Promise<{
    importedCount: number;
    updatedCount: number;
    skippedCount: number;
    totalProcessed: number;
  }> {
    await this.ensureLoaded();
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Tidak ada baris data peserta untuk diimpor.');
    }
    if (items.length > 500) {
      throw new Error('Maksimal 500 peserta dalam satu kali upload batch.');
    }

    const now = getWitaNowParts();
    const updateExisting = Boolean(options.updateExisting);
    const toPersist: Student[] = [];
    const stagedStudents = [...this.students];
    const stagedByNis = new Map(this.studentsByNis);

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const raw of items) {
      const nis = normalizeNisInput(String(raw.nis ?? ''));
      const nama = String(raw.namaLengkap ?? '').trim();
      const sesiId = String(raw.sesiId ?? '').trim();

      if (!isValidNis(nis) || !nama || !this.sessionsById.has(sesiId)) {
        skippedCount++;
        continue;
      }

      const kuota =
        Number(raw.kuotaKehadiran) > 0 ? Math.round(Number(raw.kuotaKehadiran)) : 70;
      const nomorHp = String(raw.nomorHp ?? '').trim();
      const status: 'Aktif' | 'Tidak Aktif' =
        raw.status === 'Tidak Aktif' ? 'Tidak Aktif' : 'Aktif';

      const existing = stagedByNis.get(nis);
      if (existing) {
        if (!updateExisting) {
          skippedCount++;
          continue;
        }
        const updated: Student = {
          ...existing,
          namaLengkap: nama,
          sesiId,
          kuotaKehadiran: kuota,
          nomorHp: nomorHp || existing.nomorHp,
          status,
          updatedAt: now.iso,
        };
        const idx = stagedStudents.findIndex((s) => s.id === existing.id);
        if (idx >= 0) {
          stagedStudents[idx] = updated;
        }
        stagedByNis.set(nis, updated);
        toPersist.push(updated);
        updatedCount++;
      } else {
        const created: Student = {
          id: `STD-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
          nis,
          namaLengkap: nama,
          sesiId,
          kuotaKehadiran: kuota,
          nomorHp,
          fotoUrl: '',
          status,
          tanggalDaftar: now.tanggal,
          updatedAt: now.iso,
          totalKehadiran: this.totalCountByNis.get(nis) ?? 0,
        };
        stagedStudents.push(created);
        stagedByNis.set(nis, created);
        toPersist.push(created);
        importedCount++;
      }
    }

    if (toPersist.length > 0) {
      if (this.isPostgresActive()) {
        await postgresClient.upsertStudentsBatch(toPersist);
      } else if (this.isSheetsActive()) {
        await sheetsClient.clearAndWriteSheet(
          'PESERTA',
          SHEET_SCHEMAS.PESERTA,
          stagedStudents.map((s) => [
            s.id,
            s.nis,
            s.namaLengkap,
            s.sesiId,
            s.kuotaKehadiran,
            s.nomorHp,
            s.fotoUrl,
            s.status,
            s.tanggalDaftar,
            s.updatedAt,
          ]),
        );
      }
    }

    this.students = stagedStudents;
    this.rebuildIndexes();
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }

    return {
      importedCount,
      updatedCount,
      skippedCount,
      totalProcessed: items.length,
    };
  }

  // ==================== SESSIONS ====================
  async getSessions(): Promise<Session[]> {
    await this.ensureLoaded();
    const counts = new Map<string, number>();
    for (const st of this.students) {
      if (st.status === 'Aktif') {
        counts.set(st.sesiId, (counts.get(st.sesiId) ?? 0) + 1);
      }
    }
    return this.sessions.map((s) => ({
      ...s,
      jumlahPeserta: counts.get(s.idSesi) ?? 0,
    }));
  }

  async createSession(input: {
    idSesi: string;
    namaSesi: string;
    jamMulai: string;
    jamSelesai: string;
    status?: 'Aktif' | 'Nonaktif';
  }): Promise<Session> {
    await this.ensureLoaded();
    const idSesi = input.idSesi.trim().toUpperCase();
    const namaSesi = input.namaSesi.trim();
    if (!idSesi || !namaSesi || !input.jamMulai || !input.jamSelesai) {
      throw new Error('Semua field sesi wajib diisi.');
    }
    if (this.sessionsById.has(idSesi)) {
      throw new Error(`ID Sesi ${idSesi} sudah ada.`);
    }

    const now = getWitaNowParts();
    const created: Session = {
      idSesi,
      namaSesi,
      jamMulai: input.jamMulai.replace('.', ':'),
      jamSelesai: input.jamSelesai.replace('.', ':'),
      status: input.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
      createdAt: now.iso,
      updatedAt: now.iso,
    };

    if (this.isPostgresActive()) {
      await postgresClient.upsertSession(created);
    } else if (this.isSheetsActive()) {
      await sheetsClient.appendRow('SESI', [
        created.idSesi,
        created.namaSesi,
        created.jamMulai,
        created.jamSelesai,
        created.status,
        created.createdAt,
        created.updatedAt,
      ]);
    }

    this.sessions.push(created);
    this.rebuildIndexes();
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }
    return created;
  }

  async updateSession(
    idSesi: string,
    patch: {
      namaSesi?: string;
      jamMulai?: string;
      jamSelesai?: string;
      status?: 'Aktif' | 'Nonaktif';
    },
  ): Promise<Session> {
    await this.ensureLoaded();
    const index = this.sessions.findIndex((s) => s.idSesi === idSesi);
    if (index < 0) {
      throw new Error('Sesi tidak ditemukan.');
    }
    const current = this.sessions[index];
    const now = getWitaNowParts();
    const updated: Session = {
      ...current,
      namaSesi: patch.namaSesi !== undefined ? patch.namaSesi.trim() : current.namaSesi,
      jamMulai: patch.jamMulai !== undefined ? patch.jamMulai.replace('.', ':') : current.jamMulai,
      jamSelesai:
        patch.jamSelesai !== undefined ? patch.jamSelesai.replace('.', ':') : current.jamSelesai,
      status: patch.status ?? current.status,
      updatedAt: now.iso,
    };
    this.sessions[index] = updated;

    if (this.isPostgresActive()) {
      await postgresClient.upsertSession(updated);
    } else if (this.isSheetsActive()) {
      const rowNumber = index + 2;
      await sheetsClient.updateRange(`SESI!A${rowNumber}:G${rowNumber}`, [
        [
          updated.idSesi,
          updated.namaSesi,
          updated.jamMulai,
          updated.jamSelesai,
          updated.status,
          updated.createdAt,
          updated.updatedAt,
        ],
      ]);
    } else {
      this.saveLocalFile();
    }

    this.rebuildIndexes();
    return updated;
  }

  async deleteSession(idSesi: string): Promise<void> {
    await this.ensureLoaded();
    const exists = this.sessions.some((s) => s.idSesi === idSesi);
    if (!exists) {
      throw new Error('Sesi tidak ditemukan.');
    }
    const hasStudents = this.students.some((st) => st.sesiId === idSesi && st.status === 'Aktif');
    if (hasStudents) {
      throw new Error('Sesi masih memiliki peserta aktif. Pindahkan peserta terlebih dahulu.');
    }

    this.sessions = this.sessions.filter((s) => s.idSesi !== idSesi);

    if (this.isPostgresActive()) {
      await postgresClient.deleteSession(idSesi);
    } else if (this.isSheetsActive()) {
      await sheetsClient.clearAndWriteSheet(
        'SESI',
        SHEET_SCHEMAS.SESI,
        this.sessions.map((s) => [
          s.idSesi,
          s.namaSesi,
          s.jamMulai,
          s.jamSelesai,
          s.status,
          s.createdAt,
          s.updatedAt,
        ]),
      );
    } else {
      this.saveLocalFile();
    }
    this.rebuildIndexes();
  }

  private async syncEndedSessionNotifications(
    now = getWitaNowParts(),
  ): Promise<SessionNotification[]> {
    const existingNotifSessionsToday = new Set(
      this.notifications.filter((n) => n.tanggal === now.tanggal).map((n) => n.idSesi),
    );
    const newlyEnded = findEndedSessionsToNotify(
      this.sessions,
      now.hhmm,
      existingNotifSessionsToday,
      2,
    );

    for (const s of newlyEnded) {
      const notif: SessionNotification = {
        idNotifikasi: `NOTIF-${now.tanggal.replace(/-/g, '')}-${s.idSesi}`,
        tanggal: now.tanggal,
        idSesi: s.idSesi,
        namaSesi: s.namaSesi,
        waktuNotifikasi: now.waktu,
        statusKonfirmasi: 'Belum',
      };
      this.notifications.push(notif);
      if (this.isPostgresActive()) {
        await postgresClient.upsertNotification(notif);
      } else if (this.isSheetsActive()) {
        await sheetsClient.appendRow('NOTIFIKASI', [
          notif.idNotifikasi,
          notif.tanggal,
          notif.idSesi,
          notif.namaSesi,
          notif.waktuNotifikasi,
          notif.statusKonfirmasi,
        ]);
      } else {
        this.saveLocalFile();
      }
    }

    return this.notifications.filter(
      (n) => n.tanggal === now.tanggal && n.statusKonfirmasi === 'Belum',
    );
  }

  // ==================== NOTIFICATIONS ====================
  async getPendingNotifications(): Promise<SessionNotification[]> {
    await this.ensureLoaded();
    return this.syncEndedSessionNotifications(getWitaNowParts());
  }

  async confirmNotification(idNotifikasi: string): Promise<void> {
    await this.ensureLoaded();
    const index = this.notifications.findIndex((n) => n.idNotifikasi === idNotifikasi);
    if (index < 0) return;

    this.notifications[index] = {
      ...this.notifications[index],
      statusKonfirmasi: 'Sudah',
    };

    if (this.isPostgresActive()) {
      await postgresClient.upsertNotification(this.notifications[index]);
    } else if (this.isSheetsActive()) {
      const rowNum = index + 2;
      const n = this.notifications[index];
      await sheetsClient.updateRange(`NOTIFIKASI!A${rowNum}:F${rowNum}`, [
        [
          n.idNotifikasi,
          n.tanggal,
          n.idSesi,
          n.namaSesi,
          n.waktuNotifikasi,
          n.statusKonfirmasi,
        ],
      ]);
    } else {
      this.saveLocalFile();
    }
  }

  // ==================== MANUAL ATTENDANCE & HOLIDAYS ====================
  async getAttendanceByDate(tanggal: string): Promise<{
    date: string;
    isWeekday: boolean;
    holiday: Holiday | null;
    students: Student[];
    records: AttendanceRecord[];
  }> {
    await this.ensureLoaded();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(tanggal)
      ? tanggal
      : getWitaNowParts().tanggal;
    const holiday = this.holidays.find((h) => h.tanggal === targetDate) ?? null;
    const records = this.attendance
      .filter((r) => r.tanggal === targetDate)
      .map((r) => {
        const st = this.studentsByNis.get(normalizeNisInput(r.nis));
        const homeSession = st ? this.sessionsById.get(st.sesiId) : undefined;
        return {
          ...r,
          idSesi: st?.sesiId ?? r.idSesi,
          namaSesi: homeSession?.namaSesi ?? (st?.sesiId || r.namaSesi),
          fotoUrl: st?.fotoUrl ?? '',
        };
      });

    return {
      date: targetDate,
      isWeekday: isCourseWeekday(targetDate),
      holiday,
      students: this.students.filter((s) => s.status === 'Aktif'),
      records,
    };
  }

  async recordManualAttendance(input: {
    tanggal: string;
    nis: string;
    statusKehadiran: AttendanceStatus;
    keterangan?: string;
    sessionId?: string;
  }): Promise<AttendanceRecord> {
    await this.ensureLoaded();
    const tanggal = (input.tanggal ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
      throw new Error('Format tanggal tidak valid.');
    }
    const nis = normalizeNisInput(input.nis ?? '');
    const student = this.studentsByNis.get(nis);
    if (!student) {
      throw new Error('Peserta tidak ditemukan.');
    }

    const allowed: AttendanceStatus[] = ['Hadir', 'Sakit', 'Izin', 'Tanpa Keterangan'];
    if (!allowed.includes(input.statusKehadiran)) {
      throw new Error('Status kehadiran tidak valid.');
    }

    const now = getWitaNowParts();
    const targetSession =
      this.sessionsById.get(student.sesiId) ??
      (input.sessionId ? this.sessionsById.get(input.sessionId) : undefined) ??
      this.sessions[0];

    const existingIdx = this.attendance.findIndex(
      (r) => r.tanggal === tanggal && r.nis === nis,
    );
    const prev = existingIdx >= 0 ? this.attendance[existingIdx] : null;
    const cleanNote = (input.keterangan ?? '').trim();

    const record: AttendanceRecord = {
      idAbsensi:
        prev?.idAbsensi ??
        `ABS-${tanggal.replace(/-/g, '')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      tanggal,
      waktuScan:
        input.statusKehadiran === 'Hadir'
          ? prev?.statusKehadiran === 'Hadir' && prev.waktuScan !== 'MANUAL'
            ? prev.waktuScan
            : now.waktu
          : 'MANUAL',
      nis: student.nis,
      namaLengkap: student.namaLengkap,
      idSesi: targetSession?.idSesi ?? student.sesiId,
      namaSesi: targetSession?.namaSesi ?? student.sesiId,
      statusKehadiran: input.statusKehadiran,
      keterangan: cleanNote,
      createdAt: prev?.createdAt ?? now.iso,
    };

    if (this.isPostgresActive()) {
      await postgresClient.upsertAttendance(record);
    } else if (this.isSheetsActive()) {
      const rowValues = [
        record.idAbsensi,
        record.tanggal,
        record.waktuScan,
        record.nis,
        record.namaLengkap,
        record.idSesi,
        record.namaSesi,
        record.statusKehadiran,
        record.createdAt,
        record.keterangan ?? '',
      ];
      if (existingIdx >= 0) {
        const rowNum = existingIdx + 2;
        await sheetsClient.updateRange(`KEHADIRAN!A${rowNum}:J${rowNum}`, [rowValues]);
      } else {
        await sheetsClient.appendRow('KEHADIRAN', rowValues);
      }
    }

    if (existingIdx >= 0) {
      this.attendance[existingIdx] = record;
    } else {
      this.attendance.push(record);
    }
    this.rebuildIndexes();
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }
    return { ...record, fotoUrl: student.fotoUrl };
  }

  async deleteAttendanceRecord(idAbsensi: string): Promise<void> {
    await this.ensureLoaded();
    const exists = this.attendance.some((r) => r.idAbsensi === idAbsensi);
    if (!exists) return;

    this.attendance = this.attendance.filter((r) => r.idAbsensi !== idAbsensi);

    if (this.isPostgresActive()) {
      await postgresClient.deleteAttendance(idAbsensi);
    } else if (this.isSheetsActive()) {
      await sheetsClient.clearAndWriteSheet(
        'KEHADIRAN',
        SHEET_SCHEMAS.KEHADIRAN,
        this.attendance.map((r) => [
          r.idAbsensi,
          r.tanggal,
          r.waktuScan,
          r.nis,
          r.namaLengkap,
          r.idSesi,
          r.namaSesi,
          r.statusKehadiran,
          r.createdAt,
          r.keterangan ?? '',
        ]),
      );
    } else {
      this.saveLocalFile();
    }
    this.rebuildIndexes();
  }

  async getHolidays(month?: string): Promise<Holiday[]> {
    await this.ensureLoaded();
    const list = month
      ? this.holidays.filter((h) => h.tanggal.startsWith(month))
      : this.holidays;
    return [...list].sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  }

  async addHoliday(input: { tanggal: string; keterangan: string }): Promise<Holiday> {
    await this.ensureLoaded();
    const tanggal = (input.tanggal ?? '').trim();
    const keterangan = (input.keterangan ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
      throw new Error('Format tanggal libur harus YYYY-MM-DD.');
    }
    if (!keterangan) {
      throw new Error('Keterangan hari libur wajib diisi.');
    }

    const now = getWitaNowParts();
    const existingIdx = this.holidays.findIndex((h) => h.tanggal === tanggal);
    const holiday: Holiday = {
      idLibur:
        existingIdx >= 0
          ? this.holidays[existingIdx].idLibur
          : `LIB-${tanggal.replace(/-/g, '')}`,
      tanggal,
      keterangan,
      createdAt: existingIdx >= 0 ? this.holidays[existingIdx].createdAt : now.iso,
    };

    if (this.isPostgresActive()) {
      await postgresClient.upsertHoliday(holiday);
    } else if (this.isSheetsActive()) {
      const rowValues = [
        holiday.idLibur,
        holiday.tanggal,
        holiday.keterangan,
        holiday.createdAt,
      ];
      if (existingIdx >= 0) {
        const rowNum = existingIdx + 2;
        await sheetsClient.updateRange(`LIBUR!A${rowNum}:D${rowNum}`, [rowValues]);
      } else {
        await sheetsClient.appendRow('LIBUR', rowValues);
      }
    }

    if (existingIdx >= 0) {
      this.holidays[existingIdx] = holiday;
    } else {
      this.holidays.push(holiday);
    }
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }
    return holiday;
  }

  async deleteHoliday(idLibur: string): Promise<void> {
    await this.ensureLoaded();
    this.holidays = this.holidays.filter((h) => h.idLibur !== idLibur);

    if (this.isPostgresActive()) {
      await postgresClient.deleteHoliday(idLibur);
    } else if (this.isSheetsActive()) {
      await sheetsClient.clearAndWriteSheet(
        'LIBUR',
        SHEET_SCHEMAS.LIBUR,
        this.holidays.map((h) => [h.idLibur, h.tanggal, h.keterangan, h.createdAt]),
      );
    } else {
      this.saveLocalFile();
    }
  }

  // ==================== REPORTS ====================
  async getAllRecordsForReports(): Promise<{
    students: Student[];
    sessions: Session[];
    attendance: AttendanceRecord[];
    holidays: Holiday[];
  }> {
    await this.ensureLoaded();
    return {
      students: this.students,
      sessions: this.sessions,
      attendance: this.attendance,
      holidays: this.holidays,
    };
  }

  // ==================== PROFILE ====================
  async getProfile(): Promise<CourseProfile> {
    try {
      await this.ensureLoaded();
    } catch {
      // Keep error details accurate
    }
    const config = sheetsClient.getConfig();
    const maskedId = config
      ? `${config.spreadsheetId.slice(0, 6)}...${config.spreadsheetId.slice(-4)}`
      : '';

    let databaseStatusMessage = 'Mode Penyimpanan Lokal (Database belum dikonfigurasi)';
    let databaseConnected = true;
    let databaseMode: 'postgres' | 'sheets' | 'local' = 'local';

    if (postgresClient.isConfigured()) {
      databaseMode = 'postgres';
      if (this.postgresVerified && !this.lastPostgresError) {
        databaseConnected = true;
        databaseStatusMessage = 'Terhubung ke Database PostgreSQL (Neon)';
      } else {
        databaseConnected = false;
        databaseStatusMessage = this.lastPostgresError ?? 'Gagal terhubung ke PostgreSQL';
      }
    } else if (config) {
      databaseMode = 'sheets';
      if (this.sheetsVerified && !this.lastSheetsError) {
        databaseConnected = true;
        databaseStatusMessage = 'Terhubung ke Google Spreadsheet';
      } else {
        databaseConnected = false;
        databaseStatusMessage =
          this.lastSheetsError && this.lastSheetsError.includes('DECODER')
            ? 'Format GOOGLE_PRIVATE_KEY belum valid (menggunakan penyimpanan lokal sementara)'
            : (this.lastSheetsError ?? 'Gagal terhubung ke Google Spreadsheet');
      }
    }

    return {
      ...this.profile,
      zonaWaktu: 'Asia/Makassar',
      spreadsheetId:
        databaseMode === 'postgres' ? 'PostgreSQL (Otomatis)' : maskedId || 'Belum diatur',
      databaseMode,
      databaseConnected,
      databaseStatusMessage,
      cloudinaryConfigured: isCloudinaryConfigured(),
    };
  }

  async updateProfile(patch: Partial<CourseProfile>): Promise<CourseProfile> {
    await this.ensureLoaded();
    this.profile = {
      ...this.profile,
      namaLembaga: patch.namaLembaga?.trim() || this.profile.namaLembaga,
      logoUrl: patch.logoUrl?.trim() || this.profile.logoUrl,
      alamat: patch.alamat !== undefined ? patch.alamat.trim() : this.profile.alamat,
      nomorHp: patch.nomorHp !== undefined ? patch.nomorHp.trim() : this.profile.nomorHp,
      email: patch.email !== undefined ? patch.email.trim() : this.profile.email,
      namaPimpinan:
        patch.namaPimpinan !== undefined ? patch.namaPimpinan.trim() : this.profile.namaPimpinan,
      namaOperator:
        patch.namaOperator !== undefined ? patch.namaOperator.trim() : this.profile.namaOperator,
      zonaWaktu: 'Asia/Makassar',
    };

    if (this.isPostgresActive()) {
      await postgresClient.upsertProfile(this.profile);
    } else if (this.isSheetsActive()) {
      await sheetsClient.updateRange('PROFIL!A2:I2', [
        [
          this.profile.id,
          this.profile.namaLembaga,
          this.profile.logoUrl,
          this.profile.alamat,
          this.profile.nomorHp,
          this.profile.email,
          this.profile.namaPimpinan,
          this.profile.namaOperator,
          this.profile.zonaWaktu,
        ],
      ]);
    } else {
      this.saveLocalFile();
    }

    return this.getProfile();
  }

  // ==================== ANNOUNCEMENTS ====================
  async getAnnouncements(): Promise<Announcement[]> {
    await this.ensureLoaded();
    return [...this.announcements].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async createAnnouncement(input: {
    judul: string;
    isi: string;
    status?: AnnouncementStatus;
  }): Promise<Announcement> {
    await this.ensureLoaded();
    const judul = (input.judul ?? '').trim();
    const isi = (input.isi ?? '').trim();
    if (!judul) throw new Error('Judul pengumuman wajib diisi.');
    if (!isi) throw new Error('Isi pengumuman wajib diisi.');

    const now = getWitaNowParts();
    const item: Announcement = {
      id: `ANN-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      judul,
      isi,
      status: input.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
      createdAt: now.iso,
      updatedAt: now.iso,
    };

    if (this.isPostgresActive()) {
      await postgresClient.upsertAnnouncement(item);
    } else if (this.isSheetsActive()) {
      await sheetsClient.appendRow('PENGUMUMAN', [
        item.id,
        item.judul,
        item.isi,
        item.status,
        item.createdAt,
        item.updatedAt,
      ]);
    }

    this.announcements.unshift(item);
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }
    return item;
  }

  async updateAnnouncement(
    id: string,
    patch: { judul?: string; isi?: string; status?: AnnouncementStatus },
  ): Promise<Announcement> {
    await this.ensureLoaded();
    const idx = this.announcements.findIndex((a) => a.id === id);
    if (idx < 0) throw new Error('Pengumuman tidak ditemukan.');
    const current = this.announcements[idx];
    const now = getWitaNowParts();
    const updated: Announcement = {
      ...current,
      judul: patch.judul !== undefined ? patch.judul.trim() : current.judul,
      isi: patch.isi !== undefined ? patch.isi.trim() : current.isi,
      status: patch.status !== undefined ? (patch.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif') : current.status,
      updatedAt: now.iso,
    };
    if (!updated.judul) throw new Error('Judul pengumuman wajib diisi.');
    if (!updated.isi) throw new Error('Isi pengumuman wajib diisi.');

    if (this.isPostgresActive()) {
      await postgresClient.upsertAnnouncement(updated);
    } else if (this.isSheetsActive()) {
      const rowNum = idx + 2;
      await sheetsClient.updateRange(`PENGUMUMAN!A${rowNum}:F${rowNum}`, [
        [updated.id, updated.judul, updated.isi, updated.status, updated.createdAt, updated.updatedAt],
      ]);
    }

    this.announcements[idx] = updated;
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }
    return updated;
  }

  async deleteAnnouncement(id: string): Promise<void> {
    await this.ensureLoaded();
    const exists = this.announcements.some((a) => a.id === id);
    if (!exists) throw new Error('Pengumuman tidak ditemukan.');

    const remaining = this.announcements.filter((a) => a.id !== id);
    if (this.isPostgresActive()) {
      await postgresClient.deleteAnnouncement(id);
    } else if (this.isSheetsActive()) {
      await sheetsClient.clearAndWriteSheet(
        'PENGUMUMAN',
        SHEET_SCHEMAS.PENGUMUMAN,
        remaining.map((a) => [a.id, a.judul, a.isi, a.status, a.createdAt, a.updatedAt]),
      );
    }

    this.announcements = remaining;
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }
  }

  // ==================== EDUCATORS (TIM PENDIDIK) ====================
  private normalizeEducatorCode(raw: string): string {
    return raw.trim().toUpperCase().replace(/\s+/g, '');
  }

  private filterValidSessionIds(sesiIds: string[]): string[] {
    const unique = Array.from(new Set(sesiIds.map((s) => s.trim()).filter((s) => this.sessionsById.has(s))));
    return unique;
  }

  async getEducators(): Promise<Educator[]> {
    await this.ensureLoaded();
    return [...this.educators].sort((a, b) => a.kodePendidik.localeCompare(b.kodePendidik));
  }

  async createEducator(input: {
    kodePendidik: string;
    namaLengkap: string;
    jabatan: string;
    sesiIds: string[];
    nomorHp?: string;
    fotoUrl?: string;
    status?: EducatorStatus;
  }): Promise<Educator> {
    await this.ensureLoaded();
    const kode = normalizeEducatorCodeInput(input.kodePendidik ?? '');
    if (!isValidEducatorCode(kode)) {
      throw new Error('Format nomor pendidik harus NAI.0000.00.00 (contoh: NAI.2026.01.01).');
    }
    if (this.educatorsByCode.has(kode)) {
      throw new Error(`Nomor pendidik ${kode} sudah terdaftar.`);
    }
    const nama = (input.namaLengkap ?? '').trim();
    if (!nama) throw new Error('Nama lengkap pendidik wajib diisi.');
    const jabatan = normalizeEducatorJabatan(input.jabatan ?? '');
    if (!jabatan) {
      throw new Error(
        'Jabatan pendidik harus salah satu dari: Instruktur Utama, Instruktur Pendamping, atau Internship.',
      );
    }

    const sesiIds = this.filterValidSessionIds(Array.isArray(input.sesiIds) ? input.sesiIds : []);
    if (sesiIds.length === 0) {
      throw new Error('Pilih minimal satu sesi jadwal mengajar.');
    }

    const now = getWitaNowParts();
    const educator: Educator = {
      id: `EDU-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      kodePendidik: kode,
      namaLengkap: nama,
      jabatan,
      sesiIds,
      nomorHp: (input.nomorHp ?? '').trim(),
      fotoUrl: (input.fotoUrl ?? '').trim(),
      status: input.status === 'Tidak Aktif' ? 'Tidak Aktif' : 'Aktif',
      tanggalBergabung: now.tanggal,
      updatedAt: now.iso,
    };

    if (this.isPostgresActive()) {
      await postgresClient.upsertEducator(educator);
    } else if (this.isSheetsActive()) {
      await sheetsClient.appendRow('PENDIDIK', [
        educator.id,
        educator.kodePendidik,
        educator.namaLengkap,
        educator.jabatan,
        JSON.stringify(educator.sesiIds),
        educator.nomorHp,
        educator.fotoUrl,
        educator.status,
        educator.tanggalBergabung,
        educator.updatedAt,
      ]);
    }

    this.educators.push(educator);
    this.rebuildIndexes();
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }
    return this.educatorsById.get(educator.id)!;
  }

  async updateEducator(
    id: string,
    patch: {
      kodePendidik?: string;
      namaLengkap?: string;
      jabatan?: string;
      sesiIds?: string[];
      nomorHp?: string;
      fotoUrl?: string;
      status?: EducatorStatus;
    },
  ): Promise<Educator> {
    await this.ensureLoaded();
    const idx = this.educators.findIndex((e) => e.id === id);
    if (idx < 0) throw new Error('Data pendidik tidak ditemukan.');
    const current = this.educators[idx];

    const nextKode =
      patch.kodePendidik !== undefined
        ? normalizeEducatorCodeInput(patch.kodePendidik)
        : current.kodePendidik;
    if (patch.kodePendidik !== undefined && !isValidEducatorCode(nextKode)) {
      throw new Error('Format nomor pendidik harus NAI.0000.00.00 (contoh: NAI.2026.01.01).');
    }
    if (nextKode !== current.kodePendidik && this.educatorsByCode.has(nextKode)) {
      throw new Error(`Nomor pendidik ${nextKode} sudah digunakan pendidik lain.`);
    }

    let nextJabatan = current.jabatan;
    if (patch.jabatan !== undefined) {
      const normalizedJabatan = normalizeEducatorJabatan(patch.jabatan);
      if (!normalizedJabatan) {
        throw new Error(
          'Jabatan pendidik harus salah satu dari: Instruktur Utama, Instruktur Pendamping, atau Internship.',
        );
      }
      nextJabatan = normalizedJabatan;
    }

    const nextSesiIds =
      patch.sesiIds !== undefined
        ? this.filterValidSessionIds(patch.sesiIds)
        : current.sesiIds;
    if (nextSesiIds.length === 0) {
      throw new Error('Pilih minimal satu sesi jadwal mengajar.');
    }

    const now = getWitaNowParts();
    const updated: Educator = {
      ...current,
      kodePendidik: nextKode,
      namaLengkap:
        patch.namaLengkap !== undefined ? patch.namaLengkap.trim() : current.namaLengkap,
      jabatan: nextJabatan,
      sesiIds: nextSesiIds,
      nomorHp: patch.nomorHp !== undefined ? patch.nomorHp.trim() : current.nomorHp,
      fotoUrl: patch.fotoUrl !== undefined ? patch.fotoUrl.trim() : current.fotoUrl,
      status: patch.status ?? current.status,
      updatedAt: now.iso,
    };

    if (!updated.namaLengkap) throw new Error('Nama lengkap pendidik wajib diisi.');
    if (!updated.jabatan) throw new Error('Jabatan pendidik wajib diisi.');

    if (this.isPostgresActive()) {
      await postgresClient.upsertEducator(updated);
    } else if (this.isSheetsActive()) {
      const rowNum = idx + 2;
      await sheetsClient.updateRange(`PENDIDIK!A${rowNum}:J${rowNum}`, [
        [
          updated.id,
          updated.kodePendidik,
          updated.namaLengkap,
          updated.jabatan,
          JSON.stringify(updated.sesiIds),
          updated.nomorHp,
          updated.fotoUrl,
          updated.status,
          updated.tanggalBergabung,
          updated.updatedAt,
        ],
      ]);
    }

    this.educators[idx] = updated;
    this.rebuildIndexes();
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }
    return this.educatorsById.get(updated.id)!;
  }

  async deleteEducator(id: string): Promise<{ deletedEducator: Educator; removedAttendanceCount: number }> {
    await this.ensureLoaded();
    const target = this.educators.find((e) => e.id === id);
    if (!target) throw new Error('Data pendidik tidak ditemukan.');

    const remainingEducators = this.educators.filter((e) => e.id !== id);
    const remainingAttendance = this.educatorAttendance.filter((r) => r.educatorId !== id);
    const removedAttendanceCount = this.educatorAttendance.length - remainingAttendance.length;

    const photoId =
      target.fotoUrl.startsWith('/uploads/') || target.fotoUrl.startsWith('/api/photos/')
        ? path.basename(target.fotoUrl)
        : null;

    if (this.isPostgresActive()) {
      await postgresClient.deleteEducator(target.id, photoId);
    } else if (this.isSheetsActive()) {
      await sheetsClient.clearAndWriteSheet(
        'PENDIDIK',
        SHEET_SCHEMAS.PENDIDIK,
        remainingEducators.map((ed) => [
          ed.id,
          ed.kodePendidik,
          ed.namaLengkap,
          ed.jabatan,
          JSON.stringify(ed.sesiIds),
          ed.nomorHp,
          ed.fotoUrl,
          ed.status,
          ed.tanggalBergabung,
          ed.updatedAt,
        ]),
      );
      if (removedAttendanceCount > 0) {
        await sheetsClient.clearAndWriteSheet(
          'ABSENSI_PENDIDIK',
          SHEET_SCHEMAS.ABSENSI_PENDIDIK,
          remainingAttendance.map((r) => [
            r.idAbsensi,
            r.tanggal,
            r.educatorId,
            r.kodePendidik,
            r.namaLengkap,
            r.jabatan,
            r.idSesi,
            r.namaSesi,
            r.jamMasuk,
            r.jamPulang,
            r.durasiMenit,
            r.statusKehadiran,
            r.keterangan,
            r.createdAt,
            r.updatedAt,
          ]),
        );
      }
    }

    this.educators = remainingEducators;
    this.educatorAttendance = remainingAttendance;
    this.rebuildIndexes();
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }

    return {
      deletedEducator: target,
      removedAttendanceCount,
    };
  }

  // ==================== EDUCATOR ATTENDANCE (PER SESI) ====================
  async getEducatorAttendanceByDate(tanggal: string): Promise<{
    date: string;
    isWeekday: boolean;
    holiday: Holiday | null;
    educators: Educator[];
    sessions: Session[];
    activeSession: Session | null;
    records: EducatorAttendanceRecord[];
  }> {
    await this.ensureLoaded();
    const now = getWitaNowParts();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(tanggal) ? tanggal : now.tanggal;
    const holiday = this.holidays.find((h) => h.tanggal === targetDate) ?? null;
    const records = this.educatorAttendance
      .filter((r) => r.tanggal === targetDate)
      .map((r) => ({
        ...r,
        fotoUrl: this.educatorsById.get(r.educatorId)?.fotoUrl ?? '',
      }));

    return {
      date: targetDate,
      isWeekday: isCourseWeekday(targetDate),
      holiday,
      educators: this.educators.filter((e) => e.status === 'Aktif'),
      sessions: this.sessions,
      activeSession: findActiveSessionAtTime(this.sessions, now.hhmm, 15),
      records,
    };
  }

  private async persistEducatorAttendanceRecord(
    record: EducatorAttendanceRecord,
  ): Promise<EducatorAttendanceRecord> {
    const existingIdx = this.educatorAttendance.findIndex(
      (r) => r.idAbsensi === record.idAbsensi,
    );

    if (this.isPostgresActive()) {
      await postgresClient.upsertEducatorAttendance(record);
    } else if (this.isSheetsActive()) {
      const rowValues = [
        record.idAbsensi,
        record.tanggal,
        record.educatorId,
        record.kodePendidik,
        record.namaLengkap,
        record.jabatan,
        record.idSesi,
        record.namaSesi,
        record.jamMasuk,
        record.jamPulang,
        record.durasiMenit,
        record.statusKehadiran,
        record.keterangan,
        record.createdAt,
        record.updatedAt,
      ];
      if (existingIdx >= 0) {
        const rowNum = existingIdx + 2;
        await sheetsClient.updateRange(`ABSENSI_PENDIDIK!A${rowNum}:O${rowNum}`, [rowValues]);
      } else {
        await sheetsClient.appendRow('ABSENSI_PENDIDIK', rowValues);
      }
    }

    if (existingIdx >= 0) {
      this.educatorAttendance[existingIdx] = record;
    } else {
      this.educatorAttendance.push(record);
    }
    if (!this.isPostgresActive() && !this.isSheetsActive()) {
      this.saveLocalFile();
    }

    const fotoUrl = this.educatorsById.get(record.educatorId)?.fotoUrl ?? '';
    return { ...record, fotoUrl };
  }

  async checkInOutEducator(input: {
    action: 'masuk' | 'pulang';
    educatorId: string;
    idSesi: string;
    idAbsensi?: string;
    tanggal?: string;
    keterangan?: string;
  }): Promise<EducatorAttendanceRecord> {
    await this.ensureLoaded();
    const now = getWitaNowParts();
    const tanggal =
      input.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(input.tanggal.trim())
        ? input.tanggal.trim()
        : now.tanggal;

    const educator = this.educatorsById.get(input.educatorId);
    if (!educator) throw new Error('Data pendidik tidak ditemukan.');

    const session = this.sessionsById.get(input.idSesi);
    if (!session) throw new Error('Sesi kursus tidak valid.');

    const slotRecords = this.educatorAttendance.filter(
      (r) => r.tanggal === tanggal && r.educatorId === educator.id && r.idSesi === session.idSesi,
    );
    const openShift = [...slotRecords]
      .reverse()
      .find((r) => r.statusKehadiran === 'Hadir' && Boolean(r.jamMasuk) && !r.jamPulang);

    if (input.action === 'masuk') {
      if (openShift) {
        return {
          ...openShift,
          fotoUrl: educator.fotoUrl ?? '',
        };
      }

      const unpunchedAlpa = slotRecords.find(
        (r) => r.statusKehadiran === 'Tanpa Keterangan' && !r.jamMasuk && !r.jamPulang,
      );
      const record: EducatorAttendanceRecord = {
        idAbsensi:
          unpunchedAlpa?.idAbsensi ??
          `EABS-${tanggal.replace(/-/g, '')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        tanggal,
        educatorId: educator.id,
        kodePendidik: educator.kodePendidik,
        namaLengkap: educator.namaLengkap,
        jabatan: educator.jabatan,
        idSesi: session.idSesi,
        namaSesi: session.namaSesi,
        jamMasuk: now.waktu,
        jamPulang: '',
        durasiMenit: 0,
        statusKehadiran: 'Hadir',
        keterangan: input.keterangan !== undefined ? input.keterangan.trim() : '',
        createdAt: unpunchedAlpa?.createdAt ?? now.iso,
        updatedAt: now.iso,
      };
      return this.persistEducatorAttendanceRecord(record);
    }

    // action === 'pulang'
    const targetOpen = input.idAbsensi
      ? slotRecords.find((r) => r.idAbsensi === input.idAbsensi)
      : openShift;
    if (!targetOpen || !targetOpen.jamMasuk || targetOpen.statusKehadiran !== 'Hadir') {
      throw new Error(
        `${educator.namaLengkap} belum memiliki catatan Jam Masuk yang belum pulang pada ${session.namaSesi}.`,
      );
    }
    const jamPulang = now.waktu;
    const durasiMenit = computeDurationMinutes(targetOpen.jamMasuk, jamPulang);
    const record: EducatorAttendanceRecord = {
      ...targetOpen,
      kodePendidik: educator.kodePendidik,
      namaLengkap: educator.namaLengkap,
      jabatan: educator.jabatan,
      namaSesi: session.namaSesi,
      jamPulang,
      durasiMenit,
      statusKehadiran: 'Hadir',
      keterangan:
        input.keterangan !== undefined ? input.keterangan.trim() : targetOpen.keterangan,
      updatedAt: now.iso,
    };
    return this.persistEducatorAttendanceRecord(record);
  }

  async quickScanEducatorCode(input: {
    kodePendidik: string;
    idSesi?: string;
    tanggal?: string;
  }): Promise<{ action: 'masuk' | 'pulang'; record: EducatorAttendanceRecord }> {
    await this.ensureLoaded();
    const kode = this.normalizeEducatorCode(input.kodePendidik ?? '');
    if (!kode) throw new Error('Masukkan nomor pendidik (contoh: NAI.2026.01.01).');
    const educator = this.educatorsByCode.get(kode);
    if (!educator) throw new Error(`Pendidik dengan kode ${kode} tidak ditemukan.`);
    if (educator.status !== 'Aktif') {
      throw new Error(`${educator.namaLengkap} berstatus Tidak Aktif.`);
    }

    const now = getWitaNowParts();
    const tanggal =
      input.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(input.tanggal.trim())
        ? input.tanggal.trim()
        : now.tanggal;

    let targetSesiId = input.idSesi && input.idSesi !== 'ALL' ? input.idSesi : '';
    if (!targetSesiId) {
      const current = findActiveSessionAtTime(this.sessions, now.hhmm, 15);
      if (current && educator.sesiIds.includes(current.idSesi)) {
        targetSesiId = current.idSesi;
      } else {
        targetSesiId = educator.sesiIds[0] ?? current?.idSesi ?? this.sessions[0]?.idSesi ?? '';
      }
    }

    if (!targetSesiId || !this.sessionsById.has(targetSesiId)) {
      throw new Error('Tidak ada sesi mengajar yang tersedia untuk pendidik ini.');
    }
    if (educator.sesiIds.length > 0 && !educator.sesiIds.includes(targetSesiId)) {
      const sessName = this.sessionsById.get(targetSesiId)?.namaSesi ?? targetSesiId;
      throw new Error(`${educator.namaLengkap} tidak terjadwal mengajar pada ${sessName}.`);
    }

    // Look for an open shift on the selected session (or any session if auto-mode)
    const openShift = [...this.educatorAttendance]
      .reverse()
      .find(
        (r) =>
          r.tanggal === tanggal &&
          r.educatorId === educator.id &&
          r.idSesi === targetSesiId &&
          r.statusKehadiran === 'Hadir' &&
          Boolean(r.jamMasuk) &&
          !r.jamPulang,
      );

    if (openShift) {
      const rec = await this.checkInOutEducator({
        action: 'pulang',
        educatorId: educator.id,
        idSesi: targetSesiId,
        idAbsensi: openShift.idAbsensi,
        tanggal,
      });
      return { action: 'pulang', record: rec };
    }

    const rec = await this.checkInOutEducator({
      action: 'masuk',
      educatorId: educator.id,
      idSesi: targetSesiId,
      tanggal,
    });
    return { action: 'masuk', record: rec };
  }

  async recordManualEducatorAttendance(input: {
    idAbsensi?: string;
    createNew?: boolean;
    tanggal: string;
    educatorId: string;
    idSesi: string;
    statusKehadiran: AttendanceStatus;
    jamMasuk?: string;
    jamPulang?: string;
    keterangan?: string;
  }): Promise<EducatorAttendanceRecord> {
    await this.ensureLoaded();
    const tanggal = (input.tanggal ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
      throw new Error('Format tanggal tidak valid.');
    }
    const educator = this.educatorsById.get(input.educatorId);
    if (!educator) throw new Error('Data pendidik tidak ditemukan.');
    const session = this.sessionsById.get(input.idSesi);
    if (!session) throw new Error('Sesi kursus tidak valid.');

    const allowed: AttendanceStatus[] = ['Hadir', 'Sakit', 'Izin', 'Tanpa Keterangan'];
    if (!allowed.includes(input.statusKehadiran)) {
      throw new Error('Status kehadiran tidak valid.');
    }

    const now = getWitaNowParts();
    const existing = input.createNew
      ? undefined
      : input.idAbsensi
        ? this.educatorAttendance.find((r) => r.idAbsensi === input.idAbsensi)
        : this.educatorAttendance.find(
            (r) => r.tanggal === tanggal && r.educatorId === educator.id && r.idSesi === session.idSesi,
          );

    const normalizeTime = (val?: string): string => {
      if (!val) return '';
      const cleaned = val.trim().replace(/\./g, ':');
      if (/^\d{2}:\d{2}$/.test(cleaned)) return `${cleaned}:00`;
      if (/^\d{2}:\d{2}:\d{2}$/.test(cleaned)) return cleaned;
      return cleaned;
    };

    const isPresent = input.statusKehadiran === 'Hadir';
    const jamMasuk = isPresent
      ? normalizeTime(input.jamMasuk) || existing?.jamMasuk || session.jamMulai + ':00'
      : '';
    const jamPulang = isPresent ? normalizeTime(input.jamPulang) : '';
    const durasiMenit = isPresent ? computeDurationMinutes(jamMasuk, jamPulang) : 0;

    const record: EducatorAttendanceRecord = {
      idAbsensi:
        existing?.idAbsensi ??
        `EABS-${tanggal.replace(/-/g, '')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      tanggal,
      educatorId: educator.id,
      kodePendidik: educator.kodePendidik,
      namaLengkap: educator.namaLengkap,
      jabatan: educator.jabatan,
      idSesi: session.idSesi,
      namaSesi: session.namaSesi,
      jamMasuk,
      jamPulang,
      durasiMenit,
      statusKehadiran: input.statusKehadiran,
      keterangan: (input.keterangan ?? '').trim(),
      createdAt: existing?.createdAt ?? now.iso,
      updatedAt: now.iso,
    };

    return this.persistEducatorAttendanceRecord(record);
  }

  async deleteEducatorAttendance(idAbsensi: string): Promise<void> {
    await this.ensureLoaded();
    const exists = this.educatorAttendance.some((r) => r.idAbsensi === idAbsensi);
    if (!exists) return;

    this.educatorAttendance = this.educatorAttendance.filter((r) => r.idAbsensi !== idAbsensi);

    if (this.isPostgresActive()) {
      await postgresClient.deleteEducatorAttendance(idAbsensi);
    } else if (this.isSheetsActive()) {
      await sheetsClient.clearAndWriteSheet(
        'ABSENSI_PENDIDIK',
        SHEET_SCHEMAS.ABSENSI_PENDIDIK,
        this.educatorAttendance.map((r) => [
          r.idAbsensi,
          r.tanggal,
          r.educatorId,
          r.kodePendidik,
          r.namaLengkap,
          r.jabatan,
          r.idSesi,
          r.namaSesi,
          r.jamMasuk,
          r.jamPulang,
          r.durasiMenit,
          r.statusKehadiran,
          r.keterangan,
          r.createdAt,
          r.updatedAt,
        ]),
      );
    } else {
      this.saveLocalFile();
    }
  }

  async getEducatorReports(params: {
    startDate: string;
    endDate: string;
    educatorId?: string;
    sesiId?: string;
  }) {
    await this.ensureLoaded();
    return buildEducatorReport(
      this.educators,
      this.sessions,
      this.educatorAttendance,
      params.startDate,
      params.endDate,
      params.educatorId || 'ALL',
      params.sesiId || 'ALL',
    );
  }
}

export const dataStore = new AttendanceDataStore();
