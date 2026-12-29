/**
 * Mesin transliterasi Latin ke Aksara Bali & helper tata letak Kop Surat resmi.
 * Menangani suku kata, gugus konsonan (gantungan), surang, cakra, nania,
 * koreksi e pepet/taling, vokal mandiri, angka Bali, dan penghapusan latar gambar polos.
 */

// Kamus frasa/kata resmi untuk akurasi 100% pada teks kop surat.
const OFFICIAL_PHRASES: Record<string, string> = {
  dinas: 'ᬤᬶᬦᬲ᭄',
  pendidikan: 'ᬧᭂᬦ᭄ᬤᬶᬤᬶᬓᬦ᭄',
  kepemudaan: 'ᬓᭂᬧᭂᬫᬸᬤᬵᬦ᭄',
  dan: 'ᬤᬦ᭄',
  olahraga: 'ᬳᭀᬮᬄᬭᬕ',
  kota: 'ᬓᭀᬢ',
  denpasar: 'ᬤᬾᬦ᭄ᬧᬲᬃ',
  bali: 'ᬩᬮᬶ',
  simbar: 'ᬲᬶᬫ᭄ᬩᬃ',
};

// Kamus koreksi 'e' pepet (ditandai dengan ĕ) vs 'e' taling (dibiarkan sebagai e).
const PEPET_CORRECTIONS: Record<string, string> = {
  sebagai: 'sĕbagai',
  semua: 'sĕmua',
  sekolah: 'sĕkolah',
  selamat: 'sĕlamat',
  semester: 'sĕmĕster',
  sembilan: 'sĕmbilan',
  sepuluh: 'sĕpuluh',
  sehingga: 'sĕhingga',
  seperti: 'sĕpĕrti',
  sederhana: 'sĕdĕrhana',
  selalu: 'sĕlalu',
  sekar: 'sĕkar',
  setia: 'sĕtia',
  benar: 'bĕnar',
  besar: 'bĕsar',
  bekerja: 'bĕkĕrja',
  belajar: 'bĕlajar',
  besi: 'bĕsi',
  ke: 'kĕ',
  kelas: 'kĕlas',
  kepala: 'kĕpala',
  kertas: 'kĕrtas',
  kesehatan: 'kĕsĕhatan',
  kebo: 'kĕbo',
  kembali: 'kĕmbali',
  kemampuan: 'kĕmampuan',
  kepemudaan: 'kĕpĕmudaan',
  perlu: 'pĕrlu',
  perkembangan: 'pĕrkĕmbangan',
  pengetahuan: 'pĕngĕtahuan',
  penilaian: 'pĕnilaian',
  perhatian: 'pĕrhatian',
  peserta: 'pĕsĕrta',
  pemerintah: 'pĕmĕrintah',
  pendidikan: 'pĕndidikan',
  memberi: 'mĕmbĕri',
  membuat: 'mĕmbuat',
  membaca: 'mĕmbaca',
  menulis: 'mĕnulis',
  memiliki: 'mĕmiliki',
  mereka: 'mĕreka',
  memerlukan: 'mĕmĕrlukan',
  memperbaiki: 'mĕmpĕrbaiki',
  menjelaskan: 'mĕnjelaskan',
  menyebutkan: 'mĕnyĕbutkan',
  menunjukkan: 'mĕnunjukkan',
  mengikuti: 'mĕngikuti',
  mengembangkan: 'mĕngĕmbangkan',
  meningkatkan: 'mĕningkatkan',
  negeri: 'nĕgĕri',
  tersebut: 'tĕrsĕbut',
  terpadu: 'tĕrpadu',
  teman: 'tĕman',
  tempat: 'tĕmpat',
  telah: 'tĕlah',
  delapan: 'dĕlapan',
  dengan: 'dĕngan',
  depan: 'dĕpan',
  gelas: 'gĕlas',
  // Kata dengan 'e' taling (dipertahankan sebagai e)
  meja: 'meja',
  merah: 'merah',
  lebar: 'lebar',
  karet: 'karet',
  bebek: 'bebek',
  ekstrakurikuler: 'ekstrakurikuler',
  presiden: 'presiden',
  prestasi: 'prestasi',
  evaluasi: 'evaluasi',
  revisi: 'revisi',
  mental: 'mental',
  leger: 'leger',
};

// Aksara Swara (Vokal Mandiri)
const INDEPENDENT_VOWELS: Record<string, string> = {
  a: 'ᬅ',
  i: 'ᬇ',
  u: 'ᬉ',
  e: 'ᬏ',
  o: 'ᬑ',
  ĕ: 'ᬅᭂ',
};

// Aksara Wianjana (Konsonan)
const CONSONANTS: Record<string, string> = {
  h: 'ᬳ',
  n: 'ᬦ',
  c: 'ᬘ',
  r: 'ᬭ',
  k: 'ᬓ',
  d: 'ᬤ',
  t: 'ᬢ',
  s: 'ᬲ',
  w: 'ᬯ',
  l: 'ᬮ',
  m: 'ᬫ',
  g: 'ᬕ',
  b: 'ᬩ',
  p: 'ᬧ',
  j: 'ᬚ',
  y: 'ᬬ',
  ny: 'ᬜ',
  ng: 'ᬗ',
  kh: 'ᬔ',
  gh: 'ᬖ',
  ṭ: 'ᬝ',
  ḍ: 'ᬟ',
  dh: 'ᬥ',
  th: 'ᬣ',
  bh: 'ᬪ',
  ph: 'ᬨ',
  z: 'ᬚ',
  f: 'ᬧ',
  v: 'ᬯ',
};

// Pangangge Swara (Diakritik Vokal)
const VOWEL_DIACRITICS: Record<string, string> = {
  i: 'ᬶ',
  u: 'ᬸ',
  ĕ: 'ᭂ', // Pepet
  e: 'ᬾ', // Taling
  tedung: 'ᬵ',
};

// Pangangge Tengenan (Tanda Konsonan Akhir)
const FINALS: Record<string, string> = {
  r: 'ᬃ',
  ng: 'ᬂ',
  h: 'ᬄ',
};

// Angka dan Tanda Baca Bali
const BALINESE_NUMBERS_PUNCTUATION: Record<string, string> = {
  '0': '᭐',
  '1': '᭑',
  '2': '᭒',
  '3': '᭓',
  '4': '᭔',
  '5': '᭕',
  '6': '᭖',
  '7': '᭗',
  '8': '᭘',
  '9': '᭙',
  '(': '₍',
  ')': '₎',
  ',': '᭞',
  '.': '᭟',
  ':': ':',
};

const ADEG_ADEG = '᭄';
const VOWELS = 'aiueoĕ';
const ALL_CONSONANT_KEYS = Object.keys(CONSONANTS).sort((a, b) => b.length - a.length);

function isVowel(char: string): boolean {
  return VOWELS.includes(char.toLowerCase());
}

function applyCorrections(text: string): string {
  let correctedText = text;
  Object.entries(PEPET_CORRECTIONS).forEach(([latin, corrected]) => {
    const regex = new RegExp(`\\b${latin}\\b`, 'gi');
    correctedText = correctedText.replace(regex, (match) => {
      const firstChar = match.charAt(0);
      return firstChar === firstChar.toUpperCase() && corrected.length > 0
        ? corrected.charAt(0).toUpperCase() + corrected.slice(1)
        : corrected;
    });
  });
  return correctedText;
}

function transliterateWord(latin: string): string {
  if (!latin) return '';
  let text = applyCorrections(latin);

  // Diftong "ia" -> "ya" setelah konsonan (sedia -> sedya, padangsambian -> padangsambyan)
  text = text.replace(/([bcdfghjklmnpqrstvwxyz])ia/gi, '$1ya');

  // Rangkapan wianjana (gugus konsonan)
  text = text.replace(/nc/gi, 'nyc');
  text = text.replace(/nj/gi, 'nyj');
  text = text.replace(/dny/gi, 'jny');

  let result = '';
  let i = 0;

  const findConsonant = (pos: number): string | undefined =>
    ALL_CONSONANT_KEYS.find(
      (key) => text.substring(pos, pos + key.length).toLowerCase() === key
    );

  while (i < text.length) {
    if (isVowel(text[i])) {
      result += INDEPENDENT_VOWELS[text[i].toLowerCase()] || text[i];
      i++;
      continue;
    }

    const c1 = findConsonant(i);
    if (!c1) {
      result += text[i];
      i++;
      continue;
    }

    const c1Base = CONSONANTS[c1];
    const nextPos = i + c1.length;

    if (nextPos >= text.length) {
      result += FINALS[c1] || c1Base + ADEG_ADEG;
      break;
    }

    // Gugus konsonan medial (-r- cakra atau -y- nania)
    const c2 = findConsonant(nextPos);
    if (c2 && (c2 === 'r' || c2 === 'y')) {
      const afterC2Pos = nextPos + c2.length;
      if (afterC2Pos < text.length && isVowel(text[afterC2Pos])) {
        const vowel = text[afterC2Pos].toLowerCase();
        const pangangge = c2 === 'r' ? '᭄ᬭ' : '᭄ᬬ';
        let syllable = c1Base + pangangge;
        if (vowel !== 'a') {
          if (vowel === 'o') {
            syllable += VOWEL_DIACRITICS.e + VOWEL_DIACRITICS.tedung;
          } else {
            syllable += VOWEL_DIACRITICS[vowel] || '';
          }
        }
        result += syllable;
        i = afterC2Pos + 1;
        continue;
      }
    }

    // Suku kata CV
    if (isVowel(text[nextPos])) {
      const vowel = text[nextPos].toLowerCase();
      let syllable = c1Base;
      if (vowel !== 'a') {
        if (vowel === 'o') {
          syllable += VOWEL_DIACRITICS.e + VOWEL_DIACRITICS.tedung;
        } else {
          syllable += VOWEL_DIACRITICS[vowel] || '';
        }
      }
      result += syllable;
      i = nextPos + 1;
      continue;
    }

    // Gugus konsonan (surang / gantungan)
    if (c2) {
      if (c1 === 'r') {
        result += FINALS.r;
        i = nextPos;
        continue;
      }
      result += c1Base + ADEG_ADEG;
      i = nextPos;
      continue;
    }

    result += FINALS[c1] || c1Base + ADEG_ADEG;
    i = nextPos;
  }

  return result.replace(/ᬭᭂ/g, 'ᬋ').replace(/ᬮᭂ/g, 'ᬍ');
}

/**
 * Menerjemahkan teks Latin ke Aksara Bali secara otomatis per kata.
 */
export function transliterate(latin?: string | null): string {
  if (!latin) return '';
  const textToProcess = latin.trim();
  if (!textToProcess) return '';

  const parts = textToProcess.split(/(\s|[.,:()?!])/g).filter(Boolean);

  return parts
    .map((part) => {
      const lowerPart = part.toLowerCase();
      if (OFFICIAL_PHRASES[lowerPart]) return OFFICIAL_PHRASES[lowerPart];

      if (/^(\s|[.,:()?!])$/.test(part)) {
        return BALINESE_NUMBERS_PUNCTUATION[part] || part;
      }

      if (/^[0-9]+$/.test(part)) {
        return part
          .split('')
          .map((digit) => BALINESE_NUMBERS_PUNCTUATION[digit] || digit)
          .join('');
      }

      return transliterateWord(part);
    })
    .join('');
}

const BALI_CITIES_REGENCIES = {
  KOTA: ['denpasar'],
  KABUPATEN: [
    'badung',
    'bangli',
    'buleleng',
    'gianyar',
    'jembrana',
    'karangasem',
    'klungkung',
    'tabanan',
  ],
};

export function generatePemdaText(kotaKabupatenInput?: string, provinsiInput?: string): string {
  const defaultText = 'PEMERINTAH KOTA DENPASAR';
  if (!kotaKabupatenInput || !kotaKabupatenInput.trim()) {
    return defaultText;
  }

  const text = kotaKabupatenInput.trim().toLowerCase();
  const provinsi = (provinsiInput || '').trim().toLowerCase();

  if (text.includes('kota ') || text.includes('kabupaten ')) {
    return (text.startsWith('pemerintah') ? text : `PEMERINTAH ${text}`).toUpperCase();
  }

  if (provinsi === 'bali' || provinsi === '') {
    if (BALI_CITIES_REGENCIES.KOTA.includes(text)) {
      return `PEMERINTAH KOTA ${kotaKabupatenInput}`.toUpperCase();
    }
    if (BALI_CITIES_REGENCIES.KABUPATEN.includes(text)) {
      return `PEMERINTAH KABUPATEN ${kotaKabupatenInput}`.toUpperCase();
    }
  }

  return `PEMERINTAH KABUPATEN ${kotaKabupatenInput}`.toUpperCase();
}

export function expandAndCapitalizeSchoolName(name?: string): string {
  if (!name || !name.trim()) return '';
  let processedName = name.trim().toLowerCase();

  processedName = processedName.replace(/\b(sdn|sd n)\b/g, 'sekolah dasar negeri');
  processedName = processedName.replace(/\bsd\b/g, 'sekolah dasar');

  return processedName.toUpperCase();
}

export interface KopLayoutSettings {
  show_aksara_bali?: boolean;
  kota_kabupaten?: string;
  provinsi?: string;
  nama_dinas_pendidikan?: string;
  nama_sekolah?: string;
  alamat_sekolah?: string;
  telepon_sekolah?: string;
  kode_pos?: string;
  email_sekolah?: string;
  website_sekolah?: string;
  faksimile?: string;
  kop_layout?: KopLayoutElement[] | string;
  kop_layout_Genap?: KopLayoutElement[] | string;
}

export interface KopLayoutElement {
  id: string;
  type: 'text' | 'image' | 'line';
  content: string;
  x: number;
  y: number;
  width: number;
  height?: number;
  textAlign?: 'left' | 'center' | 'right';
  fontWeight?: 'normal' | 'bold';
  fontSize?: number;
  fontFamily?: string;
}

export function generateInitialLayout(appSettings: KopLayoutSettings = {}): KopLayoutElement[] {
  const showAksara = appSettings.show_aksara_bali !== false;
  const pemdaText = generatePemdaText(appSettings.kota_kabupaten, appSettings.provinsi);
  const dinasDetailText = (
    appSettings.nama_dinas_pendidikan || 'DINAS PENDIDIKAN KEPEMUDAAN DAN OLAHRAGA'
  ).toUpperCase();
  const sekolahText = expandAndCapitalizeSchoolName(
    appSettings.nama_sekolah || 'SEKOLAH DASAR NEGERI 2 PADANGSAMBIAN'
  );
  const alamatText = appSettings.alamat_sekolah || 'Jalan Kebo Iwa Banjar Batuparas';
  const telpText = appSettings.telepon_sekolah
    ? `Telepon: ${appSettings.telepon_sekolah}`
    : 'Telepon: (0361) 9093558';
  const alamatTelpText = [alamatText, telpText].filter(Boolean).join(', ');
  const contactLine2 = [
    appSettings.kode_pos ? `Kode Pos: ${appSettings.kode_pos}` : null,
    appSettings.email_sekolah ? `Email: ${appSettings.email_sekolah}` : null,
    appSettings.website_sekolah ? `Website: ${appSettings.website_sekolah}` : null,
    appSettings.faksimile ? `Faksimile: ${appSettings.faksimile}` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  const contentElements: KopLayoutElement[] = [];

  if (showAksara) {
    let currentY = 13;

    contentElements.push({
      id: 'aksara_dinas_text',
      type: 'text',
      content: transliterate(pemdaText),
      x: 120,
      y: currentY,
      width: 560,
      textAlign: 'center',
      fontWeight: 'normal',
      fontSize: 13,
      fontFamily: 'Noto Sans Balinese',
    });
    currentY += 22;

    contentElements.push({
      id: 'latin_dinas_text',
      type: 'text',
      content: pemdaText,
      x: 120,
      y: currentY,
      width: 560,
      textAlign: 'center',
      fontWeight: 'bold',
      fontSize: 14,
    });
    currentY += 22;

    contentElements.push({
      id: 'aksara_dinas_detail_text',
      type: 'text',
      content: transliterate(dinasDetailText),
      x: 120,
      y: currentY,
      width: 560,
      textAlign: 'center',
      fontWeight: 'normal',
      fontSize: 13,
      fontFamily: 'Noto Sans Balinese',
    });
    currentY += 22;

    contentElements.push({
      id: 'latin_dinas_detail_text',
      type: 'text',
      content: dinasDetailText,
      x: 120,
      y: currentY,
      width: 560,
      textAlign: 'center',
      fontWeight: 'bold',
      fontSize: 14,
    });
    currentY += 22;

    contentElements.push({
      id: 'aksara_sekolah_text',
      type: 'text',
      content: transliterate(sekolahText),
      x: 120,
      y: currentY,
      width: 560,
      textAlign: 'center',
      fontWeight: 'normal',
      fontSize: 17,
      fontFamily: 'Noto Sans Balinese',
    });
    currentY += 27;

    contentElements.push({
      id: 'latin_sekolah_text',
      type: 'text',
      content: sekolahText,
      x: 120,
      y: currentY,
      width: 560,
      textAlign: 'center',
      fontWeight: 'bold',
      fontSize: 18,
    });
    currentY += 22;

    contentElements.push({
      id: 'aksara_alamat_telp_text',
      type: 'text',
      content: transliterate(alamatTelpText),
      x: 120,
      y: currentY,
      width: 560,
      textAlign: 'center',
      fontWeight: 'normal',
      fontSize: 10,
      fontFamily: 'Noto Sans Balinese',
    });
    currentY += 18;

    contentElements.push({
      id: 'latin_alamat_telp_text',
      type: 'text',
      content: alamatTelpText,
      x: 120,
      y: currentY,
      width: 560,
      textAlign: 'center',
      fontWeight: 'normal',
      fontSize: 10,
    });
    currentY += 13;

    if (contactLine2) {
      contentElements.push({
        id: 'latin_kontak_lainnya_text',
        type: 'text',
        content: contactLine2,
        x: 120,
        y: currentY,
        width: 560,
        textAlign: 'center',
        fontWeight: 'normal',
        fontSize: 10,
      });
      currentY += 13;
    }

    const logoY = 50;
    const logoHeight = 85;
    contentElements.push(
      { id: 'logo_dinas_img', type: 'image', content: 'logo_dinas', x: 20, y: logoY, width: 85, height: logoHeight },
      { id: 'logo_sekolah_img', type: 'image', content: 'logo_sekolah', x: 695, y: logoY, width: 85, height: logoHeight }
    );

    const contentBottomY = Math.max(currentY, logoY + logoHeight);
    return [
      ...contentElements,
      { id: 'line_1', type: 'line', content: '', x: 10, y: contentBottomY + 5, width: 780, height: 3 },
    ];
  }

  let currentY = contactLine2 ? 36 : 40;
  contentElements.push({
    id: 'latin_dinas_text',
    type: 'text',
    content: pemdaText,
    x: 120,
    y: currentY,
    width: 560,
    textAlign: 'center',
    fontWeight: 'bold',
    fontSize: 15.5,
  });
  currentY += 23;

  contentElements.push({
    id: 'latin_dinas_detail_text',
    type: 'text',
    content: dinasDetailText,
    x: 120,
    y: currentY,
    width: 560,
    textAlign: 'center',
    fontWeight: 'bold',
    fontSize: 15.5,
  });
  currentY += 27;

  contentElements.push({
    id: 'latin_sekolah_text',
    type: 'text',
    content: sekolahText,
    x: 120,
    y: currentY,
    width: 560,
    textAlign: 'center',
    fontWeight: 'bold',
    fontSize: 21,
  });
  currentY += 24;

  contentElements.push({
    id: 'latin_alamat_telp_text',
    type: 'text',
    content: alamatTelpText,
    x: 120,
    y: currentY,
    width: 560,
    textAlign: 'center',
    fontWeight: 'normal',
    fontSize: 11.5,
  });
  currentY += 16;

  if (contactLine2) {
    contentElements.push({
      id: 'latin_kontak_lainnya_text',
      type: 'text',
      content: contactLine2,
      x: 120,
      y: currentY,
      width: 560,
      textAlign: 'center',
      fontWeight: 'normal',
      fontSize: 11,
    });
    currentY += 16;
  }

  const logoY = 36;
  const logoHeight = 88;
  contentElements.push(
    { id: 'logo_dinas_img', type: 'image', content: 'logo_dinas', x: 20, y: logoY, width: 88, height: logoHeight },
    { id: 'logo_sekolah_img', type: 'image', content: 'logo_sekolah', x: 692, y: logoY, width: 88, height: logoHeight }
  );

  const contentBottomY = Math.max(currentY, logoY + logoHeight);
  return [
    ...contentElements,
    { id: 'line_1', type: 'line', content: '', x: 10, y: contentBottomY + 8, width: 780, height: 3.5 },
  ];
}

export function resolveKopLayout(
  settings: KopLayoutSettings = {},
  _currentSemester = 'Ganjil'
): KopLayoutElement[] {
  const showAksara = settings.show_aksara_bali !== false;
  let rawLayout: unknown = settings.kop_layout ?? settings.kop_layout_Genap;

  if (typeof rawLayout === 'string') {
    try {
      rawLayout = JSON.parse(rawLayout);
    } catch {
      rawLayout = null;
    }
  }

  if (!Array.isArray(rawLayout) || rawLayout.length === 0) {
    return generateInitialLayout(settings);
  }

  const typedLayout = rawLayout as KopLayoutElement[];
  if (!showAksara) {
    const filtered = typedLayout.filter(
      (el) =>
        !el.id?.startsWith('aksara_') &&
        !el.id?.startsWith('kop_aksara_') &&
        el.fontFamily !== 'Noto Sans Balinese'
    );
    const hasCustomPositioning = typedLayout.some(
      (el) => el.id === 'latin_dinas_text' && el.y !== 35 && el.y !== 40 && el.y !== 36
    );
    if (!hasCustomPositioning) {
      return generateInitialLayout(settings);
    }
    return filtered;
  }

  return typedLayout;
}

export interface ComputedSchoolKop {
  pemdaText: string;
  dinasDetailText: string;
  sekolahText: string;
  alamatTelpText: string;
  contactLine2: string;
  aksaraPemda: string;
  aksaraDinas: string;
  aksaraSekolah: string;
  aksaraAlamatTelp: string;
}

/**
 * Menghitung seluruh baris Kop Surat Latin & Aksara Bali otomatis dari profil sekolah.
 */
export function buildSchoolKopData(school: {
  instansiInduk?: string;
  dinasPendidikan?: string;
  namaSekolah?: string;
  alamat?: string;
  kecamatan?: string;
  kabupatenKota?: string;
  provinsi?: string;
  kodePos?: string;
  telepon?: string;
  email?: string;
  website?: string;
  faksimile?: string;
  npsn?: string;
}): ComputedSchoolKop {
  const pemdaText = (
    school.instansiInduk?.trim() ||
    generatePemdaText(school.kabupatenKota, school.provinsi)
  ).toUpperCase();
  const dinasDetailText = (
    school.dinasPendidikan?.trim() || 'DINAS PENDIDIKAN KEPEMUDAAN DAN OLAHRAGA'
  ).toUpperCase();
  const sekolahText = expandAndCapitalizeSchoolName(school.namaSekolah || '');
  const addressParts = [
    school.alamat?.trim(),
    school.telepon?.trim() ? `Telepon: ${school.telepon.trim()}` : null,
  ].filter(Boolean);
  const alamatTelpText = addressParts.join(', ');

  const contactLine2 = [
    school.kodePos?.trim() ? `Kode Pos: ${school.kodePos.trim()}` : null,
    school.email?.trim() ? `Email: ${school.email.trim()}` : null,
    school.website?.trim() ? `Website: ${school.website.trim()}` : null,
    school.faksimile?.trim() ? `Faksimile: ${school.faksimile.trim()}` : null,
    school.npsn?.trim() ? `NPSN: ${school.npsn.trim()}` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  return {
    pemdaText,
    dinasDetailText,
    sekolahText,
    alamatTelpText,
    contactLine2,
    aksaraPemda: transliterate(pemdaText),
    aksaraDinas: transliterate(dinasDetailText),
    aksaraSekolah: transliterate(sekolahText),
    aksaraAlamatTelp: transliterate(alamatTelpText),
  };
}

/**
 * Menghapus latar belakang polos pada gambar base64 (misal latar putih lambang sekolah/dinas).
 */
export function removeImageBackground(base64String: string, tolerance = 24): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context tidak tersedia.'));
        return;
      }

      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);

      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;

      let bgR = data[0];
      let bgG = data[1];
      let bgB = data[2];

      if (data[3] === 0) {
        let foundBg = false;
        const corners = [
          (canvas.width - 1) * 4,
          (canvas.height - 1) * canvas.width * 4,
          ((canvas.height - 1) * canvas.width + canvas.width - 1) * 4,
        ];
        for (const cornerIdx of corners) {
          if (data[cornerIdx + 3] > 0) {
            bgR = data[cornerIdx];
            bgG = data[cornerIdx + 1];
            bgB = data[cornerIdx + 2];
            foundBg = true;
            break;
          }
        }
        if (!foundBg) {
          resolve(canvas.toDataURL('image/png'));
          return;
        }
      }

      for (let i = 0; i < data.length; i += 4) {
        const distance = Math.sqrt(
          Math.pow(data[i] - bgR, 2) +
            Math.pow(data[i + 1] - bgG, 2) +
            Math.pow(data[i + 2] - bgB, 2)
        );
        if (distance <= tolerance) {
          data[i + 3] = 0;
        }
      }

      ctx.putImageData(imageData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };

    img.onerror = () => {
      reject(new Error('Gagal memuat gambar untuk diproses. Pastikan file gambar valid.'));
    };

    img.src = base64String;
  });
}

/**
 * Validasi URL gambar lambang (menerima https/http, path lokal aman, atau data URL raster PNG/JPEG/WebP).
 */
export function isSafeEmblemUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
