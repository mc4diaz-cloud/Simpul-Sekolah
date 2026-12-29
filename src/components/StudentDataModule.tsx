import React, { useMemo, useState } from 'react';
import { UserPlus, FileSpreadsheet, MapPin, Trash2, CheckCircle2, AlertTriangle, Lock, BarChart3, List } from 'lucide-react';
import type { SchoolProfile, Student, UserRole } from '../types/school';
import {
  calculateAge,
  verifyNISN,
  verifyNIK,
  buildGoogleAddressLookupUrl,
  sanitizeExternalUrl,
} from '../utils/schoolLogic';
import { exportToExcel } from '../utils/exportEngine';
import { CloudinaryPhotoUploader } from './CloudinaryPhotoUploader';
import { StudentSummaryPanel } from './StudentSummaryPanel';
import { ExcelImportButton } from './ExcelImportButton';
import { parseStudentExcelRows, type ImportedStudentRow } from '../utils/importEngine';
import { ModalSelect } from './ui/ModalSelect';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface StudentDataModuleProps {
  students: Student[];
  school: SchoolProfile;
  role: UserRole;
  authToken: string;
  activeSubTab?: 'list' | 'summary';
  onSubTabChange?: (tab: 'list' | 'summary') => void;
  onAddStudent: (student: Omit<Student, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteStudent: (id: string) => Promise<void>;
  onImportStudents?: (rows: ImportedStudentRow[]) => Promise<void>;
  onRequestSensitiveAccess?: (params: {
    module: string;
    targetId: string;
    targetLabel: string;
    summary: string;
  }) => Promise<void>;
}

export const StudentDataModule: React.FC<StudentDataModuleProps> = ({
  students,
  school,
  role,
  authToken,
  activeSubTab,
  onSubTabChange,
  onAddStudent,
  onDeleteStudent,
  onImportStudents,
  onRequestSensitiveAccess,
}) => {
  const [localSubTab, setLocalSubTab] = useState<'list' | 'summary'>('list');
  const currentTab = activeSubTab ?? localSubTab;
  const setCurrentTab = (tab: 'list' | 'summary') => {
    setLocalSubTab(tab);
    onSubTabChange?.(tab);
  };

  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [nama, setNama] = useState('');
  const [nisn, setNisn] = useState('');
  const [nik, setNik] = useState('');
  const [jenisKelamin, setJenisKelamin] = useState<'L' | 'P'>('L');
  const [tempatLahir, setTempatLahir] = useState('Denpasar');
  const [tanggalLahir, setTanggalLahir] = useState('2015-05-14');
  const [agama, setAgama] = useState('Hindu');
  const [kelas, setKelas] = useState('5');
  const [rombel, setRombel] = useState('5A');
  const [alamat, setAlamat] = useState('');
  const [namaWali, setNamaWali] = useState('');
  const [teleponWali, setTeleponWali] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Student | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canEdit = true;
  const isAdmin = role === 'admin';

  const nisnCheck = useMemo(() => verifyNISN(nisn, tanggalLahir), [nisn, tanggalLahir]);
  const nikCheck = useMemo(() => verifyNIK(nik), [nik]);
  const ageCheck = useMemo(() => calculateAge(tanggalLahir), [tanggalLahir]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.nama.toLowerCase().includes(q) ||
        s.nisn.includes(q) ||
        s.nik.includes(q) ||
        s.rombel.toLowerCase().includes(q)
    );
  }, [students, search]);

  const handleExportExcel = () => {
    const rows = filtered.map((s, idx) => ({
      No: idx + 1,
      Nama_Siswa: s.nama,
      NISN: s.nisn,
      NIK: s.nik,
      L_P: s.jenisKelamin,
      Tempat_Lahir: s.tempatLahir,
      Tanggal_Lahir: s.tanggalLahir,
      Umur_Otomatis: calculateAge(s.tanggalLahir).label,
      Kelas: s.kelas,
      Rombel: s.rombel,
      Alamat: s.alamat,
      Nama_Wali: s.namaWali,
      Telepon_Wali: s.teleponWali,
      Status_NISN: verifyNISN(s.nisn, s.tanggalLahir).status,
    }));
    exportToExcel('Data_Siswa_Dapodik', 'Dapodik_Data_Siswa.xlsx', rows);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    try {
      await onAddStudent({
        nama,
        nisn,
        nik,
        jenisKelamin,
        tempatLahir,
        tanggalLahir,
        agama,
        kelas,
        rombel,
        alamat,
        namaWali,
        teleponWali,
        photoUrl: photoUrl || undefined,
        statusDapodik: nisnCheck.valid ? 'Terverifikasi' : 'Perlu Verifikasi',
      });
      setNama('');
      setNisn('');
      setNik('');
      setAlamat('');
      setNamaWali('');
      setTeleponWali('');
      setPhotoUrl('');
      setShowForm(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation between Daftar Siswa and Ringkasan Umum */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 no-print">
        <button
          type="button"
          onClick={() => setCurrentTab('list')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
            currentTab === 'list'
              ? 'bg-blue-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <List className="w-4 h-4" />
          Daftar Siswa ({students.length})
        </button>
        <button
          type="button"
          onClick={() => setCurrentTab('summary')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
            currentTab === 'summary'
              ? 'bg-blue-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          Ringkasan per Tingkat & Kelas
        </button>
      </div>

      {currentTab === 'summary' ? (
        <StudentSummaryPanel students={students} school={school} />
      ) : (
        <>
          {/* Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Data Pokok Siswa (Dapodik)</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Hitung umur otomatis, verifikasi NISN & NIK, pencarian alamat Google Maps, dan ekspor Excel.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, NISN, NIK..."
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg w-full sm:w-56 focus:outline-none focus:ring-2 focus:ring-blue-900"
              />
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-green-700" />
                Ekspor Excel
              </button>
              {canEdit && onImportStudents && (
                <ExcelImportButton
                  entityLabel="Data Siswa (Dapodik)"
                  upsertHint="Siswa dengan NISN atau NIK yang sama akan diperbarui otomatis; baris baru akan ditambahkan."
                  parseRows={parseStudentExcelRows}
                  getPreviewText={(r) => `${r.nama} (NISN: ${r.nisn}, Rombel: ${r.rombel})`}
                  onConfirmImport={onImportStudents}
                />
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setShowForm((v) => !v)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4" />
                  {showForm ? 'Tutup Formulir' : 'Tambah Siswa'}
                </button>
              )}
            </div>
          </div>

      {/* Add Form with Real-Time Verification */}
      {showForm && canEdit && (
        <form
          onSubmit={handleAdd}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">Input Data Siswa Baru</h3>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <Lock className="w-3.5 h-3.5 text-blue-900" />
              PII terenkripsi AES-256-GCM
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap</label>
              <input
                required
                type="text"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="Contoh: I Made Pratama"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                NISN (10 Digit Otomatis Verifikasi)
              </label>
              <input
                required
                type="text"
                maxLength={10}
                value={nisn}
                onChange={(e) => setNisn(e.target.value)}
                placeholder="0154829103"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              {nisn && (
                <p
                  className={`text-[11px] mt-1 flex items-center gap-1 ${
                    nisnCheck.valid ? 'text-green-700' : 'text-amber-700'
                  }`}
                >
                  {nisnCheck.valid ? (
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                  )}
                  <span>{nisnCheck.message}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                NIK (16 Digit + Deteksi Wilayah)
              </label>
              <input
                required
                type="text"
                maxLength={16}
                value={nik}
                onChange={(e) => setNik(e.target.value)}
                placeholder="5171011405150001"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              {nik && (
                <p className={`text-[11px] mt-1 ${nikCheck.valid ? 'text-green-700' : 'text-red-700'}`}>
                  {nikCheck.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Lahir (Umur Otomatis)
              </label>
              <input
                required
                type="date"
                value={tanggalLahir}
                onChange={(e) => setTanggalLahir(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <p className="text-[11px] text-blue-900 font-mono mt-1">
                Umur otomatis: {ageCheck.label}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Jenis Kelamin</label>
                <ModalSelect
                  modalTitle="Pilih Jenis Kelamin"
                  value={jenisKelamin}
                  onChange={(val) => setJenisKelamin(val as 'L' | 'P')}
                  options={[
                    { value: 'L', label: 'Laki-laki' },
                    { value: 'P', label: 'Perempuan' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Rombel</label>
                <input
                  type="text"
                  value={rombel}
                  onChange={(e) => {
                    setRombel(e.target.value);
                    setKelas(e.target.value.replace(/\D/g, '') || '1');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tempat Lahir & Agama</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={tempatLahir}
                  onChange={(e) => setTempatLahir(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={agama}
                  onChange={(e) => setAgama(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Domisili</label>
              <div className="flex gap-2">
                <input
                  required
                  type="text"
                  value={alamat}
                  onChange={(e) => setAlamat(e.target.value)}
                  placeholder="Jl. Raya Puputan, Denpasar"
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                {alamat && (
                  <a
                    href={sanitizeExternalUrl(buildGoogleAddressLookupUrl(alamat, nik).mapsUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <MapPin className="w-3.5 h-3.5 text-blue-900" />
                    Cek di Google
                  </a>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Wali & Telepon</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={namaWali}
                  onChange={(e) => setNamaWali(e.target.value)}
                  placeholder="Nama Wali"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={teleponWali}
                  onChange={(e) => setTeleponWali(e.target.value)}
                  placeholder="0812..."
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <CloudinaryPhotoUploader
                authToken={authToken}
                folder="simpul-sekolah/siswa"
                currentUrl={photoUrl}
                label="Pas Foto Siswa (Cloudinary)"
                onUploaded={setPhotoUrl}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Data Siswa'}
            </button>
          </div>
        </form>
      )}

      {/* Table (Desktop/Tablet & Print) + Cards (Smartphone) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Smartphone Card List */}
        <div className="md:hidden divide-y divide-slate-100 print-mobile-only">
          {filtered.length === 0 ? (
            <div className="py-8 px-4 text-center text-sm text-slate-500">
              Tidak ada data siswa yang cocok.
            </div>
          ) : (
            filtered.map((s) => {
              const vNisn = verifyNISN(s.nisn, s.tanggalLahir);
              const age = calculateAge(s.tanggalLahir);
              const lookup = buildGoogleAddressLookupUrl(s.alamat, s.nik);
              return (
                <div key={s.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {s.photoUrl && sanitizeExternalUrl(s.photoUrl) !== '#' ? (
                        <img
                          src={sanitizeExternalUrl(s.photoUrl)}
                          alt={`Foto ${s.nama}`}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-semibold text-slate-600 shrink-0">
                          {s.nama.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 truncate">{s.nama}</div>
                        <div className="text-xs text-slate-500">
                          {s.rombel} · {s.jenisKelamin === 'L' ? 'Laki-laki' : 'Perempuan'} · {age.label}
                        </div>
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={`Hapus siswa ${s.nama}`}
                        onClick={() => setPendingDelete(s)}
                        className="p-2 -mr-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                    <div>
                      <span className="block text-[10px] text-slate-500">NISN</span>
                      <span className="font-mono text-slate-900">{s.nisn}</span>
                      <span className={`block text-[10px] font-medium ${vNisn.valid ? 'text-green-700' : 'text-amber-700'}`}>
                        {vNisn.status}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-500">NIK</span>
                      <span className="font-mono text-slate-800">{s.nik || '-'}</span>
                      {!isAdmin && s.nik?.includes('•') && onRequestSensitiveAccess && (
                        <button
                          type="button"
                          onClick={() =>
                            onRequestSensitiveAccess({
                              module: 'Data Siswa',
                              targetId: s.id,
                              targetLabel: `${s.nama} (NISN ${s.nisn})`,
                              summary: `Meminta izin membuka NIK lengkap siswa ${s.nama}.`,
                            })
                          }
                          className="block mt-0.5 text-[10px] font-medium text-blue-900 hover:underline cursor-pointer"
                        >
                          Minta Akses
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600 truncate">{s.alamat || '-'}</span>
                    <a
                      href={sanitizeExternalUrl(lookup.mapsUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-900 hover:underline shrink-0"
                    >
                      <MapPin className="w-3 h-3" />
                      Peta
                    </a>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop & Tablet Table */}
        <div className="hidden md:block overflow-x-auto print-desktop-only">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Nama Siswa</th>
                <th className="py-3 px-4">NISN & Verifikasi</th>
                <th className="py-3 px-4">NIK</th>
                <th className="py-3 px-4">Tgl Lahir & Umur</th>
                <th className="py-3 px-4">Rombel</th>
                <th className="py-3 px-4">Alamat & Google</th>
                {canEdit && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Tidak ada data siswa yang cocok.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const vNisn = verifyNISN(s.nisn, s.tanggalLahir);
                  const age = calculateAge(s.tanggalLahir);
                  const lookup = buildGoogleAddressLookupUrl(s.alamat, s.nik);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {s.photoUrl && sanitizeExternalUrl(s.photoUrl) !== '#' ? (
                            <img
                              src={sanitizeExternalUrl(s.photoUrl)}
                              alt={`Foto ${s.nama}`}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-semibold text-slate-600 shrink-0">
                              {s.nama.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div className="font-medium text-slate-900">{s.nama}</div>
                            <div className="text-xs text-slate-500">
                              {s.jenisKelamin === 'L' ? 'Laki-laki' : 'Perempuan'} · {s.agama} · Wali: {s.namaWali || '-'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs text-slate-900">{s.nisn}</div>
                        <div
                          className={`text-[11px] font-medium ${
                            vNisn.valid ? 'text-green-700' : 'text-amber-700'
                          }`}
                        >
                          {vNisn.status}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">
                        <div>{s.nik || '-'}</div>
                        {!isAdmin && s.nik?.includes('•') && onRequestSensitiveAccess && (
                          <button
                            type="button"
                            onClick={() =>
                              onRequestSensitiveAccess({
                                module: 'Data Siswa',
                                targetId: s.id,
                                targetLabel: `${s.nama} (NISN ${s.nisn})`,
                                summary: `Meminta izin membuka NIK lengkap siswa ${s.nama}.`,
                              })
                            }
                            className="mt-0.5 font-sans text-[11px] font-medium text-blue-900 hover:underline cursor-pointer"
                          >
                            Minta Akses
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs text-slate-700">{s.tanggalLahir}</div>
                        <div className="text-xs font-medium text-blue-900 tabular-nums">{age.label}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-800">{s.rombel}</td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="text-xs text-slate-700 truncate">{s.alamat}</div>
                        <a
                          href={sanitizeExternalUrl(lookup.mapsUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-900 hover:underline mt-0.5"
                        >
                          <MapPin className="w-3 h-3" />
                          Cari Alamat di Google
                        </a>
                      </td>
                      {canEdit && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            aria-label={`Hapus siswa ${s.nama}`}
                            onClick={() => setPendingDelete(s)}
                            className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={isAdmin ? 'Hapus Data Siswa?' : 'Ajukan Penghapusan Data Siswa?'}
        message={
          pendingDelete
            ? isAdmin
              ? `Data siswa ${pendingDelete.nama} (NISN ${pendingDelete.nisn}) akan dihapus dari database sekolah.`
              : `Usulan penghapusan data siswa ${pendingDelete.nama} (NISN ${pendingDelete.nisn}) akan dikirim ke Admin / Kepala Sekolah untuk persetujuan.`
            : ''
        }
        confirmLabel={isAdmin ? 'Hapus Siswa' : 'Ajukan Penghapusan'}
        busy={deleting}
        onConfirm={async () => {
          if (!pendingDelete) return;
          setDeleting(true);
          try {
            await onDeleteStudent(pendingDelete.id);
            setPendingDelete(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};
