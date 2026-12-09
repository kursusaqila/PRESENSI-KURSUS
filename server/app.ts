import express, { type Express, type Request, type Response } from 'express';
import fs from 'node:fs';
import {
  buildDailyReport,
  buildMonthlyReport,
  buildWeeklyReport,
} from '../src/utils/attendanceLogic.ts';
import { resolveSafeUploadPath, uploadStudentPhoto } from './cloudinary.ts';
import { dataStore } from './dataStore.ts';
import { getWitaDateOffset, getWitaNowParts } from './wita.ts';

export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Serve locally uploaded student photos safely when Cloudinary is not configured
  app.get('/uploads/:filename', (req: Request, res: Response) => {
    const resolved = resolveSafeUploadPath(String(req.params.filename ?? ''));
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.sendFile(resolved);
  });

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
      const { students, sessions, attendance } = await dataStore.getAllRecordsForReports();

      if (type === 'harian') {
        const date = String(req.query.date ?? now.tanggal);
        const rows = buildDailyReport(attendance, date);
        res.json({ type, date, rows });
        return;
      }

      if (type === 'mingguan') {
        const endDate = String(req.query.endDate ?? now.tanggal);
        const startDate = String(req.query.startDate ?? getWitaDateOffset(-6));
        const rows = buildWeeklyReport(students, sessions, attendance, startDate, endDate);
        res.json({ type, startDate, endDate, rows });
        return;
      }

      if (type === 'bulanan') {
        const yearMonth = String(req.query.month ?? now.tanggal.slice(0, 7));
        const rows = buildMonthlyReport(students, sessions, attendance, yearMonth);
        res.json({ type, month: yearMonth, rows });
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
        const kuota = student.kuotaKehadiran || 70;
        const persentaseKuota = Math.min(100, Math.round((riwayat.length / kuota) * 100));

        res.json({
          type,
          detail: {
            student,
            namaSesi: sessionObj?.namaSesi ?? student.sesiId,
            totalKehadiran: riwayat.length,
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

  return app;
}
