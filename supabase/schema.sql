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
  logo_dinas_url text,
  show_aksara_bali boolean default true,
  faksimile text,
  github_repo_url text,
  updated_at timestamptz not null default now()
);

create table if not exists public.students (
  id text primary key,
  school_id text not null default 'primary',
  nama text not null,
  nisn text not null,
  nik_encrypted text,
  jenis_kelamin text not null check (jenis_kelamin in ('L', 'P')),
  tempat_lahir text not null default '',
  tanggal_lahir text not null default '',
  agama text not null default '',
  kelas text not null default '',
  rombel text not null default '',
  alamat text not null default '',
  nama_wali text not null default '',
  telepon_wali text not null default '',
  photo_url text,
  status_dapodik text not null default 'Terverifikasi',
  encrypted_payload_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.students add column if not exists school_id text not null default 'primary';
alter table public.students add column if not exists nik_encrypted text;
create index if not exists idx_students_school_id on public.students(school_id);
create index if not exists idx_students_nisn on public.students(nisn);

create table if not exists public.staff (
  id text primary key,
  school_id text not null default 'primary',
  nama text not null,
  status_kepegawaian text not null check (status_kepegawaian in ('PNS', 'PPPK', 'GTT', 'PTT')),
  nip_atau_nipppk text not null default '',
  nik_encrypted text,
  nuptk_encrypted text,
  jenis_kelamin text not null check (jenis_kelamin in ('L', 'P')),
  tempat_lahir text not null default '',
  tanggal_lahir text not null default '',
  jabatan text not null default '',
  pangkat_golongan text not null default '',
  tmt_pengangkatan text not null default '',
  alamat text not null default '',
  email text not null default '',
  telepon text not null default '',
  photo_url text,
  pendidikan_terakhir text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.staff add column if not exists school_id text not null default 'primary';
alter table public.staff add column if not exists nik_encrypted text;
alter table public.staff add column if not exists nuptk_encrypted text;
create index if not exists idx_staff_school_id on public.staff(school_id);

create table if not exists public.letters (
  id text primary key,
  school_id text not null default 'primary',
  arah text not null check (arah in ('masuk', 'keluar')),
  template_id text,
  kategori_format text,
  judul_dokumen text,
  barcode_code text not null,
  klasifikasi_kode text not null,
  nomor_urut integer not null,
  nomor_surat text not null,
  nomor_manual boolean not null default false,
  kop_style text not null check (kop_style in ('biasa', 'aksara_bali')),
  tanggal_surat text not null,
  lampiran text not null default '',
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

alter table public.letters add column if not exists school_id text not null default 'primary';
alter table public.letters add column if not exists template_id text;
alter table public.letters add column if not exists kategori_format text;
alter table public.letters add column if not exists judul_dokumen text;
create index if not exists idx_letters_school_id on public.letters(school_id);
create index if not exists idx_letters_barcode on public.letters(barcode_code);

create table if not exists public.inventory (
  id text primary key,
  school_id text not null default 'primary',
  kode_barang text not null,
  nama_barang text not null,
  kategori text not null,
  jumlah integer not null default 1,
  satuan text not null,
  kondisi text not null,
  lokasi_ruang text not null,
  sumber_dana text not null,
  nilai_perolehan numeric not null default 0,
  tanggal_perolehan text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.inventory add column if not exists school_id text not null default 'primary';
create index if not exists idx_inventory_school_id on public.inventory(school_id);

create table if not exists public.finance (
  id text primary key,
  school_id text not null default 'primary',
  tanggal text not null,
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

alter table public.finance add column if not exists school_id text not null default 'primary';
create index if not exists idx_finance_school_id on public.finance(school_id);

create table if not exists public.app_users (
  id text primary key,
  school_id text not null default 'primary',
  name text not null,
  email text not null,
  role text not null check (role in ('admin', 'operator', 'bendahara', 'guru')),
  nip text,
  avatar_initials text not null,
  active boolean not null default true,
  last_login_at timestamptz,
  last_location jsonb,
  password_hash text,
  created_at timestamptz not null default now()
);

alter table public.app_users add column if not exists school_id text not null default 'primary';
do $$
begin
  if exists (
    select 1 from pg_constraint where conname = 'app_users_email_key'
  ) then
    alter table public.app_users drop constraint app_users_email_key;
  end if;
end $$;
create unique index if not exists idx_app_users_school_email on public.app_users(school_id, lower(email));

create table if not exists public.audit_logs (
  id text primary key,
  school_id text not null default 'primary',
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

alter table public.audit_logs add column if not exists school_id text not null default 'primary';
create index if not exists idx_audit_logs_school_id on public.audit_logs(school_id);
create index if not exists idx_audit_logs_timestamp on public.audit_logs(timestamp desc);

create table if not exists public.weekly_reports (
  id text primary key,
  school_id text not null default 'primary',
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

alter table public.weekly_reports add column if not exists school_id text not null default 'primary';
create index if not exists idx_weekly_reports_school_id on public.weekly_reports(school_id);

create table if not exists public.encrypted_vault_snapshots (
  id text primary key default 'primary',
  school_id text not null default 'primary',
  payload_encrypted jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.encrypted_vault_snapshots add column if not exists school_id text not null default 'primary';
create index if not exists idx_vault_snapshots_school_id on public.encrypted_vault_snapshots(school_id);

create table if not exists public.auth_2fa_challenges (
  challenge_id text primary key,
  school_id text not null default 'primary',
  user_email text not null,
  payload_encrypted jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.auth_2fa_challenges add column if not exists school_id text not null default 'primary';
create index if not exists idx_auth_2fa_school_id on public.auth_2fa_challenges(school_id);
create index if not exists idx_auth_2fa_expires on public.auth_2fa_challenges(expires_at);

create table if not exists public.change_requests (
  id text primary key,
  school_id text not null default 'primary',
  action_type text not null,
  module text not null,
  target_id text not null,
  target_label text not null,
  summary text not null,
  payload jsonb,
  diff jsonb not null default '[]'::jsonb,
  requested_by_id text not null,
  requested_by_email text not null,
  requested_by_name text not null,
  requested_by_role text not null,
  requested_at timestamptz not null default now(),
  status text not null default 'Menunggu' check (status in ('Menunggu', 'Disetujui', 'Ditolak')),
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text
);

alter table public.change_requests add column if not exists school_id text not null default 'primary';
create index if not exists idx_change_requests_school_id on public.change_requests(school_id);
create index if not exists idx_change_requests_status_time on public.change_requests(status, requested_at desc);

-- Enable & Force Row-Level Security on all tables
-- Matches backend context helpers used by postgresStore.ts (app.user_role / app.school_id).
-- Note: Direct browser/anon access is denied by default; Supabase service_role or server-set 'system' context is required.
create or replace function public.app_current_role()
returns text language sql stable as $$
  select coalesce(nullif(current_setting('app.user_role', true), ''), 'anonymous');
$$;
create or replace function public.app_current_school_id()
returns text language sql stable as $$
  select lower(coalesce(nullif(current_setting('app.school_id', true), ''), 'primary'));
$$;

alter table public.schools enable row level security;
alter table public.schools force row level security;
drop policy if exists schools_server_tenant on public.schools;
create policy schools_server_tenant on public.schools for all
  using (public.app_current_role() = 'system' or id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or id = public.app_current_school_id());

alter table public.students enable row level security;
alter table public.students force row level security;
drop policy if exists students_server_tenant on public.students;
create policy students_server_tenant on public.students for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.staff enable row level security;
alter table public.staff force row level security;
drop policy if exists staff_server_tenant on public.staff;
create policy staff_server_tenant on public.staff for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.letters enable row level security;
alter table public.letters force row level security;
drop policy if exists letters_server_tenant on public.letters;
create policy letters_server_tenant on public.letters for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.inventory enable row level security;
alter table public.inventory force row level security;
drop policy if exists inventory_server_tenant on public.inventory;
create policy inventory_server_tenant on public.inventory for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.finance enable row level security;
alter table public.finance force row level security;
drop policy if exists finance_server_tenant on public.finance;
create policy finance_server_tenant on public.finance for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.app_users enable row level security;
alter table public.app_users force row level security;
drop policy if exists app_users_server_tenant on public.app_users;
create policy app_users_server_tenant on public.app_users for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;
drop policy if exists audit_logs_read_tenant on public.audit_logs;
create policy audit_logs_read_tenant on public.audit_logs for select
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id());
drop policy if exists audit_logs_insert_tenant on public.audit_logs;
create policy audit_logs_insert_tenant on public.audit_logs for insert
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.weekly_reports enable row level security;
alter table public.weekly_reports force row level security;
drop policy if exists weekly_reports_server_tenant on public.weekly_reports;
create policy weekly_reports_server_tenant on public.weekly_reports for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.encrypted_vault_snapshots enable row level security;
alter table public.encrypted_vault_snapshots force row level security;
drop policy if exists vault_snapshots_server_tenant on public.encrypted_vault_snapshots;
create policy vault_snapshots_server_tenant on public.encrypted_vault_snapshots for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.auth_2fa_challenges enable row level security;
alter table public.auth_2fa_challenges force row level security;
drop policy if exists auth_2fa_server_tenant on public.auth_2fa_challenges;
create policy auth_2fa_server_tenant on public.auth_2fa_challenges for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());

alter table public.change_requests enable row level security;
alter table public.change_requests force row level security;
drop policy if exists change_requests_server_tenant on public.change_requests;
create policy change_requests_server_tenant on public.change_requests for all
  using (public.app_current_role() = 'system' or school_id = public.app_current_school_id())
  with check (public.app_current_role() = 'system' or school_id = public.app_current_school_id());
