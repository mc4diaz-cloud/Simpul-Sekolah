export const GITHUB_AUTO_DOWNLOAD_KEY = 'simpul_sekolah_github_assets_dl_v1';
export const GITHUB_CACHE_NAME = 'simpul-sekolah-github-assets-v1';

export interface GitHubReleaseAssetInfo {
  configured: boolean;
  available: boolean;
  repoSlug: string | null;
  tagName?: string;
  assetName?: string;
  assetSize?: number;
  downloadUrl?: string;
  releaseUrl?: string;
  directGitHubDownload?: boolean;
  reason?: string;
}

export interface GitHubAutoDownloadRecord {
  repoSlug: string;
  tagName: string;
  assetName: string;
  downloadedAt: string;
  mode: 'auto' | 'manual';
}

const VALID_REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function parseGitHubRepoSlug(rawInput?: string | null): string | null {
  if (!rawInput) return null;
  let cleaned = rawInput.trim();
  if (!cleaned) return null;

  if (/^https?:\/\//i.test(cleaned) && !/^https?:\/\/(www\.)?github\.com\//i.test(cleaned)) {
    return null;
  }

  cleaned = cleaned
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/(releases|archive|tree|blob).*$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  if (parts.some((seg) => seg === '.' || seg === '..' || seg.includes('..'))) {
    return null;
  }
  const candidate = `${parts[0]}/${parts[1]}`;
  return VALID_REPO_SLUG_RE.test(candidate) ? candidate : null;
}

export function readGitHubAutoDownloadRecord(): GitHubAutoDownloadRecord | null {
  try {
    const raw = window.localStorage.getItem(GITHUB_AUTO_DOWNLOAD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GitHubAutoDownloadRecord>;
    if (parsed && typeof parsed.repoSlug === 'string' && typeof parsed.assetName === 'string') {
      return {
        repoSlug: parsed.repoSlug,
        tagName: typeof parsed.tagName === 'string' ? parsed.tagName : 'latest',
        assetName: parsed.assetName,
        downloadedAt:
          typeof parsed.downloadedAt === 'string' ? parsed.downloadedAt : new Date().toISOString(),
        mode: parsed.mode === 'manual' ? 'manual' : 'auto',
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function writeGitHubAutoDownloadRecord(record: GitHubAutoDownloadRecord): void {
  try {
    window.localStorage.setItem(GITHUB_AUTO_DOWNLOAD_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage write errors
  }
}

export function shouldAutoDownloadRelease(
  info: GitHubReleaseAssetInfo,
  existingRecord: GitHubAutoDownloadRecord | null
): boolean {
  if (!info.configured || !info.available || !info.repoSlug || !info.downloadUrl) {
    return false;
  }
  if (!existingRecord) return true;
  if (existingRecord.repoSlug.toLowerCase() !== info.repoSlug.toLowerCase()) return true;
  if (info.tagName && info.tagName !== existingRecord.tagName) return true;
  return false;
}

export function triggerBrowserFileDownload(url: string, filename: string): void {
  if (typeof document === 'undefined' || !url) return;
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || 'simpul-sekolah-assets.zip';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function cacheReleaseManifestInBrowser(info: GitHubReleaseAssetInfo): Promise<void> {
  try {
    if (typeof caches === 'undefined' || !info.repoSlug) return;
    const cache = await caches.open(GITHUB_CACHE_NAME);
    const body = JSON.stringify({
      ...info,
      cachedAt: new Date().toISOString(),
    });
    await cache.put(
      'https://simpul-sekolah.local/github-release-manifest.json',
      new Response(body, { headers: { 'Content-Type': 'application/json' } })
    );
  } catch {
    // Ignore Cache API unavailability in restricted environments
  }
}

export async function fetchGitHubReleaseAssetsInfo(
  repoOverride?: string | null
): Promise<GitHubReleaseAssetInfo> {
  const slug = parseGitHubRepoSlug(repoOverride);
  const query = slug ? `?repo=${encodeURIComponent(slug)}` : '';
  const res = await fetch(`/api/github/release-assets${query}`);
  if (!res.ok) {
    return {
      configured: Boolean(slug),
      available: false,
      repoSlug: slug,
      reason: 'Gagal memeriksa aset rilis GitHub.',
    };
  }
  return (await res.json()) as GitHubReleaseAssetInfo;
}

let inFlightAutoDownload: Promise<{
  triggered: boolean;
  info: GitHubReleaseAssetInfo;
  record: GitHubAutoDownloadRecord | null;
}> | null = null;

export async function runAutoDownloadOnFirstAccess(options?: {
  repoOverride?: string | null;
  forceDownload?: boolean;
}): Promise<{
  triggered: boolean;
  info: GitHubReleaseAssetInfo;
  record: GitHubAutoDownloadRecord | null;
}> {
  if (!options?.forceDownload && inFlightAutoDownload) {
    return inFlightAutoDownload;
  }

  const execute = async () => {
    const info = await fetchGitHubReleaseAssetsInfo(options?.repoOverride);
    const existing = readGitHubAutoDownloadRecord();

    if (!info.configured || !info.available || !info.repoSlug || !info.downloadUrl) {
      return { triggered: false, info, record: existing };
    }

    const shouldTrigger = options?.forceDownload || shouldAutoDownloadRelease(info, existing);
    if (!shouldTrigger) {
      return { triggered: false, info, record: existing };
    }

    const fileName = info.assetName || 'simpul-sekolah-source-and-assets.zip';
    await cacheReleaseManifestInBrowser(info);
    triggerBrowserFileDownload(info.downloadUrl, fileName);

    const record: GitHubAutoDownloadRecord = {
      repoSlug: info.repoSlug,
      tagName: info.tagName || 'latest',
      assetName: fileName,
      downloadedAt: new Date().toISOString(),
      mode: options?.forceDownload ? 'manual' : 'auto',
    };
    writeGitHubAutoDownloadRecord(record);

    return { triggered: true, info, record };
  };

  if (options?.forceDownload) {
    return execute();
  }

  inFlightAutoDownload = execute().finally(() => {
    inFlightAutoDownload = null;
  });
  return inFlightAutoDownload;
}
