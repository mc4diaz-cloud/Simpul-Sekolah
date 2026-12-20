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

  it('uses direct CDN URL for public repos and server proxy URL for private repos with token', async () => {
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

    const privateFetch = (async (url: string) => {
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'v1.0.1',
            assets: [
              {
                name: 'simpul-sekolah-source-and-assets.zip',
                size: 51200,
                url: 'https://api.github.com/repos/mc4diaz-cloud/Simpul-Sekolah/releases/assets/88',
                browser_download_url:
                  'https://github.com/mc4diaz-cloud/Simpul-Sekolah/releases/download/v1.0.1/simpul-sekolah-source-and-assets.zip',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ private: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const privateResult = await resolveGitHubReleaseAssets({
      envRepo: 'mc4diaz-cloud/Simpul-Sekolah',
      githubToken: 'ghp_server_only_secret',
      fetchImpl: privateFetch,
    });
    expect(privateResult.available).toBe(true);
    expect(privateResult.directGitHubDownload).toBe(false);
    expect(privateResult.downloadUrl).toBe(
      '/api/github/release-download?repo=mc4diaz-cloud%2FSimpul-Sekolah&tag=v1.0.1'
    );

    const streamTarget = await resolveGitHubDownloadTarget({
      repoInput: 'mc4diaz-cloud/Simpul-Sekolah',
      githubToken: 'ghp_server_only_secret',
      fetchImpl: privateFetch,
    });
    expect(streamTarget?.fetchUrl).toBe(
      'https://api.github.com/repos/mc4diaz-cloud/Simpul-Sekolah/releases/assets/88'
    );
    expect(streamTarget?.headers.Authorization).toBe('Bearer ghp_server_only_secret');
  });

  it('returns available=false cleanly when no release exists or repo is private without token', async () => {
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
