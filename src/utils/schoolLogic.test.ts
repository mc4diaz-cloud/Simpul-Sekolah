import { describe, it, expect } from 'vitest';
import {
  calculateAge,
  verifyNISN,
  verifyNIPorNIPPPK,
  verifyNIK,
  buildGoogleAddressLookupUrl,
  generateOfficialLetterNumber,
  extractSequenceFromLetterNumber,
  computeNextLetterSequenceInfo,
  calculateFinanceSummary,
  sanitizeExternalUrl,
} from './schoolLogic';
import {
  encryptPayloadAES256,
  decryptPayloadAES256,
  signOfficialDocumentECDSA,
  verifyOfficialDocumentECDSA,
} from './cryptoEngine';

describe('Simpul Sekolah Domain & Cryptography Suite', () => {
  it('calculateAge computes exact years and months', () => {
    const ref = new Date(2026, 11, 17); // 17 Dec 2026
    const age = calculateAge('2015-05-10', ref);
    expect(age.valid).toBe(true);
    expect(age.years).toBe(11);
    expect(age.months).toBe(7);
  });

  it('calculateAge rejects invalid or future dates', () => {
    const ref = new Date(2026, 11, 17);
    expect(calculateAge('2028-01-01', ref).valid).toBe(false);
    expect(calculateAge('not-a-date', ref).valid).toBe(false);
  });

  it('verifyNISN validates 10-digit NISN and checks birth year consistency', () => {
    const ok = verifyNISN('0154829103', '2015-05-10');
    expect(ok.valid).toBe(true);
    expect(ok.status).toBe('Terverifikasi');

    const mismatch = verifyNISN('0104829103', '2016-05-10');
    expect(mismatch.valid).toBe(false);
    expect(mismatch.status).toBe('Peringatan');

    const badLen = verifyNISN('12345');
    expect(badLen.valid).toBe(false);
  });

  it('verifyNIPorNIPPPK parses 18-digit NIP PNS and NIPPPK correctly', () => {
    const pns = verifyNIPorNIPPPK('198506152010011012', 'PNS');
    expect(pns.valid).toBe(true);
    expect(pns.kind).toBe('NIP');
    expect(pns.birthDate).toBe('1985-06-15');
    expect(pns.gender).toBe('L');

    const pppk = verifyNIPorNIPPPK('199208202023212005', 'PPPK');
    expect(pppk.valid).toBe(true);
    expect(pppk.kind).toBe('NIPPPK');
    expect(pppk.birthDate).toBe('1992-08-20');
    expect(pppk.gender).toBe('P');

    const invalid = verifyNIPorNIPPPK('1234567890');
    expect(invalid.valid).toBe(false);
  });

  it('verifyNIK parses Bali province code and female +40 day encoding', () => {
    const femaleBali = verifyNIK('5171015405150002');
    expect(femaleBali.valid).toBe(true);
    expect(femaleBali.provinceName).toBe('Bali');
    expect(femaleBali.gender).toBe('P');
    expect(femaleBali.birthDate).toBe('2015-05-14');
  });

  it('buildGoogleAddressLookupUrl generates safe https Google Maps & Search links', () => {
    const res = buildGoogleAddressLookupUrl('Jl. Puputan Niti Mandala', '5171015405150002');
    expect(res.mapsUrl.startsWith('https://www.google.com/maps/search/')).toBe(true);
    expect(res.mapsUrl).toContain('Bali');
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBe('#');
  });

  it('generateOfficialLetterNumber creates standard Indonesian government letter number', () => {
    const num = generateOfficialLetterNumber({
      klasifikasiKode: '421.2',
      nomorUrut: 7,
      kodeSuratSekolah: 'SDN1-DPS',
      tanggalSurat: '2026-12-17',
    });
    expect(num).toBe('421.2/007/SDN1-DPS/XII/2026');
  });

  it('extractSequenceFromLetterNumber parses standard, short, and plain letter sequences', () => {
    expect(extractSequenceFromLetterNumber('421.2/145/SDN1-DPS/XII/2026')).toBe(145);
    expect(extractSequenceFromLetterNumber('005/009/SMP/I/2026')).toBe(9);
    expect(extractSequenceFromLetterNumber('145/SDN1/2026')).toBe(145);
    expect(extractSequenceFromLetterNumber('42')).toBe(42);
    expect(extractSequenceFromLetterNumber('No. 088')).toBe(88);
    expect(extractSequenceFromLetterNumber('')).toBeNull();
    expect(extractSequenceFromLetterNumber('TIDAK-ADA-ANGKA/SKL')).toBeNull();
  });

  it('computeNextLetterSequenceInfo aligns from school setting, archive, and ignores incoming mail', () => {
    const initial = computeNextLetterSequenceInfo({ letters: [] });
    expect(initial.nextUrut).toBe(1);
    expect(initial.source).toBe('initial');

    const fromSchool = computeNextLetterSequenceInfo({
      letters: [{ arah: 'masuk', nomorUrut: 999, nomorSurat: '005/999/DISDIK/XII/2026' }],
      lastSchoolSequence: 145,
      lastSchoolLetterNumber: '421.2/145/SDN1-DPS/XII/2026',
    });
    expect(fromSchool.nextUrut).toBe(146);
    expect(fromSchool.effectiveLastUrut).toBe(145);
    expect(fromSchool.source).toBe('school_setting');

    const fromManualArchive = computeNextLetterSequenceInfo({
      letters: [
        { arah: 'masuk', nomorUrut: 999, nomorSurat: '005/999/DISDIK/XII/2026' },
        { arah: 'keluar', nomorUrut: 146, nomorSurat: '421.2/146/SDN1-DPS/XII/2026', tanggalSurat: '2026-12-20', perihal: 'Undangan' },
        { arah: 'keluar', nomorUrut: 0, nomorSurat: '421.2/200/SDN1-DPS/XII/2026', nomorManual: true, tanggalSurat: '2026-12-21', perihal: 'SK Manual' },
      ],
      lastSchoolSequence: 145,
      lastSchoolLetterNumber: '421.2/145/SDN1-DPS/XII/2026',
    });
    expect(fromManualArchive.nextUrut).toBe(201);
    expect(fromManualArchive.effectiveLastUrut).toBe(200);
    expect(fromManualArchive.source).toBe('archive');
    expect(fromManualArchive.archiveLastLetter?.nomorSurat).toBe('421.2/200/SDN1-DPS/XII/2026');
  });

  it('calculateFinanceSummary sums penerimaan, pengeluaran, and saldo', () => {
    const summary = calculateFinanceSummary([
      { jenis: 'Penerimaan', jumlah: 50000000 },
      { jenis: 'Pengeluaran', jumlah: 18500000 },
    ]);
    expect(summary.totalPenerimaan).toBe(50000000);
    expect(summary.totalPengeluaran).toBe(18500000);
    expect(summary.saldoAkhir).toBe(31500000);
  });

  it('cryptoEngine AES-256-GCM encrypt/decrypt and ECDSA sign/verify roundtrip', async () => {
    const secret = 'kunci-sekolah-militer-2026';
    const msg = 'NIK:5171015405150002|Rahasia';
    const enc = await encryptPayloadAES256(msg, secret);
    expect(enc.startsWith('AES256GCM.')).toBe(true);
    const dec = await decryptPayloadAES256(enc, secret);
    expect(dec).toBe(msg);

    const payload = '421.2/001/SDN1-DPS/XII/2026|Undangan Rapat Komite';
    const sig = await signOfficialDocumentECDSA({
      canonicalPayload: payload,
      signedBy: 'I Made Wijaya, S.Pd., M.Pd.',
      signerNip: '197804122005011008',
      signerRole: 'Kepala Sekolah',
    });
    expect(await verifyOfficialDocumentECDSA(payload, sig)).toBe(true);
    expect(await verifyOfficialDocumentECDSA(`${payload}TAMPERED`, sig)).toBe(false);
  });
});
