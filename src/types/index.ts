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

export type AttendanceStatus = 'Hadir' | 'Sakit' | 'Izin' | 'Tanpa Keterangan';

export interface AttendanceRecord {
  idAbsensi: string;
  tanggal: string;
  waktuScan: string;
  nis: string;
  namaLengkap: string;
  idSesi: string;
  namaSesi: string;
  statusKehadiran: AttendanceStatus;
  keterangan?: string;
  createdAt: string;
  fotoUrl?: string;
  subjectType?: 'student' | 'educator';
  jabatan?: string;
}

export interface Holiday {
  idLibur: string;
  tanggal: string;
  keterangan: string;
  createdAt: string;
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
  databaseMode?: 'postgres' | 'sheets' | 'local';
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
  subjectType?: 'student' | 'educator';
  student?: {
    id: string;
    nis: string;
    namaLengkap: string;
    sesiId: string;
    fotoUrl: string;
    kuotaKehadiran: number;
    totalKehadiran: number;
  };
  educator?: {
    id: string;
    kodePendidik: string;
    namaLengkap: string;
    jabatan: string;
    sesiIds: string[];
    fotoUrl: string;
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
    statusHariIni?: AttendanceStatus;
    keterangan?: string;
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
  activeAnnouncements: Announcement[];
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
  status: AttendanceStatus;
  keterangan: string;
}

export interface WeeklyReportRow {
  nama: string;
  nis: string;
  sesi: string;
  jumlahHadir: number;
  jumlahSakit: number;
  jumlahIzin: number;
  jumlahTanpaKeterangan: number;
  jumlahTidakHadir: number;
  persentaseKehadiran: number;
  catatan: string;
}

export interface MonthlyReportRow {
  nama: string;
  nis: string;
  sesi: string;
  jumlahHadir: number;
  jumlahSakit: number;
  jumlahIzin: number;
  jumlahTanpaKeterangan: number;
  jumlahTidakHadir: number;
  kuotaKehadiran: number;
  persentaseKehadiran: number;
  catatan: string;
}

export interface StudentDetailReport {
  student: Student;
  namaSesi: string;
  totalKehadiran: number;
  totalSakit: number;
  totalIzin: number;
  totalTanpaKeterangan: number;
  persentaseKuota: number;
  riwayat: AttendanceRecord[];
}

export type AnnouncementStatus = 'Aktif' | 'Nonaktif';

export interface Announcement {
  id: string;
  judul: string;
  isi: string;
  status: AnnouncementStatus;
  createdAt: string;
  updatedAt: string;
}

export type EducatorStatus = 'Aktif' | 'Tidak Aktif';

export interface Educator {
  id: string;
  kodePendidik: string;
  namaLengkap: string;
  jabatan: string;
  sesiIds: string[];
  nomorHp: string;
  fotoUrl: string;
  status: EducatorStatus;
  tanggalBergabung: string;
  updatedAt: string;
}

export interface EducatorAttendanceRecord {
  idAbsensi: string;
  tanggal: string;
  educatorId: string;
  kodePendidik: string;
  namaLengkap: string;
  jabatan: string;
  idSesi: string;
  namaSesi: string;
  jamMasuk: string;
  jamPulang: string;
  durasiMenit: number;
  statusKehadiran: AttendanceStatus;
  keterangan: string;
  createdAt: string;
  updatedAt: string;
  fotoUrl?: string;
}

export interface EducatorReportSummaryRow {
  educatorId: string;
  kodePendidik: string;
  namaLengkap: string;
  jabatan: string;
  sesiLabels: string;
  totalHadir: number;
  totalHariHadir?: number;
  totalSakit: number;
  totalIzin: number;
  totalTanpaKeterangan: number;
  totalSesiTercatat: number;
  totalMenitMengajar: number;
  persentaseKehadiran: number;
}

