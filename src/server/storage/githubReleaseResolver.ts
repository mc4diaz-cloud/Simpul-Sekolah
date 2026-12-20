export interface ResolvedGitHubReleaseAsset {
  configured: boolean;
  available: boolean;
  repoSlug: string | null;
  tagName?: string;
  assetName?: string;
  assetSize?: number;
  downloadUrl?: string;
  releaseUrl?: string;
  directGitHubDownload?: boolean;
  isPrivate?: boolean;
  reason?: string;
}

export interface GitHubStreamTarget {
  fetchUrl: string;
  filename: string;
  headers: Record<string, string>;
}

const VALID_REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const ALLOWED_GITHUB_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'codeload.github.com',
]);

export function normalizeGitHubRepoSlug(rawInput?: unknown): string | null {
  if (typeof rawInput !== 'string') return null;
  let cleaned = rawInput.trim();
  if (!cleaned) return null;

  cleaned = cleaned
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/(releases|archive|tree|blob).*$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const candidate = `${parts[0]}/${parts[1]}`;
  if (!VALID_REPO_SLUG_RE.test(candidate)) return null;
  if (parts[0] === '.' || parts[0] === '..' || parts[1] === '.' || parts[1] === '..') {
    return null;
  }
  return candidate;
}

export function isAllowedGitHubDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

interface GitHubReleaseApiAsset {
  name?: string;
  size?: number;
  url?: string;
  browser_download_url?: string;
}

interface GitHubReleaseApiResponse {
  tag_name?: string;
  html_url?: string;
  zipball_url?: string;
  assets?: GitHubReleaseApiAsset[];
}

interface GitHubRepoApiResponse {
  private?: boolean;
}

function buildGitHubHeaders(token?: string, accept = 'application/vnd.github+json'): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: accept,
    'User-Agent': 'Simpul-Sekolah-App',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

function pickPreferredAsset(assets: GitHubReleaseApiAsset[] | undefined): GitHubReleaseApiAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  return (
    assets.find((a) => a.name === 'simpul-sekolah-source-and-assets.zip') ||
    assets.find((a) => typeof a.name === 'string' && /\.(zip|tar\.gz)$/i.test(a.name)) ||
    assets[0] ||
    null
  );
}

export async function resolveGitHubReleaseAssets(params: {
  repoInput?: unknown;
  schoolRepoUrl?: string;
  envRepo?: string;
  githubToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<ResolvedGitHubReleaseAsset> {
  const slug =
    normalizeGitHubRepoSlug(params.repoInput) ||
    normalizeGitHubRepoSlug(params.schoolRepoUrl) ||
    normalizeGitHubRepoSlug(params.envRepo);

  if (!slug) {
    return {
      configured: false,
      available: false,
      repoSlug: null,
      reason: 'Repositori GitHub belum dikonfigurasi.',
    };
  }

  const [owner, repo] = slug.split('/');
  const releaseUrl = `https://github.com/${owner}/${repo}/releases/latest`;
  const fetchFn = params.fetchImpl || fetch;
  const headers = buildGitHubHeaders(params.githubToken);

  try {
    const repoMetaRes = await fetchFn(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      { headers }
    );

    if (repoMetaRes.status === 404 || repoMetaRes.status === 401 || repoMetaRes.status === 403) {
      return {
        configured: true,
        available: false,
        repoSlug: slug,
        releaseUrl,
        isPrivate: true,
        reason:
          'Repositori GitHub bersifat Private atau belum dapat diakses tanpa GITHUB_TOKEN di server.',
      };
    }

    const repoMeta = repoMetaRes.ok ? ((await repoMetaRes.json()) as GitHubRepoApiResponse) : {};
    const isPrivate = Boolean(repoMeta.private);

    const releaseRes = await fetchFn(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`,
      { headers }
    );

    if (releaseRes.status === 404) {
      return {
        configured: true,
        available: false,
        repoSlug: slug,
        releaseUrl,
        isPrivate,
        reason: 'Belum ada GitHub Release yang dipublikasikan untuk repositori ini.',
      };
    }

    if (!releaseRes.ok) {
      return {
        configured: true,
        available: false,
        repoSlug: slug,
        releaseUrl,
        isPrivate,
        reason: `GitHub API merespons status ${releaseRes.status}.`,
      };
    }

    const releaseData = (await releaseRes.json()) as GitHubReleaseApiResponse;
    const tagName = releaseData.tag_name || 'latest';
    const preferred = pickPreferredAsset(releaseData.assets);
    const assetName = preferred?.name || `simpul-sekolah-${tagName}.zip`;
    const assetSize = preferred?.size;

    const directCandidate = preferred?.browser_download_url || releaseData.zipball_url;
    if (!directCandidate || !isAllowedGitHubDownloadUrl(directCandidate)) {
      return {
        configured: true,
        available: false,
        repoSlug: slug,
        releaseUrl,
        isPrivate,
        reason: 'Paket aset rilis tidak ditemukan pada rilis terbaru.',
      };
    }

    // For public repositories, direct CDN download saves Vercel bandwidth/quota.
    // For private repositories, proxy safely via server using server-side GITHUB_TOKEN.
    const directGitHubDownload = !isPrivate && Boolean(preferred?.browser_download_url);
    const downloadUrl = directGitHubDownload
      ? preferred!.browser_download_url!
      : `/api/github/release-download?repo=${encodeURIComponent(slug)}&tag=${encodeURIComponent(tagName)}`;

    return {
      configured: true,
      available: true,
      repoSlug: slug,
      tagName,
      assetName,
      assetSize,
      downloadUrl,
      releaseUrl: releaseData.html_url || releaseUrl,
      directGitHubDownload,
      isPrivate,
    };
  } catch {
    return {
      configured: true,
      available: false,
      repoSlug: slug,
      releaseUrl,
      reason: 'Tidak dapat menghubungi GitHub API saat ini.',
    };
  }
}

export async function resolveGitHubDownloadTarget(params: {
  repoInput?: unknown;
  schoolRepoUrl?: string;
  envRepo?: string;
  githubToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<GitHubStreamTarget | null> {
  const slug =
    normalizeGitHubRepoSlug(params.repoInput) ||
    normalizeGitHubRepoSlug(params.schoolRepoUrl) ||
    normalizeGitHubRepoSlug(params.envRepo);
  if (!slug) return null;

  const [owner, repo] = slug.split('/');
  const fetchFn = params.fetchImpl || fetch;
  const jsonHeaders = buildGitHubHeaders(params.githubToken);

  const releaseRes = await fetchFn(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`,
    { headers: jsonHeaders }
  );
  if (!releaseRes.ok) return null;

  const releaseData = (await releaseRes.json()) as GitHubReleaseApiResponse;
  const preferred = pickPreferredAsset(releaseData.assets);
  const tagName = releaseData.tag_name || 'latest';

  if (preferred?.url && isAllowedGitHubDownloadUrl(preferred.url)) {
    return {
      fetchUrl: preferred.url,
      filename: preferred.name || 'simpul-sekolah-source-and-assets.zip',
      headers: buildGitHubHeaders(params.githubToken, 'application/octet-stream'),
    };
  }

  if (releaseData.zipball_url && isAllowedGitHubDownloadUrl(releaseData.zipball_url)) {
    return {
      fetchUrl: releaseData.zipball_url,
      filename: `${repo}-${tagName}.zip`,
      headers: buildGitHubHeaders(params.githubToken, 'application/vnd.github+json'),
    };
  }

  return null;
}
