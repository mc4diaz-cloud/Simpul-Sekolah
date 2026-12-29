import React, { useMemo, useState } from 'react';
import { Building2, Save, CheckCircle2, Download, Shield, Copy, Check } from 'lucide-react';
import type { SchoolProfile, UserRole } from '../types/school';
import { CloudinaryPhotoUploader } from './CloudinaryPhotoUploader';
import { buildSchoolKopData, isSafeEmblemUrl } from '../utils/aksaraBali';
import {
  extractSequenceFromLetterNumber,
  generateOfficialLetterNumber,
} from '../utils/schoolLogic';
import {
  runAutoDownloadOnFirstAccess,
  type GitHubAutoDownloadRecord,
  type GitHubReleaseAssetInfo,
} from '../utils/githubAssetSync';

interface SchoolDataModuleProps {
  school: SchoolProfile;
  schoolId?: string;
  role: UserRole;
  authToken: string;
  githubSyncStatus?: {
    info: GitHubReleaseAssetInfo | null;
    record: GitHubAutoDownloadRecord | null;
  };
  onGitHubSyncUpdated?: (next: {
    info: GitHubReleaseAssetInfo | null;
    record: GitHubAutoDownloadRecord | null;
  }) => void;
  onSaveSchool: (updated: SchoolProfile) => Promise<void>;
}

export const SchoolDataModule: React.FC<SchoolDataModuleProps> = ({
  school,
  schoolId = 'primary',
  role,
  authToken,
  githubSyncStatus,
  onGitHubSyncUpdated,
  onSaveSchool,
}) => {
  const [form, setForm] = useState<SchoolProfile>({
    ...school,
    showAksaraBali: school.showAksaraBali !== false,
    logoDinasUrl: school.logoDinasUrl || '',
    faksimile: school.faksimile || '',
    nomorUrutSuratTerakhir: school.nomorUrutSuratTerakhir ?? 0,
    nomorSuratTerakhir: school.nomorSuratTerakhir || '',
  });
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (!saving) {
      setForm({
        ...school,
        showAksaraBali: school.showAksaraBali !== false,
        logoDinasUrl: school.logoDinasUrl || '',
        faksimile: school.faksimile || '',
        nomorUrutSuratTerakhir: school.nomorUrutSuratTerakhir ?? 0,
        nomorSuratTerakhir: school.nomorSuratTerakhir || '',
      });
    }
  }, [school, saving]);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedSchoolId, setCopiedSchoolId] = useState(false);
  const [downloadingGitHub, setDownloadingGitHub] = useState(false);
  const [githubNote, setGithubNote] = useState<string | null>(null);
  const canEdit = true;
  const isAdmin = role === 'admin';

  const kop = useMemo(() => buildSchoolKopData(form), [form]);
  const showAksara = form.showAksaraBali !== false;
  const repoInputValue = form.githubRepoUrl || import.meta.env.VITE_GITHUB_REPO || '';

  const hasDinasLogo = Boolean(form.logoDinasUrl && isSafeEmblemUrl(form.logoDinasUrl));
  const hasSchoolLogo = Boolean(form.logoUrl && isSafeEmblemUrl(form.logoUrl));

  const handleManualRedownload = async () => {
    setDownloadingGitHub(true);
    setGithubNote(null);
    try {
      const res = await runAutoDownloadOnFirstAccess({
        repoOverride: repoInputValue,
        forceDownload: true,
      });
      onGitHubSyncUpdated?.({ info: res.info, record: res.record });
      if (res.triggered) {
        setGithubNote(
          `Mengunduh ${res.info.assetName || 'paket aset'} (${res.info.tagName || 'latest'}) dari GitHub.`
        );
      } else {
        setGithubNote(res.info.reason || 'Paket rilis GitHub belum tersedia untuk diunduh.');
      }
    } catch {
      setGithubNote('Gagal menghubungi layanan rilis GitHub.');
    } finally {
      setDownloadingGitHub(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSaveSchool({
        ...form,
        aksaraBaliInstansi: kop.aksaraPemda,
        aksaraBaliDinas: kop.aksaraDinas,
        aksaraBaliSekolah: kop.aksaraSekolah,
      });
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-blue-900" />
              Data Induk Sekolah & Pengaturan Kop Surat
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Aksara Bali diterjemahkan secara otomatis dari teks Latin dan mendukung unggah lambang Dinas Pendidikan serta lambang sekolah.
            </p>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-700 whitespace-nowrap">
              <CheckCircle2 className="w-4 h-4" />
              {isAdmin ? 'Tersimpan & terenkripsi' : 'Usulan dikirim ke Admin'}
            </span>
          )}
        </div>

        {/* Kode Ruang Sekolah (Isolasi Data Antar Sekolah) */}
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-800">
              Kode Ruang Sekolah (Pembeda Database & Enkripsi)
            </p>
            <p className="text-xs text-slate-600 mt-0.5">
              Bagikan kode ini kepada guru & pegawai sekolah agar masuk ke ruang data yang sama dan terpisah dari sekolah lain.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <code className="px-3 py-1.5 rounded-md bg-white border border-slate-300 text-xs font-mono font-semibold text-blue-900 select-all">
              {schoolId}
            </code>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(schoolId);
                  setCopiedSchoolId(true);
                  setTimeout(() => setCopiedSchoolId(false), 1800);
                } catch {
                  // Ignore clipboard errors in restricted frames
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-100 cursor-pointer"
            >
              {copiedSchoolId ? (
                <>
                  <Check className="w-3.5 h-3.5 text-green-700" />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Salin Kode
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Preview Kop Surat Resmi Dua Lambang */}
        <div className="mb-6 border border-slate-300 rounded-lg p-5 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-xs font-medium text-slate-500">
              {showAksara
                ? 'Pratinjau Kop Surat Resmi dengan Aksara Bali Otomatis (Pergub Bali No. 80/2018)'
                : 'Pratinjau Kop Surat Resmi Format Nasional'}
            </p>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={showAksara}
                onChange={(e) => setForm({ ...form, showAksaraBali: e.target.checked })}
                className="rounded border-slate-300 text-blue-900 focus:ring-blue-900"
              />
              <span>Tampilkan Aksara Bali</span>
            </label>
          </div>

          <div className="flex items-center gap-3 sm:gap-5 border-b-4 border-double border-slate-900 pb-4">
            {/* Left Emblem: Dinas Pendidikan */}
            <div className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 flex items-center justify-center">
              {hasDinasLogo ? (
                <img
                  src={form.logoDinasUrl}
                  alt="Lambang Dinas Pendidikan"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full rounded-lg border border-dashed border-slate-300 bg-slate-50 flex flex-col items-center justify-center text-center p-1">
                  <Shield className="w-4 h-4 text-slate-400 mb-0.5" />
                  <span className="text-[9px] leading-tight text-slate-400">Lambang Dinas</span>
                </div>
              )}
            </div>

            {/* Center Kop Text */}
            <div className="flex-1 text-center min-w-0">
              {showAksara && (
                <p className="font-balinese text-xs sm:text-sm text-slate-900">{kop.aksaraPemda}</p>
              )}
              <p className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide">
                {kop.pemdaText}
              </p>

              {showAksara && (
                <p className="font-balinese text-xs sm:text-[13px] text-slate-900 mt-0.5">
                  {kop.aksaraDinas}
                </p>
              )}
              <p className="text-xs sm:text-sm font-bold text-slate-900 uppercase">
                {kop.dinasDetailText}
              </p>

              {showAksara && (
                <p className="font-balinese text-sm sm:text-base font-semibold text-slate-900 mt-0.5">
                  {kop.aksaraSekolah}
                </p>
              )}
              <p className="text-sm sm:text-base font-extrabold text-slate-900 uppercase">
                {kop.sekolahText}
              </p>

              {showAksara && kop.aksaraAlamatTelp && (
                <p className="font-balinese text-[10px] sm:text-[11px] text-slate-700 mt-0.5">
                  {kop.aksaraAlamatTelp}
                </p>
              )}
              <p className="text-[10px] sm:text-[11px] text-slate-700 mt-0.5">
                {kop.alamatTelpText}
              </p>
              {kop.contactLine2 && (
                <p className="text-[10px] text-slate-500 mt-0.5">{kop.contactLine2}</p>
              )}
            </div>

            {/* Right Emblem: Sekolah */}
            <div className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 flex items-center justify-center">
              {hasSchoolLogo ? (
                <img
                  src={form.logoUrl}
                  alt="Lambang Sekolah"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full rounded-lg border border-dashed border-slate-300 bg-slate-50 flex flex-col items-center justify-center text-center p-1">
                  <Building2 className="w-4 h-4 text-slate-400 mb-0.5" />
                  <span className="text-[9px] leading-tight text-slate-400">Lambang Sekolah</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Dual Emblem Upload Panel */}
        {canEdit && (
          <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <CloudinaryPhotoUploader
              authToken={authToken}
              folder="simpul-sekolah/dinas"
              currentUrl={form.logoDinasUrl}
              label="Lambang Dinas Pendidikan / Pemda (Kiri Kop)"
              helperText="Format PNG/JPG/WebP maks. 2 MB. Disarankan latar transparan."
              previewShape="contain"
              removeBackgroundOption
              allowLocalFallback
              onUploaded={(url) => setForm({ ...form, logoDinasUrl: url })}
              onClear={() => setForm({ ...form, logoDinasUrl: '' })}
            />
            <CloudinaryPhotoUploader
              authToken={authToken}
              folder="simpul-sekolah/sekolah"
              currentUrl={form.logoUrl}
              label="Lambang Sekolah (Kanan Kop)"
              helperText="Format PNG/JPG/WebP maks. 2 MB. Disarankan latar transparan."
              previewShape="contain"
              removeBackgroundOption
              allowLocalFallback
              onUploaded={(url) => setForm({ ...form, logoUrl: url })}
              onClear={() => setForm({ ...form, logoUrl: '' })}
            />
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4 print-grid-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Instansi Induk / Pemda
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.instansiInduk}
              onChange={(e) => setForm({ ...form, instansiInduk: e.target.value })}
              placeholder="PEMERINTAH KOTA DENPASAR"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Aksara Bali otomatis:{' '}
              <span className="font-balinese text-slate-800">{kop.aksaraPemda || '-'}</span>
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Dinas Pendidikan</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.dinasPendidikan}
              onChange={(e) => setForm({ ...form, dinasPendidikan: e.target.value })}
              placeholder="DINAS PENDIDIKAN KEPEMUDAAN DAN OLAHRAGA"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Aksara Bali otomatis:{' '}
              <span className="font-balinese text-slate-800">{kop.aksaraDinas || '-'}</span>
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Sekolah</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.namaSekolah}
              onChange={(e) => setForm({ ...form, namaSekolah: e.target.value })}
              placeholder="SDN 2 Padangsambian"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Aksara Bali otomatis:{' '}
              <span className="font-balinese text-slate-800">{kop.aksaraSekolah || '-'}</span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NPSN</label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.npsn}
                onChange={(e) => setForm({ ...form, npsn: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kode Surat Sekolah
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.kodeSuratSekolah}
                onChange={(e) => setForm({ ...form, kodeSuratSekolah: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="md:col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <div>
                <p className="text-xs font-semibold text-slate-800">
                  Penomoran Surat Terakhir Sekolah (Lanjutan Buku Agenda)
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Isi nomor surat terakhir yang pernah dipakai sekolah agar penomoran otomatis langsung melanjutkan tanpa mengulang dari 001 (biarkan 0 jika mulai dari awal).
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label
                  htmlFor="school-last-letter-number"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Nomor Surat Terakhir Sebelumnya (Opsional)
                </label>
                <input
                  id="school-last-letter-number"
                  type="text"
                  disabled={!canEdit}
                  value={form.nomorSuratTerakhir || ''}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    const detected = extractSequenceFromLetterNumber(nextVal);
                    setForm((prev) => ({
                      ...prev,
                      nomorSuratTerakhir: nextVal,
                      nomorUrutSuratTerakhir:
                        detected !== null ? detected : nextVal.trim() === '' ? 0 : prev.nomorUrutSuratTerakhir ?? 0,
                    }));
                  }}
                  placeholder={`Contoh: 421.2/145/${form.kodeSuratSekolah || 'SKL'}/XII/2026`}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="school-last-letter-seq"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Nomor Urut Terakhir
                </label>
                <input
                  id="school-last-letter-seq"
                  type="number"
                  min={0}
                  max={999999}
                  step={1}
                  disabled={!canEdit}
                  value={form.nomorUrutSuratTerakhir ?? 0}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    const safe = Number.isFinite(parsed) ? Math.max(0, Math.min(999999, parsed)) : 0;
                    setForm({ ...form, nomorUrutSuratTerakhir: safe });
                  }}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <p className="text-[11px] font-mono text-blue-900">
              Pratinjau nomor surat keluar berikutnya:{' '}
              <strong>
                {generateOfficialLetterNumber({
                  klasifikasiKode: '421.2',
                  nomorUrut: Math.max(1, (form.nomorUrutSuratTerakhir ?? 0) + 1),
                  kodeSuratSekolah: form.kodeSuratSekolah,
                  tanggalSurat: new Date().toISOString().slice(0, 10),
                })}
              </strong>
            </p>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Lengkap</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.alamat}
              onChange={(e) => setForm({ ...form, alamat: e.target.value })}
              placeholder="Jalan Kebo Iwa Banjar Batuparas"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Aksara Bali otomatis (Alamat & Telepon):{' '}
              <span className="font-balinese text-slate-800">{kop.aksaraAlamatTelp || '-'}</span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kecamatan</label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.kecamatan}
                onChange={(e) => setForm({ ...form, kecamatan: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kabupaten / Kota
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.kabupatenKota}
                onChange={(e) => setForm({ ...form, kabupatenKota: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Provinsi</label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.provinsi}
                onChange={(e) => setForm({ ...form, provinsi: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kode Pos</label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.kodePos}
                onChange={(e) => setForm({ ...form, kodePos: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Telepon</label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.telepon}
                onChange={(e) => setForm({ ...form, telepon: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Sekolah</label>
              <input
                type="email"
                disabled={!canEdit}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Website</label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Faksimile (Opsional)
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.faksimile || ''}
              onChange={(e) => setForm({ ...form, faksimile: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Kepala Sekolah</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.kepalaSekolah}
              onChange={(e) => setForm({ ...form, kepalaSekolah: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              NIP Kepala Sekolah
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.nipKepalaSekolah}
              onChange={(e) => setForm({ ...form, nipKepalaSekolah: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Repositori GitHub (Unduh Otomatis Aset & Rilis Hemat Kuota)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                disabled={!canEdit}
                value={repoInputValue}
                onChange={(e) => setForm({ ...form, githubRepoUrl: e.target.value })}
                placeholder="owner/simpul-sekolah"
                className="flex-1 px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              {repoInputValue && (
                <button
                  type="button"
                  disabled={downloadingGitHub}
                  onClick={handleManualRedownload}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5 text-blue-900" />
                  {downloadingGitHub ? 'Memeriksa...' : 'Unduh Ulang Aset'}
                </button>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-600 leading-relaxed">
              {githubNote
                ? githubNote
                : githubSyncStatus?.record
                  ? `Aset rilis (${githubSyncStatus.record.tagName}) sudah diunduh otomatis saat akses pertama pada ${new Date(githubSyncStatus.record.downloadedAt).toLocaleString('id-ID')}.`
                  : githubSyncStatus?.info?.configured && !githubSyncStatus.info.available
                    ? githubSyncStatus.info.reason ||
                      'Unduhan otomatis aktif, menunggu rilis GitHub tersedia.'
                    : 'Pengguna yang baru pertama kali membuka web app akan mengunduh paket rilis & aset dari GitHub secara otomatis.'}
            </p>
          </div>

          {canEdit && (
            <div className="md:col-span-2 pt-2 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving
                  ? isAdmin
                    ? 'Menyimpan...'
                    : 'Mengirim Usulan...'
                  : isAdmin
                    ? 'Simpan Profil & Kop Sekolah'
                    : 'Ajukan Perubahan ke Admin'}
              </button>
              {!isAdmin && (
                <span className="text-xs text-slate-600">
                  Perubahan profil dan kop resmi sekolah akan diterapkan setelah disetujui Admin / Kepala Sekolah.
                </span>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
