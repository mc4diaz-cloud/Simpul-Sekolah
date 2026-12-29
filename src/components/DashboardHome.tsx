import React, { useMemo } from 'react';
import { Users, UserCheck, FileSignature, Wallet, Bell, ArrowRight, ShieldCheck, BarChart3 } from 'lucide-react';
import type { SchoolDatabaseSnapshot, UserRole } from '../types/school';
import { calculateFinanceSummary, formatRupiah } from '../utils/schoolLogic';
import { buildStudentSummaryReport, extractTargetRegionKeyword } from '../utils/studentSummary';

interface DashboardHomeProps {
  data: SchoolDatabaseSnapshot;
  role: UserRole;
  onNavigate: (tab: string) => void;
  onOpenStudentSummary?: () => void;
}

export const DashboardHome: React.FC<DashboardHomeProps> = ({
  data,
  role,
  onNavigate,
  onOpenStudentSummary,
}) => {
  const pendingLetters = data.letters.filter((l) => l.status === 'Menunggu Persetujuan');
  const financeSummary = calculateFinanceSummary(data.finance);
  const regionKeyword = useMemo(
    () => extractTargetRegionKeyword(data.school.kabupatenKota),
    [data.school.kabupatenKota]
  );
  const gradeOverview = useMemo(
    () =>
      buildStudentSummaryReport(data.students, {
        jenjang: data.school.jenjang || 'SD',
        groupBy: 'tingkat',
        dimension: 'umum',
        targetRegionKeyword: regionKeyword,
        regionSourceMode: 'nik_dan_alamat',
        includeEmptyStandardGrades: true,
      }),
    [data.students, data.school.jenjang, regionKeyword]
  );

  const metrics = [
    {
      label: 'Peserta Didik Terdaftar',
      value: String(data.students.length),
      sub: `${data.students.filter((s) => s.statusDapodik === 'Terverifikasi').length} NISN terverifikasi`,
      icon: Users,
      target: 'siswa',
    },
    {
      label: 'Pendidik & Tenaga Kependidikan',
      value: String(data.staff.length),
      sub: `${data.staff.filter((s) => s.statusKepegawaian === 'PNS' || s.statusKepegawaian === 'PPPK').length} ASN (NIP/NIPPPK)`,
      icon: UserCheck,
      target: 'pegawai',
    },
    {
      label: 'Menunggu Persetujuan Surat',
      value: String(pendingLetters.length),
      sub: `${data.letters.length} total arsip surat masuk & keluar`,
      icon: FileSignature,
      target: 'surat',
    },
    {
      label: 'Saldo Kas Sekolah (BOS/Komite)',
      value: formatRupiah(financeSummary.saldoAkhir),
      sub: `${data.finance.length} transaksi tercatat`,
      icon: Wallet,
      target: 'keuangan',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Compact Header Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 print-row print-avoid-break">
        <div>
          <p className="text-xs font-medium text-slate-500">
            NPSN {data.school.npsn} · {data.school.kabupatenKota}, {data.school.provinsi}
          </p>
          <h2 className="text-xl font-bold text-slate-900 mt-1">{data.school.namaSekolah}</h2>
          <p className="text-sm text-slate-600 mt-1">
            Kepala Sekolah: {data.school.kepalaSekolah} · Akreditasi {data.school.akreditasi}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 no-print">
          <button
            type="button"
            onClick={() => onNavigate('surat')}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            Buat Surat Dinas
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('siswa')}
            className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            Cek Data Siswa
          </button>
        </div>
      </div>

      {/* 4-column Single-Elevation KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 print-grid-4 print-avoid-break">
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <button
              key={m.label}
              type="button"
              onClick={() => onNavigate(m.target)}
              className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-blue-900/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-slate-500 mb-3">
                <span className="text-xs font-medium">{m.label}</span>
                <Icon className="w-4 h-4 text-blue-900" />
              </div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {m.value}
              </div>
              <div className="text-xs text-slate-500 mt-1.5">{m.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Two-Column Clean Operational View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 print-grid-12">
        {/* Pending Letter Approvals Notification Panel */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 print-col-7 print-avoid-break">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600" />
              Notifikasi Persetujuan Surat
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('surat')}
              className="text-xs font-medium text-blue-900 hover:underline cursor-pointer"
            >
              Buka Semua Surat
            </button>
          </div>

          {pendingLetters.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
              Seluruh surat dinas telah ditinjau dan disetujui.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingLetters.map((letter) => (
                <div key={letter.id} className="py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-slate-500">
                      {letter.nomorSurat} · {letter.tanggalSurat} · {letter.kopStyle === 'aksara_bali' ? 'Kop Aksara Bali' : 'Kop Biasa'}
                    </div>
                    <p className="text-sm font-medium text-slate-900 truncate mt-0.5">
                      {letter.perihal}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tujuan: {letter.tujuanAtauPengirim}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('surat')}
                    className="px-3 py-1.5 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded-lg hover:bg-amber-100 shrink-0 cursor-pointer"
                  >
                    Tinjau
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Security & Recent Activity Feed */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 print-col-5 print-avoid-break">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-green-700" />
              Ringkasan Audit Keamanan
            </h3>
            {role === 'admin' && (
              <button
                type="button"
                onClick={() => onNavigate('monitor')}
                className="text-xs font-medium text-blue-900 hover:underline cursor-pointer"
              >
                Monitor Real-Time
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {data.auditLogs.slice(0, 5).map((log) => (
              <div key={log.id} className="py-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-900">{log.action}</span>
                  <span
                    className={`font-mono ${
                      log.status === 'BLOCKED'
                        ? 'text-red-700'
                        : log.status === 'ALERT'
                        ? 'text-amber-700'
                        : 'text-green-700'
                    }`}
                  >
                    {log.status}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">{log.detail}</p>
                <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                  {log.userEmail} · {new Date(log.timestamp).toLocaleString('id-ID')}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Ringkasan Umum per Tingkat & Jenjang */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-900" />
              Ringkasan Umum Siswa per Tingkat ({data.school.jenjang})
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Gambaran cepat jumlah siswa, L/P, rentang umur, dan sebaran KK {regionKeyword} vs luar {regionKeyword} di setiap tingkat kelas.
            </p>
          </div>
          <button
            type="button"
            onClick={() => (onOpenStudentSummary ? onOpenStudentSummary() : onNavigate('siswa'))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            Sesuaikan & Buat Rekap
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Smartphone Summary Cards */}
        <div className="md:hidden space-y-2 print-mobile-only">
          {gradeOverview.rows.map((row) => (
            <div key={row.key} className="border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">{row.label}</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {row.total} siswa
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-600 bg-slate-50 rounded p-2">
                <span>L: <strong className="font-mono text-slate-900">{row.lakiLaki}</strong></span>
                <span>P: <strong className="font-mono text-slate-900">{row.perempuan}</strong></span>
                <span>
                  Umur:{' '}
                  <strong className="font-mono text-slate-900">
                    {row.umurMin !== null && row.umurMax !== null
                      ? row.umurMin === row.umurMax
                        ? `${row.umurMin} thn`
                        : `${row.umurMin}–${row.umurMax}`
                      : '—'}
                  </strong>
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-600">
                <span>KK {regionKeyword}: <strong className="font-mono text-slate-900">{row.targetRegionCount}</strong></span>
                <span>Luar {regionKeyword}: <strong className="font-mono text-slate-900">{row.outsideRegionCount}</strong></span>
              </div>
            </div>
          ))}
          <div className="border border-slate-300 bg-slate-50 rounded-lg p-3 flex items-center justify-between text-xs font-bold text-slate-900">
            <span>{gradeOverview.totals.label}</span>
            <span className="font-mono tabular-nums">
              {gradeOverview.totals.total} (L:{gradeOverview.totals.lakiLaki} / P:{gradeOverview.totals.perempuan})
            </span>
          </div>
        </div>

        {/* Desktop & Tablet Table */}
        <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-lg print-desktop-only">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                <th className="py-2.5 px-4">Tingkat / Kelas</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 px-3 text-right">L</th>
                <th className="py-2.5 px-3 text-right">P</th>
                <th className="py-2.5 px-3">Rentang Umur</th>
                <th className="py-2.5 px-3 text-right">KK {regionKeyword}</th>
                <th className="py-2.5 px-4 text-right">Luar {regionKeyword}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {gradeOverview.rows.map((row) => (
                <tr key={row.key} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-semibold text-slate-900">{row.label}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                    {row.total}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums">
                    {row.lakiLaki}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums">
                    {row.perempuan}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-700">
                    {row.umurMin !== null && row.umurMax !== null
                      ? row.umurMin === row.umurMax
                        ? `${row.umurMin} thn`
                        : `${row.umurMin}–${row.umurMax} thn`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-800 tabular-nums">
                    {row.targetRegionCount}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-slate-700 tabular-nums">
                    {row.outsideRegionCount}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900">
                <td className="py-2.5 px-4">{gradeOverview.totals.label}</td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                  {gradeOverview.totals.total}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                  {gradeOverview.totals.lakiLaki}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                  {gradeOverview.totals.perempuan}
                </td>
                <td className="py-2.5 px-3 font-mono">
                  {gradeOverview.totals.umurMin !== null && gradeOverview.totals.umurMax !== null
                    ? `${gradeOverview.totals.umurMin}–${gradeOverview.totals.umurMax} thn`
                    : '—'}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                  {gradeOverview.totals.targetRegionCount}
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                  {gradeOverview.totals.outsideRegionCount}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
