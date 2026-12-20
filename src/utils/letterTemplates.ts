import type {
  LetterDirection,
  LetterFormatCategory,
  OfficialLetter,
  SchoolProfile,
  StaffMember,
  Student,
} from '../types/school';

export type LetterTemplateId =
  | 'surat_tugas_luar_guru'
  | 'surat_ket_masih_belajar'
  | 'surat_keluar_siswa'
  | 'surat_masuk_siswa'
  | 'surat_tugas_piket_guru'
  | 'sk_tugas_mengajar'
  | 'sk_pembina_ekstrakurikuler'
  | 'surat_undangan_rapat'
  | 'surat_kelakuan_baik'
  | 'surat_spmt'
  | 'surat_edaran'
  | 'surat_permohonan_dinas'
  | 'surat_kustom';

export type LetterSubjectType = 'none' | 'student' | 'staff';

export interface LetterTemplateSpec {
  id: LetterTemplateId;
  label: string;
  group: 'Kepegawaian & SK' | 'Kesiswaan' | 'Dinas & Umum';
  arah: LetterDirection;
  kategoriFormat: LetterFormatCategory;
  judulDokumen?: string;
  klasifikasiKode: string;
  sifat: OfficialLetter['sifat'];
  lampiran: string;
  subjectType: LetterSubjectType;
  defaultPerihal: string;
  defaultTujuan: string;
}

export const LETTER_TEMPLATES: LetterTemplateSpec[] = [
  {
    id: 'surat_tugas_luar_guru',
    label: 'Surat Tugas Luar Guru (Perjalanan Dinas / Rapat / Diklat)',
    group: 'Kepegawaian & SK',
    arah: 'keluar',
    kategoriFormat: 'surat_tugas',
    judulDokumen: 'SURAT TUGAS',
    klasifikasiKode: '800',
    sifat: 'Penting',
    lampiran: '-',
    subjectType: 'staff',
    defaultPerihal: 'Surat Tugas Mengikuti Kegiatan Dinas di Luar Sekolah',
    defaultTujuan: 'Guru / Pegawai yang Ditugaskan',
  },
  {
    id: 'surat_tugas_piket_guru',
    label: 'Surat Tugas Piket Guru Harian / Mingguan',
    group: 'Kepegawaian & SK',
    arah: 'keluar',
    kategoriFormat: 'surat_tugas',
    judulDokumen: 'SURAT TUGAS PIKET GURU',
    klasifikasiKode: '800',
    sifat: 'Penting',
    lampiran: '1 (Satu) Berkas Jadwal',
    subjectType: 'staff',
    defaultPerihal: 'Penugasan Guru Piket Semester Berjalan',
    defaultTujuan: 'Dewan Guru',
  },
  {
    id: 'sk_tugas_mengajar',
    label: 'Surat Keputusan (SK) Pembagian Tugas Mengajar',
    group: 'Kepegawaian & SK',
    arah: 'keluar',
    kategoriFormat: 'surat_keputusan',
    judulDokumen: 'KEPUTUSAN KEPALA SEKOLAH',
    klasifikasiKode: '800',
    sifat: 'Penting',
    lampiran: '1 (Satu) Berkas Pembagian Jam',
    subjectType: 'staff',
    defaultPerihal: 'Pembagian Tugas Mengajar Guru Tahun Ajaran 2026/2027',
    defaultTujuan: 'Seluruh Guru & Tenaga Kependidikan',
  },
  {
    id: 'sk_pembina_ekstrakurikuler',
    label: 'Surat Keputusan (SK) Tugas Membina Ekstrakurikuler',
    group: 'Kepegawaian & SK',
    arah: 'keluar',
    kategoriFormat: 'surat_keputusan',
    judulDokumen: 'KEPUTUSAN KEPALA SEKOLAH',
    klasifikasiKode: '421.2',
    sifat: 'Penting',
    lampiran: '1 (Satu) Lampiran',
    subjectType: 'staff',
    defaultPerihal: 'Penunjukan Pembina Kegiatan Ekstrakurikuler',
    defaultTujuan: 'Guru Pembina Ekstrakurikuler',
  },
  {
    id: 'surat_spmt',
    label: 'Surat Pernyataan Melaksanakan Tugas (SPMT)',
    group: 'Kepegawaian & SK',
    arah: 'keluar',
    kategoriFormat: 'surat_keterangan',
    judulDokumen: 'SURAT PERNYATAAN MELAKSANAKAN TUGAS',
    klasifikasiKode: '800',
    sifat: 'Penting',
    lampiran: '-',
    subjectType: 'staff',
    defaultPerihal: 'Pernyataan Melaksanakan Tugas Guru / Pegawai ASN',
    defaultTujuan: 'Kepala Dinas Pendidikan',
  },
  {
    id: 'surat_ket_masih_belajar',
    label: 'Surat Keterangan Masih Belajar / Siswa Aktif',
    group: 'Kesiswaan',
    arah: 'keluar',
    kategoriFormat: 'surat_keterangan',
    judulDokumen: 'SURAT KETERANGAN MASIH BELAJAR',
    klasifikasiKode: '421.2',
    sifat: 'Biasa',
    lampiran: '-',
    subjectType: 'student',
    defaultPerihal: 'Surat Keterangan Masih Aktif Belajar',
    defaultTujuan: 'Orang Tua / Wali Siswa / Instansi Terkait',
  },
  {
    id: 'surat_keluar_siswa',
    label: 'Surat Keluar Siswa (Mutasi Pindah Sekolah)',
    group: 'Kesiswaan',
    arah: 'keluar',
    kategoriFormat: 'surat_keterangan',
    judulDokumen: 'SURAT KETERANGAN PINDAH SEKOLAH (KELUAR)',
    klasifikasiKode: '421.2',
    sifat: 'Penting',
    lampiran: 'Rapor & Berkas Mutasi Dapodik',
    subjectType: 'student',
    defaultPerihal: 'Surat Keterangan Pindah Sekolah (Mutasi Keluar Siswa)',
    defaultTujuan: 'Kepala Sekolah Tujuan / Orang Tua Siswa',
  },
  {
    id: 'surat_masuk_siswa',
    label: 'Surat Masuk Siswa (Penerimaan Mutasi Pindah Masuk)',
    group: 'Kesiswaan',
    arah: 'keluar',
    kategoriFormat: 'surat_keterangan',
    judulDokumen: 'SURAT KETERANGAN MENERIMA SISWA PINDAHAN (MASUK)',
    klasifikasiKode: '421.2',
    sifat: 'Penting',
    lampiran: 'Surat Pindah Asal & Verifikasi NISN',
    subjectType: 'student',
    defaultPerihal: 'Surat Keterangan Penerimaan Mutasi Masuk Siswa',
    defaultTujuan: 'Kepala Sekolah Asal / Orang Tua Siswa',
  },
  {
    id: 'surat_kelakuan_baik',
    label: 'Surat Keterangan Berkelakuan Baik (SKKB Siswa)',
    group: 'Kesiswaan',
    arah: 'keluar',
    kategoriFormat: 'surat_keterangan',
    judulDokumen: 'SURAT KETERANGAN BERKELAKUAN BAIK',
    klasifikasiKode: '421.2',
    sifat: 'Biasa',
    lampiran: '-',
    subjectType: 'student',
    defaultPerihal: 'Surat Keterangan Berkelakuan Baik',
    defaultTujuan: 'Orang Tua / Wali / Sekolah Lanjutan',
  },
  {
    id: 'surat_undangan_rapat',
    label: 'Surat Undangan Rapat Komite / Orang Tua Siswa',
    group: 'Dinas & Umum',
    arah: 'keluar',
    kategoriFormat: 'surat_dinas',
    klasifikasiKode: '005',
    sifat: 'Penting',
    lampiran: '-',
    subjectType: 'none',
    defaultPerihal: 'Undangan Rapat Koordinasi & Sosialisasi Program Sekolah',
    defaultTujuan: 'Bapak/Ibu Orang Tua / Wali Siswa & Pengurus Komite',
  },
  {
    id: 'surat_edaran',
    label: 'Surat Edaran / Pemberitahuan Libur & Kegiatan Sekolah',
    group: 'Dinas & Umum',
    arah: 'keluar',
    kategoriFormat: 'surat_dinas',
    klasifikasiKode: '420',
    sifat: 'Penting',
    lampiran: '-',
    subjectType: 'none',
    defaultPerihal: 'Pemberitahuan Jadwal Kegiatan & Libur Akademik Sekolah',
    defaultTujuan: 'Seluruh Orang Tua / Wali Siswa dan Warga Sekolah',
  },
  {
    id: 'surat_permohonan_dinas',
    label: 'Surat Permohonan / Usulan ke Dinas Pendidikan',
    group: 'Dinas & Umum',
    arah: 'keluar',
    kategoriFormat: 'surat_dinas',
    klasifikasiKode: '421.2',
    sifat: 'Segera',
    lampiran: '1 (Satu) Gabung',
    subjectType: 'none',
    defaultPerihal: 'Permohonan Validasi Data & Sarpras Pendidikan',
    defaultTujuan: 'Kepala Dinas Pendidikan Kepemudaan dan Olahraga',
  },
  {
    id: 'surat_kustom',
    label: 'Surat Dinas Bebas / Pencatatan Surat Masuk Eksternal',
    group: 'Dinas & Umum',
    arah: 'keluar',
    kategoriFormat: 'surat_dinas',
    klasifikasiKode: '421.2',
    sifat: 'Biasa',
    lampiran: '-',
    subjectType: 'none',
    defaultPerihal: '',
    defaultTujuan: '',
  },
];

export interface BuildTemplateInput {
  templateId: LetterTemplateId;
  school: SchoolProfile;
  student?: Student;
  staff?: StaffMember;
  tanggalSurat: string;
}

export interface BuiltLetterDraft {
  arah: LetterDirection;
  kategoriFormat: LetterFormatCategory;
  judulDokumen?: string;
  klasifikasiKode: string;
  sifat: OfficialLetter['sifat'];
  lampiran: string;
  perihal: string;
  tujuanAtauPengirim: string;
  isiSurat: string;
}

function formatDateIndo(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function buildLetterTemplateDraft(input: BuildTemplateInput): BuiltLetterDraft {
  const spec = LETTER_TEMPLATES.find((t) => t.id === input.templateId) || LETTER_TEMPLATES[0];
  const { school, student, staff } = input;
  const tglFormatted = formatDateIndo(input.tanggalSurat);

  const stNama = staff?.nama || '[Nama Guru / Pegawai]';
  const stNip = staff?.nipAtauNipppk || '[NIP / NIPPPK]';
  const stPangkat = staff?.pangkatGolongan || '[Pangkat / Golongan]';
  const stJabatan = staff?.jabatan || 'Guru Kelas';

  const swNama = student?.nama || '[Nama Lengkap Siswa]';
  const swNisn = student?.nisn || '[NISN 10 Digit]';
  const swTtl = student
    ? `${student.tempatLahir}, ${formatDateIndo(student.tanggalLahir)}`
    : '[Tempat, Tanggal Lahir]';
  const swGender = student ? (student.jenisKelamin === 'P' ? 'Perempuan' : 'Laki-laki') : '[L/P]';
  const swKelas = student?.rombel || '[Kelas / Rombel]';
  const swWali = student?.namaWali || '[Nama Orang Tua / Wali]';
  const swAlamat = student?.alamat || '[Alamat Domisili Siswa]';

  let isiSurat = '';
  let perihal = spec.defaultPerihal;
  let tujuanAtauPengirim = spec.defaultTujuan;

  switch (input.templateId) {
    case 'surat_tugas_luar_guru':
      perihal = `Surat Tugas Luar — ${stNama}`;
      tujuanAtauPengirim = stNama;
      isiSurat = [
        'Dasar: Undangan / Surat Edaran Dinas Pendidikan mengenai kegiatan kedinasan di luar lingkungan sekolah.',
        '',
        `Kepala ${school.namaSekolah} menugaskan kepada:`,
        `Nama Lengkap       : ${stNama}`,
        `NIP / NIPPPK       : ${stNip}`,
        `Pangkat / Golongan : ${stPangkat}`,
        `Jabatan            : ${stJabatan}`,
        '',
        `Untuk melaksanakan tugas luar sebagai peserta / perwakilan ${school.namaSekolah} pada:`,
        `Hari / Tanggal     : ${tglFormatted}`,
        'Waktu              : 08.00 WITA s.d. selesai',
        'Tempat             : [Lokasi / Instansi Tujuan]',
        'Acara / Keperluan  : [Sebutkan Rapat / Bimtek / Workshop / Lomba]',
        '',
        'Setelah melaksanakan tugas agar segera menyampaikan laporan tertulis kepada Kepala Sekolah. Demikian surat tugas ini dibuat untuk dilaksanakan dengan penuh tanggung jawab.',
      ].join('\n');
      break;

    case 'surat_tugas_piket_guru':
      perihal = 'Surat Tugas Guru Piket Harian';
      tujuanAtauPengirim = stNama;
      isiSurat = [
        `Dalam rangka menjaga ketertiban, keamanan, kedisiplinan, serta kelancaran proses belajar mengajar di ${school.namaSekolah}, Kepala Sekolah menugaskan:`,
        '',
        `Nama               : ${stNama}`,
        `NIP / NIPPPK       : ${stNip}`,
        `Jabatan            : ${stJabatan}`,
        `Hari Piket         : [Senin / Selasa / Rabu / Kamis / Jumat / Sabtu]`,
        `Periode Berlaku    : Semester Ganjil / Genap Tahun Ajaran 2026/2027`,
        '',
        'Uraian Tugas Piket Guru:',
        '1. Hadir 15 menit sebelum bel masuk dan mendata kehadiran siswa serta guru.',
        '2. Menangani kelas yang berhalangan hadir gurunya agar kegiatan belajar tetap kondusif.',
        '3. Mencatat kejadian penting, tamu sekolah, dan siswa izin keluar/pulang pada buku piket.',
        '4. Mengawasi ketertiban lingkungan sekolah hingga jam kepulangan siswa.',
        '',
        'Demikian surat tugas piket ini dibuat untuk dilaksanakan dengan sebaik-baiknya.',
      ].join('\n');
      break;

    case 'sk_tugas_mengajar':
      perihal = `SK Pembagian Tugas Mengajar — ${stNama}`;
      tujuanAtauPengirim = `${stNama} (${school.namaSekolah})`;
      isiSurat = [
        `TENTANG PEMBAGIAN TUGAS GURU DALAM KEGIATAN PROSES BELAJAR MENGAJAR TAHUN AJARAN 2026/2027`,
        '',
        'Menimbang : Bahwa dalam rangka memperlancar pelaksanaan proses belajar mengajar pada tahun ajaran berjalan perlu menetapkan pembagian tugas mengajar guru.',
        'Mengingat : 1. Undang-Undang Nomor 20 Tahun 2003 tentang Sistem Pendidikan Nasional.',
        '            2. Peraturan Pemerintah tentang Guru dan Standar Nasional Pendidikan.',
        '            3. Kalender Pendidikan Sekolah Tahun Ajaran 2026/2027.',
        '',
        'MEMUTUSKAN:',
        'Menetapkan :',
        `Kesatu    : Menugaskan Saudara ${stNama} (NIP/NIPPPK: ${stNip}, Jabatan: ${stJabatan}) sebagai Guru Kelas / Guru Mata Pelajaran di ${school.namaSekolah} dengan beban kerja 24 (dua puluh empat) jam pelajaran per minggu sesuai lampiran jadwal.`,
        'Kedua     : Segala biaya yang timbul akibat pelaksanaan keputusan ini dibebankan pada anggaran BOS sekolah yang sesuai.',
        'Ketiga    : Apabila terdapat kekeliruan dalam keputusan ini akan diperbaiki sebagaimana mestinya.',
      ].join('\n');
      break;

    case 'sk_pembina_ekstrakurikuler':
      perihal = `SK Pembina Ekstrakurikuler — ${stNama}`;
      tujuanAtauPengirim = stNama;
      isiSurat = [
        `TENTANG PENUNJUKAN PEMBINA KEGIATAN EKSTRAKURIKULER ${school.namaSekolah}`,
        '',
        'Menimbang : Bahwa untuk mengembangkan bakat, minat, karakter, dan prestasi peserta didik melalui kegiatan ekstrakurikuler, perlu ditunjuk Pembina Ekstrakurikuler.',
        'Mengingat : Permendikbud tentang Kegiatan Ekstrakurikuler pada Pendidikan Dasar dan Menengah serta Rapat Dewan Guru.',
        '',
        'MEMUTUSKAN:',
        'Menetapkan :',
        `Kesatu    : Menunjuk ${stNama} (NIP/NIPPPK: ${stNip}, ${stPangkat}) sebagai Pembina Ekstrakurikuler: [Pramuka / Tari Bali / Tabuh / Komputer / Olahraga].`,
        'Kedua     : Pembina berkewajiban menyusun program latihan, mengisi daftar hadir siswa, membina peserta lomba, dan melaporkan hasil kegiatan setiap akhir semester.',
        `Ketiga    : Keputusan ini berlaku sejak tanggal ditetapkan (${tglFormatted}).`,
      ].join('\n');
      break;

    case 'surat_spmt':
      perihal = `SPMT — ${stNama}`;
      tujuanAtauPengirim = school.dinasPendidikan;
      isiSurat = [
        'Yang bertanda tangan di bawah ini:',
        `Nama               : ${school.kepalaSekolah}`,
        `NIP                : ${school.nipKepalaSekolah}`,
        `Jabatan            : Kepala ${school.namaSekolah}`,
        '',
        'Dengan ini menyatakan dengan sesungguhnya bahwa:',
        `Nama Lengkap       : ${stNama}`,
        `NIP / NIPPPK       : ${stNip}`,
        `Pangkat / Golongan : ${stPangkat}`,
        `Jabatan            : ${stJabatan}`,
        '',
        `Telah nyata melaksanakan tugas sebagai ${stJabatan} di ${school.namaSekolah} terhitung mulai tanggal ${tglFormatted}.`,
        'Demikian Surat Pernyataan Melaksanakan Tugas ini dibuat dengan sesungguhnya untuk digunakan sebagaimana mestinya.',
      ].join('\n');
      break;

    case 'surat_ket_masih_belajar':
      perihal = `Surat Keterangan Masih Belajar — ${swNama}`;
      tujuanAtauPengirim = swWali;
      isiSurat = [
        `Yang bertanda tangan di bawah ini Kepala ${school.namaSekolah}, Kecamatan ${school.kecamatan}, ${school.kabupatenKota}, menerangkan bahwa:`,
        '',
        `Nama Lengkap          : ${swNama}`,
        `NISN                  : ${swNisn}`,
        `Tempat, Tgl Lahir     : ${swTtl}`,
        `Jenis Kelamin         : ${swGender}`,
        `Kelas / Rombel        : Kelas ${swKelas}`,
        `Nama Orang Tua / Wali : ${swWali}`,
        `Alamat                : ${swAlamat}`,
        '',
        `Adalah benar peserta didik yang terdaftar aktif dan masih belajar di ${school.namaSekolah} pada Tahun Ajaran 2026/2027 (NPSN: ${school.npsn}).`,
        'Demikian surat keterangan ini dibuat dengan sebenarnya agar dapat dipergunakan sebagaimana mestinya (pengajuan PIP / administrasi kependudukan / tunjangan orang tua).',
      ].join('\n');
      break;

    case 'surat_keluar_siswa':
      perihal = `Surat Keterangan Pindah Sekolah (Keluar) — ${swNama}`;
      tujuanAtauPengirim = `Kepala Sekolah Tujuan / Wali (${swWali})`;
      isiSurat = [
        `Yang bertanda tangan di bawah ini Kepala ${school.namaSekolah} (${school.kabupatenKota}), menerangkan bahwa:`,
        '',
        `Nama Siswa            : ${swNama}`,
        `NISN                  : ${swNisn}`,
        `Tempat, Tgl Lahir     : ${swTtl}`,
        `Kelas Terakhir        : Kelas ${swKelas}`,
        `Nama Orang Tua / Wali : ${swWali}`,
        `Alamat                : ${swAlamat}`,
        '',
        'Sesuai permohonan orang tua/wali siswa yang bersangkutan tertanggal ' + tglFormatted + ', peserta didik tersebut di atas mengajukan pindah sekolah (mutasi keluar) ke: [Nama Sekolah Tujuan].',
        'Alasan Pindah         : Mengikuti perpindahan tugas / domisili orang tua.',
        '',
        'Bersama ini kami sertakan Buku Laporan Hasil Belajar (Rapor) dan akan segera melakukan pelepasan tarik data pada aplikasi Dapodik setelah surat penerimaan dari sekolah tujuan kami terima.',
      ].join('\n');
      break;

    case 'surat_masuk_siswa':
      perihal = `Surat Keterangan Menerima Mutasi Masuk — ${swNama}`;
      tujuanAtauPengirim = `Kepala Sekolah Asal / Wali (${swWali})`;
      isiSurat = [
        `Berdasarkan surat permohonan mutasi masuk orang tua/wali serta hasil verifikasi data NISN dan kuota rombongan belajar, Kepala ${school.namaSekolah} menerangkan bahwa kami bersedia MENERIMA peserta didik pindahan:`,
        '',
        `Nama Lengkap          : ${swNama}`,
        `NISN                  : ${swNisn}`,
        `Tempat, Tgl Lahir     : ${swTtl}`,
        `Diterima di Kelas     : Kelas ${swKelas}`,
        `Sekolah Asal          : [Nama Sekolah Asal & NPSN Asal]`,
        `Nama Orang Tua / Wali : ${swWali}`,
        '',
        'Demikian surat keterangan penerimaan mutasi masuk ini dibuat sebagai dasar penerbitan Surat Keterangan Pindah serta proses tarik data peserta didik pada sistem Dapodik.',
      ].join('\n');
      break;

    case 'surat_kelakuan_baik':
      perihal = `Surat Keterangan Berkelakuan Baik — ${swNama}`;
      tujuanAtauPengirim = swWali;
      isiSurat = [
        `Yang bertanda tangan di bawah ini Kepala ${school.namaSekolah}, menerangkan bahwa:`,
        '',
        `Nama Lengkap          : ${swNama}`,
        `NISN                  : ${swNisn}`,
        `Tempat, Tgl Lahir     : ${swTtl}`,
        `Kelas / Rombel        : Kelas ${swKelas}`,
        `Alamat                : ${swAlamat}`,
        '',
        `Selama menjadi peserta didik di ${school.namaSekolah}, yang bersangkutan berkelakuan BAIK, mematuhi tata tertib sekolah, serta tidak pernah terlibat dalam pelanggaran disiplin berat maupun penyalahgunaan obat terlarang.`,
        'Surat keterangan ini dibuat dengan sebenar-benarnya untuk keperluan pendaftaran sekolah lanjutan / beasiswa.',
      ].join('\n');
      break;

    case 'surat_undangan_rapat':
      isiSurat = [
        'Dengan hormat,',
        `Sehubungan dengan penyampaian program kerja sekolah, evaluasi hasil belajar, serta penguatan tata kelola pendidikan di ${school.namaSekolah}, bersama ini kami mengundang Bapak/Ibu untuk hadir pada:`,
        '',
        `Hari / Tanggal : ${tglFormatted}`,
        'Waktu          : 08.30 WITA s.d. selesai',
        `Tempat         : Ruang Aula ${school.namaSekolah}`,
        'Agenda         : Rapat Koordinasi Program Semester & Sosialisasi Kegiatan Siswa',
        '',
        'Mengingat pentingnya acara tersebut, kehadiran Bapak/Ibu tepat pada waktunya sangat kami harapkan. Atas perhatian dan kerja samanya kami ucapkan terima kasih.',
      ].join('\n');
      break;

    case 'surat_edaran':
      isiSurat = [
        'Dengan hormat,',
        `Berdasarkan Kalender Pendidikan Tahun Ajaran 2026/2027 ${school.dinasPendidikan}, dengan ini kami beritahukan kepada seluruh orang tua/wali siswa dan warga ${school.namaSekolah}:`,
        '',
        '1. Kegiatan pembelajaran / libur sekolah dilaksanakan mulai tanggal [Tanggal Mulai] sampai dengan [Tanggal Selesai].',
        '2. Peserta didik wajib kembali masuk mengikuti pembelajaran aktif pada tanggal [Tanggal Masuk Kembali].',
        '3. Selama masa kegiatan/libur, orang tua diharapkan tetap memantau aktivitas belajar dan keamanan putra-putrinya.',
        '',
        'Demikian pemberitahuan ini kami sampaikan. Atas perhatian Bapak/Ibu kami ucapkan terima kasih.',
      ].join('\n');
      break;

    case 'surat_permohonan_dinas':
      isiSurat = [
        'Dengan hormat,',
        `Dalam rangka meningkatkan mutu layanan pendidikan dan kelancaran sinkronisasi Dapodik di ${school.namaSekolah} (NPSN: ${school.npsn}), bersama ini kami mengajukan permohonan verifikasi dan tindak lanjut terkait usulan administrasi sekolah sebagaimana terlampir.`,
        '',
        'Sebagai bahan pertimbangan Bapak/Ibu, turut kami lampirkan rekap data terbaru serta dokumen pendukung yang telah diverifikasi oleh operator dan kepala sekolah.',
        '',
        'Demikian permohonan ini kami sampaikan. Atas perhatian dan dukungan Bapak/Ibu, kami ucapkan terima kasih.',
      ].join('\n');
      break;

    case 'surat_kustom':
    default:
      isiSurat = '';
      break;
  }

  return {
    arah: spec.arah,
    kategoriFormat: spec.kategoriFormat,
    judulDokumen: spec.judulDokumen,
    klasifikasiKode: spec.klasifikasiKode,
    sifat: spec.sifat,
    lampiran: spec.lampiran,
    perihal,
    tujuanAtauPengirim,
    isiSurat,
  };
}
