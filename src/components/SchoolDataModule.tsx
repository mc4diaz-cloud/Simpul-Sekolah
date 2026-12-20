import React, { useState } from 'react';
import { Building2, Save, CheckCircle2, Download } from 'lucide-react';
import type { SchoolProfile, UserRole } from '../types/school';
import { CloudinaryPhotoUploader } from './CloudinaryPhotoUploader';
import {
  runAutoDownloadOnFirstAccess,
  type GitHubAutoDownloadRecord,
  type GitHubReleaseAssetInfo,
} from '../utils/githubAssetSync';

interface SchoolDataModuleProps {
  school: SchoolProfile;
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
  role,
  authToken,
  githubSyncStatus,
  onGitHubSyncUpdated,
  onSaveSchool,
}) => {
  const [form, setForm] = useState<SchoolProfile>(school);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [downloadingGitHub, setDownloadingGitHub] = useState(false);
  const [githubNote, setGithubNote] = useState<string | null>(null);
  const canEdit = role === 'admin' || role === 'operator';

  const repoInputValue = form.githubRepoUrl || import.meta.env.VITE_GITHUB_REPO || '';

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
        setGithubNote(`Mengunduh ${res.info.assetName || 'paket aset'} (${res.info.tagName || 'latest'}) dari GitHub.`);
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
      await onSaveSchool(form);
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
              Identitas resmi satuan pendidikan dan format kop surat standar nasional maupun Aksara Bali.
            </p>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-700">
              <CheckCircle2 className="w-4 h-4" />
              Tersimpan & terenkripsi
            </span>
          )}
        </div>

        {/* Live Preview Kop Surat Aksara Bali */}
        <div className="mb-6 border border-slate-300 rounded-lg p-5 bg-white">
          <p className="text-xs font-medium text-slate-500 mb-3">
            Pratinjau Kop Surat dengan Aksara Bali (Pergub Bali No. 80/2018)
          </p>
          <div className="flex items-center gap-4 border-b-4 border-double border-slate-900 pb-3">
            <img
              src={form.logoUrl}
              alt="Logo Sekolah"
              referrerPolicy="no-referrer"
              className="w-16 h-16 object-contain shrink-0"
            />
            <div className="flex-1 text-center">
              <p className="font-balinese text-sm text-slate-800">{form.aksaraBaliInstansi}</p>
              <p className="text-sm font-bold text-slate-900 uppercase">{form.instansiInduk}</p>
              <p className="font-balinese text-xs text-slate-800 mt-0.5">{form.aksaraBaliDinas}</p>
              <p className="text-xs font-bold text-slate-900 uppercase">{form.dinasPendidikan}</p>
              <p className="font-balinese text-sm font-semibold text-slate-900 mt-0.5">
                {form.aksaraBaliSekolah}
              </p>
              <p className="text-base font-extrabold text-slate-900 uppercase">{form.namaSekolah}</p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {form.alamat}, {form.kecamatan}, {form.kabupatenKota} {form.kodePos} · Telp. {form.telepon} · NPSN: {form.npsn}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Sekolah</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.namaSekolah}
              onChange={(e) => setForm({ ...form, namaSekolah: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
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
              <label className="block text-xs font-medium text-slate-700 mb-1">Kode Surat Sekolah</label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.kodeSuratSekolah}
                onChange={(e) => setForm({ ...form, kodeSuratSekolah: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Instansi Induk (Latin)</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.instansiInduk}
              onChange={(e) => setForm({ ...form, instansiInduk: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Instansi Induk (Aksara Bali)</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.aksaraBaliInstansi}
              onChange={(e) => setForm({ ...form, aksaraBaliInstansi: e.target.value })}
              className="w-full px-3 py-2 text-sm font-balinese border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Dinas Pendidikan (Latin)</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.dinasPendidikan}
              onChange={(e) => setForm({ ...form, dinasPendidikan: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Dinas Pendidikan (Aksara Bali)</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.aksaraBaliDinas}
              onChange={(e) => setForm({ ...form, aksaraBaliDinas: e.target.value })}
              className="w-full px-3 py-2 text-sm font-balinese border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Sekolah (Aksara Bali)</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.aksaraBaliSekolah}
              onChange={(e) => setForm({ ...form, aksaraBaliSekolah: e.target.value })}
              className="w-full px-3 py-2 text-sm font-balinese border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Lengkap</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.alamat}
              onChange={(e) => setForm({ ...form, alamat: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
            <label className="block text-xs font-medium text-slate-700 mb-1">NIP Kepala Sekolah</label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.nipKepalaSekolah}
              onChange={(e) => setForm({ ...form, nipKepalaSekolah: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          {canEdit && (
            <div>
              <CloudinaryPhotoUploader
                authToken={authToken}
                folder="simpul-sekolah/sekolah"
                currentUrl={form.logoUrl}
                label="Unggah Logo Sekolah ke Cloudinary"
                onUploaded={(url) => setForm({ ...form, logoUrl: url })}
              />
            </div>
          )}

          <div>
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
            <div className="md:col-span-2 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Menyimpan...' : 'Simpan Profil & Kop Sekolah'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
