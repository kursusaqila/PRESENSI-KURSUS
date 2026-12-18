import type {
  Announcement,
  AttendanceRecord,
  CourseProfile,
  Educator,
  EducatorAttendanceRecord,
  Holiday,
  Session,
  SessionNotification,
  Student,
} from '../src/types/index.ts';
import { getWitaDateOffset, getWitaNowParts } from './wita.ts';

export interface StoredAdmin {
  idAdmin: string;
  username: string;
  passwordHash: string;
  namaAdmin: string;
  role: string;
  status: string;
}

export interface DatabaseSnapshot {
  students: Student[];
  sessions: Session[];
  attendance: AttendanceRecord[];
  holidays: Holiday[];
  profile: CourseProfile;
  notifications: SessionNotification[];
  admins: StoredAdmin[];
  announcements: Announcement[];
  educators: Educator[];
  educatorAttendance: EducatorAttendanceRecord[];
}

const PORTRAITS = [
  '/src/assets/images/student_portrait_1_1796785600216.jpg',
  '/src/assets/images/student_portrait_2_1796785600015.jpg',
  '/src/assets/images/student_portrait_3_1796785599482.jpg',
  '/src/assets/images/student_portrait_4_1796785599496.jpg',
];

export function createInitialSeedData(): DatabaseSnapshot {
  const now = getWitaNowParts();
  const yesterday = getWitaDateOffset(-1);
  const twoDaysAgo = getWitaDateOffset(-2);

  const sessions: Session[] = [
    {
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      jamMulai: '08:00',
      jamSelesai: '10:00',
      status: 'Aktif',
      createdAt: now.iso,
      updatedAt: now.iso,
    },
    {
      idSesi: 'SESI-2',
      namaSesi: 'Sesi 2',
      jamMulai: '10:00',
      jamSelesai: '12:00',
      status: 'Aktif',
      createdAt: now.iso,
      updatedAt: now.iso,
    },
    {
      idSesi: 'SESI-3',
      namaSesi: 'Sesi 3',
      jamMulai: '13:00',
      jamSelesai: '15:00',
      status: 'Aktif',
      createdAt: now.iso,
      updatedAt: now.iso,
    },
    {
      idSesi: 'SESI-4',
      namaSesi: 'Sesi 4',
      jamMulai: '15:00',
      jamSelesai: '17:00',
      status: 'Aktif',
      createdAt: now.iso,
      updatedAt: now.iso,
    },
    {
      idSesi: 'SESI-5',
      namaSesi: 'Sesi 5',
      jamMulai: '19:00',
      jamSelesai: '21:00',
      status: 'Aktif',
      createdAt: now.iso,
      updatedAt: now.iso,
    },
  ];

  const students: Student[] = [
    {
      id: 'STD-001',
      nis: '2026.01.001',
      namaLengkap: 'Aulia Rahmawati',
      sesiId: 'SESI-1',
      kuotaKehadiran: 70,
      nomorHp: '081251001101',
      fotoUrl: PORTRAITS[0],
      status: 'Aktif',
      tanggalDaftar: '2026-01-10',
      updatedAt: now.iso,
    },
    {
      id: 'STD-002',
      nis: '2026.01.002',
      namaLengkap: 'Muhammad Rizky Pratama',
      sesiId: 'SESI-1',
      kuotaKehadiran: 70,
      nomorHp: '081251001102',
      fotoUrl: PORTRAITS[1],
      status: 'Aktif',
      tanggalDaftar: '2026-01-10',
      updatedAt: now.iso,
    },
    {
      id: 'STD-003',
      nis: '2026.02.001',
      namaLengkap: 'Nadia Safitri',
      sesiId: 'SESI-2',
      kuotaKehadiran: 70,
      nomorHp: '081251001103',
      fotoUrl: PORTRAITS[2],
      status: 'Aktif',
      tanggalDaftar: '2026-01-12',
      updatedAt: now.iso,
    },
    {
      id: 'STD-004',
      nis: '2026.02.002',
      namaLengkap: 'Dimas Aditya Saputra',
      sesiId: 'SESI-2',
      kuotaKehadiran: 70,
      nomorHp: '081251001104',
      fotoUrl: PORTRAITS[3],
      status: 'Aktif',
      tanggalDaftar: '2026-01-14',
      updatedAt: now.iso,
    },
    {
      id: 'STD-005',
      nis: '2026.03.001',
      namaLengkap: 'Putri Wulandari',
      sesiId: 'SESI-3',
      kuotaKehadiran: 70,
      nomorHp: '081251001105',
      fotoUrl: PORTRAITS[0],
      status: 'Aktif',
      tanggalDaftar: '2026-01-16',
      updatedAt: now.iso,
    },
    {
      id: 'STD-006',
      nis: '2026.03.002',
      namaLengkap: 'Bagas Kurniawan',
      sesiId: 'SESI-3',
      kuotaKehadiran: 70,
      nomorHp: '081251001106',
      fotoUrl: PORTRAITS[1],
      status: 'Aktif',
      tanggalDaftar: '2026-01-18',
      updatedAt: now.iso,
    },
    {
      id: 'STD-007',
      nis: '2026.04.001',
      namaLengkap: 'Siti Nurhaliza',
      sesiId: 'SESI-4',
      kuotaKehadiran: 70,
      nomorHp: '081251001107',
      fotoUrl: PORTRAITS[2],
      status: 'Aktif',
      tanggalDaftar: '2026-01-20',
      updatedAt: now.iso,
    },
    {
      id: 'STD-008',
      nis: '2026.04.002',
      namaLengkap: 'Fajar Hidayatullah',
      sesiId: 'SESI-4',
      kuotaKehadiran: 70,
      nomorHp: '081251001108',
      fotoUrl: PORTRAITS[3],
      status: 'Aktif',
      tanggalDaftar: '2026-01-22',
      updatedAt: now.iso,
    },
    {
      id: 'STD-009',
      nis: '2026.05.001',
      namaLengkap: 'Rahmawati Putri',
      sesiId: 'SESI-5',
      kuotaKehadiran: 70,
      nomorHp: '081251001109',
      fotoUrl: PORTRAITS[0],
      status: 'Aktif',
      tanggalDaftar: '2026-01-25',
      updatedAt: now.iso,
    },
    {
      id: 'STD-010',
      nis: '2026.05.002',
      namaLengkap: 'Hendra Wijaya',
      sesiId: 'SESI-5',
      kuotaKehadiran: 70,
      nomorHp: '081251001110',
      fotoUrl: PORTRAITS[1],
      status: 'Tidak Aktif',
      tanggalDaftar: '2026-01-25',
      updatedAt: now.iso,
    },
  ];

  // Seed historical attendance (previous days so today's live scanning starts clean and realistic)
  const attendance: AttendanceRecord[] = [
    {
      idAbsensi: 'ABS-SEED-001',
      tanggal: twoDaysAgo,
      waktuScan: '08:04:12',
      nis: '2026.01.001',
      namaLengkap: 'Aulia Rahmawati',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Hadir',
      createdAt: `${twoDaysAgo}T08:04:12+08:00`,
    },
    {
      idAbsensi: 'ABS-SEED-002',
      tanggal: twoDaysAgo,
      waktuScan: '10:03:45',
      nis: '2026.02.001',
      namaLengkap: 'Nadia Safitri',
      idSesi: 'SESI-2',
      namaSesi: 'Sesi 2',
      statusKehadiran: 'Hadir',
      createdAt: `${twoDaysAgo}T10:03:45+08:00`,
    },
    {
      idAbsensi: 'ABS-SEED-003',
      tanggal: yesterday,
      waktuScan: '08:02:19',
      nis: '2026.01.001',
      namaLengkap: 'Aulia Rahmawati',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Hadir',
      createdAt: `${yesterday}T08:02:19+08:00`,
    },
    {
      idAbsensi: 'ABS-SEED-004',
      tanggal: yesterday,
      waktuScan: '08:06:51',
      nis: '2026.01.002',
      namaLengkap: 'Muhammad Rizky Pratama',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      statusKehadiran: 'Hadir',
      createdAt: `${yesterday}T08:06:51+08:00`,
    },
    {
      idAbsensi: 'ABS-SEED-005',
      tanggal: yesterday,
      waktuScan: '10:05:10',
      nis: '2026.02.001',
      namaLengkap: 'Nadia Safitri',
      idSesi: 'SESI-2',
      namaSesi: 'Sesi 2',
      statusKehadiran: 'Hadir',
      createdAt: `${yesterday}T10:05:10+08:00`,
    },
    {
      idAbsensi: 'ABS-SEED-006',
      tanggal: yesterday,
      waktuScan: '13:04:08',
      nis: '2026.03.001',
      namaLengkap: 'Putri Wulandari',
      idSesi: 'SESI-3',
      namaSesi: 'Sesi 3',
      statusKehadiran: 'Hadir',
      createdAt: `${yesterday}T13:04:08+08:00`,
    },
  ];

  const profile: CourseProfile = {
    id: 'PROFIL-AQILA',
    namaLembaga: 'LKP AQILA SA-IJAAN',
    logoUrl: '/assets/aistudio/LOGO_5ccaf27f.jpg',
    alamat: 'Jl. Veteran No. 18, Kotabaru, Kalimantan Selatan',
    nomorHp: '0812-5000-8899',
    email: 'kursusaqila@gmail.com',
    namaPimpinan: 'H. Ahmad Fauzi, S.Kom',
    namaOperator: 'Operator Administrasi',
    zonaWaktu: 'Asia/Makassar',
  };

  const announcements: Announcement[] = [
    {
      id: 'ANN-001',
      judul: 'Siapkan Kartu ID Sebelum Masuk Kelas',
      isi: 'Pastikan seluruh peserta memindai barcode ID Card pada meja operator maksimal 15 menit sebelum sesi dimulai.',
      status: 'Aktif',
      createdAt: now.iso,
      updatedAt: now.iso,
    },
    {
      id: 'ANN-002',
      judul: 'Jadwal Evaluasi Praktik Akhir Bulan',
      isi: 'Ujian evaluasi kompetensi akan dilaksanakan pada minggu terakhir bulan berjalan. Harap koordinasi dengan instruktur sesi masing-masing.',
      status: 'Aktif',
      createdAt: now.iso,
      updatedAt: now.iso,
    },
  ];

  const educators: Educator[] = [
    {
      id: 'EDU-001',
      kodePendidik: 'PND-001',
      namaLengkap: 'Ahmad Fauzi, S.Kom',
      jabatan: 'Pimpinan & Instruktur Utama',
      sesiIds: ['SESI-1', 'SESI-2'],
      nomorHp: '081250008899',
      fotoUrl: PORTRAITS[1],
      status: 'Aktif',
      tanggalBergabung: '2025-01-10',
      updatedAt: now.iso,
    },
    {
      id: 'EDU-002',
      kodePendidik: 'PND-002',
      namaLengkap: 'Rina Marlina, S.Pd',
      jabatan: 'Instruktur Administrasi Perkantoran',
      sesiIds: ['SESI-1', 'SESI-3', 'SESI-4'],
      nomorHp: '081250007711',
      fotoUrl: PORTRAITS[0],
      status: 'Aktif',
      tanggalBergabung: '2025-03-01',
      updatedAt: now.iso,
    },
    {
      id: 'EDU-003',
      kodePendidik: 'PND-003',
      namaLengkap: 'Budi Santoso, S.T',
      jabatan: 'Instruktur Desain & Multimedia',
      sesiIds: ['SESI-2', 'SESI-4', 'SESI-5'],
      nomorHp: '081250006622',
      fotoUrl: PORTRAITS[3],
      status: 'Aktif',
      tanggalBergabung: '2025-05-15',
      updatedAt: now.iso,
    },
  ];

  const educatorAttendance: EducatorAttendanceRecord[] = [
    {
      idAbsensi: 'EABS-SEED-001',
      tanggal: yesterday,
      educatorId: 'EDU-001',
      kodePendidik: 'PND-001',
      namaLengkap: 'Ahmad Fauzi, S.Kom',
      jabatan: 'Pimpinan & Instruktur Utama',
      idSesi: 'SESI-1',
      namaSesi: 'Sesi 1',
      jamMasuk: '07:55:10',
      jamPulang: '10:02:15',
      durasiMenit: 127,
      statusKehadiran: 'Hadir',
      keterangan: '',
      createdAt: `${yesterday}T07:55:10+08:00`,
      updatedAt: `${yesterday}T10:02:15+08:00`,
    },
    {
      idAbsensi: 'EABS-SEED-002',
      tanggal: yesterday,
      educatorId: 'EDU-002',
      kodePendidik: 'PND-002',
      namaLengkap: 'Rina Marlina, S.Pd',
      jabatan: 'Instruktur Administrasi Perkantoran',
      idSesi: 'SESI-3',
      namaSesi: 'Sesi 3',
      jamMasuk: '12:56:00',
      jamPulang: '15:01:20',
      durasiMenit: 125,
      statusKehadiran: 'Hadir',
      keterangan: '',
      createdAt: `${yesterday}T12:56:00+08:00`,
      updatedAt: `${yesterday}T15:01:20+08:00`,
    },
  ];

  return {
    students,
    sessions,
    attendance,
    holidays: [],
    profile,
    notifications: [],
    admins: [],
    announcements,
    educators,
    educatorAttendance,
  };
}
