import { describe, it, expect, beforeEach } from 'vitest';
import {
  parseGitHubRepoSlug,
  shouldAutoDownloadRelease,
  type GitHubReleaseAssetInfo,
  type GitHubAutoDownloadRecord,
} from './githubAssetSync';

describe('GitHub Asset Auto-Download & Repo Slug Validation', () => {
  beforeEach(() => {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.clear();
    }
  });

  it('normalizes valid owner/repo slugs and full GitHub URLs while rejecting unsafe inputs', () => {
    expect(parseGitHubRepoSlug('mc4diaz-cloud/Simpul-Sekolah')).toBe('mc4diaz-cloud/Simpul-Sekolah');
    expect(parseGitHubRepoSlug('https://github.com/mc4diaz-cloud/Simpul-Sekolah/releases/latest')).toBe(
      'mc4diaz-cloud/Simpul-Sekolah'
    );
    expect(parseGitHubRepoSlug('https://github.com/mc4diaz-cloud/Simpul-Sekolah.git')).toBe(
      'mc4diaz-cloud/Simpul-Sekolah'
    );

    expect(parseGitHubRepoSlug('')).toBeNull();
    expect(parseGitHubRepoSlug('only-one-segment')).toBeNull();
    expect(parseGitHubRepoSlug('https://evil.com/owner/repo?x=1')).toBeNull();
    expect(parseGitHubRepoSlug('owner/../etc')).toBeNull();
  });

  it('triggers automatic download on first visit and avoids re-downloading the same tag on repeat visits', () => {
    const info: GitHubReleaseAssetInfo = {
      configured: true,
      available: true,
      repoSlug: 'mc4diaz-cloud/Simpul-Sekolah',
      tagName: 'latest-assets',
      assetName: 'simpul-sekolah-source-and-assets.zip',
      downloadUrl: '/api/github/release-download?repo=mc4diaz-cloud%2FSimpul-Sekolah',
    };

    // First visit: no record yet -> triggers auto download
    expect(shouldAutoDownloadRelease(info, null)).toBe(true);

    // Repeat visit for same repo & same tag -> does NOT spam downloads
    const existing: GitHubAutoDownloadRecord = {
      repoSlug: 'mc4diaz-cloud/Simpul-Sekolah',
      tagName: 'latest-assets',
      assetName: 'simpul-sekolah-source-and-assets.zip',
      downloadedAt: '2026-12-20T05:00:00.000Z',
      mode: 'auto',
    };
    expect(shouldAutoDownloadRelease(info, existing)).toBe(false);

    // Newer release tag published -> triggers download for updated release
    expect(shouldAutoDownloadRelease({ ...info, tagName: 'v2.0.0' }, existing)).toBe(true);

    // Unavailable release -> never triggers broken download
    expect(shouldAutoDownloadRelease({ ...info, available: false }, null)).toBe(false);
  });
});
