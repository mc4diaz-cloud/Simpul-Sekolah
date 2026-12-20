import React, { useState } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';
import { sanitizeExternalUrl } from '../utils/schoolLogic';

interface CloudinaryPhotoUploaderProps {
  authToken: string;
  folder: string;
  currentUrl?: string;
  label?: string;
  onUploaded: (url: string) => void;
}

export const CloudinaryPhotoUploader: React.FC<CloudinaryPhotoUploaderProps> = ({
  authToken,
  folder,
  currentUrl,
  label = 'Unggah Foto (Cloudinary)',
  onUploaded,
}) => {
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setNotice(null);

    try {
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
        setNotice(
          'Cloudinary belum dikonfigurasi pada variabel lingkungan server (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET).'
        );
        return;
      }

      const formData = new FormData();
      formData.append('file', file);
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
        throw new Error('Gagal mengunggah foto ke Cloudinary.');
      }

      const uploadJson = (await uploadRes.json()) as { secure_url?: string };
      if (uploadJson.secure_url) {
        onUploaded(uploadJson.secure_url);
        setNotice('Foto berhasil tersimpan di Cloudinary.');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-slate-700">{label}</label>
      <div className="flex items-center gap-3">
        {currentUrl && sanitizeExternalUrl(currentUrl) !== '#' && (
          <img
            src={sanitizeExternalUrl(currentUrl)}
            alt="Pratinjau foto"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
          />
        )}
        <label className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer">
          {uploading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ImagePlus className="w-3.5 h-3.5 text-blue-900" />
          )}
          <span>{uploading ? 'Mengunggah...' : 'Pilih Foto'}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>
      </div>
      {notice && <p className="text-[11px] text-slate-600">{notice}</p>}
    </div>
  );
};
