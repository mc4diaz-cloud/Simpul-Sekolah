import { describe, expect, it } from 'vitest';
import {
  buildSchoolKopData,
  expandAndCapitalizeSchoolName,
  generateInitialLayout,
  generatePemdaText,
  isSafeEmblemUrl,
  transliterate,
} from './aksaraBali';

describe('Aksara Bali Transliteration & Official Kop Helpers', () => {
  it('transliterates official letterhead words accurately', () => {
    expect(transliterate('Dinas')).toBe('ᬤᬶᬦᬲ᭄');
    expect(transliterate('Pendidikan')).toBe('ᬧᭂᬦ᭄ᬤᬶᬤᬶᬓᬦ᭄');
    expect(transliterate('Kepemudaan')).toBe('ᬓᭂᬧᭂᬫᬸᬤᬵᬦ᭄');
    expect(transliterate('Dan')).toBe('ᬤᬦ᭄');
    expect(transliterate('Olahraga')).toBe('ᬳᭀᬮᬄᬭᬕ');
    expect(transliterate('Kota Denpasar')).toBe('ᬓᭀᬢ ᬤᬾᬦ᭄ᬧᬲᬃ');
  });

  it('handles pepet corrections, numbers, and consonant clusters', () => {
    const sekolah = transliterate('Sekolah Dasar Negeri 2 Padangsambian');
    expect(sekolah).toContain('ᬲᭂᬓᭀᬮᬄ');
    expect(sekolah).toContain('᭒');
    expect(sekolah.length).toBeGreaterThan(10);
    expect(transliterate('2026')).toBe('᭒᭐᭒᭖');
  });

  it('generates PEMDA heading and expands SDN/SD abbreviations', () => {
    expect(generatePemdaText('Denpasar', 'Bali')).toBe('PEMERINTAH KOTA DENPASAR');
    expect(generatePemdaText('Badung', 'Bali')).toBe('PEMERINTAH KABUPATEN BADUNG');
    expect(expandAndCapitalizeSchoolName('SDN 2 Padangsambian')).toBe(
      'SEKOLAH DASAR NEGERI 2 PADANGSAMBIAN'
    );
  });

  it('builds complete auto-transliterated kop data and dual-emblem layout', () => {
    const kop = buildSchoolKopData({
      kabupatenKota: 'Denpasar',
      provinsi: 'Bali',
      dinasPendidikan: 'Dinas Pendidikan Kepemudaan dan Olahraga',
      namaSekolah: 'SDN 2 Padangsambian',
      alamat: 'Jalan Kebo Iwa Banjar Batuparas',
      telepon: '(0361) 9093558',
      kodePos: '80117',
    });

    expect(kop.pemdaText).toBe('PEMERINTAH KOTA DENPASAR');
    expect(kop.sekolahText).toBe('SEKOLAH DASAR NEGERI 2 PADANGSAMBIAN');
    expect(kop.aksaraPemda).toContain('ᬓᭀᬢ');
    expect(kop.aksaraDinas).toContain('ᬧᭂᬦ᭄ᬤᬶᬤᬶᬓᬦ᭄');
    expect(kop.aksaraSekolah).toContain('ᬲᭂᬓᭀᬮᬄ');
    expect(kop.aksaraAlamatTelp.length).toBeGreaterThan(10);

    const layout = generateInitialLayout({
      show_aksara_bali: true,
      kota_kabupaten: 'Denpasar',
      provinsi: 'Bali',
      nama_sekolah: 'SDN 2 Padangsambian',
    });
    expect(layout.some((el) => el.id === 'logo_dinas_img')).toBe(true);
    expect(layout.some((el) => el.id === 'logo_sekolah_img')).toBe(true);
  });

  it('validates safe emblem URLs and rejects unsafe schemes', () => {
    expect(isSafeEmblemUrl('https://res.cloudinary.com/demo/image/upload/logo.png')).toBe(true);
    expect(isSafeEmblemUrl('/src/assets/images/logo.jpg')).toBe(true);
    expect(isSafeEmblemUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isSafeEmblemUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeEmblemUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isSafeEmblemUrl('//evil.example/logo.png')).toBe(false);
  });
});
