import React, { useCallback, useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Download, Printer } from 'lucide-react';
import { useWitaClock } from '../hooks/useWitaClock.ts';
import { api } from '../services/api.ts';
import type {
  CourseProfile,
  DailyReportRow,
  MonthlyReportRow,
  ReportType,
  Student,
  StudentDetailReport,
  WeeklyReportRow,
} from '../types/index.ts';
import { StudentAvatar } from '../components/StudentAvatar.tsx';

interface ReportsPageProps {
  profile: CourseProfile | null;
}

export const ReportsPage: React.FC<ReportsPageProps> = ({ profile }) => {
  const clock = useWitaClock();
  const [tab, setTab] = useState<ReportType>('harian');

  const [date, setDate] = useState(() => clock.isoDate);
  const [startDate, setStartDate] = useState(() => {
    const d = new Date(Date.now() - 6 * 86_400_000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(d);
  });
  const [endDate, setEndDate] = useState(() => clock.isoDate);
  const [month, setMonth] = useState(() => clock.isoDate.slice(0, 7));
  const [selectedNis, setSelectedNis] = useState('');
  const [allStudents, setAllStudents] = useState<Student[]>([]);

  const [dailyRows, setDailyRows] = useState<DailyReportRow[]>([]);
  const [weeklyRows, setWeeklyRows] = useState<WeeklyReportRow[]>([]);
  const [monthlyRows, setMonthlyRows] = useState<MonthlyReportRow[]>([]);
  const [studentDetail, setStudentDetail] = useState<StudentDetailReport | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api
      .getAllStudentsBasic()
      .then((res) => {
        setAllStudents(res.items);
        if (!selectedNis && res.items.length > 0) {
          setSelectedNis(res.items[0].nis);
        }
      })
      .catch(() => {});
  }, [selectedNis]);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const query: Record<string, string> = { type: tab };
      if (tab === 'harian') query.date = date;
      if (tab === 'mingguan') {
        query.startDate = startDate;
        query.endDate = endDate;
      }
      if (tab === 'bulanan') query.month = month;
      if (tab === 'peserta' && selectedNis) query.nis = selectedNis;

      const res = await api.getReports(query);
      if (tab === 'harian') setDailyRows(res.rows ?? []);
      if (tab === 'mingguan') setWeeklyRows(res.rows ?? []);
      if (tab === 'bulanan') setMonthlyRows(res.rows ?? []);
      if (tab === 'peserta') setStudentDetail(res.detail ?? null);
    } finally {
      setLoading(false);
    }
  }, [tab, date, startDate, endDate, month, selectedNis]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const reportTitle =
    tab === 'harian'
      ? `Rekap Kehadiran Harian (${date})`
      : tab === 'mingguan'
        ? `Rekap Kehadiran Mingguan (${startDate} s.d. ${endDate})`
        : tab === 'bulanan'
          ? `Rekap Kehadiran Bulanan (${month})`
          : `Rekap Kehadiran Per Peserta Didik`;

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const lembaga = profile?.namaLembaga ?? 'LKP AQILA SA-IJAAN';
    const alamat = profile?.alamat ?? 'Kotabaru, Kalimantan Selatan';

    doc.setFontSize(14);
    doc.setTextColor(98, 38, 10);
    doc.text(lembaga, 14, 18);
    doc.setFontSize(9);
    doc.setTextColor(90, 80, 75);
    doc.text(alamat, 14, 24);
    doc.setDrawColor(98, 38, 10);
    doc.setLineWidth(0.5);
    doc.line(14, 28, 196, 28);

    doc.setFontSize(12);
    doc.setTextColor(31, 22, 18);
    doc.text(reportTitle, 14, 36);
    doc.setFontSize(9);
    doc.text(`Dicetak: ${clock.dateString} · ${clock.timeString} WITA`, 14, 42);

    let head: string[][] = [];
    let body: Array<Array<string | number>> = [];
    let startY = 48;

    if (tab === 'harian') {
      head = [['No', 'Nama Lengkap', 'NIS', 'Sesi', 'Jam Hadir', 'Status']];
      body = dailyRows.map((r) => [r.no, r.nama, r.nis, r.sesi, r.jamHadir, r.status]);
    } else if (tab === 'mingguan') {
      head = [['Nama Lengkap', 'NIS', 'Sesi', 'Hadir', 'Tidak Hadir', 'Persentase']];
      body = weeklyRows.map((r) => [
        r.nama,
        r.nis,
        r.sesi,
        r.jumlahHadir,
        r.jumlahTidakHadir,
        `${r.persentaseKehadiran}%`,
      ]);
    } else if (tab === 'bulanan') {
      head = [['Nama Lengkap', 'NIS', 'Hadir', 'Tidak Hadir', 'Kuota', 'Persentase']];
      body = monthlyRows.map((r) => [
        r.nama,
        r.nis,
        r.jumlahHadir,
        r.jumlahTidakHadir,
        r.kuotaKehadiran,
        `${r.persentaseKehadiran}%`,
      ]);
    } else if (tab === 'peserta' && studentDetail) {
      doc.setFontSize(10);
      doc.text(`Nama: ${studentDetail.student.namaLengkap}`, 14, 49);
      doc.text(`NIS: ${studentDetail.student.nis}   |   Sesi: ${studentDetail.namaSesi}`, 14, 55);
      doc.text(
        `Total Hadir: ${studentDetail.totalKehadiran} / ${studentDetail.student.kuotaKehadiran} (${studentDetail.persentaseKuota}%)`,
        14,
        61,
      );
      startY = 67;
      head = [['No', 'Tanggal', 'Jam Scan (WITA)', 'Sesi', 'Status']];
      body = studentDetail.riwayat.map((r, i) => [
        i + 1,
        r.tanggal,
        r.waktuScan,
        r.namaSesi,
        r.statusKehadiran,
      ]);
    }

    autoTable(doc, {
      startY,
      head,
      body,
      styles: { fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [98, 38, 10], textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: [250, 248, 246] },
    });

    const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120) + 14;
    if (finalY < 260) {
      doc.setFontSize(9);
      doc.text(`Kotabaru, ${clock.dateString}`, 140, finalY);
      doc.text('Mengetahui, Pimpinan Lembaga', 140, finalY + 5);
      doc.text(profile?.namaPimpinan ?? '_______________________', 140, finalY + 24);
    }

    doc.save(`REKAP-${tab.toUpperCase()}-${clock.isoDate}.pdf`);
  };

  return (
    <div className="space-y-5">
      {/* Report Type Tabs & Filters */}
      <div className="bg-white border border-[#E5DBD5] rounded-xl p-4 sm:p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="inline-flex flex-wrap gap-1 p-1 bg-[#F3EBE6] rounded-lg">
            {(
              [
                { id: 'harian', label: 'Harian' },
                { id: 'mingguan', label: 'Mingguan' },
                { id: 'bulanan', label: 'Bulanan' },
                { id: 'peserta', label: 'Per Peserta Didik' },
              ] as Array<{ id: ReportType; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#62260a] text-white'
                    : 'text-[#62260a] hover:bg-white/70'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D8CAC2] text-xs font-semibold text-[#62260a] hover:bg-[#FAF5F2] whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak A4</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#62260a] hover:bg-[#4e1d07] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* Tab-specific Filter Bar */}
        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#EFE7E2]">
          {tab === 'harian' && (
            <div className="flex items-center gap-2">
              <label htmlFor="filter-date" className="text-xs font-semibold text-[#6B584E]">
                Tanggal:
              </label>
              <input
                id="filter-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="px-3 py-1.5 text-sm font-mono border border-[#D8CAC2] rounded-lg"
              />
            </div>
          )}

          {tab === 'mingguan' && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="filter-start" className="text-xs font-semibold text-[#6B584E]">
                  Dari:
                </label>
                <input
                  id="filter-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="px-3 py-1.5 text-sm font-mono border border-[#D8CAC2] rounded-lg"
                />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="filter-end" className="text-xs font-semibold text-[#6B584E]">
                  Sampai:
                </label>
                <input
                  id="filter-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-3 py-1.5 text-sm font-mono border border-[#D8CAC2] rounded-lg"
                />
              </div>
            </div>
          )}

          {tab === 'bulanan' && (
            <div className="flex items-center gap-2">
              <label htmlFor="filter-month" className="text-xs font-semibold text-[#6B584E]">
                Bulan:
              </label>
              <input
                id="filter-month"
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="px-3 py-1.5 text-sm font-mono border border-[#D8CAC2] rounded-lg"
              />
            </div>
          )}

          {tab === 'peserta' && (
            <div className="flex items-center gap-2 w-full max-w-md">
              <label htmlFor="filter-student" className="text-xs font-semibold text-[#6B584E] shrink-0">
                Peserta:
              </label>
              <select
                id="filter-student"
                value={selectedNis}
                onChange={(e) => setSelectedNis(e.target.value)}
                className="flex-1 px-3 py-1.5 text-sm border border-[#D8CAC2] rounded-lg bg-white"
              >
                {allStudents.map((st) => (
                  <option key={st.id} value={st.nis}>
                    {st.nis} — {st.namaLengkap}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Printable A4 Report Document */}
      <div className="print-area bg-white border border-[#E5DBD5] rounded-xl p-6 sm:p-8 space-y-6">
        {/* Official Letterhead */}
        <div className="flex items-center justify-between gap-4 pb-4 border-b-2 border-[#62260a]">
          <div className="flex items-center gap-4">
            <img
              src={profile?.logoUrl || '/assets/aistudio/LOGO_5ccaf27f.jpg'}
              alt="Logo Kursus Aqila"
              className="w-16 h-12 object-contain shrink-0"
              referrerPolicy="no-referrer"
            />
            <div>
              <div className="text-lg font-bold text-[#62260a]">
                {profile?.namaLembaga ?? 'LKP AQILA SA-IJAAN'}
              </div>
              <div className="text-xs text-[#6B584E]">
                {profile?.alamat ?? 'Kotabaru, Kalimantan Selatan'} · Telp: {profile?.nomorHp ?? '—'}
              </div>
            </div>
          </div>
          <div className="text-right text-xs text-[#6B584E]">
            <div className="font-semibold text-[#1F1612]">{reportTitle}</div>
            <div className="mt-0.5">Dicetak: {clock.dateString} · {clock.timeString} WITA</div>
          </div>
        </div>

        {/* Report Body */}
        {loading ? (
          <div className="py-10 text-center text-sm text-[#6B584E]">Menyiapkan laporan...</div>
        ) : (
          <>
            {tab === 'harian' && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAF8F6] border-y border-[#E5DBD5] text-xs font-semibold text-[#62260a]">
                      <th className="px-3 py-2.5">No</th>
                      <th className="px-3 py-2.5">Nama</th>
                      <th className="px-3 py-2.5">NIS</th>
                      <th className="px-3 py-2.5">Sesi</th>
                      <th className="px-3 py-2.5">Jam Hadir</th>
                      <th className="px-3 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE7E2]">
                    {dailyRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center text-[#6B584E]">
                          Tidak ada catatan kehadiran pada tanggal {date}.
                        </td>
                      </tr>
                    ) : (
                      dailyRows.map((r) => (
                        <tr key={`${r.no}-${r.nis}`}>
                          <td className="px-3 py-2.5 font-mono tabular-nums">{r.no}</td>
                          <td className="px-3 py-2.5 font-medium text-[#1F1612]">{r.nama}</td>
                          <td className="px-3 py-2.5 font-mono tabular-nums text-[#62260a]">{r.nis}</td>
                          <td className="px-3 py-2.5">{r.sesi}</td>
                          <td className="px-3 py-2.5 font-mono tabular-nums">{r.jamHadir} WITA</td>
                          <td className="px-3 py-2.5 font-semibold text-[#15803D]">{r.status}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'mingguan' && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAF8F6] border-y border-[#E5DBD5] text-xs font-semibold text-[#62260a]">
                      <th className="px-3 py-2.5">Nama</th>
                      <th className="px-3 py-2.5">NIS</th>
                      <th className="px-3 py-2.5">Sesi</th>
                      <th className="px-3 py-2.5 text-right">Jumlah Hadir</th>
                      <th className="px-3 py-2.5 text-right">Tidak Hadir</th>
                      <th className="px-3 py-2.5 text-right">Persentase</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE7E2]">
                    {weeklyRows.map((r) => (
                      <tr key={r.nis}>
                        <td className="px-3 py-2.5 font-medium text-[#1F1612]">{r.nama}</td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-[#62260a]">{r.nis}</td>
                        <td className="px-3 py-2.5">{r.sesi}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#15803D]">
                          {r.jumlahHadir}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {r.jumlahTidakHadir}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold">
                          {r.persentaseKehadiran}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'bulanan' && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAF8F6] border-y border-[#E5DBD5] text-xs font-semibold text-[#62260a]">
                      <th className="px-3 py-2.5">Nama</th>
                      <th className="px-3 py-2.5">NIS</th>
                      <th className="px-3 py-2.5 text-right">Jumlah Hadir</th>
                      <th className="px-3 py-2.5 text-right">Tidak Hadir</th>
                      <th className="px-3 py-2.5 text-right">Kuota</th>
                      <th className="px-3 py-2.5 text-right">Persentase</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE7E2]">
                    {monthlyRows.map((r) => (
                      <tr key={r.nis}>
                        <td className="px-3 py-2.5 font-medium text-[#1F1612]">{r.nama}</td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-[#62260a]">{r.nis}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#15803D]">
                          {r.jumlahHadir}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {r.jumlahTidakHadir}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {r.kuotaKehadiran}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold">
                          {r.persentaseKehadiran}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'peserta' && studentDetail && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-lg bg-[#FAF8F6] border border-[#E5DBD5]">
                  <div className="flex items-center gap-4">
                    <StudentAvatar
                      src={studentDetail.student.fotoUrl}
                      name={studentDetail.student.namaLengkap}
                      sizeClass="w-16 h-16"
                    />
                    <div>
                      <div className="text-base font-bold text-[#1F1612]">
                        {studentDetail.student.namaLengkap}
                      </div>
                      <div className="text-xs text-[#6B584E] mt-0.5">
                        <span className="font-mono text-[#62260a] font-semibold">
                          {studentDetail.student.nis}
                        </span>
                        <span className="mx-1.5">·</span>
                        <span>{studentDetail.namaSesi}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-6 text-right">
                    <div>
                      <div className="text-xs text-[#6B584E]">Total Kehadiran</div>
                      <div className="text-lg font-bold font-mono text-[#62260a] tabular-nums">
                        {studentDetail.totalKehadiran} / {studentDetail.student.kuotaKehadiran}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[#6B584E]">Capaian Kuota</div>
                      <div className="text-lg font-bold font-mono text-[#15803D] tabular-nums">
                        {studentDetail.persentaseKuota}%
                      </div>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="bg-[#FAF8F6] border-y border-[#E5DBD5] text-xs font-semibold text-[#62260a]">
                        <th className="px-3 py-2.5">No</th>
                        <th className="px-3 py-2.5">Tanggal</th>
                        <th className="px-3 py-2.5">Jam Scan</th>
                        <th className="px-3 py-2.5">Sesi</th>
                        <th className="px-3 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE7E2]">
                      {studentDetail.riwayat.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-6 text-center text-[#6B584E]">
                            Belum ada riwayat kehadiran tercatat.
                          </td>
                        </tr>
                      ) : (
                        studentDetail.riwayat.map((r, i) => (
                          <tr key={r.idAbsensi}>
                            <td className="px-3 py-2.5 font-mono tabular-nums">{i + 1}</td>
                            <td className="px-3 py-2.5 font-mono tabular-nums">{r.tanggal}</td>
                            <td className="px-3 py-2.5 font-mono tabular-nums">{r.waktuScan} WITA</td>
                            <td className="px-3 py-2.5">{r.namaSesi}</td>
                            <td className="px-3 py-2.5 font-semibold text-[#15803D]">
                              {r.statusKehadiran}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* Print Signature Block */}
        <div className="pt-8 flex justify-end">
          <div className="text-center text-xs text-[#1F1612] min-w-[200px]">
            <div>{clock.dateString}</div>
            <div className="mt-0.5 text-[#6B584E]">Mengetahui, Pimpinan Lembaga</div>
            <div className="h-16" />
            <div className="font-bold border-t border-[#1F1612] pt-1">
              {profile?.namaPimpinan ?? 'Pimpinan Kursus Aqila'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
