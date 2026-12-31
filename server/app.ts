import express, { type Express, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildDailyReport,
  buildMonthlyReport,
  buildWeeklyReport,
  isCourseWeekday,
} from '../src/utils/attendanceLogic.ts';
import { resolveSafeUploadPath, uploadStudentPhoto } from './cloudinary.ts';
import { dataStore } from './dataStore.ts';
import { postgresClient } from './postgresClient.ts';
import { getWitaDateOffset, getWitaNowParts } from './wita.ts';

export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  const verifyAdminDeletePassword = (req: Request, res: Response): boolean => {
    const expected = process.env.ADMIN_DELETE_PASSWORD ?? 'Yes';
    const rawHeader = req.header('x-admin-delete-password');
    const provided =
      typeof rawHeader === 'string'
        ? rawHeader
        : typeof req.body?.adminPassword === 'string'
          ? req.body.adminPassword
          : '';

    if (!provided) {
      res.status(403).json({ error: 'Sandi admin wajib dimasukkan untuk menghapus data.' });
      return false;
    }

    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    const matches =
      expectedBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf);

    if (!matches) {
      res.status(403).json({ error: 'Sandi admin salah. Data tidak dihapus.' });
      return false;
    }

    return true;
  };

  // Serve uploaded student photos safely from disk or PostgreSQL cloud storage
  const handleServePhoto = async (req: Request, res: Response) => {
    const rawName = String(req.params.filename ?? '');
    const safeName = path.basename(rawName);
    const resolved = resolveSafeUploadPath(safeName);
    if (resolved && fs.existsSync(resolved)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.sendFile(resolved);
      return;
    }

    if (postgresClient.isConfigured() && safeName) {
      try {
        const photo = await postgresClient.getPhoto(safeName);
        if (photo) {
          const allowedTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
          const contentType = allowedTypes.has(photo.mimeType.toLowerCase())
            ? photo.mimeType
            : 'image/jpeg';
          res.setHeader('Content-Type', contentType);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.send(Buffer.from(photo.dataBase64, 'base64'));
          return;
        }
      } catch {
        // Fall through to 404
      }
    }

    res.status(404).end();
  };

  app.get('/api/photos/:filename', handleServePhoto);
  app.get('/uploads/:filename', handleServePhoto);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, timeWita: getWitaNowParts().iso });
  });

  // ==================== SCAN ATTENDANCE (ULTRA FAST) ====================
  app.post('/api/attendance/scan', async (req: Request, res: Response) => {
    const { nis, idempotencyKey, sessionIdOverride } = req.body as {
      nis?: string;
      idempotencyKey?: string;
      sessionIdOverride?: string;
    };

    const result = await dataStore.scanAttendance({
      nis: String(nis ?? ''),
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
      sessionIdOverride: sessionIdOverride ? String(sessionIdOverride) : undefined,
    });
    res.status(result.statusHttp).json(result.body);
  });

  // ==================== MANUAL ATTENDANCE ====================
  app.get('/api/attendance/by-date', async (req: Request, res: Response) => {
    try {
      const date = String(req.query.date ?? getWitaNowParts().tanggal);
      const data = await dataStore.getAttendanceByDate(date);
      res.json(data);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat presensi harian.',
      });
    }
  });

  app.post('/api/attendance/manual', async (req: Request, res: Response) => {
    try {
      const record = await dataStore.recordManualAttendance(req.body);
      res.status(200).json({ record });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan presensi manual.',
      });
    }
  });

  const handleDeleteManualAttendance = async (req: Request, res: Response) => {
    if (!verifyAdminDeletePassword(req, res)) return;
    try {
      const idAbsensi = String(
        req.params.id ?? req.query.idAbsensi ?? req.body?.idAbsensi ?? '',
      );
      if (!idAbsensi) {
        res.status(400).json({ error: 'ID presensi wajib diisi.' });
        return;
      }
      await dataStore.deleteAttendanceRecord(idAbsensi);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus catatan presensi.',
      });
    }
  };

  app.delete('/api/attendance/manual', handleDeleteManualAttendance);
  app.delete('/api/attendance/manual/:id', handleDeleteManualAttendance);

  // ==================== HOLIDAYS ====================
  app.get('/api/holidays', async (req: Request, res: Response) => {
    try {
      const month = req.query.month ? String(req.query.month) : undefined;
      const holidays = await dataStore.getHolidays(month);
      res.json({ holidays });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat daftar libur.',
      });
    }
  });

  app.post('/api/holidays', async (req: Request, res: Response) => {
    try {
      const holiday = await dataStore.addHoliday(req.body);
      res.status(201).json({ holiday });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menambah tanggal libur.',
      });
    }
  });

  const handleDeleteHoliday = async (req: Request, res: Response) => {
    if (!verifyAdminDeletePassword(req, res)) return;
    try {
      const idLibur = String(req.params.id ?? req.query.idLibur ?? req.body?.idLibur ?? '');
      if (!idLibur) {
        res.status(400).json({ error: 'ID Libur wajib diisi.' });
        return;
      }
      await dataStore.deleteHoliday(idLibur);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus tanggal libur.',
      });
    }
  };

  app.delete('/api/holidays', handleDeleteHoliday);
  app.delete('/api/holidays/:id', handleDeleteHoliday);

  // ==================== DASHBOARD ====================
  app.get('/api/dashboard', async (_req: Request, res: Response) => {
    try {
      const data = await dataStore.getDashboardData();
      res.json(data);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Gagal memuat data dashboard.',
      });
    }
  });

  // ==================== STUDENTS ====================
  app.get('/api/students/all', async (_req: Request, res: Response) => {
    try {
      const items = await dataStore.getAllStudentsBasic();
      res.json({ items });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat peserta.' });
    }
  });

  app.get('/api/students', async (req: Request, res: Response) => {
    try {
      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 20);
      const search = String(req.query.search ?? '');
      const sesiId = String(req.query.sesiId ?? 'ALL');
      const status = String(req.query.status ?? 'ALL');
      const data = await dataStore.getStudents({ page, limit, search, sesiId, status });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat peserta.' });
    }
  });

  app.get('/api/students/:id/attendance', async (req: Request, res: Response) => {
    try {
      const result = await dataStore.getStudentAttendanceHistory(String(req.params.id));
      if (!result) {
        res.status(404).json({ error: 'Peserta tidak ditemukan.' });
        return;
      }
      res.json(result);
    } catch (err) {
      res
        .status(500)
        .json({ error: err instanceof Error ? err.message : 'Gagal memuat riwayat.' });
    }
  });

  app.post('/api/students/import', async (req: Request, res: Response) => {
    try {
      const { items, updateExisting } = req.body as {
        items?: Array<{
          nis: string;
          namaLengkap: string;
          sesiId: string;
          kuotaKehadiran?: number;
          nomorHp?: string;
          status?: 'Aktif' | 'Tidak Aktif';
        }>;
        updateExisting?: boolean;
      };
      const summary = await dataStore.importStudentsBatch(items ?? [], {
        updateExisting: Boolean(updateExisting),
      });
      res.status(200).json(summary);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengimpor data peserta.',
      });
    }
  });

  app.post('/api/students', async (req: Request, res: Response) => {
    try {
      const created = await dataStore.createStudent(req.body);
      res.status(201).json({ student: created });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menambahkan peserta.',
      });
    }
  });

  const handleUpdateStudent = async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id ?? req.body?.id ?? '');
      if (!id) {
        res.status(400).json({ error: 'ID peserta wajib disertakan.' });
        return;
      }
      const updated = await dataStore.updateStudent(id, req.body);
      res.json({ student: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui peserta.',
      });
    }
  };

  app.put('/api/students', handleUpdateStudent);
  app.put('/api/students/:id', handleUpdateStudent);

  const handleDeleteStudent = async (req: Request, res: Response) => {
    if (!verifyAdminDeletePassword(req, res)) return;
    try {
      const id = String(req.params.id ?? req.query.id ?? req.body?.id ?? '');
      if (!id) {
        res.status(400).json({ error: 'ID peserta wajib disertakan.' });
        return;
      }
      const result = await dataStore.deleteStudent(id);
      res.json({
        ok: true,
        deletedId: result.deletedStudent.id,
        removedAttendanceCount: result.removedAttendanceCount,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus peserta.',
      });
    }
  };

  app.delete('/api/students', handleDeleteStudent);
  app.delete('/api/students/:id', handleDeleteStudent);

  // ==================== SESSIONS ====================
  app.get('/api/sessions', async (_req: Request, res: Response) => {
    try {
      const sessions = await dataStore.getSessions();
      res.json({ sessions });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat sesi.' });
    }
  });

  app.post('/api/sessions', async (req: Request, res: Response) => {
    try {
      const session = await dataStore.createSession(req.body);
      res.status(201).json({ session });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah sesi.' });
    }
  });

  const handleUpdateSession = async (req: Request, res: Response) => {
    try {
      const idSesi = String(req.params.id ?? req.body?.idSesi ?? '');
      if (!idSesi) {
        res.status(400).json({ error: 'ID Sesi wajib diisi.' });
        return;
      }
      const session = await dataStore.updateSession(idSesi, req.body);
      res.json({ session });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Gagal memperbarui sesi.' });
    }
  };

  app.put('/api/sessions', handleUpdateSession);
  app.put('/api/sessions/:id', handleUpdateSession);

  const handleDeleteSession = async (req: Request, res: Response) => {
    if (!verifyAdminDeletePassword(req, res)) return;
    try {
      const idSesi = String(req.params.id ?? req.query.idSesi ?? req.body?.idSesi ?? '');
      if (!idSesi) {
        res.status(400).json({ error: 'ID Sesi wajib diisi.' });
        return;
      }
      await dataStore.deleteSession(idSesi);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus sesi.' });
    }
  };

  app.delete('/api/sessions', handleDeleteSession);
  app.delete('/api/sessions/:id', handleDeleteSession);

  // ==================== NOTIFICATIONS ====================
  app.get('/api/notifications', async (_req: Request, res: Response) => {
    try {
      const pending = await dataStore.getPendingNotifications();
      res.json({ notifications: pending });
    } catch (err) {
      res
        .status(500)
        .json({ error: err instanceof Error ? err.message : 'Gagal memuat notifikasi.' });
    }
  });

  app.post('/api/notifications/confirm', async (req: Request, res: Response) => {
    try {
      const idNotifikasi = String(req.body?.idNotifikasi ?? '');
      if (!idNotifikasi) {
        res.status(400).json({ error: 'ID Notifikasi wajib diisi.' });
        return;
      }
      await dataStore.confirmNotification(idNotifikasi);
      res.json({ ok: true });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Gagal mengonfirmasi notifikasi.' });
    }
  });

  // ==================== REPORTS ====================
  app.get('/api/reports', async (req: Request, res: Response) => {
    try {
      const type = String(req.query.type ?? 'harian');
      const now = getWitaNowParts();
      const { students, sessions, attendance, holidays } =
        await dataStore.getAllRecordsForReports();

      if (type === 'harian') {
        const date = String(req.query.date ?? now.tanggal);
        const rows = buildDailyReport(attendance, date, students, sessions);
        const holiday = holidays.find((h) => h.tanggal === date) ?? null;
        res.json({
          type,
          date,
          isWeekday: isCourseWeekday(date),
          holiday,
          rows,
        });
        return;
      }

      if (type === 'mingguan') {
        const endDate = String(req.query.endDate ?? now.tanggal);
        const startDate = String(req.query.startDate ?? getWitaDateOffset(-6));
        const weekly = buildWeeklyReport(
          students,
          sessions,
          attendance,
          startDate,
          endDate,
          holidays,
          now.tanggal,
        );
        res.json({
          type,
          startDate,
          endDate,
          effectiveDays: weekly.effectiveDays,
          holidayCount: weekly.holidayCount,
          rows: weekly.rows,
        });
        return;
      }

      if (type === 'bulanan') {
        const yearMonth = String(req.query.month ?? now.tanggal.slice(0, 7));
        const monthly = buildMonthlyReport(
          students,
          sessions,
          attendance,
          yearMonth,
          holidays,
          now.tanggal,
        );
        res.json({
          type,
          month: yearMonth,
          effectiveMonthDays: monthly.effectiveMonthDays,
          effectiveElapsedDays: monthly.effectiveElapsedDays,
          holidayCount: monthly.holidayCount,
          rows: monthly.rows,
        });
        return;
      }

      if (type === 'peserta') {
        const nisOrId = String(req.query.nis ?? '');
        const student =
          students.find((s) => s.nis === nisOrId || s.id === nisOrId) ?? students[0] ?? null;
        if (!student) {
          res.json({ type, detail: null });
          return;
        }
        const sessionObj = sessions.find((s) => s.idSesi === student.sesiId);
        const riwayat = attendance
          .filter((r) => r.nis === student.nis)
          .sort((a, b) => `${b.tanggal} ${b.waktuScan}`.localeCompare(`${a.tanggal} ${a.waktuScan}`));
        const totalKehadiran = riwayat.filter((r) => r.statusKehadiran === 'Hadir').length;
        const totalSakit = riwayat.filter((r) => r.statusKehadiran === 'Sakit').length;
        const totalIzin = riwayat.filter((r) => r.statusKehadiran === 'Izin').length;
        const totalTanpaKeterangan = riwayat.filter(
          (r) => r.statusKehadiran === 'Tanpa Keterangan',
        ).length;
        const kuota = student.kuotaKehadiran || 70;
        const persentaseKuota = Math.min(100, Math.round((totalKehadiran / kuota) * 100));

        res.json({
          type,
          detail: {
            student,
            namaSesi: sessionObj?.namaSesi ?? student.sesiId,
            totalKehadiran,
            totalSakit,
            totalIzin,
            totalTanpaKeterangan,
            persentaseKuota,
            riwayat,
          },
        });
        return;
      }

      res.status(400).json({ error: 'Jenis laporan tidak dikenali.' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal membuat laporan.' });
    }
  });

  // ==================== PROFILE ====================
  app.get('/api/profile', async (_req: Request, res: Response) => {
    try {
      const profile = await dataStore.getProfile();
      res.json({ profile });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat profil.' });
    }
  });

  app.put('/api/profile', async (req: Request, res: Response) => {
    try {
      const profile = await dataStore.updateProfile(req.body);
      res.json({ profile });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Gagal menyimpan profil.' });
    }
  });

  // ==================== PHOTO UPLOAD ====================
  app.post('/api/upload', async (req: Request, res: Response) => {
    try {
      const { base64Data, mimeType } = req.body as {
        base64Data?: string;
        mimeType?: string;
      };
      if (!base64Data || !mimeType) {
        res.status(400).json({ error: 'Data foto tidak lengkap.' });
        return;
      }
      const result = await uploadStudentPhoto({ base64Data, mimeType });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengunggah foto.' });
    }
  });

  // ==================== ANNOUNCEMENTS ====================
  app.get('/api/announcements', async (_req: Request, res: Response) => {
    try {
      const items = await dataStore.getAnnouncements();
      res.json({ items });
    } catch (err) {
      res
        .status(500)
        .json({ error: err instanceof Error ? err.message : 'Gagal memuat pengumuman.' });
    }
  });

  app.post('/api/announcements', async (req: Request, res: Response) => {
    try {
      const item = await dataStore.createAnnouncement(req.body);
      res.status(201).json({ announcement: item });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Gagal menyimpan pengumuman.' });
    }
  });

  app.put('/api/announcements/:id', async (req: Request, res: Response) => {
    try {
      const item = await dataStore.updateAnnouncement(String(req.params.id), req.body);
      res.json({ announcement: item });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Gagal memperbarui pengumuman.' });
    }
  });

  app.delete('/api/announcements/:id', async (req: Request, res: Response) => {
    if (!verifyAdminDeletePassword(req, res)) return;
    try {
      await dataStore.deleteAnnouncement(String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Gagal menghapus pengumuman.' });
    }
  });

  // ==================== EDUCATORS (TIM PENDIDIK) ====================
  app.get('/api/educators', async (_req: Request, res: Response) => {
    try {
      const items = await dataStore.getEducators();
      res.json({ items });
    } catch (err) {
      res
        .status(500)
        .json({ error: err instanceof Error ? err.message : 'Gagal memuat tim pendidik.' });
    }
  });

  app.post('/api/educators', async (req: Request, res: Response) => {
    try {
      const educator = await dataStore.createEducator(req.body);
      res.status(201).json({ educator });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Gagal menambahkan pendidik.' });
    }
  });

  app.put('/api/educators/:id', async (req: Request, res: Response) => {
    try {
      const educator = await dataStore.updateEducator(String(req.params.id), req.body);
      res.json({ educator });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Gagal memperbarui pendidik.' });
    }
  });

  app.delete('/api/educators/:id', async (req: Request, res: Response) => {
    if (!verifyAdminDeletePassword(req, res)) return;
    try {
      const result = await dataStore.deleteEducator(String(req.params.id));
      res.json({
        ok: true,
        deletedId: result.deletedEducator.id,
        removedAttendanceCount: result.removedAttendanceCount,
      });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Gagal menghapus pendidik.' });
    }
  });

  // ==================== EDUCATOR ATTENDANCE & REPORTS ====================
  app.get('/api/educator-attendance/by-date', async (req: Request, res: Response) => {
    try {
      const date = String(req.query.date ?? getWitaNowParts().tanggal);
      const data = await dataStore.getEducatorAttendanceByDate(date);
      res.json(data);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memuat presensi pendidik.',
      });
    }
  });

  app.post('/api/educator-attendance/check', async (req: Request, res: Response) => {
    try {
      const action = req.body?.action === 'pulang' ? 'pulang' : 'masuk';
      const record = await dataStore.checkInOutEducator({
        action,
        educatorId: String(req.body?.educatorId ?? ''),
        idSesi: req.body?.idSesi ? String(req.body.idSesi) : undefined,
        idAbsensi: req.body?.idAbsensi ? String(req.body.idAbsensi) : undefined,
        tanggal: req.body?.tanggal ? String(req.body.tanggal) : undefined,
        keterangan: req.body?.keterangan !== undefined ? String(req.body.keterangan) : undefined,
      });
      res.json({ record });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mencatat presensi pendidik.',
      });
    }
  });

  app.post('/api/educator-attendance/quick-scan', async (req: Request, res: Response) => {
    try {
      const result = await dataStore.quickScanEducatorCode({
        kodePendidik: String(req.body?.kodePendidik ?? ''),
        idSesi: req.body?.idSesi ? String(req.body.idSesi) : undefined,
        tanggal: req.body?.tanggal ? String(req.body.tanggal) : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memproses kode pendidik.',
      });
    }
  });

  app.post('/api/educator-attendance/manual', async (req: Request, res: Response) => {
    try {
      const record = await dataStore.recordManualEducatorAttendance(req.body);
      res.json({ record });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan presensi manual pendidik.',
      });
    }
  });

  app.delete('/api/educator-attendance/:id', async (req: Request, res: Response) => {
    if (!verifyAdminDeletePassword(req, res)) return;
    try {
      await dataStore.deleteEducatorAttendance(String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus catatan presensi pendidik.',
      });
    }
  });

  app.get('/api/educator-reports', async (req: Request, res: Response) => {
    try {
      const now = getWitaNowParts();
      const startDate = String(req.query.startDate ?? getWitaDateOffset(-6));
      const endDate = String(req.query.endDate ?? now.tanggal);
      const educatorId = String(req.query.educatorId ?? 'ALL');
      const sesiId = String(req.query.sesiId ?? 'ALL');
      const data = await dataStore.getEducatorReports({
        startDate,
        endDate,
        educatorId,
        sesiId,
      });
      res.json({ startDate, endDate, ...data });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membuat rekap pendidik.',
      });
    }
  });

  // Never let unmatched or errored /api/* requests fall through to Vite HTML fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  app.use(
    (
      err: unknown,
      req: Request,
      res: Response,
      next: (err?: unknown) => void,
    ) => {
      if (req.path.startsWith('/api')) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Terjadi kesalahan pada server API.',
        });
        return;
      }
      next(err);
    },
  );

  return app;
}
