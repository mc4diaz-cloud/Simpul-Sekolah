import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  BorderStyle,
  Table,
  TableRow,
  TableCell,
  WidthType,
  ImageRun,
  convertMillimetersToTwip,
} from 'docx';
import type { OfficialLetter, SchoolProfile, PaperSize, FinanceEntry } from '../types/school';
import { formatRupiah } from './schoolLogic';
import { buildSchoolKopData, isSafeEmblemUrl } from './aksaraBali';

export function exportToExcel(
  sheetName: string,
  fileName: string,
  rows: Array<Record<string, string | number>>
): void {
  const safeRows = rows.length > 0 ? rows : [{ Informasi: 'Belum ada data' }];
  const worksheet = XLSX.utils.json_to_sheet(safeRows);

  const keys = Object.keys(safeRows[0]);
  worksheet['!cols'] = keys.map((k) => {
    const maxLen = Math.max(
      k.length,
      ...safeRows.map((r) => String(r[k] ?? '').length)
    );
    return { wch: Math.min(Math.max(maxLen + 4, 12), 46) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

function getPaperDimensionsMM(size: PaperSize): { width: number; height: number } {
  // F4 Indonesian Folio size: 215mm x 330mm; A4: 210mm x 297mm
  return size === 'F4' ? { width: 215, height: 330 } : { width: 210, height: 297 };
}

async function loadImageElement(src?: string): Promise<HTMLImageElement | null> {
  if (!src || !isSafeEmblemUrl(src)) return null;
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = src;
    });
  } catch {
    return null;
  }
}

function drawImageContain(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): void {
  const ratio = Math.min(boxW / img.width, boxH / img.height);
  const drawW = img.width * ratio;
  const drawH = img.height * ratio;
  const drawX = boxX + (boxW - drawW) / 2;
  const drawY = boxY + (boxH - drawH) / 2;
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
}

async function fetchEmblemBytes(src?: string): Promise<{ data: Uint8Array; type: 'png' | 'jpg' } | null> {
  if (!src || !isSafeEmblemUrl(src)) return null;
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    const buf = new Uint8Array(await blob.arrayBuffer());
    const type = blob.type.includes('jpeg') || blob.type.includes('jpg') ? 'jpg' : 'png';
    return { data: buf, type };
  } catch {
    return null;
  }
}

async function renderKopToCanvasDataUrl(
  school: SchoolProfile,
  kopStyle: OfficialLetter['kopStyle']
): Promise<string | null> {
  if (typeof document === 'undefined') return null;

  try {
    if ('fonts' in document && document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {
    // Proceed with fallback system fonts if font loading API is unavailable
  }

  const kop = buildSchoolKopData(school);
  const showAksara = kopStyle === 'aksara_bali';

  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = showAksara ? 390 : 280;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const [dinasImg, schoolImg] = await Promise.all([
    loadImageElement(school.logoDinasUrl),
    loadImageElement(school.logoUrl),
  ]);

  const logoSize = showAksara ? 190 : 175;
  const logoY = Math.round((canvas.height - 26 - logoSize) / 2);

  if (dinasImg) {
    drawImageContain(ctx, dinasImg, 36, logoY, logoSize, logoSize);
  }
  if (schoolImg) {
    drawImageContain(ctx, schoolImg, canvas.width - 36 - logoSize, logoY, logoSize, logoSize);
  }

  const centerX = canvas.width / 2;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';

  let y = showAksara ? 48 : 56;
  if (showAksara) {
    ctx.font = '600 26px "Noto Sans Balinese", sans-serif';
    ctx.fillText(kop.aksaraPemda, centerX, y);
    y += 32;
  }
  ctx.font = '700 28px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(kop.pemdaText, centerX, y);
  y += showAksara ? 36 : 38;

  if (showAksara) {
    ctx.font = '600 23px "Noto Sans Balinese", sans-serif';
    ctx.fillText(kop.aksaraDinas, centerX, y);
    y += 30;
  }
  ctx.font = '700 25px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(kop.dinasDetailText, centerX, y);
  y += showAksara ? 38 : 40;

  if (showAksara) {
    ctx.font = '700 27px "Noto Sans Balinese", sans-serif';
    ctx.fillText(kop.aksaraSekolah, centerX, y);
    y += 34;
  }
  ctx.font = '800 32px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(kop.sekolahText, centerX, y);
  y += showAksara ? 32 : 30;

  if (showAksara && kop.aksaraAlamatTelp) {
    ctx.font = '400 19px "Noto Sans Balinese", sans-serif';
    ctx.fillStyle = '#334155';
    ctx.fillText(kop.aksaraAlamatTelp, centerX, y);
    y += 26;
  }

  ctx.font = '400 20px "DM Sans", Arial, sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(kop.alamatTelpText, centerX, y);
  y += 24;
  if (kop.contactLine2) {
    ctx.fillText(kop.contactLine2, centerX, y);
  }

  // Double official border line
  const lineY = canvas.height - 20;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(20, lineY);
  ctx.lineTo(canvas.width - 20, lineY);
  ctx.stroke();

  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(20, lineY + 8);
  ctx.lineTo(canvas.width - 20, lineY + 8);
  ctx.stroke();

  return canvas.toDataURL('image/png');
}

export async function exportLetterToPDF(
  letter: OfficialLetter,
  school: SchoolProfile,
  qrDataUrl?: string
): Promise<void> {
  const { width, height } = getPaperDimensionsMM(letter.ukuranKertas);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [width, height],
  });

  const marginX = 20;
  const contentWidth = width - marginX * 2;
  let y = 14;

  const kopDataUrl = await renderKopToCanvasDataUrl(school, letter.kopStyle);
  if (kopDataUrl) {
    const kopH = letter.kopStyle === 'aksara_bali' ? 37 : 30;
    doc.addImage(kopDataUrl, 'PNG', marginX, y, contentWidth, kopH);
    y += kopH + 8;
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(school.instansiInduk, width / 2, y, { align: 'center' });
    y += 6;
    doc.text(school.namaSekolah, width / 2, y, { align: 'center' });
    y += 10;
  }

  const rawDate = (letter.tanggalSurat || '').trim();
  const parsedDate = rawDate ? new Date(`${rawDate}T00:00:00`) : null;
  const formattedDate =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : rawDate || '-';

  if (letter.kategoriFormat && letter.kategoriFormat !== 'surat_dinas') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    const title = (letter.judulDokumen || 'SURAT KETERANGAN').toUpperCase();
    doc.text(title, width / 2, y, { align: 'center' });
    y += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.text(`Nomor: ${letter.nomorSurat}`, width / 2, y, { align: 'center' });
    y += 10;
  } else {
    // Tanggal surat kanan atas
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.text(`${school.kabupatenKota}, ${formattedDate}`, width - marginX, y, { align: 'right' });

    // Meta surat kiri
    const metaRows = [
      ['Nomor', `: ${letter.nomorSurat}`],
      ['Sifat', `: ${letter.sifat}`],
      ['Lampiran', `: ${letter.lampiran || '-'}`],
      ['Perihal', `: ${letter.perihal}`],
    ];

    doc.setFontSize(10.5);
    for (const [label, val] of metaRows) {
      doc.setFont('helvetica', 'normal');
      doc.text(label, marginX, y);
      doc.setFont('helvetica', label === 'Perihal' ? 'bold' : 'normal');
      const wrapped = doc.splitTextToSize(val, contentWidth - 45);
      doc.text(wrapped, marginX + 24, y);
      y += wrapped.length * 5.2;
    }

    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.text(letter.arah === 'keluar' ? 'Kepada Yth.' : 'Pengirim:', marginX, y);
    y += 5;
    doc.setFont('helvetica', 'bold');
    const targetWrapped = doc.splitTextToSize(letter.tujuanAtauPengirim, contentWidth * 0.65);
    doc.text(targetWrapped, marginX, y);
    y += targetWrapped.length * 5 + 2;
    doc.setFont('helvetica', 'normal');
    doc.text('di Tempat', marginX, y);
    y += 9;
  }

  // Body
  const paragraphs = letter.isiSurat.split('\n');
  for (const para of paragraphs) {
    if (!para.trim()) {
      y += 4;
      continue;
    }
    const lines = doc.splitTextToSize(para, contentWidth);
    if (y + lines.length * 5.5 > height - 60) {
      doc.addPage([width, height]);
      y = 20;
    }
    doc.text(lines, marginX, y);
    y += lines.length * 5.4;
  }

  // Signature block
  y = Math.max(y + 10, height - 80);
  const sigX = width - marginX - 68;
  doc.setFontSize(9.5);
  if (letter.kategoriFormat && letter.kategoriFormat !== 'surat_dinas') {
    const placeLabel = letter.kategoriFormat === 'surat_keputusan' ? 'Ditetapkan di' : 'Dikeluarkan di';
    doc.text(`${placeLabel}: ${school.kabupatenKota}`, sigX, y);
    y += 4.5;
    doc.text(`Pada tanggal: ${formattedDate}`, sigX, y);
    y += 6;
  }
  doc.setFontSize(10);
  doc.text(`Kepala ${school.namaSekolah},`, sigX, y);
  y += 5;

  if (letter.digitalSignature && qrDataUrl) {
    doc.addImage(qrDataUrl, 'PNG', sigX, y, 22, 22);
    doc.setFontSize(7.5);
    doc.setTextColor(30, 58, 138);
    doc.text('Ditandatangani secara elektronik', sigX + 24, y + 6);
    doc.text(`TTE: ${letter.digitalSignature.certificateId}`, sigX + 24, y + 10.5);
    doc.text(`SHA256: ${letter.digitalSignature.documentHash.slice(0, 14)}...`, sigX + 24, y + 15);
    doc.setTextColor(15, 23, 42);
    y += 26;
  } else {
    y += 22;
  }

  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.text(school.kepalaSekolah, sigX, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.text(`NIP. ${school.nipKepalaSekolah}`, sigX, y);

  // Footer barcode & paper info
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Arsip Digital ${school.kodeSuratSekolah} · Kode Barcode: ${letter.barcodeCode} · Ukuran Cetak: ${letter.ukuranKertas}`,
    marginX,
    height - 10
  );

  const safeFile = letter.nomorSurat.replace(/[/\\:*?"<>|]/g, '-');
  doc.save(`Surat_${safeFile}_${letter.ukuranKertas}.pdf`);
}

export async function exportLetterToWord(
  letter: OfficialLetter,
  school: SchoolProfile
): Promise<void> {
  const { width, height } = getPaperDimensionsMM(letter.ukuranKertas);

  const kop = buildSchoolKopData(school);
  const showAksara = letter.kopStyle === 'aksara_bali';
  const [dinasBytes, schoolBytes] = await Promise.all([
    fetchEmblemBytes(school.logoDinasUrl),
    fetchEmblemBytes(school.logoUrl),
  ]);

  const kopCenterParagraphs: Paragraph[] = [];
  if (showAksara) {
    kopCenterParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: kop.aksaraPemda, size: 22, font: 'Noto Sans Balinese' })],
      })
    );
  }
  kopCenterParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: kop.pemdaText, bold: true, size: 24 })],
    })
  );
  if (showAksara) {
    kopCenterParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: kop.aksaraDinas, size: 20, font: 'Noto Sans Balinese' })],
      })
    );
  }
  kopCenterParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: kop.dinasDetailText, bold: true, size: 22 })],
    })
  );
  if (showAksara) {
    kopCenterParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({ text: kop.aksaraSekolah, bold: true, size: 22, font: 'Noto Sans Balinese' }),
        ],
      })
    );
  }
  kopCenterParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: kop.sekolahText, bold: true, size: 28 })],
    })
  );
  if (showAksara && kop.aksaraAlamatTelp) {
    kopCenterParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: kop.aksaraAlamatTelp, size: 17, font: 'Noto Sans Balinese' })],
      })
    );
  }
  kopCenterParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: kop.alamatTelpText, size: 18, color: '334155' })],
    })
  );
  if (kop.contactLine2) {
    kopCenterParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: kop.contactLine2, size: 17, color: '475569' })],
      })
    );
  }

  const noBorder = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.DOUBLE, size: 12, color: '0F172A' },
  };

  const makeLogoCell = (bytes: { data: Uint8Array; type: 'png' | 'jpg' } | null) =>
    new TableCell({
      width: { size: 14, type: WidthType.PERCENTAGE },
      borders: noBorder,
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: bytes
            ? [
                new ImageRun({
                  data: bytes.data,
                  type: bytes.type,
                  transformation: { width: 68, height: 68 },
                }),
              ]
            : [],
        }),
      ],
    });

  const kopTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeLogoCell(dinasBytes),
          new TableCell({
            width: { size: 72, type: WidthType.PERCENTAGE },
            borders: noBorder,
            children: kopCenterParagraphs,
          }),
          makeLogoCell(schoolBytes),
        ],
      }),
    ],
  });

  const headerParagraphs: Paragraph[] = [
    new Paragraph({
      spacing: { after: 180 },
      children: [],
    }),
  ];

  const rawDate = (letter.tanggalSurat || '').trim();
  const parsedDate = rawDate ? new Date(`${rawDate}T00:00:00`) : null;
  const formattedDate =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : rawDate || '-';

  const metaTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE },
      bottom: { style: BorderStyle.NONE },
      left: { style: BorderStyle.NONE },
      right: { style: BorderStyle.NONE },
      insideHorizontal: { style: BorderStyle.NONE },
      insideVertical: { style: BorderStyle.NONE },
    },
    rows: [
      ['Nomor', `: ${letter.nomorSurat}`],
      ['Sifat', `: ${letter.sifat}`],
      ['Lampiran', `: ${letter.lampiran || '-'}`],
      ['Perihal', `: ${letter.perihal}`],
    ].map(
      ([k, v]) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 18, type: WidthType.PERCENTAGE },
              children: [new Paragraph({ children: [new TextRun({ text: k, size: 22 })] })],
            }),
            new TableCell({
              width: { size: 82, type: WidthType.PERCENTAGE },
              children: [new Paragraph({ children: [new TextRun({ text: v, bold: k === 'Perihal', size: 22 })] })],
            }),
          ],
        })
    ),
  });

  const bodyParagraphs = letter.isiSurat.split('\n').map(
    (line) =>
      new Paragraph({
        spacing: { after: 120 },
        children: [new TextRun({ text: line, size: 22 })],
      })
  );

  const sigChildren: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 360 },
      children: [new TextRun({ text: `Kepala ${school.namaSekolah},`, size: 22 })],
    }),
  ];

  if (letter.digitalSignature) {
    sigChildren.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { before: 120, after: 120 },
        children: [
          new TextRun({
            text: `[TTE TERSERTIFIKASI: ${letter.digitalSignature.certificateId} · SHA-256: ${letter.digitalSignature.documentHash.slice(0, 16)}...]`,
            size: 16,
            color: '1E3A8A',
            italics: true,
          }),
        ],
      })
    );
  } else {
    sigChildren.push(new Paragraph({ spacing: { before: 480 } }));
  }

  sigChildren.push(
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      children: [new TextRun({ text: school.kepalaSekolah, bold: true, underline: {}, size: 22 })],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      children: [new TextRun({ text: `NIP. ${school.nipKepalaSekolah}`, size: 20 })],
    })
  );

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: convertMillimetersToTwip(width),
              height: convertMillimetersToTwip(height),
            },
            margin: {
              top: convertMillimetersToTwip(18),
              bottom: convertMillimetersToTwip(18),
              left: convertMillimetersToTwip(22),
              right: convertMillimetersToTwip(20),
            },
          },
        },
        children: [
          kopTable,
          ...headerParagraphs,
          ...(letter.kategoriFormat && letter.kategoriFormat !== 'surat_dinas'
            ? [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 120, after: 40 },
                  children: [
                    new TextRun({
                      text: (letter.judulDokumen || 'SURAT KETERANGAN').toUpperCase(),
                      bold: true,
                      underline: {},
                      size: 26,
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 220 },
                  children: [new TextRun({ text: `Nomor: ${letter.nomorSurat}`, size: 22 })],
                }),
              ]
            : [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 160 },
                  children: [new TextRun({ text: `${school.kabupatenKota}, ${formattedDate}`, size: 22 })],
                }),
                metaTable,
                new Paragraph({
                  spacing: { before: 200, after: 160 },
                  children: [
                    new TextRun({
                      text: `${letter.arah === 'keluar' ? 'Kepada Yth. ' : 'Dari: '}${letter.tujuanAtauPengirim}`,
                      bold: true,
                      size: 22,
                    }),
                  ],
                }),
              ]),
          ...bodyParagraphs,
          ...(letter.kategoriFormat && letter.kategoriFormat !== 'surat_dinas'
            ? [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 200 },
                  children: [
                    new TextRun({
                      text: `${letter.kategoriFormat === 'surat_keputusan' ? 'Ditetapkan di' : 'Dikeluarkan di'}: ${school.kabupatenKota}, ${formattedDate}`,
                      size: 20,
                    }),
                  ],
                }),
              ]
            : []),
          ...sigChildren,
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeFile = letter.nomorSurat.replace(/[/\\:*?"<>|]/g, '-');
  a.href = url;
  a.download = `Surat_${safeFile}_${letter.ukuranKertas}.docx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportFinanceReportToPDF(
  entries: FinanceEntry[],
  school: SchoolProfile,
  paperSize: PaperSize = 'A4'
): void {
  const { width, height } = getPaperDimensionsMM(paperSize);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [width, height] });
  const marginX = 18;
  let y = 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const titleLines = doc.splitTextToSize(
    `LAPORAN KEUANGAN SEKOLAH — ${school.namaSekolah}`,
    width - marginX * 2
  );
  doc.text(titleLines, marginX, y);
  y += titleLines.length * 5.5 + 1.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`NPSN: ${school.npsn} · Ukuran Kertas: ${paperSize} · Dicetak: ${new Date().toLocaleDateString('id-ID')}`, marginX, y);
  y += 8;

  doc.setDrawColor(15, 23, 42);
  doc.line(marginX, y, width - marginX, y);
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Tanggal', marginX, y);
  doc.text('Kode / Sumber', marginX + 24, y);
  doc.text('Uraian Transaksi', marginX + 62, y);
  doc.text('Nominal', width - marginX, y, { align: 'right' });
  y += 5;

  let masuk = 0;
  let keluar = 0;
  doc.setFont('helvetica', 'normal');
  for (const row of entries) {
    if (y > height - 28) {
      doc.addPage([width, height]);
      y = 20;
    }
    if (row.jenis === 'Penerimaan') masuk += row.jumlah;
    else keluar += row.jumlah;

    doc.text(row.tanggal, marginX, y);
    doc.text(`${row.kodeRekening} (${row.sumberDana})`.slice(0, 22), marginX + 24, y);
    doc.text(row.uraian.slice(0, 42), marginX + 62, y);
    const prefix = row.jenis === 'Penerimaan' ? '+ ' : '- ';
    doc.text(prefix + formatRupiah(row.jumlah), width - marginX, y, { align: 'right' });
    y += 5.5;
  }

  if (y > height - 34) {
    doc.addPage([width, height]);
    y = 20;
  }
  y += 5;
  doc.line(marginX, y, width - marginX, y);
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text(`Total Penerimaan: ${formatRupiah(masuk)}`, marginX, y);
  y += 5;
  doc.text(`Total Pengeluaran: ${formatRupiah(keluar)}`, marginX, y);
  y += 5;
  doc.text(`Saldo Kas Sekolah: ${formatRupiah(masuk - keluar)}`, marginX, y);

  doc.save(`Laporan_Keuangan_${school.kodeSuratSekolah}_${paperSize}.pdf`);
}
