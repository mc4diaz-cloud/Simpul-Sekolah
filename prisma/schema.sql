-- Simpul Sekolah (Sistem Informasi Manajemen Pendidikan Utuh dan Lengkap Sekolah)
-- Skema PostgreSQL Relasional Penuh untuk Prisma Postgres (Opsi B: RLS + Enkripsi Kolom Sensitif)
-- Jalankan skrip ini pada SQL Editor Prisma Postgres (atau otomatis diinisialisasi server saat startup).
--
-- Prinsip Keamanan Berlapis:
-- 1. Seluruh tabel mengaktifkan ENABLE & FORCE ROW LEVEL SECURITY (RLS).
-- 2. Server aplikasi menetapkan konteks transaksi lokal via set_config() terparameterisasi:
--      - app.user_id    : ID pengguna aktif (atau 'system' untuk bootstrap/2FA/cron)
--      - app.user_role  : 'system' | 'admin' | 'operator' | 'bendahara' | 'guru'
--      - app.user_email : email pengguna aktif (huruf kecil)
-- 3. Kolom sensitif (NIK, NUPTK, catatan terenkripsi, payload 2FA) dienkripsi AES-256-GCM oleh server
--    sebelum ditulis ke database.
-- 4. Tabel audit_logs bersifat append-only (tidak boleh diubah/dihapus) untuk menjaga rantai hash.

-- =============================================================================
-- Fungsi Helper Konteks Sesi RLS (Aman terhadap null / transaksi kosong)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.app_current_user_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(NULLIF(current_setting('app.user_id', true), ''), '');
$$;

CREATE OR REPLACE FUNCTION public.app_current_role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(NULLIF(current_setting('app.user_role', true), ''), 'anonymous');
$$;

CREATE OR REPLACE FUNCTION public.app_current_email()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT LOWER(COALESCE(NULLIF(current_setting('app.user_email', true), ''), ''));
$$;

CREATE OR REPLACE FUNCTION public.app_current_school_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT LOWER(COALESCE(NULLIF(current_setting('app.school_id', true), ''), 'primary'));
$$;

-- =============================================================================
-- 1. Profil Sekolah & Pengaturan Kop Surat
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.schools (
  id text PRIMARY KEY DEFAULT 'primary',
  npsn text NOT NULL DEFAULT '',
  nama_sekolah text NOT NULL,
  jenjang text NOT NULL,
  status text NOT NULL,
  akreditasi text NOT NULL,
  kode_surat_sekolah text NOT NULL DEFAULT '',
  nomor_urut_surat_terakhir integer NOT NULL DEFAULT 0,
  nomor_surat_terakhir text NOT NULL DEFAULT '',
  instansi_induk text NOT NULL DEFAULT '',
  dinas_pendidikan text NOT NULL DEFAULT '',
  aksara_bali_instansi text NOT NULL DEFAULT '',
  aksara_bali_dinas text NOT NULL DEFAULT '',
  aksara_bali_sekolah text NOT NULL DEFAULT '',
  alamat text NOT NULL DEFAULT '',
  kelurahan text NOT NULL DEFAULT '',
  kecamatan text NOT NULL DEFAULT '',
  kabupaten_kota text NOT NULL DEFAULT '',
  provinsi text NOT NULL DEFAULT '',
  kode_pos text NOT NULL DEFAULT '',
  telepon text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  website text NOT NULL DEFAULT '',
  kepala_sekolah text NOT NULL DEFAULT '',
  nip_kepala_sekolah text NOT NULL DEFAULT '',
  logo_url text NOT NULL DEFAULT '',
  logo_dinas_url text NOT NULL DEFAULT '',
  show_aksara_bali boolean NOT NULL DEFAULT true,
  faksimile text NOT NULL DEFAULT '',
  github_repo_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS logo_dinas_url text NOT NULL DEFAULT '';
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS show_aksara_bali boolean NOT NULL DEFAULT true;
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS faksimile text NOT NULL DEFAULT '';
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS nomor_urut_surat_terakhir integer NOT NULL DEFAULT 0;
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS nomor_surat_terakhir text NOT NULL DEFAULT '';

-- =============================================================================
-- 2. Data Pokok Siswa (NIK & Catatan Dienkripsi AES-256-GCM oleh Server)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.students (
  id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  nama text NOT NULL,
  nisn text NOT NULL,
  nik_encrypted text,
  jenis_kelamin text NOT NULL CHECK (jenis_kelamin IN ('L', 'P')),
  tempat_lahir text NOT NULL DEFAULT '',
  tanggal_lahir text NOT NULL DEFAULT '',
  agama text NOT NULL DEFAULT '',
  kelas text NOT NULL DEFAULT '',
  rombel text NOT NULL DEFAULT '',
  alamat text NOT NULL DEFAULT '',
  nama_wali text NOT NULL DEFAULT '',
  telepon_wali text NOT NULL DEFAULT '',
  photo_url text,
  status_dapodik text NOT NULL DEFAULT 'Terverifikasi',
  encrypted_payload_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.students ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS idx_students_school_id ON public.students(school_id);
CREATE INDEX IF NOT EXISTS idx_students_nisn ON public.students(nisn);
CREATE INDEX IF NOT EXISTS idx_students_kelas_rombel ON public.students(kelas, rombel);

-- =============================================================================
-- 3. Data Pegawai ASN / PPPK / GTT / PTT (NIK & NUPTK Dienkripsi AES-256-GCM)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.staff (
  id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  nama text NOT NULL,
  status_kepegawaian text NOT NULL CHECK (status_kepegawaian IN ('PNS', 'PPPK', 'GTT', 'PTT')),
  nip_atau_nipppk text NOT NULL DEFAULT '',
  nik_encrypted text,
  nuptk_encrypted text,
  jenis_kelamin text NOT NULL CHECK (jenis_kelamin IN ('L', 'P')),
  tempat_lahir text NOT NULL DEFAULT '',
  tanggal_lahir text NOT NULL DEFAULT '',
  jabatan text NOT NULL DEFAULT '',
  pangkat_golongan text NOT NULL DEFAULT '',
  tmt_pengangkatan text NOT NULL DEFAULT '',
  alamat text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  telepon text NOT NULL DEFAULT '',
  photo_url text,
  pendidikan_terakhir text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.staff ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS idx_staff_school_id ON public.staff(school_id);
CREATE INDEX IF NOT EXISTS idx_staff_status ON public.staff(status_kepegawaian);

-- =============================================================================
-- 4. Surat Resmi & Arsip Barcode Digital
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.letters (
  id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  arah text NOT NULL CHECK (arah IN ('masuk', 'keluar')),
  template_id text,
  kategori_format text,
  judul_dokumen text,
  barcode_code text NOT NULL,
  klasifikasi_kode text NOT NULL,
  nomor_urut integer NOT NULL,
  nomor_surat text NOT NULL,
  nomor_manual boolean NOT NULL DEFAULT false,
  kop_style text NOT NULL CHECK (kop_style IN ('biasa', 'aksara_bali')),
  tanggal_surat text NOT NULL,
  lampiran text NOT NULL DEFAULT '',
  sifat text NOT NULL,
  perihal text NOT NULL,
  tujuan_atau_pengirim text NOT NULL,
  isi_surat text NOT NULL,
  ukuran_kertas text NOT NULL CHECK (ukuran_kertas IN ('A4', 'F4')),
  status text NOT NULL,
  catatan_persetujuan text,
  created_by text NOT NULL,
  approved_by text,
  digital_signature jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.letters ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS idx_letters_school_id ON public.letters(school_id);
CREATE INDEX IF NOT EXISTS idx_letters_barcode ON public.letters(barcode_code);
CREATE INDEX IF NOT EXISTS idx_letters_status ON public.letters(status);

-- =============================================================================
-- 5. Inventaris & Sarana Prasarana Sekolah
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.inventory (
  id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  kode_barang text NOT NULL,
  nama_barang text NOT NULL,
  kategori text NOT NULL,
  jumlah integer NOT NULL DEFAULT 1,
  satuan text NOT NULL,
  kondisi text NOT NULL,
  lokasi_ruang text NOT NULL,
  sumber_dana text NOT NULL,
  nilai_perolehan numeric NOT NULL DEFAULT 0,
  tanggal_perolehan text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS idx_inventory_school_id ON public.inventory(school_id);
CREATE INDEX IF NOT EXISTS idx_inventory_kode ON public.inventory(kode_barang);

-- =============================================================================
-- 6. Keuangan & Buku Kas Umum BOS (Dibatasi Ketat oleh RLS)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.finance (
  id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  tanggal text NOT NULL,
  kode_rekening text NOT NULL,
  uraian text NOT NULL,
  jenis text NOT NULL CHECK (jenis IN ('Penerimaan', 'Pengeluaran')),
  sumber_dana text NOT NULL,
  jumlah numeric NOT NULL,
  penanggung_jawab text NOT NULL,
  nomor_bukti text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.finance ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS idx_finance_school_id ON public.finance(school_id);
CREATE INDEX IF NOT EXISTS idx_finance_nomor_bukti ON public.finance(nomor_bukti);

-- =============================================================================
-- 7. Akun Pengguna Aplikasi (Password Hash scrypt — Terisolasi per Sekolah)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.app_users (
  id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  name text NOT NULL,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'operator', 'bendahara', 'guru')),
  nip text,
  avatar_initials text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  last_login_at text,
  last_location jsonb,
  password_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'app_users_email_key'
  ) THEN
    ALTER TABLE public.app_users DROP CONSTRAINT app_users_email_key;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_school_email ON public.app_users(school_id, LOWER(email));

-- =============================================================================
-- 8. Pengaturan Keamanan Server (Hash Admin & Metadata Laporan per Sekolah)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.app_settings (
  id text PRIMARY KEY DEFAULT 'primary',
  admin_credentials_hash text,
  last_weekly_report_at text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- 9. Log Audit Keamanan (Append-Only dengan Rantai Hash per Sekolah)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  timestamp timestamptz NOT NULL DEFAULT now(),
  user_id text NOT NULL,
  user_email text NOT NULL,
  user_name text NOT NULL,
  role text NOT NULL,
  action text NOT NULL,
  module text NOT NULL,
  detail text NOT NULL,
  status text NOT NULL CHECK (status IN ('ALLOWED', 'BLOCKED', 'ALERT')),
  location jsonb,
  ip_address text NOT NULL DEFAULT '',
  user_agent text NOT NULL DEFAULT '',
  prev_hash text NOT NULL,
  entry_hash text NOT NULL
);

ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS idx_audit_logs_school_id ON public.audit_logs(school_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON public.audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_email ON public.audit_logs(user_email);

-- =============================================================================
-- 10. Riwayat Laporan Aktivitas Mingguan
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.weekly_reports (
  id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  generated_at timestamptz NOT NULL DEFAULT now(),
  period_start text NOT NULL,
  period_end text NOT NULL,
  recipient_email text NOT NULL,
  total_logins integer NOT NULL,
  total_actions integer NOT NULL,
  blocked_attempts integer NOT NULL,
  active_users_count integer NOT NULL,
  delivery_status text NOT NULL,
  summary_text text NOT NULL
);

ALTER TABLE public.weekly_reports ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS idx_weekly_reports_school_id ON public.weekly_reports(school_id);

-- =============================================================================
-- 11. Kode Verifikasi 2FA Sementara (Terenkripsi AES-256-GCM + Terisolasi per Sekolah)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.auth_2fa_challenges (
  challenge_id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  user_email text NOT NULL,
  payload_encrypted jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.auth_2fa_challenges ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS idx_auth_2fa_school_id ON public.auth_2fa_challenges(school_id);
CREATE INDEX IF NOT EXISTS idx_auth_2fa_expires ON public.auth_2fa_challenges(expires_at);

-- =============================================================================
-- 10. Antrean Persetujuan Perubahan & Hapus Data Sensitif (Admin / Kepsek)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.change_requests (
  id text PRIMARY KEY,
  school_id text NOT NULL DEFAULT 'primary',
  action_type text NOT NULL,
  module text NOT NULL,
  target_id text NOT NULL,
  target_label text NOT NULL,
  summary text NOT NULL,
  payload jsonb,
  diff jsonb NOT NULL DEFAULT '[]'::jsonb,
  requested_by_id text NOT NULL,
  requested_by_email text NOT NULL,
  requested_by_name text NOT NULL,
  requested_by_role text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Disetujui', 'Ditolak')),
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text
);

ALTER TABLE public.change_requests ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS idx_change_requests_school_id ON public.change_requests(school_id);
CREATE INDEX IF NOT EXISTS idx_change_requests_status_time
  ON public.change_requests (status, requested_at DESC);

-- =============================================================================
-- AKTIFKAN & PAKSA ROW-LEVEL SECURITY (RLS) DI SEMUA TABEL
-- =============================================================================
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schools FORCE ROW LEVEL SECURITY;

ALTER TABLE public.change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.change_requests FORCE ROW LEVEL SECURITY;

ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students FORCE ROW LEVEL SECURITY;

ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff FORCE ROW LEVEL SECURITY;

ALTER TABLE public.letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.letters FORCE ROW LEVEL SECURITY;

ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory FORCE ROW LEVEL SECURITY;

ALTER TABLE public.finance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance FORCE ROW LEVEL SECURITY;

ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_users FORCE ROW LEVEL SECURITY;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings FORCE ROW LEVEL SECURITY;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.weekly_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_reports FORCE ROW LEVEL SECURITY;

ALTER TABLE public.auth_2fa_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_2fa_challenges FORCE ROW LEVEL SECURITY;

-- =============================================================================
-- KEBIJAKAN RLS (POLICIES) PER TABEL & PER PERAN
-- =============================================================================

-- schools: isolasi ketat per sekolah (id = school_id)
DROP POLICY IF EXISTS schools_read ON public.schools;
CREATE POLICY schools_read ON public.schools FOR SELECT
  USING (
    public.app_current_role() = 'system'
    OR (
      id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  );

DROP POLICY IF EXISTS schools_write ON public.schools;
CREATE POLICY schools_write ON public.schools FOR ALL
  USING (
    public.app_current_role() = 'system'
    OR (id = public.app_current_school_id() AND public.app_current_role() IN ('admin', 'operator'))
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (id = public.app_current_school_id() AND public.app_current_role() IN ('admin', 'operator'))
  );

-- students: isolasi ketat per school_id
DROP POLICY IF EXISTS students_read ON public.students;
CREATE POLICY students_read ON public.students FOR SELECT
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  );

DROP POLICY IF EXISTS students_write ON public.students;
CREATE POLICY students_write ON public.students FOR ALL
  USING (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() IN ('admin', 'operator'))
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() IN ('admin', 'operator'))
  );

-- staff: isolasi ketat per school_id
DROP POLICY IF EXISTS staff_read ON public.staff;
CREATE POLICY staff_read ON public.staff FOR SELECT
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  );

DROP POLICY IF EXISTS staff_write ON public.staff;
CREATE POLICY staff_write ON public.staff FOR ALL
  USING (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() IN ('admin', 'operator'))
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() IN ('admin', 'operator'))
  );

-- letters: isolasi ketat per school_id; hapus hanya system/admin
DROP POLICY IF EXISTS letters_read ON public.letters;
CREATE POLICY letters_read ON public.letters FOR SELECT
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  );

DROP POLICY IF EXISTS letters_insert ON public.letters;
CREATE POLICY letters_insert ON public.letters FOR INSERT
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  );

DROP POLICY IF EXISTS letters_update ON public.letters;
CREATE POLICY letters_update ON public.letters FOR UPDATE
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  );

DROP POLICY IF EXISTS letters_delete ON public.letters;
CREATE POLICY letters_delete ON public.letters FOR DELETE
  USING (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  );

-- inventory: isolasi ketat per school_id
DROP POLICY IF EXISTS inventory_read ON public.inventory;
CREATE POLICY inventory_read ON public.inventory FOR SELECT
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  );

DROP POLICY IF EXISTS inventory_write ON public.inventory;
CREATE POLICY inventory_write ON public.inventory FOR ALL
  USING (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() IN ('admin', 'operator', 'bendahara'))
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() IN ('admin', 'operator', 'bendahara'))
  );

-- finance: semua anggota sekolah yang sama boleh melihat agar transparan; isolasi ketat antar sekolah
DROP POLICY IF EXISTS finance_read ON public.finance;
CREATE POLICY finance_read ON public.finance FOR SELECT
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'bendahara', 'operator', 'guru')
    )
  );

DROP POLICY IF EXISTS finance_write ON public.finance;
CREATE POLICY finance_write ON public.finance FOR ALL
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'bendahara', 'operator', 'guru')
    )
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'bendahara', 'operator', 'guru')
    )
  );

-- app_users: isolasi ketat per school_id
DROP POLICY IF EXISTS app_users_read ON public.app_users;
CREATE POLICY app_users_read ON public.app_users FOR SELECT
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND (public.app_current_role() = 'admin' OR id = public.app_current_user_id())
    )
  );

DROP POLICY IF EXISTS app_users_write ON public.app_users;
CREATE POLICY app_users_write ON public.app_users FOR ALL
  USING (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  );

-- app_settings: isolasi ketat per school_id (id = school_id)
DROP POLICY IF EXISTS app_settings_all ON public.app_settings;
CREATE POLICY app_settings_all ON public.app_settings FOR ALL
  USING (
    public.app_current_role() = 'system'
    OR (id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  );

-- audit_logs: append-only (tidak ada UPDATE/DELETE), terisolasi ketat per school_id
DROP POLICY IF EXISTS audit_logs_read ON public.audit_logs;
CREATE POLICY audit_logs_read ON public.audit_logs FOR SELECT
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND (public.app_current_role() = 'admin' OR LOWER(user_email) = public.app_current_email())
    )
  );

DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  );

-- weekly_reports: hanya system/admin sekolah terkait
DROP POLICY IF EXISTS weekly_reports_all ON public.weekly_reports;
CREATE POLICY weekly_reports_all ON public.weekly_reports FOR ALL
  USING (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  );

-- auth_2fa_challenges: hanya system/admin sekolah terkait
DROP POLICY IF EXISTS auth_2fa_all ON public.auth_2fa_challenges;
CREATE POLICY auth_2fa_all ON public.auth_2fa_challenges FOR ALL
  USING (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  );

-- change_requests: terisolasi ketat per school_id
DROP POLICY IF EXISTS change_requests_read ON public.change_requests;
CREATE POLICY change_requests_read ON public.change_requests FOR SELECT
  USING (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND (public.app_current_role() = 'admin' OR LOWER(requested_by_email) = public.app_current_email())
    )
  );

DROP POLICY IF EXISTS change_requests_insert ON public.change_requests;
CREATE POLICY change_requests_insert ON public.change_requests FOR INSERT
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (
      school_id = public.app_current_school_id()
      AND public.app_current_role() IN ('admin', 'operator', 'bendahara', 'guru')
    )
  );

DROP POLICY IF EXISTS change_requests_update ON public.change_requests;
CREATE POLICY change_requests_update ON public.change_requests FOR UPDATE
  USING (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  )
  WITH CHECK (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  );

DROP POLICY IF EXISTS change_requests_delete ON public.change_requests;
CREATE POLICY change_requests_delete ON public.change_requests FOR DELETE
  USING (
    public.app_current_role() = 'system'
    OR (school_id = public.app_current_school_id() AND public.app_current_role() = 'admin')
  );

-- =============================================================================
-- REKOMENDASI PRODUKSI: Akun SQL Terpisah (Least Privilege, Non-Superuser)
-- Jalankan manual jika Prisma Postgres mengizinkan pembuatan role tambahan:
--
--   CREATE ROLE simpul_app LOGIN PASSWORD 'GANTI_DENGAN_PASSWORD_KUAT';
--   GRANT USAGE ON SCHEMA public TO simpul_app;
--   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO simpul_app;
--   REVOKE UPDATE, DELETE ON public.audit_logs FROM simpul_app;
--   GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO simpul_app;
--
-- Gunakan koneksi simpul_app untuk DATABASE_URL_POOLED di Vercel, dan akun admin hanya untuk migrasi.
-- =============================================================================
