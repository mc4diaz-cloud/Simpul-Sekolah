-- Simpul Sekolah (Sistem Informasi Manajemen Pendidikan Utuh dan Lengkap Sekolah) Primary PostgreSQL Schema for Supabase
-- Run this in Supabase SQL Editor to provision persistent tables with RLS enabled.

create table if not exists public.schools (
  id text primary key default 'primary',
  npsn text not null,
  nama_sekolah text not null,
  jenjang text not null,
  status text not null,
  akreditasi text not null,
  kode_surat_sekolah text not null,
  instansi_induk text not null,
  dinas_pendidikan text not null,
  aksara_bali_instansi text not null,
  aksara_bali_dinas text not null,
  aksara_bali_sekolah text not null,
  alamat text not null,
  kelurahan text,
  kecamatan text,
  kabupaten_kota text,
  provinsi text,
  kode_pos text,
  telepon text,
  email text,
  website text,
  kepala_sekolah text not null,
  nip_kepala_sekolah text not null,
  logo_url text,
  github_repo_url text,
  updated_at timestamptz not null default now()
);

create table if not exists public.students (
  id text primary key,
  nama text not null,
  nisn text not null,
  nik text,
  jenis_kelamin text not null check (jenis_kelamin in ('L', 'P')),
  tempat_lahir text,
  tanggal_lahir date not null,
  agama text,
  kelas text,
  rombel text,
  alamat text,
  nama_wali text,
  telepon_wali text,
  photo_url text,
  status_dapodik text not null default 'Terverifikasi',
  encrypted_payload_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_students_nisn on public.students(nisn);

create table if not exists public.staff (
  id text primary key,
  nama text not null,
  status_kepegawaian text not null check (status_kepegawaian in ('PNS', 'PPPK', 'GTT', 'PTT')),
  nip_atau_nipppk text,
  nik text,
  nuptk text,
  jenis_kelamin text not null check (jenis_kelamin in ('L', 'P')),
  tempat_lahir text,
  tanggal_lahir date,
  jabatan text not null,
  pangkat_golongan text,
  tmt_pengangkatan date,
  alamat text,
  email text,
  telepon text,
  photo_url text,
  pendidikan_terakhir text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.letters (
  id text primary key,
  arah text not null check (arah in ('masuk', 'keluar')),
  barcode_code text not null,
  klasifikasi_kode text not null,
  nomor_urut integer not null,
  nomor_surat text not null,
  nomor_manual boolean not null default false,
  kop_style text not null check (kop_style in ('biasa', 'aksara_bali')),
  tanggal_surat date not null,
  lampiran text,
  sifat text not null,
  perihal text not null,
  tujuan_atau_pengirim text not null,
  isi_surat text not null,
  ukuran_kertas text not null check (ukuran_kertas in ('A4', 'F4')),
  status text not null,
  catatan_persetujuan text,
  created_by text not null,
  approved_by text,
  digital_signature jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_letters_barcode on public.letters(barcode_code);

create table if not exists public.inventory (
  id text primary key,
  kode_barang text not null,
  nama_barang text not null,
  kategori text not null,
  jumlah integer not null default 1,
  satuan text not null,
  kondisi text not null,
  lokasi_ruang text not null,
  sumber_dana text not null,
  nilai_perolehan numeric not null default 0,
  tanggal_perolehan date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance (
  id text primary key,
  tanggal date not null,
  kode_rekening text not null,
  uraian text not null,
  jenis text not null check (jenis in ('Penerimaan', 'Pengeluaran')),
  sumber_dana text not null,
  jumlah numeric not null,
  penanggung_jawab text not null,
  nomor_bukti text not null,
  status text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_users (
  id text primary key,
  name text not null,
  email text not null unique,
  role text not null check (role in ('admin', 'operator', 'bendahara', 'guru')),
  nip text,
  avatar_initials text not null,
  active boolean not null default true,
  last_login_at timestamptz,
  last_location jsonb,
  password_hash text,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id text primary key,
  timestamp timestamptz not null default now(),
  user_id text not null,
  user_email text not null,
  user_name text not null,
  role text not null,
  action text not null,
  module text not null,
  detail text not null,
  status text not null check (status in ('ALLOWED', 'BLOCKED', 'ALERT')),
  location jsonb,
  ip_address text,
  user_agent text,
  prev_hash text not null,
  entry_hash text not null
);

create index if not exists idx_audit_logs_timestamp on public.audit_logs(timestamp desc);

create table if not exists public.weekly_reports (
  id text primary key,
  generated_at timestamptz not null default now(),
  period_start timestamptz not null,
  period_end timestamptz not null,
  recipient_email text not null,
  total_logins integer not null,
  total_actions integer not null,
  blocked_attempts integer not null,
  active_users_count integer not null,
  delivery_status text not null,
  summary_text text not null
);

create table if not exists public.encrypted_vault_snapshots (
  id text primary key default 'primary',
  payload_encrypted jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.auth_2fa_challenges (
  challenge_id text primary key,
  user_email text not null,
  payload_encrypted jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_auth_2fa_expires on public.auth_2fa_challenges(expires_at);

-- Enable Row-Level Security on all tables (service_role bypasses RLS securely from server API)
alter table public.schools enable row level security;
alter table public.students enable row level security;
alter table public.staff enable row level security;
alter table public.letters enable row level security;
alter table public.inventory enable row level security;
alter table public.finance enable row level security;
alter table public.app_users enable row level security;
alter table public.audit_logs enable row level security;
alter table public.weekly_reports enable row level security;
alter table public.encrypted_vault_snapshots enable row level security;
alter table public.auth_2fa_challenges enable row level security;
