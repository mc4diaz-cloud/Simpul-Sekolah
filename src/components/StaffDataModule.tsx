import React, { useMemo, useState } from 'react';
import { UserPlus, FileSpreadsheet, MapPin, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { StaffMember, UserRole } from '../types/school';
import {
  calculateAge,
  verifyNIPorNIPPPK,
  buildGoogleAddressLookupUrl,
  sanitizeExternalUrl,
} from '../utils/schoolLogic';
import { exportToExcel } from '../utils/exportEngine';
import { CloudinaryPhotoUploader } from './CloudinaryPhotoUploader';
import { ExcelImportButton } from './ExcelImportButton';
import { parseStaffExcelRows, type ImportedStaffRow } from '../utils/importEngine';
import { ModalSelect } from './ui/ModalSelect';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface StaffDataModuleProps {
  staff: StaffMember[];
  role: UserRole;
  authToken: string;
  onAddStaff: (member: Omit<StaffMember, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteStaff: (id: string) => Promise<void>;
  onImportStaff?: (rows: ImportedStaffRow[]) => Promise<void>;
}

export const StaffDataModule: React.FC<StaffDataModuleProps> = ({
  staff,
  role,
  authToken,
  onAddStaff,
  onDeleteStaff,
  onImportStaff,
}) => {
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [nama, setNama] = useState('');
  const [statusKepegawaian, setStatusKepegawaian] = useState<'PNS' | 'PPPK' | 'GTT' | 'PTT'>('PNS');
  const [nipAtauNipppk, setNipAtauNipppk] = useState('');
  const [nik, setNik] = useState('');
  const [tanggalLahir, setTanggalLahir] = useState('1988-06-15');
  const [jabatan, setJabatan] = useState('Guru Kelas');
  const [pangkatGolongan, setPangkatGolongan] = useState('Penata Muda / III.a');
  const [alamat, setAlamat] = useState('');
  const [email, setEmail] = useState('');
  const [telepon, setTelepon] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<StaffMember | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canEdit = role === 'admin' || role === 'operator';

  const nipCheck = useMemo(
    () => verifyNIPorNIPPPK(nipAtauNipppk, statusKepegawaian),
    [nipAtauNipppk, statusKepegawaian]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter(
      (s) =>
        s.nama.toLowerCase().includes(q) ||
        s.nipAtauNipppk.includes(q) ||
        s.jabatan.toLowerCase().includes(q)
    );
  }, [staff, search]);

  const handleExportExcel = () => {
    const rows = filtered.map((s, idx) => {
      const check = verifyNIPorNIPPPK(s.nipAtauNipppk, s.statusKepegawaian);
      return {
        No: idx + 1,
        Nama_Pegawai: s.nama,
        Status: s.statusKepegawaian,
        NIP_NIPPPK: s.nipAtauNipppk,
        Verifikasi_NIP: check.valid ? `${check.kind} Valid` : 'Perlu Cek',
        NIK: s.nik,
        Jabatan: s.jabatan,
        Pangkat_Golongan: s.pangkatGolongan,
        Tanggal_Lahir: s.tanggalLahir,
        Umur_Otomatis: calculateAge(s.tanggalLahir).label,
        Alamat: s.alamat,
        Email: s.email,
      };
    });
    exportToExcel('Data_Pegawai_PTK', 'Dapodik_Data_Pegawai.xlsx', rows);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    try {
      await onAddStaff({
        nama,
        statusKepegawaian,
        nipAtauNipppk,
        nik,
        nuptk: '',
        jenisKelamin: nipCheck.gender || 'L',
        tempatLahir: 'Denpasar',
        tanggalLahir: nipCheck.birthDate || tanggalLahir,
        jabatan,
        pangkatGolongan,
        tmtPengangkatan: '2023-01-01',
        alamat,
        email,
        telepon,
        photoUrl: photoUrl || undefined,
        pendidikanTerakhir: 'S1',
      });
      setNama('');
      setNipAtauNipppk('');
      setNik('');
      setAlamat('');
      setEmail('');
      setTelepon('');
      setPhotoUrl('');
      setShowForm(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Data Pegawai & PTK (Dapodik)</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Verifikasi otomatis 18-digit NIP PNS & NIPPPK, umur otomatis, pencarian alamat Google, dan ekspor Excel.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, NIP, jabatan..."
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-blue-900"
          />
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-green-700" />
            Ekspor Excel
          </button>
          {canEdit && onImportStaff && (
            <ExcelImportButton
              entityLabel="Data Pegawai & PTK"
              upsertHint="Pegawai dengan NIP/NIPPPK, NIK, atau nama sama akan diperbarui otomatis."
              parseRows={parseStaffExcelRows}
              getPreviewText={(r) => `${r.nama} (${r.statusKepegawaian} · ${r.jabatan})`}
              onConfirmImport={onImportStaff}
            />
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              {showForm ? 'Tutup Formulir' : 'Tambah Pegawai'}
            </button>
          )}
        </div>
      </div>

      {showForm && canEdit && (
        <form onSubmit={handleAdd} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">Input Data Pegawai / Guru</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama & Gelar</label>
              <input
                required
                type="text"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="I Wayan Budiarta, S.Pd."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status Kepegawaian</label>
              <ModalSelect
                modalTitle="Pilih Status Kepegawaian"
                value={statusKepegawaian}
                onChange={(val) => setStatusKepegawaian(val as StaffMember['statusKepegawaian'])}
                options={[
                  { value: 'PNS', label: 'PNS', description: 'Pegawai Negeri Sipil (18 digit NIP).' },
                  { value: 'PPPK', label: 'PPPK', description: 'Pegawai Pemerintah dengan Perjanjian Kerja.' },
                  { value: 'GTT', label: 'GTT (Non-ASN)', description: 'Guru Tidak Tetap.' },
                  { value: 'PTT', label: 'PTT (Non-ASN)', description: 'Pegawai Tidak Tetap.' },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                NIP / NIPPPK (18 Digit Verifikasi Otomatis)
              </label>
              <input
                type="text"
                maxLength={18}
                value={nipAtauNipppk}
                onChange={(e) => setNipAtauNipppk(e.target.value)}
                placeholder="199208202023212005"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              {nipAtauNipppk && (
                <p
                  className={`text-[11px] mt-1 flex items-start gap-1 ${
                    nipCheck.valid ? 'text-green-700' : 'text-red-700'
                  }`}
                >
                  {nipCheck.valid ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span>{nipCheck.message}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Jabatan</label>
              <input
                required
                type="text"
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Lahir</label>
              <input
                type="date"
                value={nipCheck.birthDate || tanggalLahir}
                onChange={(e) => setTanggalLahir(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <p className="text-[11px] font-mono text-blue-900 mt-1">
                Umur: {calculateAge(nipCheck.birthDate || tanggalLahir).label}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pangkat / Golongan</label>
              <input
                type="text"
                value={pangkatGolongan}
                onChange={(e) => setPangkatGolongan(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NIK (16 Digit)</label>
              <input
                type="text"
                maxLength={16}
                value={nik}
                onChange={(e) => setNik(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Google</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Domisili</label>
              <input
                type="text"
                value={alamat}
                onChange={(e) => setAlamat(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="md:col-span-3">
              <CloudinaryPhotoUploader
                authToken={authToken}
                folder="simpul-sekolah/pegawai"
                currentUrl={photoUrl}
                label="Foto Profil Pegawai (Cloudinary)"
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
              {saving ? 'Menyimpan...' : 'Simpan Pegawai'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Nama & Jabatan</th>
                <th className="py-3 px-4">Status · NIP / NIPPPK</th>
                <th className="py-3 px-4">Verifikasi NIP/NIPPPK</th>
                <th className="py-3 px-4">Umur Otomatis</th>
                <th className="py-3 px-4">Alamat & Google</th>
                {canEdit && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((s) => {
                const check = verifyNIPorNIPPPK(s.nipAtauNipppk, s.statusKepegawaian);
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
                            {s.jabatan} · {s.pangkatGolongan}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs font-semibold text-slate-800">{s.statusKepegawaian}</div>
                      <div className="font-mono text-xs text-slate-600">{s.nipAtauNipppk}</div>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div
                        className={`text-xs font-medium ${
                          check.valid ? 'text-green-700' : 'text-red-700'
                        }`}
                      >
                        {check.kind} · {check.appointmentPeriod || 'Non-ASN'}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{check.message}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono text-xs text-slate-700">{s.tanggalLahir}</div>
                      <div className="text-xs font-medium text-blue-900 tabular-nums">{age.label}</div>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="text-xs text-slate-700 truncate">{s.alamat || '-'}</div>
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
                          aria-label={`Hapus pegawai ${s.nama}`}
                          onClick={() => setPendingDelete(s)}
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title="Hapus Data Pegawai?"
        message={
          pendingDelete
            ? `Data pegawai ${pendingDelete.nama} (${pendingDelete.jabatan}) akan dihapus dari database sekolah.`
            : ''
        }
        confirmLabel="Hapus Pegawai"
        busy={deleting}
        onConfirm={async () => {
          if (!pendingDelete) return;
          setDeleting(true);
          try {
            await onDeleteStaff(pendingDelete.id);
            setPendingDelete(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};
