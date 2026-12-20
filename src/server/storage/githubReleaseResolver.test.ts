import { describe, it, expect } from 'vitest';
import {
  isAllowedGitHubDownloadUrl,
  normalizeGitHubRepoSlug,
  resolveGitHubDownloadTarget,
  resolveGitHubReleaseAssets,
} from './githubReleaseResolver';

describe('githubReleaseResolver', () => {
  it('validates and normalizes repository slugs safely', () => {
    expect(normalizeGitHubRepoSlug('mc4diaz-cloud/Simpul-Sekolah')).toBe('mc4diaz-cloud/Simpul-Sekolah');
    expect(normalizeGitHubRepoSlug('https://github.com/mc4diaz-cloud/Simpul-Sekolah.git')).toBe(
      'mc4diaz-cloud/Simpul-Sekolah'
    );
    expect(normalizeGitHubRepoSlug('http://127.0.0.1/admin/secret')).toBeNull();
    expect(normalizeGitHubRepoSlug('../etc/passwd')).toBeNull();
    expect(normalizeGitHubRepoSlug('owner/..')).toBeNull();
  });

  it('enforces strict HTTPS GitHub host allowlist against SSRF', () => {
    expect(
      isAllowedGitHubDownloadUrl(
        'https://github.com/mc4diaz-cloud/Simpul-Sekolah/releases/download/v1/assets.zip'
      )
    ).toBe(true);
    expect(
      isAllowedGitHubDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset/123')
    ).toBe(true);
    expect(isAllowedGitHubDownloadUrl('http://github.com/owner/repo')).toBe(false);
    expect(isAllowedGitHubDownloadUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedGitHubDownloadUrl('https://127.0.0.1:3000/api/health')).toBe(false);
    expect(isAllowedGitHubDownloadUrl('https://evil.example.com/assets.zip')).toBe(false);
  });

  it('resolves public repository release assets directly from GitHub CDN without requiring any token', async () => {
    const publicFetch = (async (url: string) => {
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'latest-assets',
            html_url: 'https://github.com/mc4diaz-cloud/Simpul-Sekolah/releases/tag/latest-assets',
            assets: [
              {
                name: 'simpul-sekolah-source-and-assets.zip',
                size: 102400,
                url: 'https://api.github.com/repos/mc4diaz-cloud/Simpul-Sekolah/releases/assets/99',
                browser_download_url:
                  'https://github.com/mc4diaz-cloud/Simpul-Sekolah/releases/download/latest-assets/simpul-sekolah-source-and-assets.zip',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ private: false }), { status: 200 });
    }) as unknown as typeof fetch;

    const publicResult = await resolveGitHubReleaseAssets({
      envRepo: 'mc4diaz-cloud/Simpul-Sekolah',
      fetchImpl: publicFetch,
    });
    expect(publicResult.available).toBe(true);
    expect(publicResult.directGitHubDownload).toBe(true);
    expect(publicResult.downloadUrl).toContain('https://github.com/mc4diaz-cloud/Simpul-Sekolah/releases/download/');

    const streamTarget = await resolveGitHubDownloadTarget({
      repoInput: 'mc4diaz-cloud/Simpul-Sekolah',
      fetchImpl: publicFetch,
    });
    expect(streamTarget?.fetchUrl).toBe(
      'https://api.github.com/repos/mc4diaz-cloud/Simpul-Sekolah/releases/assets/99'
    );
    expect(streamTarget?.headers.Authorization).toBeUndefined();
  });

  it('returns available=false cleanly when no release exists or repository is inaccessible', async () => {
    const noReleaseFetch = (async (url: string) => {
      if (url.endsWith('/releases/latest')) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      return new Response(JSON.stringify({ private: false }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await resolveGitHubReleaseAssets({
      envRepo: 'mc4diaz-cloud/Simpul-Sekolah',
      fetchImpl: noReleaseFetch,
    });
    expect(res.configured).toBe(true);
    expect(res.available).toBe(false);
    expect(res.downloadUrl).toBeUndefined();
  });
});
