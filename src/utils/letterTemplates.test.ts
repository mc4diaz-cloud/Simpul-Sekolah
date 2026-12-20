import { describe, it, expect } from 'vitest';
import { LETTER_TEMPLATES, buildLetterTemplateDraft } from './letterTemplates';
import type { SchoolProfile, StaffMember, Student } from '../types/school';

const TEST_SCHOOL: SchoolProfile = {
  npsn: '50103128',
  namaSekolah: 'SD NEGERI 1 RENON DENPASAR',
  jenjang: 'SD',
  status: 'Negeri',
  akreditasi: 'A',
  kodeSuratSekolah: 'SDN1-RNDPS',
  instansiInduk: 'PEMERINTAH KOTA DENPASAR',
  dinasPendidikan: 'DINAS PENDIDIKAN KEPEMUDAAN DAN OLAHRAGA',
  aksaraBaliInstansi: 'ᬧᭂᬫᭂᬭᬶᬦ᭄ᬢᬄᬓᭀᬢᬤᬾᬦ᭄ᬧᬲᬃ',
  aksaraBaliDinas: 'ᬤᬶᬦᬲ᭄ᬧᭂᬦ᭄ᬤᬶᬤᬶᬓᬦ᭄ᬓᭂᬧᭂᬫᬸᬤᬵᬦ᭄ᬤᬦ᭄ᬑᬮᬄᬭᬕ',
  aksaraBaliSekolah: 'ᬏᬲ᭄ᬤᬾᬦᭂᬕᭂᬭᬶ᭑ᬭᭂᬦᭀᬦ᭄ᬤᬾᬦ᭄ᬧᬲᬃ',
  alamat: 'Jl. Raya Puputan No. 18, Renon',
  kelurahan: 'Renon',
  kecamatan: 'Denpasar Selatan',
  kabupatenKota: 'Kota Denpasar',
  provinsi: 'Bali',
  kodePos: '80235',
  telepon: '(0361) 248910',
  email: 'info@sdn1renon.sch.id',
  website: 'https://sdn1renon.sch.id',
  kepalaSekolah: 'Ni Luh Putu Ayu Widyawati, S.Pd., M.Pd.',
  nipKepalaSekolah: '197804122005012014',
  logoUrl: '/src/assets/images/school_emblem_bali_1797560284304.jpg',
  updatedAt: '2026-12-17T00:00:00.000Z',
};

const TEST_STUDENT: Student = {
  id: 'stu-test-1',
  nama: 'I Putu Bagus Mahendra',
  nisn: '0154829103',
  nik: '5171021405150001',
  jenisKelamin: 'L',
  tempatLahir: 'Denpasar',
  tanggalLahir: '2015-05-14',
  agama: 'Hindu',
  kelas: '5',
  rombel: '5A',
  alamat: 'Jl. Tukad Yeh Aya No. 42, Denpasar',
  namaWali: 'I Made Suhendra',
  teleponWali: '081234567890',
  statusDapodik: 'Terverifikasi',
  createdAt: '2026-12-17T00:00:00.000Z',
  updatedAt: '2026-12-17T00:00:00.000Z',
};

const TEST_STAFF: StaffMember = {
  id: 'stf-test-1',
  nama: 'I Kadek Arya Wibawa, S.Pd.',
  statusKepegawaian: 'PPPK',
  nipAtauNipppk: '199208202023211005',
  nik: '5171012008920003',
  jenisKelamin: 'L',
  tempatLahir: 'Denpasar',
  tanggalLahir: '1992-08-20',
  jabatan: 'Guru Kelas V',
  pangkatGolongan: 'Ahli Pertama / IX',
  tmtPengangkatan: '2023-03-01',
  alamat: 'Jl. Merdeka No. 10, Denpasar',
  email: 'arya@sdn1renon.sch.id',
  telepon: '081298765432',
  pendidikanTerakhir: 'S1 PGSD',
  createdAt: '2026-12-17T00:00:00.000Z',
  updatedAt: '2026-12-17T00:00:00.000Z',
};

describe('Indonesian School Letter Templates Generator', () => {
  const tanggalSurat = '2026-12-17';

  it('provides all requested teacher, student, SK, and school administrative templates', () => {
    const ids = LETTER_TEMPLATES.map((t) => t.id);
    expect(ids).toContain('surat_tugas_luar_guru');
    expect(ids).toContain('surat_ket_masih_belajar');
    expect(ids).toContain('surat_keluar_siswa');
    expect(ids).toContain('surat_masuk_siswa');
    expect(ids).toContain('surat_tugas_piket_guru');
    expect(ids).toContain('sk_tugas_mengajar');
    expect(ids).toContain('sk_pembina_ekstrakurikuler');
    expect(ids).toContain('surat_spmt');
    expect(ids).toContain('surat_kelakuan_baik');
    expect(ids).toContain('surat_undangan_rapat');
  });

  it('auto-fills Surat Tugas Luar Guru, Surat Tugas Piket Guru, and SK formats with staff Dapodik details', () => {
    const tugasLuar = buildLetterTemplateDraft({
      templateId: 'surat_tugas_luar_guru',
      school: TEST_SCHOOL,
      staff: TEST_STAFF,
      tanggalSurat,
    });
    expect(tugasLuar.kategoriFormat).toBe('surat_tugas');
    expect(tugasLuar.judulDokumen).toBe('SURAT TUGAS');
    expect(tugasLuar.klasifikasiKode).toBe('800');
    expect(tugasLuar.isiSurat).toContain(TEST_STAFF.nama);
    expect(tugasLuar.isiSurat).toContain(TEST_STAFF.nipAtauNipppk);

    const piket = buildLetterTemplateDraft({
      templateId: 'surat_tugas_piket_guru',
      school: TEST_SCHOOL,
      staff: TEST_STAFF,
      tanggalSurat,
    });
    expect(piket.judulDokumen).toBe('SURAT TUGAS PIKET GURU');
    expect(piket.isiSurat).toContain('Uraian Tugas Piket Guru');

    const skMengajar = buildLetterTemplateDraft({
      templateId: 'sk_tugas_mengajar',
      school: TEST_SCHOOL,
      staff: TEST_STAFF,
      tanggalSurat,
    });
    expect(skMengajar.kategoriFormat).toBe('surat_keputusan');
    expect(skMengajar.isiSurat).toContain('MEMUTUSKAN:');
    expect(skMengajar.isiSurat).toContain(TEST_STAFF.nama);

    const skEkskul = buildLetterTemplateDraft({
      templateId: 'sk_pembina_ekstrakurikuler',
      school: TEST_SCHOOL,
      staff: TEST_STAFF,
      tanggalSurat,
    });
    expect(skEkskul.kategoriFormat).toBe('surat_keputusan');
    expect(skEkskul.isiSurat).toContain('Pembina Ekstrakurikuler');
  });

  it('auto-fills student active status, outgoing mutation, and incoming mutation templates with NISN', () => {
    const aktif = buildLetterTemplateDraft({
      templateId: 'surat_ket_masih_belajar',
      school: TEST_SCHOOL,
      student: TEST_STUDENT,
      tanggalSurat,
    });
    expect(aktif.kategoriFormat).toBe('surat_keterangan');
    expect(aktif.judulDokumen).toBe('SURAT KETERANGAN MASIH BELAJAR');
    expect(aktif.isiSurat).toContain(TEST_STUDENT.nama);
    expect(aktif.isiSurat).toContain(TEST_STUDENT.nisn);

    const keluar = buildLetterTemplateDraft({
      templateId: 'surat_keluar_siswa',
      school: TEST_SCHOOL,
      student: TEST_STUDENT,
      tanggalSurat,
    });
    expect(keluar.judulDokumen).toContain('PINDAH SEKOLAH (KELUAR)');
    expect(keluar.isiSurat).toContain(TEST_STUDENT.nisn);

    const masuk = buildLetterTemplateDraft({
      templateId: 'surat_masuk_siswa',
      school: TEST_SCHOOL,
      student: TEST_STUDENT,
      tanggalSurat,
    });
    expect(masuk.judulDokumen).toContain('MENERIMA SISWA PINDAHAN (MASUK)');
    expect(masuk.isiSurat).toContain('MENERIMA peserta didik pindahan');
  });
});
