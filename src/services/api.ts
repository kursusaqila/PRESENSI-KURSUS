import type {
  AttendanceRecord,
  AttendanceStatus,
  CourseProfile,
  DashboardData,
  Holiday,
  PaginatedStudentsResponse,
  ScanResponse,
  Session,
  SessionNotification,
  Student,
} from '../types/index.ts';

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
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

    const data = (await res.json()) as ScanResponse;
    return data;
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

  deleteManualAttendance: (idAbsensi: string) =>
    apiFetch<{ ok: boolean }>(`/api/attendance/manual/${encodeURIComponent(idAbsensi)}`, {
      method: 'DELETE',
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

  deleteHoliday: (idLibur: string) =>
    apiFetch<{ ok: boolean }>(`/api/holidays/${encodeURIComponent(idLibur)}`, {
      method: 'DELETE',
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

  uploadPhoto: (payload: { base64Data: string; mimeType: string }) =>
    apiFetch<{ url: string; storage: 'cloudinary' | 'local' }>('/api/upload', {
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

  deleteSession: (idSesi: string) =>
    apiFetch<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(idSesi)}`, {
      method: 'DELETE',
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
};
