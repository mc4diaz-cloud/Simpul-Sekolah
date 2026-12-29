import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  SlidersHorizontal,
  Users,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { SchoolProfile, Student } from '../types/school';
import { calculateAge } from '../utils/schoolLogic';
import {
  buildStudentSummaryReport,
  detectStudentRegion,
  extractTargetRegionKeyword,
  type JenjangType,
  type StudentSummaryRow,
  type SummaryDimension,
} from '../utils/studentSummary';
import { exportToExcel } from '../utils/exportEngine';
import { ModalSelect } from './ui/ModalSelect';

interface StudentSummaryPanelProps {
  students: Student[];
  school: SchoolProfile;
}

export const StudentSummaryPanel: React.FC<StudentSummaryPanelProps> = ({
  students,
  school,
}) => {
  const defaultRegion = useMemo(
    () => extractTargetRegionKeyword(school.kabupatenKota),
    [school.kabupatenKota]
  );

  const [jenjang, setJenjang] = useState<JenjangType>(school.jenjang || 'SD');
  const [groupBy, setGroupBy] = useState<'tingkat' | 'rombel'>('tingkat');
  const [dimension, setDimension] = useState<SummaryDimension>('umum');
  const [targetRegionKeyword, setTargetRegionKeyword] = useState<string>(defaultRegion);
  const [regionSourceMode, setRegionSourceMode] = useState<'nik_dan_alamat' | 'alamat_saja'>(
    'nik_dan_alamat'
  );

  // Flexible custom filters
  const [customAgeMinStr, setCustomAgeMinStr] = useState<string>('');
  const [customAgeMaxStr, setCustomAgeMaxStr] = useState<string>('');
  const [tingkatFilter, setTingkatFilter] = useState<string>('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'L' | 'P'>('ALL');
  const [regionFilter, setRegionFilter] = useState<'ALL' | 'target' | 'outside'>('ALL');
  const [keywordFilter, setKeywordFilter] = useState<string>('');
  const [includeEmptyStandardGrades, setIncludeEmptyStandardGrades] = useState<boolean>(true);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);

  const customAgeMin =
    customAgeMinStr.trim() !== '' && !Number.isNaN(Number(customAgeMinStr))
      ? Number(customAgeMinStr)
      : undefined;
  const customAgeMax =
    customAgeMaxStr.trim() !== '' && !Number.isNaN(Number(customAgeMaxStr))
      ? Number(customAgeMaxStr)
      : undefined;
  const hasCustomAge = customAgeMin !== undefined && customAgeMax !== undefined;

  const regionLabel = targetRegionKeyword.trim() || defaultRegion;

  const report = useMemo(
    () =>
      buildStudentSummaryReport(students, {
        jenjang,
        groupBy,
        dimension,
        targetRegionKeyword: regionLabel,
        regionSourceMode,
        customAgeMin,
        customAgeMax,
        tingkatFilter,
        genderFilter,
        regionFilter,
        keywordFilter,
        includeEmptyStandardGrades,
      }),
    [
      students,
      jenjang,
      groupBy,
      dimension,
      regionLabel,
      regionSourceMode,
      customAgeMin,
      customAgeMax,
      tingkatFilter,
      genderFilter,
      regionFilter,
      keywordFilter,
      includeEmptyStandardGrades,
    ]
  );

  const selectedRow: StudentSummaryRow | null = useMemo(() => {
    if (!selectedRowKey) return null;
    if (selectedRowKey === 'TOTAL') return report.totals;
    return report.rows.find((r) => r.key === selectedRowKey) || null;
  }, [selectedRowKey, report]);

  const handleResetFilters = () => {
    setJenjang(school.jenjang || 'SD');
    setGroupBy('tingkat');
    setDimension('umum');
    setTargetRegionKeyword(defaultRegion);
    setRegionSourceMode('nik_dan_alamat');
    setCustomAgeMinStr('');
    setCustomAgeMaxStr('');
    setTingkatFilter('ALL');
    setGenderFilter('ALL');
    setRegionFilter('ALL');
    setKeywordFilter('');
    setIncludeEmptyStandardGrades(true);
    setSelectedRowKey(null);
  };

  const handleExportSummaryExcel = () => {
    const mapRow = (r: StudentSummaryRow): Record<string, string | number> => {
      const base: Record<string, string | number> = {
        Tingkat_Kelas: r.label,
        Total_Siswa: r.total,
        Laki_Laki: r.lakiLaki,
        Perempuan: r.perempuan,
      };

      if (dimension === 'umum' || dimension === 'rentang_umur') {
        base.Umur_Termuda_Thn = r.umurMin ?? '-';
        base.Umur_Tertua_Thn = r.umurMax ?? '-';
        base.Rata_Rata_Umur = r.umurRataRata ?? '-';
        for (const b of report.ageBrackets) {
          base[`Umur_${b.label}`] = r.umurBrackets[b.id] || 0;
        }
        if (hasCustomAge) {
          base[`Umur_${Math.min(customAgeMin!, customAgeMax!)}-${Math.max(customAgeMin!, customAgeMax!)}_Thn`] =
            r.customAgeMatchCount;
          base.Umur_Di_Luar_Rentang = r.customAgeOutsideCount;
        }
      }

      if (dimension === 'umum' || dimension === 'wilayah_kk') {
        base[`KK_${regionLabel}`] = r.targetRegionCount;
        base[`Luar_${regionLabel}`] = r.outsideRegionCount;
      }

      if (dimension === 'agama') {
        for (const rel of report.religionKeys) {
          base[`Agama_${rel}`] = r.religionCounts[rel] || 0;
        }
      }

      if (dimension === 'dapodik') {
        base.NISN_Terverifikasi = r.dapodikCounts.Terverifikasi;
        base.Perlu_Verifikasi = r.dapodikCounts['Perlu Verifikasi'];
        base.Sinkron = r.dapodikCounts.Sinkron;
      }

      return base;
    };

    const excelRows = [...report.rows.map(mapRow), mapRow(report.totals)];
    exportToExcel(
      `Rekap_${jenjang}_${dimension}`,
      `Ringkasan_Siswa_${jenjang}_${groupBy}_${dimension}.xlsx`,
      excelRows
    );
  };

  const handleExportDrilldownExcel = (row: StudentSummaryRow) => {
    const excelRows = row.students.map((s, idx) => {
      const reg = detectStudentRegion(s, regionLabel, regionSourceMode);
      const age = calculateAge(s.tanggalLahir);
      return {
        No: idx + 1,
        Nama_Siswa: s.nama,
        NISN: s.nisn,
        NIK: s.nik,
        L_P: s.jenisKelamin,
        Tanggal_Lahir: s.tanggalLahir,
        Umur_Otomatis: age.label,
        Umur_Tahun: age.valid ? age.years : '-',
        Kelas: s.kelas,
        Rombel: s.rombel,
        Agama: s.agama,
        Kategori_Wilayah: reg.label,
        Asal_NIK: reg.nikRegionName,
        Alamat: s.alamat,
      };
    });
    exportToExcel(
      `Siswa_${row.key}`,
      `Daftar_Siswa_${row.key}_${jenjang}.xlsx`,
      excelRows
    );
  };

  const availableGrades = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of report.rows) {
      map.set(r.tingkat, `Tingkat ${r.tingkat}`);
    }
    return Array.from(map.entries());
  }, [report.rows]);

  return (
    <div className="space-y-4">
      {/* Configurator & Dimension Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-blue-900" />
              Ringkasan & Pembuat Rekap per Jenjang, Tingkat, dan Kelas
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Sesuaikan rekap data siswa secara dinamis untuk kebutuhan laporan sekolah (rentang umur, KK {regionLabel} / luar {regionLabel}, agama, atau filter khusus).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={handleExportSummaryExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Ekspor Rekap Excel
            </button>
          </div>
        </div>

        {/* Dimension Preset Tabs */}
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {(
            [
              { id: 'umum', label: 'Ringkasan Umum' },
              { id: 'rentang_umur', label: 'Rentang Umur Siswa' },
              { id: 'wilayah_kk', label: `KK ${regionLabel} vs Luar` },
              { id: 'agama', label: 'Berdasarkan Agama' },
              { id: 'dapodik', label: 'Verifikasi Dapodik' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDimension(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                dimension === tab.id
                  ? 'bg-blue-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Flexible Parameter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          <div>
            <label htmlFor="sum-jenjang" className="block text-[11px] font-medium text-slate-600 mb-1">
              Jenjang & Pengelompokan
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <ModalSelect
                id="sum-jenjang"
                modalTitle="Pilih Jenjang Pendidikan"
                value={jenjang}
                triggerSize="sm"
                onChange={(val) => {
                  setJenjang(val as JenjangType);
                  setTingkatFilter('ALL');
                }}
                options={[
                  { value: 'SD', label: 'SD (1–6)' },
                  { value: 'SMP', label: 'SMP (VII–IX)' },
                  { value: 'SMA', label: 'SMA (X–XII)' },
                  { value: 'SMK', label: 'SMK (X–XII)' },
                ]}
              />
              <ModalSelect
                ariaLabel="Kelompokkan berdasarkan"
                modalTitle="Kelompokkan Data"
                value={groupBy}
                triggerSize="sm"
                onChange={(val) => setGroupBy(val as 'tingkat' | 'rombel')}
                options={[
                  { value: 'tingkat', label: 'Per Tingkat' },
                  { value: 'rombel', label: 'Per Rombel' },
                ]}
              />
            </div>
          </div>

          <div>
            <label htmlFor="sum-region" className="block text-[11px] font-medium text-slate-600 mb-1">
              Acuan KK / Wilayah (mis. Denpasar)
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                id="sum-region"
                type="text"
                value={targetRegionKeyword}
                onChange={(e) => setTargetRegionKeyword(e.target.value)}
                placeholder="Denpasar / Badung / Bali"
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
              />
              <ModalSelect
                ariaLabel="Sumber deteksi wilayah"
                modalTitle="Pilih Sumber Deteksi Wilayah"
                value={regionSourceMode}
                triggerSize="sm"
                onChange={(val) =>
                  setRegionSourceMode(val as 'nik_dan_alamat' | 'alamat_saja')
                }
                options={[
                  {
                    value: 'nik_dan_alamat',
                    label: 'NIK (KK) & Alamat',
                    description: 'Mendeteksi kode wilayah dari NIK dan teks alamat.',
                  },
                  {
                    value: 'alamat_saja',
                    label: 'Alamat Saja',
                    description: 'Hanya mencocokkan kata kunci pada alamat domisili.',
                  },
                ]}
              />
            </div>
          </div>

          <div>
            <label htmlFor="sum-age-min" className="block text-[11px] font-medium text-slate-600 mb-1">
              Rentang Umur Kustom (Tahun)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="sum-age-min"
                type="number"
                min={0}
                max={30}
                value={customAgeMinStr}
                onChange={(e) => setCustomAgeMinStr(e.target.value)}
                placeholder="Min"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
              />
              <span className="text-xs text-slate-500">s.d.</span>
              <input
                id="sum-age-max"
                type="number"
                min={0}
                max={30}
                value={customAgeMaxStr}
                onChange={(e) => setCustomAgeMaxStr(e.target.value)}
                placeholder="Max"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sum-keyword" className="block text-[11px] font-medium text-slate-600 mb-1">
              Filter Data Bebas (Alamat/Agama/Wali)
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                id="sum-keyword"
                type="text"
                value={keywordFilter}
                onChange={(e) => setKeywordFilter(e.target.value)}
                placeholder="Kata kunci..."
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
              />
              <ModalSelect
                ariaLabel="Filter wilayah siswa"
                modalTitle="Pilih Filter Wilayah Siswa"
                value={regionFilter}
                triggerSize="sm"
                onChange={(val) => setRegionFilter(val as 'ALL' | 'target' | 'outside')}
                options={[
                  { value: 'ALL', label: 'Semua Wilayah' },
                  { value: 'target', label: `KK ${regionLabel}` },
                  { value: 'outside', label: `Luar ${regionLabel}` },
                ]}
              />
            </div>
          </div>
        </div>

        {/* Secondary Micro Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1.5">
              <span>Tingkat:</span>
              <div className="w-36">
                <ModalSelect
                  ariaLabel="Filter tingkat kelas"
                  modalTitle="Pilih Filter Tingkat"
                  value={tingkatFilter}
                  triggerSize="sm"
                  onChange={setTingkatFilter}
                  options={[
                    { value: 'ALL', label: 'Semua Tingkat' },
                    ...availableGrades.map(([val, lbl]) => ({ value: val, label: lbl })),
                  ]}
                />
              </div>
            </div>

            <div className="inline-flex items-center gap-1.5">
              <span>Jenis Kelamin:</span>
              <div className="w-44">
                <ModalSelect
                  ariaLabel="Filter jenis kelamin"
                  modalTitle="Pilih Jenis Kelamin"
                  value={genderFilter}
                  triggerSize="sm"
                  onChange={(val) => setGenderFilter(val as 'ALL' | 'L' | 'P')}
                  options={[
                    { value: 'ALL', label: 'Laki-laki & Perempuan' },
                    { value: 'L', label: 'Hanya Laki-laki (L)' },
                    { value: 'P', label: 'Hanya Perempuan (P)' },
                  ]}
                />
              </div>
            </div>

            {groupBy === 'tingkat' && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeEmptyStandardGrades}
                  onChange={(e) => setIncludeEmptyStandardGrades(e.target.checked)}
                />
                <span>Tampilkan seluruh tingkat standar {jenjang}</span>
              </label>
            )}
          </div>

          <div className="font-mono text-xs text-slate-700">
            Menampilkan <strong>{report.filteredTotalStudents}</strong> dari{' '}
            <strong>{students.length}</strong> siswa
          </div>
        </div>
      </div>

      {/* Summary Matrix Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                <th className="py-3 px-4">Tingkat / Kelas</th>
                <th className="py-3 px-3 text-right">Total</th>
                <th className="py-3 px-3 text-right">L</th>
                <th className="py-3 px-3 text-right">P</th>

                {(dimension === 'umum' || dimension === 'rentang_umur') && (
                  <th className="py-3 px-3">Rentang Umur</th>
                )}

                {dimension === 'rentang_umur' && (
                  <>
                    <th className="py-3 px-3 text-right">Rata-rata</th>
                    {report.ageBrackets.map((b) => (
                      <th key={b.id} className="py-3 px-3 text-right whitespace-nowrap">
                        {b.label}
                      </th>
                    ))}
                  </>
                )}

                {hasCustomAge && (
                  <th className="py-3 px-3 text-right bg-blue-50/70 text-blue-950 whitespace-nowrap">
                    Umur {Math.min(customAgeMin!, customAgeMax!)}–{Math.max(customAgeMin!, customAgeMax!)} Thn
                  </th>
                )}

                {(dimension === 'umum' || dimension === 'wilayah_kk') && (
                  <>
                    <th className="py-3 px-3 text-right whitespace-nowrap">
                      KK {regionLabel}
                    </th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">
                      Luar {regionLabel}
                    </th>
                  </>
                )}

                {dimension === 'wilayah_kk' && (
                  <th className="py-3 px-3 text-right whitespace-nowrap">% {regionLabel}</th>
                )}

                {dimension === 'agama' &&
                  (report.religionKeys.length > 0 ? (
                    report.religionKeys.map((rel) => (
                      <th key={rel} className="py-3 px-3 text-right">
                        {rel}
                      </th>
                    ))
                  ) : (
                    <th className="py-3 px-3 text-right">Agama</th>
                  ))}

                {dimension === 'dapodik' && (
                  <>
                    <th className="py-3 px-3 text-right">Terverifikasi</th>
                    <th className="py-3 px-3 text-right">Perlu Verifikasi</th>
                    <th className="py-3 px-3 text-right">Sinkron</th>
                  </>
                )}

                <th className="py-3 px-4 text-right">Detail Siswa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {report.rows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-slate-500">
                    Belum ada data kelas yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                report.rows.map((row) => {
                  const pctRegion =
                    row.total > 0 ? Math.round((row.targetRegionCount / row.total) * 100) : 0;
                  const isSelected = selectedRowKey === row.key;
                  return (
                    <tr
                      key={row.key}
                      className={`hover:bg-slate-50 transition-colors ${
                        isSelected ? 'bg-blue-50/40' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {row.label}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {row.total}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-700 tabular-nums">
                        {row.lakiLaki}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-700 tabular-nums">
                        {row.perempuan}
                      </td>

                      {(dimension === 'umum' || dimension === 'rentang_umur') && (
                        <td className="py-3 px-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {row.umurMin !== null && row.umurMax !== null
                            ? row.umurMin === row.umurMax
                              ? `${row.umurMin} thn`
                              : `${row.umurMin}–${row.umurMax} thn`
                            : '—'}
                        </td>
                      )}

                      {dimension === 'rentang_umur' && (
                        <>
                          <td className="py-3 px-3 text-right font-mono text-xs text-slate-700">
                            {row.umurRataRata !== null ? `${row.umurRataRata} thn` : '—'}
                          </td>
                          {report.ageBrackets.map((b) => (
                            <td
                              key={b.id}
                              className="py-3 px-3 text-right font-mono text-slate-800 tabular-nums"
                            >
                              {row.umurBrackets[b.id] || 0}
                            </td>
                          ))}
                        </>
                      )}

                      {hasCustomAge && (
                        <td className="py-3 px-3 text-right font-mono font-semibold text-blue-900 bg-blue-50/40 tabular-nums">
                          {row.customAgeMatchCount}
                        </td>
                      )}

                      {(dimension === 'umum' || dimension === 'wilayah_kk') && (
                        <>
                          <td className="py-3 px-3 text-right font-mono text-slate-800 tabular-nums">
                            {row.targetRegionCount}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-slate-700 tabular-nums">
                            {row.outsideRegionCount}
                          </td>
                        </>
                      )}

                      {dimension === 'wilayah_kk' && (
                        <td className="py-3 px-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                          {row.total > 0 ? `${pctRegion}%` : '—'}
                        </td>
                      )}

                      {dimension === 'agama' &&
                        (report.religionKeys.length > 0 ? (
                          report.religionKeys.map((rel) => (
                            <td
                              key={rel}
                              className="py-3 px-3 text-right font-mono text-slate-800 tabular-nums"
                            >
                              {row.religionCounts[rel] || 0}
                            </td>
                          ))
                        ) : (
                          <td className="py-3 px-3 text-right font-mono text-slate-500">0</td>
                        ))}

                      {dimension === 'dapodik' && (
                        <>
                          <td className="py-3 px-3 text-right font-mono text-green-700 tabular-nums">
                            {row.dapodikCounts.Terverifikasi}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-amber-700 tabular-nums">
                            {row.dapodikCounts['Perlu Verifikasi']}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-blue-900 tabular-nums">
                            {row.dapodikCounts.Sinkron}
                          </td>
                        </>
                      )}

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={row.total === 0}
                          onClick={() =>
                            setSelectedRowKey(isSelected ? null : row.key)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-300 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          <Users className="w-3 h-3" />
                          <span>Lihat ({row.total})</span>
                          {isSelected ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 text-sm font-bold text-slate-900">
                <td className="py-3 px-4">{report.totals.label}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {report.totals.total}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {report.totals.lakiLaki}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {report.totals.perempuan}
                </td>

                {(dimension === 'umum' || dimension === 'rentang_umur') && (
                  <td className="py-3 px-3 font-mono text-xs whitespace-nowrap">
                    {report.totals.umurMin !== null && report.totals.umurMax !== null
                      ? `${report.totals.umurMin}–${report.totals.umurMax} thn`
                      : '—'}
                  </td>
                )}

                {dimension === 'rentang_umur' && (
                  <>
                    <td className="py-3 px-3 text-right font-mono text-xs">
                      {report.totals.umurRataRata !== null
                        ? `${report.totals.umurRataRata} thn`
                        : '—'}
                    </td>
                    {report.ageBrackets.map((b) => (
                      <td key={b.id} className="py-3 px-3 text-right font-mono tabular-nums">
                        {report.totals.umurBrackets[b.id] || 0}
                      </td>
                    ))}
                  </>
                )}

                {hasCustomAge && (
                  <td className="py-3 px-3 text-right font-mono text-blue-900 bg-blue-50/70 tabular-nums">
                    {report.totals.customAgeMatchCount}
                  </td>
                )}

                {(dimension === 'umum' || dimension === 'wilayah_kk') && (
                  <>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {report.totals.targetRegionCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {report.totals.outsideRegionCount}
                    </td>
                  </>
                )}

                {dimension === 'wilayah_kk' && (
                  <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                    {report.totals.total > 0
                      ? `${Math.round((report.totals.targetRegionCount / report.totals.total) * 100)}%`
                      : '—'}
                  </td>
                )}

                {dimension === 'agama' &&
                  (report.religionKeys.length > 0 ? (
                    report.religionKeys.map((rel) => (
                      <td key={rel} className="py-3 px-3 text-right font-mono tabular-nums">
                        {report.totals.religionCounts[rel] || 0}
                      </td>
                    ))
                  ) : (
                    <td className="py-3 px-3 text-right font-mono">0</td>
                  ))}

                {dimension === 'dapodik' && (
                  <>
                    <td className="py-3 px-3 text-right font-mono text-green-700 tabular-nums">
                      {report.totals.dapodikCounts.Terverifikasi}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-amber-700 tabular-nums">
                      {report.totals.dapodikCounts['Perlu Verifikasi']}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-blue-900 tabular-nums">
                      {report.totals.dapodikCounts.Sinkron}
                    </td>
                  </>
                )}

                <td className="py-3 px-4 text-right">
                  <button
                    type="button"
                    disabled={report.totals.total === 0}
                    onClick={() =>
                      setSelectedRowKey(selectedRowKey === 'TOTAL' ? null : 'TOTAL')
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-300 bg-white rounded text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    Semua ({report.totals.total})
                  </button>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Row Drilldown Panel */}
      {selectedRow && selectedRow.students.length > 0 && (
        <div className="bg-white border border-blue-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                Daftar Siswa — {selectedRow.label} ({selectedRow.students.length} siswa)
              </h4>
              <p className="text-xs text-slate-600">
                Menampilkan rincian umur otomatis, deteksi wilayah KK dari NIK, dan alamat sesuai filter aktif.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleExportDrilldownExcel(selectedRow)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-green-700" />
              Ekspor Daftar Siswa Ini (.xlsx)
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                  <th className="py-2 px-3">Nama Siswa</th>
                  <th className="py-2 px-3">L/P</th>
                  <th className="py-2 px-3">Rombel</th>
                  <th className="py-2 px-3">Umur Otomatis</th>
                  <th className="py-2 px-3">Asal KK / Wilayah</th>
                  <th className="py-2 px-3">Agama</th>
                  <th className="py-2 px-3">Alamat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedRow.students.map((s) => {
                  const age = calculateAge(s.tanggalLahir);
                  const reg = detectStudentRegion(s, regionLabel, regionSourceMode);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-medium text-slate-900">
                        {s.nama}
                        <div className="font-mono text-[10px] text-slate-500">NISN: {s.nisn}</div>
                      </td>
                      <td className="py-2 px-3 font-mono">{s.jenisKelamin}</td>
                      <td className="py-2 px-3 font-mono">{s.rombel}</td>
                      <td className="py-2 px-3 font-mono text-blue-900">{age.label}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-block font-medium ${
                            reg.isTargetRegion ? 'text-green-700' : 'text-amber-700'
                          }`}
                        >
                          {reg.label}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-700">{s.agama}</td>
                      <td className="py-2 px-3 text-slate-600 max-w-xs truncate">{s.alamat}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
