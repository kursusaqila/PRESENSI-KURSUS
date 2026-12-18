import { Pool } from 'pg';
import type {
  Announcement,
  AttendanceRecord,
  AttendanceStatus,
  CourseProfile,
  Educator,
  EducatorAttendanceRecord,
  Holiday,
  Session,
  SessionNotification,
  Student,
} from '../src/types/index.ts';
import type { StoredAdmin } from './seedData.ts';

export function getPostgresConnectionString(): string | null {
  const raw =
    (process.env.DATABASE_URL ?? '').trim() ||
    (process.env.POSTGRES_URL ?? '').trim() ||
    (process.env.POSTGRES_PRISMA_URL ?? '').trim() ||
    (process.env.DATABASE_URL_UNPOOLED ?? '').trim();
  return raw || null;
}

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  return true;
}

class PostgresDatabaseClient {
  private pool: Pool | null = null;
  private poolConnString: string | null = null;
  private schemaReady = false;
  private schemaPromise: Promise<void> | null = null;

  isConfigured(): boolean {
    return getPostgresConnectionString() !== null;
  }

  private getPool(): Pool {
    const connString = getPostgresConnectionString();
    if (!connString) {
      throw new Error('DATABASE_URL / POSTGRES_URL belum dikonfigurasi.');
    }
    if (!this.pool || this.poolConnString !== connString) {
      if (this.pool) {
        this.pool.end().catch(() => {});
      }
      this.pool = new Pool({
        connectionString: connString,
        max: 5,
        idleTimeoutMillis: 20_000,
        connectionTimeoutMillis: 10_000,
        ssl: shouldUseSsl(connString) ? { rejectUnauthorized: false } : undefined,
      });
      this.poolConnString = connString;
      this.schemaReady = false;
    }
    return this.pool;
  }

  async ensureSchema(): Promise<void> {
    if (this.schemaReady) return;
    if (this.schemaPromise) return this.schemaPromise;

    this.schemaPromise = (async () => {
      const pool = this.getPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS aqila_students (
          id TEXT PRIMARY KEY,
          nis TEXT UNIQUE NOT NULL,
          nama_lengkap TEXT NOT NULL,
          sesi_id TEXT NOT NULL,
          kuota_kehadiran INTEGER NOT NULL DEFAULT 70,
          nomor_hp TEXT NOT NULL DEFAULT '',
          foto_url TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'Aktif',
          tanggal_daftar TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS aqila_sessions (
          id_sesi TEXT PRIMARY KEY,
          nama_sesi TEXT NOT NULL,
          jam_mulai TEXT NOT NULL,
          jam_selesai TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Aktif',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS aqila_attendance (
          id_absensi TEXT PRIMARY KEY,
          tanggal TEXT NOT NULL,
          waktu_scan TEXT NOT NULL,
          nis TEXT NOT NULL,
          nama_lengkap TEXT NOT NULL,
          id_sesi TEXT NOT NULL,
          nama_sesi TEXT NOT NULL,
          status_kehadiran TEXT NOT NULL,
          keterangan TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_aqila_att_tanggal ON aqila_attendance (tanggal);
        CREATE INDEX IF NOT EXISTS idx_aqila_att_nis ON aqila_attendance (nis);

        CREATE TABLE IF NOT EXISTS aqila_holidays (
          id_libur TEXT PRIMARY KEY,
          tanggal TEXT UNIQUE NOT NULL,
          keterangan TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS aqila_profile (
          id TEXT PRIMARY KEY,
          nama_lembaga TEXT NOT NULL,
          logo_url TEXT NOT NULL,
          alamat TEXT NOT NULL,
          nomor_hp TEXT NOT NULL,
          email TEXT NOT NULL,
          nama_pimpinan TEXT NOT NULL,
          nama_operator TEXT NOT NULL,
          zona_waktu TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS aqila_notifications (
          id_notifikasi TEXT PRIMARY KEY,
          tanggal TEXT NOT NULL,
          id_sesi TEXT NOT NULL,
          nama_sesi TEXT NOT NULL,
          waktu_notifikasi TEXT NOT NULL,
          status_konfirmasi TEXT NOT NULL DEFAULT 'Belum'
        );

        CREATE TABLE IF NOT EXISTS aqila_admins (
          id_admin TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          nama_admin TEXT NOT NULL,
          role TEXT NOT NULL,
          status TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS aqila_photos (
          id TEXT PRIMARY KEY,
          mime_type TEXT NOT NULL,
          data_base64 TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS aqila_announcements (
          id TEXT PRIMARY KEY,
          judul TEXT NOT NULL,
          isi TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Aktif',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS aqila_educators (
          id TEXT PRIMARY KEY,
          kode_pendidik TEXT UNIQUE NOT NULL,
          nama_lengkap TEXT NOT NULL,
          jabatan TEXT NOT NULL,
          sesi_ids TEXT NOT NULL DEFAULT '[]',
          nomor_hp TEXT NOT NULL DEFAULT '',
          foto_url TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'Aktif',
          tanggal_bergabung TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS aqila_educator_attendance (
          id_absensi TEXT PRIMARY KEY,
          tanggal TEXT NOT NULL,
          educator_id TEXT NOT NULL,
          kode_pendidik TEXT NOT NULL,
          nama_lengkap TEXT NOT NULL,
          jabatan TEXT NOT NULL,
          id_sesi TEXT NOT NULL,
          nama_sesi TEXT NOT NULL,
          jam_masuk TEXT NOT NULL DEFAULT '',
          jam_pulang TEXT NOT NULL DEFAULT '',
          durasi_menit INTEGER NOT NULL DEFAULT 0,
          status_kehadiran TEXT NOT NULL,
          keterangan TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_aqila_edu_att_tanggal ON aqila_educator_attendance (tanggal);
        CREATE INDEX IF NOT EXISTS idx_aqila_edu_att_educator ON aqila_educator_attendance (educator_id);
      `);
      this.schemaReady = true;
    })();

    try {
      await this.schemaPromise;
    } finally {
      this.schemaPromise = null;
    }
  }

  async loadAll(): Promise<{
    students: Student[];
    sessions: Session[];
    attendance: AttendanceRecord[];
    holidays: Holiday[];
    profile: CourseProfile | null;
    notifications: SessionNotification[];
    admins: StoredAdmin[];
    announcements: Announcement[];
    educators: Educator[];
    educatorAttendance: EducatorAttendanceRecord[];
  }> {
    await this.ensureSchema();
    const pool = this.getPool();
    const [
      studRes,
      sessRes,
      attRes,
      holRes,
      profRes,
      notifRes,
      adminRes,
      annRes,
      eduRes,
      eduAttRes,
    ] = await Promise.all([
      pool.query(
        'SELECT id, nis, nama_lengkap, sesi_id, kuota_kehadiran, nomor_hp, foto_url, status, tanggal_daftar, updated_at FROM aqila_students ORDER BY tanggal_daftar ASC, nis ASC',
      ),
      pool.query(
        'SELECT id_sesi, nama_sesi, jam_mulai, jam_selesai, status, created_at, updated_at FROM aqila_sessions ORDER BY jam_mulai ASC, id_sesi ASC',
      ),
      pool.query(
        'SELECT id_absensi, tanggal, waktu_scan, nis, nama_lengkap, id_sesi, nama_sesi, status_kehadiran, keterangan, created_at FROM aqila_attendance ORDER BY tanggal ASC, waktu_scan ASC',
      ),
      pool.query(
        'SELECT id_libur, tanggal, keterangan, created_at FROM aqila_holidays ORDER BY tanggal ASC',
      ),
      pool.query(
        'SELECT id, nama_lembaga, logo_url, alamat, nomor_hp, email, nama_pimpinan, nama_operator, zona_waktu FROM aqila_profile LIMIT 1',
      ),
      pool.query(
        'SELECT id_notifikasi, tanggal, id_sesi, nama_sesi, waktu_notifikasi, status_konfirmasi FROM aqila_notifications ORDER BY tanggal ASC',
      ),
      pool.query(
        'SELECT id_admin, username, password_hash, nama_admin, role, status FROM aqila_admins',
      ),
      pool.query(
        'SELECT id, judul, isi, status, created_at, updated_at FROM aqila_announcements ORDER BY updated_at DESC',
      ),
      pool.query(
        'SELECT id, kode_pendidik, nama_lengkap, jabatan, sesi_ids, nomor_hp, foto_url, status, tanggal_bergabung, updated_at FROM aqila_educators ORDER BY kode_pendidik ASC',
      ),
      pool.query(
        'SELECT id_absensi, tanggal, educator_id, kode_pendidik, nama_lengkap, jabatan, id_sesi, nama_sesi, jam_masuk, jam_pulang, durasi_menit, status_kehadiran, keterangan, created_at, updated_at FROM aqila_educator_attendance ORDER BY tanggal DESC, jam_masuk DESC',
      ),
    ]);

    const students: Student[] = studRes.rows.map((r) => ({
      id: String(r.id),
      nis: String(r.nis),
      namaLengkap: String(r.nama_lengkap),
      sesiId: String(r.sesi_id),
      kuotaKehadiran: Number(r.kuota_kehadiran) || 70,
      nomorHp: String(r.nomor_hp ?? ''),
      fotoUrl: String(r.foto_url ?? ''),
      status: r.status === 'Tidak Aktif' ? 'Tidak Aktif' : 'Aktif',
      tanggalDaftar: String(r.tanggal_daftar ?? ''),
      updatedAt: String(r.updated_at ?? ''),
    }));

    const sessions: Session[] = sessRes.rows.map((r) => ({
      idSesi: String(r.id_sesi),
      namaSesi: String(r.nama_sesi),
      jamMulai: String(r.jam_mulai),
      jamSelesai: String(r.jam_selesai),
      status: r.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
      createdAt: String(r.created_at ?? ''),
      updatedAt: String(r.updated_at ?? ''),
    }));

    const attendance: AttendanceRecord[] = attRes.rows.map((r) => ({
      idAbsensi: String(r.id_absensi),
      tanggal: String(r.tanggal),
      waktuScan: String(r.waktu_scan),
      nis: String(r.nis),
      namaLengkap: String(r.nama_lengkap),
      idSesi: String(r.id_sesi),
      namaSesi: String(r.nama_sesi),
      statusKehadiran: (r.status_kehadiran as AttendanceStatus) || 'Hadir',
      keterangan: String(r.keterangan ?? ''),
      createdAt: String(r.created_at ?? ''),
    }));

    const holidays: Holiday[] = holRes.rows.map((r) => ({
      idLibur: String(r.id_libur),
      tanggal: String(r.tanggal),
      keterangan: String(r.keterangan ?? ''),
      createdAt: String(r.created_at ?? ''),
    }));

    const pRow = profRes.rows[0];
    const profile: CourseProfile | null = pRow
      ? {
          id: String(pRow.id),
          namaLembaga: String(pRow.nama_lembaga),
          logoUrl: String(pRow.logo_url),
          alamat: String(pRow.alamat ?? ''),
          nomorHp: String(pRow.nomor_hp ?? ''),
          email: String(pRow.email ?? ''),
          namaPimpinan: String(pRow.nama_pimpinan ?? ''),
          namaOperator: String(pRow.nama_operator ?? 'Operator Administrasi'),
          zonaWaktu: String(pRow.zona_waktu ?? 'Asia/Makassar'),
        }
      : null;

    const notifications: SessionNotification[] = notifRes.rows.map((r) => ({
      idNotifikasi: String(r.id_notifikasi),
      tanggal: String(r.tanggal),
      idSesi: String(r.id_sesi),
      namaSesi: String(r.nama_sesi),
      waktuNotifikasi: String(r.waktu_notifikasi),
      statusKonfirmasi: r.status_konfirmasi === 'Sudah' ? 'Sudah' : 'Belum',
    }));

    const admins: StoredAdmin[] = adminRes.rows.map((r) => ({
      idAdmin: String(r.id_admin),
      username: String(r.username),
      passwordHash: String(r.password_hash),
      namaAdmin: String(r.nama_admin),
      role: String(r.role),
      status: String(r.status),
    }));

    const announcements: Announcement[] = annRes.rows.map((r) => ({
      id: String(r.id),
      judul: String(r.judul ?? ''),
      isi: String(r.isi ?? ''),
      status: r.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
      createdAt: String(r.created_at ?? ''),
      updatedAt: String(r.updated_at ?? ''),
    }));

    const educators: Educator[] = eduRes.rows.map((r) => {
      let sesiIds: string[] = [];
      try {
        const parsed = JSON.parse(String(r.sesi_ids ?? '[]'));
        if (Array.isArray(parsed)) sesiIds = parsed.map((x) => String(x));
      } catch {
        sesiIds = [];
      }
      return {
        id: String(r.id),
        kodePendidik: String(r.kode_pendidik),
        namaLengkap: String(r.nama_lengkap),
        jabatan: String(r.jabatan ?? ''),
        sesiIds,
        nomorHp: String(r.nomor_hp ?? ''),
        fotoUrl: String(r.foto_url ?? ''),
        status: r.status === 'Tidak Aktif' ? 'Tidak Aktif' : 'Aktif',
        tanggalBergabung: String(r.tanggal_bergabung ?? ''),
        updatedAt: String(r.updated_at ?? ''),
      };
    });

    const educatorAttendance: EducatorAttendanceRecord[] = eduAttRes.rows.map((r) => ({
      idAbsensi: String(r.id_absensi),
      tanggal: String(r.tanggal),
      educatorId: String(r.educator_id),
      kodePendidik: String(r.kode_pendidik),
      namaLengkap: String(r.nama_lengkap),
      jabatan: String(r.jabatan ?? ''),
      idSesi: String(r.id_sesi),
      namaSesi: String(r.nama_sesi),
      jamMasuk: String(r.jam_masuk ?? ''),
      jamPulang: String(r.jam_pulang ?? ''),
      durasiMenit: Number(r.durasi_menit) || 0,
      statusKehadiran: (r.status_kehadiran as AttendanceStatus) || 'Hadir',
      keterangan: String(r.keterangan ?? ''),
      createdAt: String(r.created_at ?? ''),
      updatedAt: String(r.updated_at ?? ''),
    }));

    return {
      students,
      sessions,
      attendance,
      holidays,
      profile,
      notifications,
      admins,
      announcements,
      educators,
      educatorAttendance,
    };
  }

  async upsertStudent(s: Student): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_students (id, nis, nama_lengkap, sesi_id, kuota_kehadiran, nomor_hp, foto_url, status, tanggal_daftar, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET
         nis = EXCLUDED.nis,
         nama_lengkap = EXCLUDED.nama_lengkap,
         sesi_id = EXCLUDED.sesi_id,
         kuota_kehadiran = EXCLUDED.kuota_kehadiran,
         nomor_hp = EXCLUDED.nomor_hp,
         foto_url = EXCLUDED.foto_url,
         status = EXCLUDED.status,
         updated_at = EXCLUDED.updated_at`,
      [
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
      ],
    );
  }

  async upsertStudentsBatch(students: Student[]): Promise<void> {
    if (students.length === 0) return;
    await this.ensureSchema();
    const client = await this.getPool().connect();
    try {
      await client.query('BEGIN');
      for (const s of students) {
        await client.query(
          `INSERT INTO aqila_students (id, nis, nama_lengkap, sesi_id, kuota_kehadiran, nomor_hp, foto_url, status, tanggal_daftar, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO UPDATE SET
             nis = EXCLUDED.nis,
             nama_lengkap = EXCLUDED.nama_lengkap,
             sesi_id = EXCLUDED.sesi_id,
             kuota_kehadiran = EXCLUDED.kuota_kehadiran,
             nomor_hp = EXCLUDED.nomor_hp,
             foto_url = EXCLUDED.foto_url,
             status = EXCLUDED.status,
             updated_at = EXCLUDED.updated_at`,
          [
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
          ],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteStudent(id: string, nis: string, photoId?: string | null): Promise<void> {
    await this.ensureSchema();
    const client = await this.getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM aqila_attendance WHERE nis = $1', [nis]);
      await client.query('DELETE FROM aqila_students WHERE id = $1', [id]);
      if (photoId) {
        await client.query('DELETE FROM aqila_photos WHERE id = $1', [photoId]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async upsertSession(s: Session): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_sessions (id_sesi, nama_sesi, jam_mulai, jam_selesai, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id_sesi) DO UPDATE SET
         nama_sesi = EXCLUDED.nama_sesi,
         jam_mulai = EXCLUDED.jam_mulai,
         jam_selesai = EXCLUDED.jam_selesai,
         status = EXCLUDED.status,
         updated_at = EXCLUDED.updated_at`,
      [s.idSesi, s.namaSesi, s.jamMulai, s.jamSelesai, s.status, s.createdAt, s.updatedAt],
    );
  }

  async deleteSession(idSesi: string): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query('DELETE FROM aqila_sessions WHERE id_sesi = $1', [idSesi]);
  }

  async upsertAttendance(r: AttendanceRecord): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_attendance (id_absensi, tanggal, waktu_scan, nis, nama_lengkap, id_sesi, nama_sesi, status_kehadiran, keterangan, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id_absensi) DO UPDATE SET
         waktu_scan = EXCLUDED.waktu_scan,
         id_sesi = EXCLUDED.id_sesi,
         nama_sesi = EXCLUDED.nama_sesi,
         status_kehadiran = EXCLUDED.status_kehadiran,
         keterangan = EXCLUDED.keterangan`,
      [
        r.idAbsensi,
        r.tanggal,
        r.waktuScan,
        r.nis,
        r.namaLengkap,
        r.idSesi,
        r.namaSesi,
        r.statusKehadiran,
        r.keterangan ?? '',
        r.createdAt,
      ],
    );
  }

  async deleteAttendance(idAbsensi: string): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query('DELETE FROM aqila_attendance WHERE id_absensi = $1', [idAbsensi]);
  }

  async upsertHoliday(h: Holiday): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_holidays (id_libur, tanggal, keterangan, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tanggal) DO UPDATE SET
         keterangan = EXCLUDED.keterangan`,
      [h.idLibur, h.tanggal, h.keterangan, h.createdAt],
    );
  }

  async deleteHoliday(idLibur: string): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query('DELETE FROM aqila_holidays WHERE id_libur = $1', [idLibur]);
  }

  async upsertProfile(p: CourseProfile): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_profile (id, nama_lembaga, logo_url, alamat, nomor_hp, email, nama_pimpinan, nama_operator, zona_waktu)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET
         nama_lembaga = EXCLUDED.nama_lembaga,
         logo_url = EXCLUDED.logo_url,
         alamat = EXCLUDED.alamat,
         nomor_hp = EXCLUDED.nomor_hp,
         email = EXCLUDED.email,
         nama_pimpinan = EXCLUDED.nama_pimpinan,
         nama_operator = EXCLUDED.nama_operator,
         zona_waktu = EXCLUDED.zona_waktu`,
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
    );
  }

  async upsertNotification(n: SessionNotification): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_notifications (id_notifikasi, tanggal, id_sesi, nama_sesi, waktu_notifikasi, status_konfirmasi)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id_notifikasi) DO UPDATE SET
         status_konfirmasi = EXCLUDED.status_konfirmasi`,
      [n.idNotifikasi, n.tanggal, n.idSesi, n.namaSesi, n.waktuNotifikasi, n.statusKonfirmasi],
    );
  }

  async savePhoto(id: string, mimeType: string, dataBase64: string): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_photos (id, mime_type, data_base64, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET
         mime_type = EXCLUDED.mime_type,
         data_base64 = EXCLUDED.data_base64`,
      [id, mimeType, dataBase64, new Date().toISOString()],
    );
  }

  async getPhoto(id: string): Promise<{ mimeType: string; dataBase64: string } | null> {
    await this.ensureSchema();
    const res = await this.getPool().query(
      'SELECT mime_type, data_base64 FROM aqila_photos WHERE id = $1 LIMIT 1',
      [id],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      mimeType: String(row.mime_type),
      dataBase64: String(row.data_base64),
    };
  }

  async upsertAnnouncement(a: Announcement): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_announcements (id, judul, isi, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         judul = EXCLUDED.judul,
         isi = EXCLUDED.isi,
         status = EXCLUDED.status,
         updated_at = EXCLUDED.updated_at`,
      [a.id, a.judul, a.isi, a.status, a.createdAt, a.updatedAt],
    );
  }

  async deleteAnnouncement(id: string): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query('DELETE FROM aqila_announcements WHERE id = $1', [id]);
  }

  async upsertEducator(e: Educator): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_educators (id, kode_pendidik, nama_lengkap, jabatan, sesi_ids, nomor_hp, foto_url, status, tanggal_bergabung, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET
         kode_pendidik = EXCLUDED.kode_pendidik,
         nama_lengkap = EXCLUDED.nama_lengkap,
         jabatan = EXCLUDED.jabatan,
         sesi_ids = EXCLUDED.sesi_ids,
         nomor_hp = EXCLUDED.nomor_hp,
         foto_url = EXCLUDED.foto_url,
         status = EXCLUDED.status,
         updated_at = EXCLUDED.updated_at`,
      [
        e.id,
        e.kodePendidik,
        e.namaLengkap,
        e.jabatan,
        JSON.stringify(e.sesiIds),
        e.nomorHp,
        e.fotoUrl,
        e.status,
        e.tanggalBergabung,
        e.updatedAt,
      ],
    );
  }

  async deleteEducator(id: string, photoId?: string | null): Promise<void> {
    await this.ensureSchema();
    const client = await this.getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM aqila_educator_attendance WHERE educator_id = $1', [id]);
      await client.query('DELETE FROM aqila_educators WHERE id = $1', [id]);
      if (photoId) {
        await client.query('DELETE FROM aqila_photos WHERE id = $1', [photoId]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async upsertEducatorAttendance(r: EducatorAttendanceRecord): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query(
      `INSERT INTO aqila_educator_attendance (id_absensi, tanggal, educator_id, kode_pendidik, nama_lengkap, jabatan, id_sesi, nama_sesi, jam_masuk, jam_pulang, durasi_menit, status_kehadiran, keterangan, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       ON CONFLICT (id_absensi) DO UPDATE SET
         kode_pendidik = EXCLUDED.kode_pendidik,
         nama_lengkap = EXCLUDED.nama_lengkap,
         jabatan = EXCLUDED.jabatan,
         id_sesi = EXCLUDED.id_sesi,
         nama_sesi = EXCLUDED.nama_sesi,
         jam_masuk = EXCLUDED.jam_masuk,
         jam_pulang = EXCLUDED.jam_pulang,
         durasi_menit = EXCLUDED.durasi_menit,
         status_kehadiran = EXCLUDED.status_kehadiran,
         keterangan = EXCLUDED.keterangan,
         updated_at = EXCLUDED.updated_at`,
      [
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
      ],
    );
  }

  async deleteEducatorAttendance(idAbsensi: string): Promise<void> {
    await this.ensureSchema();
    await this.getPool().query('DELETE FROM aqila_educator_attendance WHERE id_absensi = $1', [
      idAbsensi,
    ]);
  }
}

export const postgresClient = new PostgresDatabaseClient();
