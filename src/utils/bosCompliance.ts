import type { FinanceEntry } from '../types/school';

export type BosComplianceStatus = 'BOLEH' | 'PERLU_CEK' | 'DILARANG';

export interface BosAllowedComponent {
  id: string;
  nomor: number;
  judul: string;
  ringkasan: string;
  contohBelanja: string[];
  kodeRekeningHint: string;
  aturanPorsi?: string;
  catatanPenting: string;
  jenjangKhusus?: string;
  keywords: string[];
}

export interface BosProhibitionRule {
  id: string;
  kode: string;
  judul: string;
  penjelasan: string;
  alternatifSolusi: string;
  keywords: string[];
}

export interface BosEvaluationInput {
  uraian: string;
  kodeRekening?: string;
  sumberDana?: FinanceEntry['sumberDana'] | string;
  jenis?: FinanceEntry['jenis'];
  jumlah?: number;
  totalPaguTahunan?: number;
}

export interface BosEvaluationResult {
  status: BosComplianceStatus;
  judulSingkat: string;
  komponenTerkait: string;
  kodeRekeningSaran: string;
  alasanHukum: string;
  rekomendasi: string;
  batasPorsi?: string;
  categoryBucket: 'buku' | 'pemeliharaan' | 'honor' | 'operasional' | 'terlarang' | 'umum';
}

export interface BosBudgetAllocationSummary {
  paguTahunan: number;
  totalRealisasiBos: number;
  persentaseSerapan: number;
  bukuNominal: number;
  bukuPersen: number;
  bukuMemenuhiMinimal10: boolean;
  pemeliharaanNominal: number;
  pemeliharaanPersen: number;
  pemeliharaanMelebihi20: boolean;
  honorNominal: number;
  honorPersen: number;
  honorMelebihi20: boolean;
  flaggedProhibitedCount: number;
  flaggedCheckCount: number;
  evaluationsById: Record<string, BosEvaluationResult>;
}

/**
 * 12 Komponen Penggunaan Dana BOS Reguler sesuai Permendikdasmen Nomor 8 Tahun 2025
 * (penyempurnaan Permendikbudristek No. 63 Tahun 2023).
 */
export const BOS_ALLOWED_COMPONENTS: BosAllowedComponent[] = [
  {
    id: 'ppdb',
    nomor: 1,
    judul: 'Penerimaan Peserta Didik Baru (PPDB / SPMB)',
    ringkasan:
      'Pembiayaan persiapan, pendataan, penyediaan formulir, publikasi resmi, dan Masa Pengenalan Lingkungan Sekolah (MPLS).',
    contohBelanja: [
      'Cetak brosur, spanduk informasi, dan formulir pendaftaran',
      'Konsumsi panitia serta perlengkapan MPLS siswa baru',
      'Penggandaan berkas administrasi daftar ulang siswa',
    ],
    kodeRekeningHint: '5.1.2.01',
    catatanPenting:
      'Tidak diperbolehkan menyewa aplikasi PPDB berbayar dari pihak ketiga apabila pemerintah daerah sudah menyediakan sistem resmi.',
    keywords: ['ppdb', 'spmb', 'mpls', 'peserta didik baru', 'penerimaan siswa', 'formulir pendaftaran', 'daftar ulang'],
  },
  {
    id: 'perpustakaan',
    nomor: 2,
    judul: 'Pengembangan Perpustakaan & Layanan Pojok Baca',
    ringkasan:
      'Pengadaan buku teks utama/pendamping Kurikulum Merdeka, buku pengayaan/nonteks bermutu, buku digital, dan pengelolaan pojok baca kelas.',
    contohBelanja: [
      'Pembelian buku teks pelajaran dan buku panduan guru',
      'Pengadaan buku bacaan bermutu/literasi & rak pojok baca',
      'Langganan buku digital resmi / perawatan koleksi perpustakaan',
    ],
    kodeRekeningHint: '5.2.5.01',
    aturanPorsi: 'Wajib dialokasikan minimal 10% dari total pagu BOS Reguler per tahun.',
    catatanPenting:
      'Pastikan buku dibeli sesuai daftar rekomendasi/katalog resmi dan sekolah tidak menjadi penjual buku kepada siswa.',
    keywords: ['buku', 'perpustakaan', 'pojok baca', 'literasi', 'buku teks', 'nonteks', 'modul ajar cetak', 'referensi'],
  },
  {
    id: 'pembelajaran_ekskul',
    nomor: 3,
    judul: 'Kegiatan Pembelajaran & Ekstrakurikuler',
    ringkasan:
      'Penyediaan alat dan bahan habis pakai praktik kelas, kegiatan P5/kokurikuler, UKS, kepramukaan, seni, olahraga, dan lomba siswa.',
    contohBelanja: [
      'Bahan praktik IPA, seni budaya, olahraga, dan P5',
      'Pembinaan ekstrakurikuler Pramuka, tari, olahraga, atau PMR',
      'Biaya pendaftaran/keikutsertaan lomba siswa resmi (OSN/O2SN/FLS2N)',
    ],
    kodeRekeningHint: '5.1.2.01',
    catatanPenting:
      'Pengadaan seragam khusus ekskul/lomba bersifat inventaris/milik sekolah, bukan seragam harian pribadi siswa.',
    keywords: ['pembelajaran', 'ekstrakurikuler', 'ekskul', 'pramuka', 'praktikum', 'alat peraga', 'lomba', 'osn', 'o2sn', 'fls2n', 'p5', 'kokurikuler', 'uks', 'p3k'],
  },
  {
    id: 'asesmen_evaluasi',
    nomor: 4,
    judul: 'Asesmen & Evaluasi Pembelajaran',
    ringkasan:
      'Penyelenggaraan asesmen formatif, sumatif, Asesmen Nasional (ANBK), ujian sekolah, dan penggandaan soal/rapor.',
    contohBelanja: [
      'Penggandaan naskah soal ulangan, PTS, PAS, dan ujian sekolah',
      'Konsumsi dan operasional proktor/teknisi Asesmen Nasional (ANBK)',
      'Kertas/sampul rapor dan instrumen evaluasi hasil belajar',
    ],
    kodeRekeningHint: '5.1.2.01',
    catatanPenting:
      'Hanya untuk asesmen yang dilaksanakan sekolah atau program resmi kementerian/dinas.',
    keywords: ['asesmen', 'evaluasi', 'ujian', 'ulangan', 'anbk', 'rapor', 'pts', 'pas', 'soal', 'sumatif', 'formatif'],
  },
  {
    id: 'administrasi_sekolah',
    nomor: 5,
    judul: 'Pelaksanaan Administrasi Kegiatan Sekolah',
    ringkasan:
      'Pembelian alat tulis kantor (ATK), perlengkapan kebersihan, cetak dokumen persuratan, dan kebutuhan operasional harian sekolah.',
    contohBelanja: [
      'Kertas HVS, tinta printer, pulpen, map arsip, dan materai',
      'Alat kebersihan (sapu, disinfektan, tempat sampah) dan protokol kesehatan',
      'Konsumsi rapat dinas/dewan guru & penyusunan RKAS/Dapodik',
    ],
    kodeRekeningHint: '5.1.2.01',
    catatanPenting:
      'Konsumsi rapat harus wajar sesuai standar biaya daerah dan disertai daftar hadir serta notulensi.',
    keywords: ['atk', 'alat tulis', 'administrasi', 'kertas', 'tinta', 'toner', 'materai', 'kebersihan', 'rapat', 'dapodik', 'persuratan', 'fotokopi'],
  },
  {
    id: 'pengembangan_profesi',
    nomor: 6,
    judul: 'Pengembangan Profesi Guru & Tenaga Kependidikan',
    ringkasan:
      'Peningkatan kompetensi guru dan tendik melalui KKG/MGMP, MKKS, komunitas belajar, in-house training, atau lokakarya relevan.',
    contohBelanja: [
      'Transportasi dan konsumsi kegiatan KKG / MGMP / Komunitas Belajar',
      'Honor narasumber ahli pelatihan kurikulum/pembelajaran di sekolah',
      'Biaya bimbingan teknis pengelolaan Dapodik / ARKAS resmi',
    ],
    kodeRekeningHint: '5.1.2.02',
    catatanPenting:
      'Dilarang membiayai sosialisasi/pelatihan pihak luar yang tidak relevan dengan peningkatan mutu pendidikan atau tidak memiliki dasar resmi.',
    keywords: ['pelatihan', 'workshop', 'lokakarya', 'kkg', 'mgmp', 'bimtek', 'komunitas belajar', 'iht', 'pengembangan profesi', 'narasumber'],
  },
  {
    id: 'daya_jasa',
    nomor: 7,
    judul: 'Pembiayaan Langganan Daya & Jasa',
    ringkasan:
      'Pembayaran tagihan utilitas rutin sekolah agar operasional belajar mengajar dan sistem digital berjalan lancar.',
    contohBelanja: [
      'Tagihan listrik PLN, air PDAM, telepon sekolah, dan gas',
      'Langganan internet sekolah berkecepatan memadai untuk ANBK/Dapodik',
      'Sewa genset/penambahan daya listrik sementara saat dibutuhkan',
    ],
    kodeRekeningHint: '5.1.2.02',
    catatanPenting:
      'Rekening/tagihan wajib atas nama satuan pendidikan atau kontrak resmi sekolah (bukan tagihan rumah pribadi).',
    keywords: ['listrik', 'pln', 'air', 'pdam', 'internet', 'wifi', 'indihome', 'telepon', 'daya dan jasa', 'langganan', 'token listrik', 'pulsa modem'],
  },
  {
    id: 'pemeliharaan_sarpras',
    nomor: 8,
    judul: 'Pemeliharaan Sarana & Prasarana Sekolah (Rusak Ringan)',
    ringkasan:
      'Perbaikan ringan bangunan, pengecatan, penggantian genteng/kunci/kaca pecah, perbaikan sanitasi/WC, serta servis meja-kursi kelas.',
    contohBelanja: [
      'Pengecatan dinding ruang kelas, ganti lampu, saklar, dan kunci pintu',
      'Perbaikan atap bocor ringan, keran air/toilet siswa, dan pagar sekolah',
      'Perbaikan meja, kursi siswa, dan papan tulis yang rusak ringan',
    ],
    kodeRekeningHint: '5.1.2.03',
    aturanPorsi: 'Batas maksimal 20% dari total pagu dana BOS Reguler per tahun.',
    catatanPenting:
      'HANYA untuk kategori RUSAK RINGAN. Dilarang keras untuk renovasi rusak sedang/berat atau membangun gedung/ruang kelas baru.',
    keywords: ['pemeliharaan', 'perbaikan ringan', 'rusak ringan', 'cat', 'pengecatan', 'mebel', 'meja kursi', 'toilet', 'sanitasi', 'genteng', 'kaca', 'kunci', 'pagar', 'servis ac'],
  },
  {
    id: 'multimedia',
    nomor: 9,
    judul: 'Penyediaan Alat Multimedia Pembelajaran',
    ringkasan:
      'Pengadaan atau perbaikan perangkat TIK pendukung pembelajaran interaktif di kelas dan laboratorium komputer.',
    contohBelanja: [
      'Laptop/komputer pembelajaran, proyektor LCD, layar proyeksi, atau printer',
      'Perawatan rutin komputer/laptop inventaris sekolah untuk ANBK',
      'Perangkat audio pembelajaran kelas atau papan interaktif',
    ],
    kodeRekeningHint: '5.2.2.01',
    catatanPenting:
      'Pengadaan aset modal wajib dicatat di Inventaris Barang Milik Daerah/Sekolah (KIB) dan mengikuti ketentuan pengadaan (SIPLah).',
    keywords: ['multimedia', 'proyektor', 'lcd', 'laptop', 'komputer', 'pc', 'printer', 'scanner', 'speaker', 'tik', 'layar'],
  },
  {
    id: 'kompetensi_keahlian',
    nomor: 10,
    judul: 'Penyelenggaraan Kegiatan Peningkatan Kompetensi Keahlian',
    ringkasan:
      'Mendukung pembelajaran berbasis proyek/produksi, Uji Kompetensi Keahlian (UKK), dan sertifikasi kompetensi siswa.',
    contohBelanja: [
      'Bahan habis pakai praktik bengkel/lab kejuruan',
      'Biaya operasional Uji Kompetensi Keahlian (UKK) bersama DUDI/LSP',
    ],
    kodeRekeningHint: '5.1.2.01',
    jenjangKhusus: 'Khusus jenjang SMK dan SMALB sesuai kebutuhan program keahlian.',
    catatanPenting: 'Diperuntukkan bagi satuan pendidikan kejuruan/khusus.',
    keywords: ['ukk', 'kompetensi keahlian', 'bengkel', 'smk', 'kejuruan', 'lsp', 'sertifikasi siswa'],
  },
  {
    id: 'keterserapan_lulusan',
    nomor: 11,
    judul: 'Mendukung Keterserapan Lulusan (BKK & Pemagangan)',
    ringkasan:
      'Fasilitasi Bursa Kerja Khusus (BKK), penelusuran tamatan (tracer study), dan kerja sama pemagangan industri (PKL).',
    contohBelanja: [
      'Operasional bursa kerja khusus (BKK) dan tracer study alumni',
      'Koordinasi penempatan pemagangan / PKL dengan dunia kerja',
    ],
    kodeRekeningHint: '5.1.2.02',
    jenjangKhusus: 'Khusus jenjang SMK / SMALB.',
    catatanPenting: 'Tidak termasuk uang saku pribadi siswa di luar ketentuan resmi.',
    keywords: ['bkk', 'bursa kerja', 'tracer study', 'pemagangan', 'pkl', 'keterserapan lulusan'],
  },
  {
    id: 'honorarium',
    nomor: 12,
    judul: 'Pembayaran Honorarium Guru & Tendik Non-ASN',
    ringkasan:
      'Pembayaran honor rutin bagi guru dan tenaga kependidikan bukan ASN yang memenuhi syarat administratif dan jam kerja resmi.',
    contohBelanja: [
      'Honor guru honorer (GTT) tercatat di Dapodik, ber-NUPTK, belum punya sertifikat pendidik/TPG',
      'Honor tenaga administrasi/operator Dapodik/petugas kebersihan Non-ASN',
    ],
    kodeRekeningHint: '5.1.2.02',
    aturanPorsi:
      'Batas maksimal 20% dari total pagu BOS pada Sekolah Negeri (40% khusus kondisi tertentu/swasta sesuai juknis berlaku).',
    catatanPenting:
      'DILARANG membayar honor kepada PNS, PPPK (ASN), atau guru yang telah menerima Tunjangan Profesi Guru (TPG). Pastikan tercantum di Dapodik sebelum batas cut-off.',
    keywords: ['honor', 'honorarium', 'gtt', 'ptt', 'honorer', 'non-asn', 'non asn', 'operator sekolah', 'penjaga sekolah'],
  },
];

/**
 * Daftar Larangan Penggunaan Dana BOSP sesuai Pasal 60 Permendikdasmen Nomor 8 Tahun 2025.
 */
export const BOS_PROHIBITIONS: BosProhibitionRule[] = [
  {
    id: 'prohibit_asn_honor',
    kode: 'Pasal 60 & Ketentuan Honor',
    judul: 'Membayar Honorarium Guru/Tendik ASN (PNS, PPPK) atau Penerima TPG',
    penjelasan:
      'Dana BOSP dilarang digunakan untuk membayar honor rutin maupun insentif tambahan kepada guru/tendik berstatus PNS, PPPK, atau guru yang sudah menerima Tunjangan Profesi Guru (TPG/Sertifikasi).',
    alternatifSolusi:
      'Penghasilan dan tunjangan ASN bersumber dari belanja pegawai APBN/APBD, sedangkan honor BOS hanya untuk Non-ASN yang memenuhi syarat juknis.',
    keywords: ['honor pns', 'honor pppk', 'honor asn', 'insentif pns', 'insentif pppk', 'gaji pns', 'gaji pppk', 'honor guru sertifikasi', 'honor tpg', 'guru asn'],
  },
  {
    id: 'prohibit_heavy_renovation',
    kode: 'Pasal 60 & Batas Sarpras',
    judul: 'Membangun Gedung Baru atau Memperbaiki Kerusakan Sedang/Berat',
    penjelasan:
      'Dana BOS hanya boleh untuk pemeliharaan kategori RUSAK RINGAN. Rehabilitasi kerusakan sedang/berat (misal ganti rangka atap roboh, cor struktur beton, bangun ruang kelas baru) dilarang menggunakan BOS.',
    alternatifSolusi:
      'Ajukan usulan perbaikan rusak sedang/berat atau pembangunan RKB melalui Dana Alokasi Khusus (DAK) Fisik atau APBD Dinas Pendidikan.',
    keywords: ['bangun gedung', 'gedung baru', 'ruang kelas baru', 'rkb', 'rusak berat', 'rusak sedang', 'rehab berat', 'rehab sedang', 'pembangunan baru', 'cor lantai', 'bangun pagar baru'],
  },
  {
    id: 'prohibit_finance_software',
    kode: 'Larangan Belanja Aplikasi',
    judul: 'Membeli Software Pelaporan BOS atau Sewa Aplikasi Pendataan Berbayar',
    penjelasan:
      'Sekolah dilarang menggunakan dana BOS untuk membeli perangkat lunak (software) pelaporan keuangan BOS komersial maupun menyewa aplikasi PPDB/presensi/rapor berbayar yang duplikatif dengan sistem resmi pemerintah.',
    alternatifSolusi:
      'Gunakan aplikasi resmi ARKAS (Aplikasi Rencana Kegiatan dan Anggaran Sekolah) & Dapodik dari Kemendikdasmen yang disediakan gratis.',
    keywords: ['software bos', 'aplikasi keuangan', 'software pelaporan', 'beli aplikasi akuntansi', 'sewa aplikasi ppdb', 'beli software rapor'],
  },
  {
    id: 'prohibit_personal_transfer',
    kode: 'Pasal 60 Huruf a-b',
    judul: 'Mentransfer ke Rekening Pribadi, Meminjamkan, atau Membungakan Dana',
    penjelasan:
      'Dilarang keras mentransfer dana BOS ke rekening pribadi pegawai/pihak lain di luar mekanisme pembayaran sah, meminjamkan dana ke pihak lain, atau membungakan dana di instrumen pribadi.',
    alternatifSolusi:
      'Seluruh pencairan dan pembayaran wajib dilakukan melalui mekanisme non-tunai/kas resmi rekening satuan pendidikan sesuai bukti sah pada ARKAS.',
    keywords: ['rekening pribadi', 'pinjam', 'pinjaman', 'kasbon', 'bungakan', 'deposito pribadi', 'transfer pribadi'],
  },
  {
    id: 'prohibit_personal_needs',
    kode: 'Pasal 60 Huruf h',
    judul: 'Membiayai Kebutuhan Pribadi Guru, Tendik, atau Siswa',
    penjelasan:
      'Dana BOS dilarang untuk membeli kebutuhan konsumtif pribadi seperti seragam guru/siswa pribadi, sepatu, tas pribadi, pengobatan pribadi, jalan-jalan/rekreasi, atau bingkisan hari raya.',
    alternatifSolusi:
      'Bantuan perlengkapan siswa miskin dapat diarahkan melalui Program Indonesia Pintar (PIP) atau bantuan sosial daerah.',
    keywords: ['kebutuhan pribadi', 'seragam pribadi', 'baju guru', 'sepatu siswa', 'rekreasi', 'wisata', 'studi tour', 'piknik', 'thr', 'parsel', 'bingkisan lebaran', 'bingkisan galungan', 'pengobatan pribadi'],
  },
  {
    id: 'prohibit_double_funding',
    kode: 'Pasal 60 (Double Funding)',
    judul: 'Pendanaan Ganda (Double Funding) atas Kegiatan yang Sudah Dibiayai APBD/APBN',
    penjelasan:
      'Satu pos belanja atau kegiatan yang sudah dibiayai penuh oleh APBD, APBN, atau hibah sah lainnya tidak boleh dibayar ulang dengan dana BOSP.',
    alternatifSolusi:
      'Pastikan pembagian sumber dana di RKAS jelas sehingga tidak terjadi kuitansi ganda untuk item dan periode yang sama.',
    keywords: ['double funding', 'pendanaan ganda', 'sudah dibiayai apbd', 'dibayar ganda', 'biaya ganda'],
  },
  {
    id: 'prohibit_investment_distributor',
    kode: 'Pasal 60 Huruf c & j',
    judul: 'Membeli Saham/Investasi atau Menjadi Pengepul/Penjual Buku kepada Siswa',
    penjelasan:
      'Sekolah dan dana BOS dilarang diinvestasikan ke instrumen keuangan berisiko atau digunakan untuk memperjualbelikan buku/LKS kepada peserta didik.',
    alternatifSolusi:
      'Buku yang dibeli dari BOS menjadi koleksi perpustakaan/dipinjamkan gratis kepada siswa.',
    keywords: ['saham', 'investasi', 'crypto', 'reksadana', 'jual buku', 'jual lks', 'pengepul'],
  },
  {
    id: 'prohibit_unpriority_ceremony',
    kode: 'Pasal 60 Huruf g',
    judul: 'Membiayai Kegiatan Seremonial Mewah / Tidak Relevan & Pelatihan Tak Resmi',
    penjelasan:
      'Dilarang membiayai perayaan perpisahan mewah, sewa hotel/gedung pesta non-kedinasan, atau menghadiri pelatihan/sosialisasi pihak luar yang tidak relevan dengan program sekolah.',
    alternatifSolusi:
      'Gunakan aula sekolah secara sederhana untuk pelepasan siswa atau alokasikan dana hanya pada pelatihan bermutu melalui KKG/MGMP/Dinas.',
    keywords: ['seremonial', 'pesta', 'perpisahan mewah', 'sewa ballroom', 'hotel mewah', 'karangan bunga', 'sosialisasi tidak resmi'],
  },
  {
    id: 'prohibit_guru_asn_bendahara',
    kode: 'Tata Kelola BOSP 2025/2026',
    judul: 'Guru ASN Merangkap Jabatan Sebagai Bendahara BOS',
    penjelasan:
      'Sesuai pedoman tata kelola terbaru, guru berstatus ASN diprioritaskan fokus pada tugas mengajar dan tidak merangkap jabatan sebagai Bendahara BOS apabila tersedia Tenaga Kependidikan (TU/Non-guru).',
    alternatifSolusi:
      'Tunjuk Tenaga Kependidikan/Tata Usaha ASN atau Tendik tetap sekolah sebagai Bendahara BOS melalui SK Kepala Sekolah.',
    keywords: ['bendahara bos guru asn', 'guru asn jadi bendahara', 'rangkap bendahara'],
  },
];

function includesAny(haystack: string, keywords: string[]): boolean {
  return keywords.some((kw) => haystack.includes(kw));
}

export function evaluateBosExpense(input: BosEvaluationInput): BosEvaluationResult {
  const rawUraian = (input.uraian || '').trim();
  const normalized = `${rawUraian} ${input.kodeRekening || ''}`.toLowerCase();

  if (input.jenis === 'Penerimaan') {
    return {
      status: 'BOLEH',
      judulSingkat: 'Penerimaan / Pencairan Dana Sekolah Sah',
      komponenTerkait: 'Penerimaan Kas Umum & RKAS',
      kodeRekeningSaran: input.kodeRekening || '4.1.4.01',
      alasanHukum:
        'Pencatatan penerimaan dana BOS Reguler/Kinerja maupun APBD pada Rekening Satuan Pendidikan merupakan prosedur wajib sebelum pembelanjaan dilakukan.',
      rekomendasi: 'Pastikan nominal cocok dengan SP2D/rekening koran bank dan langsung dicatat ke ARKAS.',
      categoryBucket: 'umum',
    };
  }

  if (rawUraian.length < 3) {
    return {
      status: 'PERLU_CEK',
      judulSingkat: 'Lengkapi Uraian Rencana Belanja',
      komponenTerkait: 'Menunggu Identifikasi Komponen',
      kodeRekeningSaran: input.kodeRekening || '5.1.2.01',
      alasanHukum:
        'Sistem memerlukan uraian kegiatan atau barang yang lebih jelas untuk mencocokkan kesesuaian terhadap 12 komponen dan Pasal 60 Permendikdasmen No. 8 Tahun 2025.',
      rekomendasi:
        'Tuliskan jenis barang/jasa, sasaran penerima, atau tujuan kegiatan (contoh: "Pembelian buku teks kelas IV" atau "Honor GTT bulan Oktober").',
      categoryBucket: 'umum',
    };
  }

  // 1. Check strict prohibitions first
  // Honor ASN/PNS/PPPK/TPG (ensure "non-asn" / "non asn" is NOT misclassified as "asn")
  const hasNonAsnMarker = /\b(non[-\s]?asn|bukan\s+asn|gtt|ptt|honorer)\b/.test(normalized);
  const hasAsnOrTpgMarker = /\b(asn|pns|pppk|p3k|tpg|sertifikasi)\b/.test(normalized);
  if (
    (normalized.includes('honor') ||
      normalized.includes('insentif') ||
      normalized.includes('gaji') ||
      normalized.includes('tunjangan')) &&
    hasAsnOrTpgMarker &&
    !hasNonAsnMarker
  ) {
    const rule = BOS_PROHIBITIONS[0];
    return {
      status: 'DILARANG',
      judulSingkat: rule.judul,
      komponenTerkait: `DILARANG (${rule.kode})`,
      kodeRekeningSaran: '-',
      alasanHukum: rule.penjelasan,
      rekomendasi: rule.alternatifSolusi,
      categoryBucket: 'terlarang',
    };
  }

  // Heavy renovation / building new structure
  if (
    includesAny(normalized, [
      'rusak berat',
      'rusak sedang',
      'rehab berat',
      'rehab sedang',
      'gedung baru',
      'bangun gedung',
      'ruang kelas baru',
      'rkb',
      'pembangunan gedung',
      'bangun ruang',
      'cor lantai',
      'renovasi total',
      'renovasi berat',
    ])
  ) {
    const rule = BOS_PROHIBITIONS[1];
    return {
      status: 'DILARANG',
      judulSingkat: rule.judul,
      komponenTerkait: `DILARANG (${rule.kode})`,
      kodeRekeningSaran: '-',
      alasanHukum: rule.penjelasan,
      rekomendasi: rule.alternatifSolusi,
      categoryBucket: 'terlarang',
    };
  }

  // Financial reporting software / paid PPDB app
  const isCommercialSoftware =
    (normalized.includes('software') || normalized.includes('aplikasi')) &&
    (normalized.includes('keuangan') ||
      normalized.includes('pelaporan bos') ||
      normalized.includes('pelaporan keuangan') ||
      normalized.includes('akuntansi') ||
      (normalized.includes('ppdb') && (normalized.includes('sewa') || normalized.includes('berbayar'))) ||
      (normalized.includes('rapor') && normalized.includes('beli')));
  if (
    isCommercialSoftware ||
    includesAny(normalized, [
      'software keuangan',
      'software bos',
      'aplikasi keuangan',
      'aplikasi pelaporan bos',
      'aplikasi akuntansi',
      'sewa aplikasi ppdb',
      'aplikasi ppdb berbayar',
      'beli software rapor',
    ])
  ) {
    const rule = BOS_PROHIBITIONS[2];
    return {
      status: 'DILARANG',
      judulSingkat: rule.judul,
      komponenTerkait: `DILARANG (${rule.kode})`,
      kodeRekeningSaran: '-',
      alasanHukum: rule.penjelasan,
      rekomendasi: rule.alternatifSolusi,
      categoryBucket: 'terlarang',
    };
  }

  // Match other explicit prohibition rules
  for (const rule of BOS_PROHIBITIONS.slice(3)) {
    if (includesAny(normalized, rule.keywords)) {
      return {
        status: 'DILARANG',
        judulSingkat: rule.judul,
        komponenTerkait: `DILARANG (${rule.kode})`,
        kodeRekeningSaran: '-',
        alasanHukum: rule.penjelasan,
        rekomendasi: rule.alternatifSolusi,
        categoryBucket: 'terlarang',
      };
    }
  }

  // 2. Conditional / capped categories requiring verification
  // Honorarium Non-ASN
  if (includesAny(normalized, ['honor', 'gtt', 'ptt', 'honorer', 'non-asn', 'non asn', 'upah'])) {
    const comp = BOS_ALLOWED_COMPONENTS.find((c) => c.id === 'honorarium')!;
    const pagu = input.totalPaguTahunan || 0;
    const nominal = input.jumlah || 0;
    const overSingleTx = pagu > 0 && nominal > pagu * 0.2;
    return {
      status: 'PERLU_CEK',
      judulSingkat: 'Boleh Khusus Non-ASN Memenuhi Syarat (Cek Batas 20%)',
      komponenTerkait: `Komponen ${comp.nomor}: ${comp.judul}`,
      kodeRekeningSaran: comp.kodeRekeningHint,
      batasPorsi: comp.aturanPorsi,
      alasanHukum: overSingleTx
        ? `Nominal transaksi (${nominal.toLocaleString('id-ID')}) melebihi 20% pagu BOS tahunan. ${comp.catatanPenting}`
        : `Diperbolehkan HANYA untuk guru/tendik Non-ASN yang tercatat di Dapodik, ber-NUPTK/memenuhi syarat juknis, dan bukan penerima TPG. ${comp.aturanPorsi}`,
      rekomendasi:
        'Verifikasi SK Kepala Sekolah, daftar hadir, dan status Non-ASN (bukan PNS/PPPK/penerima TPG) sebelum input ke ARKAS.',
      categoryBucket: 'honor',
    };
  }

  // Maintenance / renovation ambiguous vs explicit light repair
  if (includesAny(normalized, ['renovasi', 'rehab', 'perbaikan gedung', 'perbaikan atap', 'perbaikan kelas'])) {
    const comp = BOS_ALLOWED_COMPONENTS.find((c) => c.id === 'pemeliharaan_sarpras')!;
    return {
      status: 'PERLU_CEK',
      judulSingkat: 'Pastikan Kategori Kerusakan Hanya Rusak Ringan (Maks 20%)',
      komponenTerkait: `Komponen ${comp.nomor}: ${comp.judul}`,
      kodeRekeningSaran: comp.kodeRekeningHint,
      batasPorsi: comp.aturanPorsi,
      alasanHukum:
        'Istilah renovasi/perbaikan gedung perlu diperiksa tingkat kerusakannya. BOS hanya memperbolehkan pemeliharaan RUSAK RINGAN dengan batas maksimal 20% dari pagu tahunan.',
      rekomendasi:
        'Lampirkan foto kondisi awal & berita acara pemeriksaan bahwa kerusakan termasuk kategori ringan (bukan rusak sedang/berat atau bangun baru).',
      categoryBucket: 'pemeliharaan',
    };
  }

  if (includesAny(normalized, BOS_ALLOWED_COMPONENTS[7].keywords)) {
    const comp = BOS_ALLOWED_COMPONENTS[7];
    return {
      status: 'BOLEH',
      judulSingkat: 'Boleh — Pemeliharaan Sarpras Rusak Ringan',
      komponenTerkait: `Komponen ${comp.nomor}: ${comp.judul}`,
      kodeRekeningSaran: comp.kodeRekeningHint,
      batasPorsi: comp.aturanPorsi,
      alasanHukum: `${comp.ringkasan} Memenuhi aturan Permendikdasmen No. 8 Tahun 2025 selama termasuk rusak ringan.`,
      rekomendasi: 'Pantau akumulasi total belanja pemeliharaan agar tidak melewati batas 20% dari pagu BOS tahunan.',
      categoryBucket: 'pemeliharaan',
    };
  }

  // Library & Books (minimum 10% rule)
  if (includesAny(normalized, BOS_ALLOWED_COMPONENTS[1].keywords)) {
    const comp = BOS_ALLOWED_COMPONENTS[1];
    return {
      status: 'BOLEH',
      judulSingkat: 'Boleh — Pengembangan Perpustakaan & Buku',
      komponenTerkait: `Komponen ${comp.nomor}: ${comp.judul}`,
      kodeRekeningSaran: comp.kodeRekeningHint,
      batasPorsi: comp.aturanPorsi,
      alasanHukum: `${comp.ringkasan} Sesuai Permendikdasmen No. 8 Tahun 2025, sekolah justru wajib memenuhi alokasi minimal 10% untuk pengadaan buku/perpustakaan.`,
      rekomendasi: 'Catat buku baru ke buku induk perpustakaan dan inventaris sekolah setelah barang diterima melalui SIPLah.',
      categoryBucket: 'buku',
    };
  }

  // Match all remaining allowed components
  for (const comp of BOS_ALLOWED_COMPONENTS) {
    if (comp.id === 'perpustakaan' || comp.id === 'pemeliharaan_sarpras' || comp.id === 'honorarium') {
      continue;
    }
    if (includesAny(normalized, comp.keywords)) {
      return {
        status: 'BOLEH',
        judulSingkat: `Boleh — ${comp.judul}`,
        komponenTerkait: `Komponen ${comp.nomor}: ${comp.judul}`,
        kodeRekeningSaran: comp.kodeRekeningHint,
        batasPorsi: comp.aturanPorsi || comp.jenjangKhusus,
        alasanHukum: `${comp.ringkasan} ${comp.catatanPenting}`,
        rekomendasi: `Gunakan kode rekening kelompok ${comp.kodeRekeningHint} pada ARKAS dan lengkapi nota/faktur pajak sesuai ketentuan pengadaan.`,
        categoryBucket: 'operasional',
      };
    }
  }

  // Fallback for unrecognized expenses
  return {
    status: 'PERLU_CEK',
    judulSingkat: 'Perlu Verifikasi Kesesuaian 12 Komponen BOS',
    komponenTerkait: 'Belum Terpetakan Otomatis ke 12 Komponen',
    kodeRekeningSaran: input.kodeRekening || '5.1.2.01',
    alasanHukum:
      'Uraian belanja ini belum menyebut kata kunci komponen standar secara langsung. Pastikan bukan kebutuhan pribadi, seremonial mewah, atau pendanaan ganda.',
    rekomendasi:
      'Bandingkan uraian belanja dengan daftar 12 Komponen Penggunaan BOSP sebelum menginput ke RKAS/ARKAS, atau perjelas deskripsi barang/jasa.',
    categoryBucket: 'umum',
  };
}

export function analyzeBosBudgetAllocation(
  finance: FinanceEntry[],
  paguTahunan: number
): BosBudgetAllocationSummary {
  const safePagu = Math.max(0, paguTahunan);
  const bosExpenses = finance.filter(
    (entry) =>
      entry.jenis === 'Pengeluaran' &&
      (entry.sumberDana === 'BOS Reguler' || entry.sumberDana === 'BOS Kinerja')
  );

  let totalRealisasiBos = 0;
  let bukuNominal = 0;
  let pemeliharaanNominal = 0;
  let honorNominal = 0;
  let flaggedProhibitedCount = 0;
  let flaggedCheckCount = 0;
  const evaluationsById: Record<string, BosEvaluationResult> = {};

  for (const row of bosExpenses) {
    const ev = evaluateBosExpense({
      uraian: row.uraian,
      kodeRekening: row.kodeRekening,
      sumberDana: row.sumberDana,
      jenis: row.jenis,
      jumlah: row.jumlah,
      totalPaguTahunan: safePagu,
    });
    evaluationsById[row.id] = ev;
    totalRealisasiBos += row.jumlah;

    if (ev.categoryBucket === 'buku') bukuNominal += row.jumlah;
    if (ev.categoryBucket === 'pemeliharaan') pemeliharaanNominal += row.jumlah;
    if (ev.categoryBucket === 'honor') honorNominal += row.jumlah;
    if (ev.status === 'DILARANG') flaggedProhibitedCount += 1;
    if (ev.status === 'PERLU_CEK') flaggedCheckCount += 1;
  }

  const pct = (part: number) => (safePagu > 0 ? Math.round((part / safePagu) * 1000) / 10 : 0);

  const bukuPersen = pct(bukuNominal);
  const pemeliharaanPersen = pct(pemeliharaanNominal);
  const honorPersen = pct(honorNominal);

  return {
    paguTahunan: safePagu,
    totalRealisasiBos,
    persentaseSerapan: pct(totalRealisasiBos),
    bukuNominal,
    bukuPersen,
    bukuMemenuhiMinimal10: safePagu === 0 ? true : bukuPersen >= 10,
    pemeliharaanNominal,
    pemeliharaanPersen,
    pemeliharaanMelebihi20: safePagu > 0 && pemeliharaanPersen > 20,
    honorNominal,
    honorPersen,
    honorMelebihi20: safePagu > 0 && honorPersen > 20,
    flaggedProhibitedCount,
    flaggedCheckCount,
    evaluationsById,
  };
}
