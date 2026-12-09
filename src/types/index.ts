export type StudentStatus = 'Aktif' | 'Tidak Aktif';
export type SessionStatus = 'Aktif' | 'Nonaktif';

export interface Student {
  id: string;
  nis: string;
  namaLengkap: string;
  sesiId: string;
  kuotaKehadiran: number;
  nomorHp: string;
  fotoUrl: string;
  status: StudentStatus;
  tanggalDaftar: string;
  updatedAt: string;
  totalKehadiran?: number;
}

export interface Session {
  idSesi: string;
  namaSesi: string;
  jamMulai: string;
  jamSelesai: string;
  status: SessionStatus;
  createdAt: string;
  updatedAt: string;
  jumlahPeserta?: number;
}

export interface AttendanceRecord {
  idAbsensi: string;
  tanggal: string;
  waktuScan: string;
  nis: string;
  namaLengkap: string;
  idSesi: string;
  namaSesi: string;
  statusKehadiran: 'Hadir';
  createdAt: string;
  fotoUrl?: string;
}

export interface CourseProfile {
  id: string;
  namaLembaga: string;
  logoUrl: string;
  alamat: string;
  nomorHp: string;
  email: string;
  namaPimpinan: string;
  namaOperator: string;
  zonaWaktu: string;
  spreadsheetId?: string;
  databaseMode?: 'sheets' | 'local';
  databaseConnected?: boolean;
  databaseStatusMessage?: string;
  cloudinaryConfigured?: boolean;
}

export interface SessionNotification {
  idNotifikasi: string;
  tanggal: string;
  idSesi: string;
  namaSesi: string;
  waktuNotifikasi: string;
  statusKonfirmasi: 'Belum' | 'Sudah';
}

export interface AdminUser {
  idAdmin: string;
  username: string;
  namaAdmin: string;
  role: string;
  status: string;
}

export type ScanOutcomeCode =
  | 'BERHASIL_ABSEN'
  | 'SUDAH_ABSEN'
  | 'TIDAK_DITEMUKAN'
  | 'SESI_TIDAK_SESUAI'
  | 'FORMAT_TIDAK_VALID'
  | 'PESERTA_NONAKTIF'
  | 'SERVER_ERROR';

export interface ScanResponse {
  ok: boolean;
  code: ScanOutcomeCode;
  message: string;
  subMessage?: string;
  student?: {
    id: string;
    nis: string;
    namaLengkap: string;
    sesiId: string;
    fotoUrl: string;
    kuotaKehadiran: number;
    totalKehadiran: number;
  };
  session?: {
    idSesi: string;
    namaSesi: string;
    jamMulai: string;
    jamSelesai: string;
  };
  record?: AttendanceRecord;
  latencyMs?: number;
}

export interface SessionDashboardStats {
  idSesi: string;
  namaSesi: string;
  jamMulai: string;
  jamSelesai: string;
  status: SessionStatus;
  jumlahTerdaftar: number;
  jumlahHadir: number;
  jumlahBelumHadir: number;
  pesertaBelumHadir: Array<{
    nis: string;
    namaLengkap: string;
    jumlahKehadiran: number;
  }>;
}

export interface DashboardData {
  tanggal: string;
  stats: {
    totalPesertaAktif: number;
    hadirHariIni: number;
    sesiKursusAktif: number;
  };
  activeSession: Session | null;
  hadirHariIniList: AttendanceRecord[];
  sessionStats: SessionDashboardStats[];
  pendingNotifications: SessionNotification[];
}

export interface PaginatedStudentsResponse {
  items: Student[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export type ReportType = 'harian' | 'mingguan' | 'bulanan' | 'peserta';

export interface DailyReportRow {
  no: number;
  nama: string;
  nis: string;
  sesi: string;
  jamHadir: string;
  status: string;
}

export interface WeeklyReportRow {
  nama: string;
  nis: string;
  sesi: string;
  jumlahHadir: number;
  jumlahTidakHadir: number;
  persentaseKehadiran: number;
}

export interface MonthlyReportRow {
  nama: string;
  nis: string;
  sesi: string;
  jumlahHadir: number;
  jumlahTidakHadir: number;
  kuotaKehadiran: number;
  persentaseKehadiran: number;
}

export interface StudentDetailReport {
  student: Student;
  namaSesi: string;
  totalKehadiran: number;
  persentaseKuota: number;
  riwayat: AttendanceRecord[];
}
