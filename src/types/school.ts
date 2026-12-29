export type UserRole = 'admin' | 'operator' | 'bendahara' | 'guru';

export interface UserLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
  cityHint?: string;
  capturedAt: string;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  nip?: string;
  avatarInitials: string;
  active: boolean;
  lastLoginAt?: string;
  lastLocation?: UserLocation;
  createdAt: string;
}

export interface SchoolProfile {
  npsn: string;
  namaSekolah: string;
  jenjang: 'SD' | 'SMP' | 'SMA' | 'SMK';
  status: 'Negeri' | 'Swasta';
  akreditasi: 'A' | 'B' | 'C' | 'Belum';
  kodeSuratSekolah: string;
  nomorUrutSuratTerakhir?: number;
  nomorSuratTerakhir?: string;
  instansiInduk: string;
  dinasPendidikan: string;
  aksaraBaliInstansi: string;
  aksaraBaliDinas: string;
  aksaraBaliSekolah: string;
  alamat: string;
  kelurahan: string;
  kecamatan: string;
  kabupatenKota: string;
  provinsi: string;
  kodePos: string;
  telepon: string;
  email: string;
  website: string;
  kepalaSekolah: string;
  nipKepalaSekolah: string;
  logoUrl: string;
  logoDinasUrl?: string;
  showAksaraBali?: boolean;
  faksimile?: string;
  githubRepoUrl?: string;
  updatedAt: string;
}

export interface Student {
  id: string;
  nama: string;
  nisn: string;
  nik: string;
  jenisKelamin: 'L' | 'P';
  tempatLahir: string;
  tanggalLahir: string;
  agama: string;
  kelas: string;
  rombel: string;
  alamat: string;
  namaWali: string;
  teleponWali: string;
  photoUrl?: string;
  statusDapodik: 'Terverifikasi' | 'Perlu Verifikasi' | 'Sinkron';
  encryptedPayloadNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffMember {
  id: string;
  nama: string;
  statusKepegawaian: 'PNS' | 'PPPK' | 'GTT' | 'PTT';
  nipAtauNipppk: string;
  nik: string;
  nuptk?: string;
  jenisKelamin: 'L' | 'P';
  tempatLahir: string;
  tanggalLahir: string;
  jabatan: string;
  pangkatGolongan: string;
  tmtPengangkatan: string;
  alamat: string;
  email: string;
  telepon: string;
  photoUrl?: string;
  pendidikanTerakhir: string;
  createdAt: string;
  updatedAt: string;
}

export type LetterDirection = 'keluar' | 'masuk';
export type KopStyle = 'biasa' | 'aksara_bali';
export type LetterStatus = 'Draf' | 'Menunggu Persetujuan' | 'Disetujui' | 'Ditandatangani' | 'Ditolak' | 'Diarsipkan';
export type PaperSize = 'A4' | 'F4';
export type LetterFormatCategory = 'surat_dinas' | 'surat_tugas' | 'surat_keputusan' | 'surat_keterangan';

export interface DigitalSignatureMeta {
  signedBy: string;
  signerNip: string;
  signerRole: string;
  certificateId: string;
  algorithm: 'ECDSA-P256-SHA256';
  documentHash: string;
  signatureBase64: string;
  publicKeyJwk: string;
  signedAt: string;
  verified: boolean;
}

export interface OfficialLetter {
  id: string;
  arah: LetterDirection;
  templateId?: string;
  kategoriFormat?: LetterFormatCategory;
  judulDokumen?: string;
  barcodeCode: string;
  klasifikasiKode: string;
  nomorUrut: number;
  nomorSurat: string;
  nomorManual: boolean;
  kopStyle: KopStyle;
  tanggalSurat: string;
  lampiran: string;
  sifat: 'Biasa' | 'Penting' | 'Segera' | 'Rahasia';
  perihal: string;
  tujuanAtauPengirim: string;
  isiSurat: string;
  ukuranKertas: PaperSize;
  status: LetterStatus;
  catatanPersetujuan?: string;
  createdBy: string;
  approvedBy?: string;
  digitalSignature?: DigitalSignatureMeta;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryItem {
  id: string;
  kodeBarang: string;
  namaBarang: string;
  kategori: 'TIK & Komputer' | 'Mebelair' | 'Laboratorium' | 'Perpustakaan' | 'Sarpras Lainnya';
  jumlah: number;
  satuan: string;
  kondisi: 'Baik' | 'Rusak Ringan' | 'Rusak Berat';
  lokasiRuang: string;
  sumberDana: 'BOS' | 'APBD' | 'Komite' | 'Hibah';
  nilaiPerolehan: number;
  tanggalPerolehan: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceEntry {
  id: string;
  tanggal: string;
  kodeRekening: string;
  uraian: string;
  jenis: 'Penerimaan' | 'Pengeluaran';
  sumberDana: 'BOS Reguler' | 'BOS Kinerja' | 'APBD' | 'Komite Sekolah';
  jumlah: number;
  penanggungJawab: string;
  nomorBukti: string;
  status: 'Terverifikasi' | 'Menunggu Audit';
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userEmail: string;
  userName: string;
  role: UserRole | 'unknown';
  action: string;
  module: string;
  detail: string;
  status: 'ALLOWED' | 'BLOCKED' | 'ALERT';
  location?: UserLocation;
  ipAddress: string;
  userAgent: string;
  prevHash: string;
  entryHash: string;
}

export interface WeeklyReportRecord {
  id: string;
  generatedAt: string;
  periodStart: string;
  periodEnd: string;
  recipientEmail: string;
  totalLogins: number;
  totalActions: number;
  blockedAttempts: number;
  activeUsersCount: number;
  deliveryStatus:
    | 'Terkirim via SMTP'
    | 'Pratinjau Lokal (SMTP Belum Dikonfigurasi)'
    | 'Dilewati (Belum Ada Email Admin)';
  summaryText: string;
}

export type ChangeRequestType =
  | 'UPDATE_SCHOOL'
  | 'DELETE_STUDENT'
  | 'DELETE_STAFF'
  | 'DELETE_LETTER'
  | 'DELETE_INVENTORY'
  | 'DELETE_FINANCE'
  | 'SENSITIVE_ACCESS';

export type ChangeRequestStatus = 'Menunggu' | 'Disetujui' | 'Ditolak';

export interface ChangeRequestDiffItem {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface ChangeRequest {
  id: string;
  actionType: ChangeRequestType;
  module: string;
  targetId: string;
  targetLabel: string;
  summary: string;
  payload?: Record<string, unknown>;
  diff: ChangeRequestDiffItem[];
  requestedById: string;
  requestedByEmail: string;
  requestedByName: string;
  requestedByRole: UserRole;
  requestedAt: string;
  status: ChangeRequestStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface SchoolDatabaseSnapshot {
  schoolId?: string;
  school: SchoolProfile;
  students: Student[];
  staff: StaffMember[];
  letters: OfficialLetter[];
  inventory: InventoryItem[];
  finance: FinanceEntry[];
  users: UserAccount[];
  auditLogs: AuditLogEntry[];
  weeklyReports: WeeklyReportRecord[];
  changeRequests: ChangeRequest[];
}
