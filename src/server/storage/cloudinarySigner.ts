import crypto from 'node:crypto';

export interface CloudinarySignParams {
  folder: string;
  publicId?: string;
  timestamp: number;
  apiSecret: string;
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
}

export function signCloudinaryUpload(params: CloudinarySignParams): string {
  const pairs: Array<[string, string | number]> = [
    ['folder', params.folder],
    ['timestamp', params.timestamp],
  ];
  if (params.publicId) {
    pairs.push(['public_id', params.publicId]);
  }

  // Cloudinary signature requires alphabetical sorting of parameters joined by '&' + api_secret
  pairs.sort((a, b) => a[0].localeCompare(b[0]));
  const stringToSign = pairs.map(([k, v]) => `${k}=${v}`).join('&') + params.apiSecret;
  return crypto.createHash('sha1').update(stringToSign).digest('hex');
}
