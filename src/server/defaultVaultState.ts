import type { SchoolProfile, UserAccount, SchoolDatabaseSnapshot } from '../types/school.ts';

export const DEFAULT_SCHOOL_PROFILE: SchoolProfile = {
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
  kepalaSekolah: 'Kepala Sekolah',
  nipKepalaSekolah: '-',
  logoUrl: '/src/assets/images/school_emblem_bali_1797560284304.jpg',
  updatedAt: new Date().toISOString(),
};

export const DEFAULT_ADMIN_USER: UserAccount = {
  id: 'usr-admin',
  name: 'Kepala Sekolah / Admin Utama',
  email: 'mc4diaz@gmail.com',
  role: 'admin',
  avatarInitials: 'AD',
  active: true,
  createdAt: new Date().toISOString(),
};

export function createEmptyDatabaseSnapshot(): SchoolDatabaseSnapshot {
  return {
    school: DEFAULT_SCHOOL_PROFILE,
    students: [],
    staff: [],
    letters: [],
    inventory: [],
    finance: [],
    users: [DEFAULT_ADMIN_USER],
    auditLogs: [],
    weeklyReports: [],
  };
}
