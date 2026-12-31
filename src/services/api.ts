import type {
  Announcement,
  AnnouncementStatus,
  AttendanceRecord,
  AttendanceStatus,
  CourseProfile,
  DashboardData,
  Educator,
  EducatorAttendanceRecord,
  EducatorReportSummaryRow,
  EducatorStatus,
  Holiday,
  PaginatedStudentsResponse,
  ScanResponse,
  Session,
  SessionNotification,
  Student,
} from '../types/index.ts';

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  const trimmed = text.trim();
  if (trimmed.startsWith('<')) {
    throw new Error(
      `Server mengembalikan halaman HTML (HTTP ${res.status}), bukan data JSON. Silakan coba muat ulang.`,
    );
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`Respons server tidak valid (HTTP ${res.status}).`);
  }
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  const data = await parseJsonSafe<Record<string, any>>(res);
  if (!res.ok) {
    const err = new Error(data.error ?? data.message ?? `HTTP ${res.status}`);
    (err as Error & { status?: number; payload?: unknown }).status = res.status;
    (err as Error & { status?: number; payload?: unknown }).payload = data;
    throw err;
  }
  return data as T;
}

export const api = {
  // Ultra-fast barcode scan endpoint (returns full ScanResponse even on 400/404/409/503)
  scanBarcode: async (payload: {
    nis: string;
    idempotencyKey: string;
    sessionIdOverride?: string;
  }): Promise<ScanResponse> => {
    const res = await fetch('/api/attendance/scan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    try {
      return await parseJsonSafe<ScanResponse>(res);
    } catch (err) {
      return {
        ok: false,
        code: 'SERVER_ERROR',
        message: 'KONEKSI TERGANGGU. PRESENSI BELUM TERCATAT.',
        subMessage:
          err instanceof Error
            ? err.message
            : 'Periksa jaringan atau server backend lalu pindai kembali.',
      };
    }
  },

  getDashboard: () => apiFetch<DashboardData>('/api/dashboard'),

  getAttendanceByDate: (date: string) =>
    apiFetch<{
      date: string;
      isWeekday: boolean;
      holiday: Holiday | null;
      students: Student[];
      records: AttendanceRecord[];
    }>(`/api/attendance/by-date?date=${encodeURIComponent(date)}`),

  recordManualAttendance: (payload: {
    tanggal: string;
    nis: string;
    statusKehadiran: AttendanceStatus;
    keterangan?: string;
    sessionId?: string;
  }) =>
    apiFetch<{ record: AttendanceRecord }>('/api/attendance/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteManualAttendance: (idAbsensi: string, adminPassword: string) =>
    apiFetch<{ ok: boolean }>(`/api/attendance/manual/${encodeURIComponent(idAbsensi)}`, {
      method: 'DELETE',
      headers: { 'x-admin-delete-password': adminPassword },
    }),

  getHolidays: (month?: string) =>
    apiFetch<{ holidays: Holiday[] }>(
      month ? `/api/holidays?month=${encodeURIComponent(month)}` : '/api/holidays',
    ),

  addHoliday: (payload: { tanggal: string; keterangan: string }) =>
    apiFetch<{ holiday: Holiday }>('/api/holidays', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteHoliday: (idLibur: string, adminPassword: string) =>
    apiFetch<{ ok: boolean }>(`/api/holidays/${encodeURIComponent(idLibur)}`, {
      method: 'DELETE',
      headers: { 'x-admin-delete-password': adminPassword },
    }),

  getStudents: (params: {
    page: number;
    limit: number;
    search: string;
    sesiId: string;
    status: string;
  }) => {
    const qs = new URLSearchParams({
      page: String(params.page),
      limit: String(params.limit),
      search: params.search,
      sesiId: params.sesiId,
      status: params.status,
    });
    return apiFetch<PaginatedStudentsResponse>(`/api/students?${qs.toString()}`);
  },

  getAllStudentsBasic: () => apiFetch<{ items: Student[] }>('/api/students/all'),

  getStudentAttendance: (id: string) =>
    apiFetch<{ student: Student; records: AttendanceRecord[] }>(
      `/api/students/${encodeURIComponent(id)}/attendance`,
    ),

  createStudent: (payload: {
    nis: string;
    namaLengkap: string;
    sesiId: string;
    kuotaKehadiran: number;
    nomorHp: string;
    fotoUrl: string;
    status: 'Aktif' | 'Tidak Aktif';
  }) =>
    apiFetch<{ student: Student }>('/api/students', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateStudent: (
    id: string,
    payload: Partial<{
      nis: string;
      namaLengkap: string;
      sesiId: string;
      kuotaKehadiran: number;
      nomorHp: string;
      fotoUrl: string;
      status: 'Aktif' | 'Tidak Aktif';
    }>,
  ) =>
    apiFetch<{ student: Student }>(`/api/students/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteStudent: (id: string, adminPassword: string) =>
    apiFetch<{ ok: boolean; deletedId: string; removedAttendanceCount: number }>(
      `/api/students/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: { 'x-admin-delete-password': adminPassword },
      },
    ),

  importStudentsBatch: (payload: {
    items: Array<{
      nis: string;
      namaLengkap: string;
      sesiId: string;
      kuotaKehadiran?: number;
      nomorHp?: string;
      status?: 'Aktif' | 'Tidak Aktif';
    }>;
    updateExisting?: boolean;
  }) =>
    apiFetch<{
      importedCount: number;
      updatedCount: number;
      skippedCount: number;
      totalProcessed: number;
    }>('/api/students/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadPhoto: (payload: { base64Data: string; mimeType: string }) =>
    apiFetch<{ url: string; storage: 'cloudinary' | 'postgres' | 'local' }>('/api/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSessions: () => apiFetch<{ sessions: Session[] }>('/api/sessions'),

  createSession: (payload: {
    idSesi: string;
    namaSesi: string;
    jamMulai: string;
    jamSelesai: string;
    status: 'Aktif' | 'Nonaktif';
  }) =>
    apiFetch<{ session: Session }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSession: (
    idSesi: string,
    payload: Partial<{
      namaSesi: string;
      jamMulai: string;
      jamSelesai: string;
      status: 'Aktif' | 'Nonaktif';
    }>,
  ) =>
    apiFetch<{ session: Session }>(`/api/sessions/${encodeURIComponent(idSesi)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteSession: (idSesi: string, adminPassword: string) =>
    apiFetch<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(idSesi)}`, {
      method: 'DELETE',
      headers: { 'x-admin-delete-password': adminPassword },
    }),

  getReports: (query: Record<string, string>) => {
    const qs = new URLSearchParams(query);
    return apiFetch<any>(`/api/reports?${qs.toString()}`);
  },

  getProfile: () => apiFetch<{ profile: CourseProfile }>('/api/profile'),

  updateProfile: (payload: Partial<CourseProfile>) =>
    apiFetch<{ profile: CourseProfile }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getNotifications: () =>
    apiFetch<{ notifications: SessionNotification[] }>('/api/notifications'),

  confirmNotification: (idNotifikasi: string) =>
    apiFetch<{ ok: boolean }>('/api/notifications/confirm', {
      method: 'POST',
      body: JSON.stringify({ idNotifikasi }),
    }),

  // ==================== ANNOUNCEMENTS ====================
  getAnnouncements: () => apiFetch<{ items: Announcement[] }>('/api/announcements'),

  createAnnouncement: (payload: { judul: string; isi: string; status: AnnouncementStatus }) =>
    apiFetch<{ announcement: Announcement }>('/api/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAnnouncement: (
    id: string,
    payload: Partial<{ judul: string; isi: string; status: AnnouncementStatus }>,
  ) =>
    apiFetch<{ announcement: Announcement }>(`/api/announcements/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteAnnouncement: (id: string, adminPassword: string) =>
    apiFetch<{ ok: boolean }>(`/api/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'x-admin-delete-password': adminPassword },
    }),

  // ==================== EDUCATORS (TIM PENDIDIK) ====================
  getEducators: () => apiFetch<{ items: Educator[] }>('/api/educators'),

  createEducator: (payload: {
    kodePendidik: string;
    namaLengkap: string;
    jabatan: string;
    sesiIds: string[];
    nomorHp: string;
    fotoUrl: string;
    status: EducatorStatus;
  }) =>
    apiFetch<{ educator: Educator }>('/api/educators', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateEducator: (
    id: string,
    payload: Partial<{
      kodePendidik: string;
      namaLengkap: string;
      jabatan: string;
      sesiIds: string[];
      nomorHp: string;
      fotoUrl: string;
      status: EducatorStatus;
    }>,
  ) =>
    apiFetch<{ educator: Educator }>(`/api/educators/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteEducator: (id: string, adminPassword: string) =>
    apiFetch<{ ok: boolean; deletedId: string; removedAttendanceCount: number }>(
      `/api/educators/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: { 'x-admin-delete-password': adminPassword },
      },
    ),

  getEducatorAttendanceByDate: (date: string) =>
    apiFetch<{
      date: string;
      isWeekday: boolean;
      holiday: Holiday | null;
      educators: Educator[];
      sessions: Session[];
      activeSession: Session | null;
      records: EducatorAttendanceRecord[];
    }>(`/api/educator-attendance/by-date?date=${encodeURIComponent(date)}`),

  checkInOutEducator: (payload: {
    action: 'masuk' | 'pulang';
    educatorId: string;
    idSesi?: string;
    idAbsensi?: string;
    tanggal?: string;
    keterangan?: string;
  }) =>
    apiFetch<{ record: EducatorAttendanceRecord }>('/api/educator-attendance/check', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  quickScanEducatorCode: (payload: { kodePendidik: string; idSesi?: string; tanggal?: string }) =>
    apiFetch<{ action: 'masuk' | 'pulang'; record: EducatorAttendanceRecord }>(
      '/api/educator-attendance/quick-scan',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  recordManualEducatorAttendance: (payload: {
    idAbsensi?: string;
    createNew?: boolean;
    tanggal: string;
    educatorId: string;
    idSesi?: string;
    statusKehadiran: AttendanceStatus;
    jamMasuk?: string;
    jamPulang?: string;
    keterangan?: string;
  }) =>
    apiFetch<{ record: EducatorAttendanceRecord }>('/api/educator-attendance/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteEducatorAttendance: (idAbsensi: string, adminPassword: string) =>
    apiFetch<{ ok: boolean }>(`/api/educator-attendance/${encodeURIComponent(idAbsensi)}`, {
      method: 'DELETE',
      headers: { 'x-admin-delete-password': adminPassword },
    }),

  getEducatorReports: (query: Record<string, string>) => {
    const qs = new URLSearchParams(query);
    return apiFetch<{
      startDate: string;
      endDate: string;
      summaryRows: EducatorReportSummaryRow[];
      detailRows: EducatorAttendanceRecord[];
    }>(`/api/educator-reports?${qs.toString()}`);
  },
};
