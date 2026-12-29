import React, { useState } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { isSafeEmblemUrl, removeImageBackground } from '../utils/aksaraBali';

interface CloudinaryPhotoUploaderProps {
  authToken: string;
  folder: string;
  currentUrl?: string;
  label?: string;
  helperText?: string;
  previewShape?: 'square' | 'contain';
  removeBackgroundOption?: boolean;
  allowLocalFallback?: boolean;
  onUploaded: (url: string) => void;
  onClear?: () => void;
}

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export const CloudinaryPhotoUploader: React.FC<CloudinaryPhotoUploaderProps> = ({
  authToken,
  folder,
  currentUrl,
  label = 'Unggah Foto (Cloudinary)',
  helperText,
  previewShape = 'square',
  removeBackgroundOption = false,
  allowLocalFallback = false,
  onUploaded,
  onClear,
}) => {
  const [uploading, setUploading] = useState(false);
  const [removeBg, setRemoveBg] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const safePreviewUrl = currentUrl && isSafeEmblemUrl(currentUrl) ? currentUrl : '';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!ALLOWED_TYPES.has(file.type)) {
      setNotice('Format file harus PNG, JPG, atau WebP.');
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setNotice('Ukuran file maksimal 2 MB agar unggahan dan cetak cepat.');
      return;
    }

    setUploading(true);
    setNotice(null);

    try {
      let processedDataUrl: string | null = null;
      let uploadBodyFile: File | Blob = file;

      if (removeBackgroundOption && removeBg) {
        const rawDataUrl = await readFileAsDataUrl(file);
        processedDataUrl = await removeImageBackground(rawDataUrl, 28);
        uploadBodyFile = dataUrlToBlob(processedDataUrl);
      }

      const signRes = await fetch('/api/media/cloudinary-sign', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ folder }),
      });

      const signData = (await signRes.json()) as {
        configured: boolean;
        cloudName?: string;
        apiKey?: string;
        timestamp?: number;
        folder?: string;
        signature?: string;
      };

      if (!signData.configured || !signData.cloudName || !signData.signature) {
        if (allowLocalFallback) {
          const finalDataUrl = processedDataUrl || (await readFileAsDataUrl(file));
          onUploaded(finalDataUrl);
          setNotice(
            removeBg && removeBackgroundOption
              ? 'Lambang tersimpan (latar belakang polos dibersihkan). Jangan lupa klik Simpan Profil.'
              : 'Lambang siap dipakai pada kop surat. Klik Simpan Profil untuk menyimpan.'
          );
          return;
        }
        setNotice('Penyimpanan foto Cloudinary belum dikonfigurasi pada server.');
        return;
      }

      const formData = new FormData();
      formData.append('file', uploadBodyFile, file.name);
      formData.append('api_key', signData.apiKey!);
      formData.append('timestamp', String(signData.timestamp!));
      formData.append('folder', signData.folder!);
      formData.append('signature', signData.signature);

      const uploadRes = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(signData.cloudName)}/image/upload`,
        {
          method: 'POST',
          body: formData,
        }
      );

      if (!uploadRes.ok) {
        throw new Error('Gagal mengunggah gambar ke Cloudinary.');
      }

      const uploadJson = (await uploadRes.json()) as { secure_url?: string };
      if (uploadJson.secure_url) {
        onUploaded(uploadJson.secure_url);
        setNotice(
          removeBg && removeBackgroundOption
            ? 'Lambang berhasil diunggah (latar belakang dibersihkan).'
            : 'Gambar berhasil tersimpan di Cloudinary.'
        );
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-700">{label}</label>
      <div className="flex items-center gap-3">
        {safePreviewUrl ? (
          <div
            className={`w-12 h-12 rounded-lg border border-slate-200 bg-white shrink-0 flex items-center justify-center overflow-hidden ${
              previewShape === 'contain' ? 'p-1' : ''
            }`}
          >
            <img
              src={safePreviewUrl}
              alt="Pratinjau gambar"
              referrerPolicy="no-referrer"
              className={
                previewShape === 'contain'
                  ? 'w-full h-full object-contain'
                  : 'w-full h-full object-cover'
              }
            />
          </div>
        ) : (
          <div className="w-12 h-12 rounded-lg border border-dashed border-slate-300 bg-slate-50 shrink-0 flex items-center justify-center text-[10px] text-slate-400">
            Kosong
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap">
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImagePlus className="w-3.5 h-3.5 text-blue-900" />
            )}
            <span>{uploading ? 'Mengunggah...' : 'Pilih Gambar'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {safePreviewUrl && onClear && (
            <button
              type="button"
              onClick={() => {
                onClear();
                setNotice('Gambar dihapus dari pratinjau. Klik Simpan Profil untuk menerapkan.');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-2 border border-slate-200 text-xs text-slate-600 rounded-lg hover:bg-slate-50 hover:text-red-700 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          )}
        </div>
      </div>

      {removeBackgroundOption && (
        <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={removeBg}
            onChange={(e) => setRemoveBg(e.target.checked)}
            className="rounded border-slate-300 text-blue-900 focus:ring-blue-900"
          />
          <span>Hapus latar belakang polos otomatis saat unggah</span>
        </label>
      )}

      {helperText && !notice && <p className="text-[11px] text-slate-500">{helperText}</p>}
      {notice && <p className="text-[11px] text-slate-600">{notice}</p>}
    </div>
  );
};
