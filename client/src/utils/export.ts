import { toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';

export async function exportElementAsJpg(element: HTMLElement, filename: string): Promise<void> {
  const dataUrl = await toJpeg(element, {
    quality: 0.92,
    backgroundColor: '#ffffff',
    pixelRatio: 1.8,
  });
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename.endsWith('.jpg') ? filename : `${filename}.jpg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function exportElementAsPdf(element: HTMLElement, filename: string): Promise<void> {
  // Compact high-clarity JPEG embedded directly into jsPDF:
  // 1) Preserves Bangla (Unicode Bengali script) 100% accurately
  // 2) Keeps 1-page PDF size tiny (~80-200 KB instead of 4+ MB uncompressed PNG)
  const width = element.scrollWidth || element.offsetWidth || 820;
  const height = element.scrollHeight || element.offsetHeight || 600;

  const imgData = await toJpeg(element, {
    quality: 0.9,
    backgroundColor: '#ffffff',
    pixelRatio: 1.8,
    width,
    height,
    style: {
      margin: '0',
      transform: 'none',
    },
  });

  const pdf = new jsPDF({
    orientation: width > 900 ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const maxWidth = pageWidth - margin * 2;
  const imgProps = pdf.getImageProperties(imgData);
  const imgHeight = (imgProps.height * maxWidth) / imgProps.width;

  let heightLeft = imgHeight;
  let position = margin;
  const alias = 'nibash-pdf-sheet';

  pdf.addImage(imgData, 'JPEG', margin, position, maxWidth, imgHeight, alias, 'FAST');
  heightLeft -= pageHeight - margin * 2;

  while (heightLeft > 0) {
    position = heightLeft - imgHeight + margin;
    pdf.addPage();
    pdf.addImage(imgData, 'JPEG', margin, position, maxWidth, imgHeight, alias, 'FAST');
    heightLeft -= pageHeight - margin * 2;
  }

  pdf.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export async function exportStatementPdf(options: {
  title: string;
  tenantName: string;
  propertyName: string;
  unitNumber: string;
  mobile: string;
  generatedDate: string;
  columns: Array<{ label: string; align?: 'left' | 'right' | 'center' }>;
  rows: string[][];
  summaryItems?: Array<{ label: string; value: string }>;
  filename: string;
  lang?: 'en' | 'bn';
}): Promise<void> {
  // Host container sits behind the page at (0,0) so browsers always paint it cleanly,
  // while the inner `sheet` has static positioning (never shifted off-screen inside SVG foreignObject).
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '0';
  host.style.top = '0';
  host.style.width = '820px';
  host.style.zIndex = '-9999';
  host.style.pointerEvents = 'none';
  host.style.overflow = 'visible';

  const sheet = document.createElement('div');
  sheet.style.position = 'static';
  sheet.style.width = '820px';
  sheet.style.boxSizing = 'border-box';
  sheet.style.background = '#ffffff';
  sheet.style.padding = '28px';
  sheet.style.fontFamily = "'Hind Siliguri', 'Inter', system-ui, sans-serif";
  sheet.style.color = '#0f172a';

  const escapeHtml = (s: string) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const isBn = options.lang === 'bn';

  const summaryHtml =
    options.summaryItems && options.summaryItems.length > 0
      ? `<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:18px;">
          ${options.summaryItems
            .map(
              (item) =>
                `<div style="flex:1;min-width:150px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;">
                  <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">${escapeHtml(item.label)}</div>
                  <div style="font-size:16px;font-weight:800;color:#0f172a;margin-top:2px;">${escapeHtml(item.value)}</div>
                </div>`
            )
            .join('')}
        </div>`
      : '';

  const headerCells = options.columns
    .map(
      (c) =>
        `<th style="padding:10px 10px;text-align:${c.align ?? 'left'};font-size:11px;font-weight:800;text-transform:uppercase;color:#ffffff;background:#0f766e;border-bottom:2px solid #115e59;">${escapeHtml(c.label)}</th>`
    )
    .join('');

  const bodyRows = options.rows
    .map(
      (row, idx) =>
        `<tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
          ${row
            .map(
              (cell, cIdx) =>
                `<td style="padding:9px 10px;text-align:${options.columns[cIdx]?.align ?? 'left'};font-size:13px;border-bottom:1px solid #e2e8f0;font-weight:${cIdx === 0 || options.columns[cIdx]?.align === 'right' ? '700' : '500'};">${escapeHtml(cell)}</td>`
            )
            .join('')}
        </tr>`
    )
    .join('');

  sheet.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f766e;padding-bottom:12px;margin-bottom:16px;">
      <div>
        <div style="font-size:22px;font-weight:800;color:#0f766e;">নিবাস (Nibash)</div>
        <div style="font-size:15px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(options.title)}</div>
      </div>
      <div style="text-align:right;font-size:12px;color:#475569;">
        <div><strong>${isBn ? 'তারিখ:' : 'Date:'}</strong> ${escapeHtml(options.generatedDate)}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:12px 14px;margin-bottom:16px;font-size:13px;">
      <div><strong>${isBn ? 'ভাড়াটিয়া:' : 'Tenant:'}</strong> ${escapeHtml(options.tenantName)}</div>
      <div><strong>${isBn ? 'মোবাইল:' : 'Mobile:'}</strong> ${escapeHtml(options.mobile)}</div>
      <div><strong>${isBn ? 'প্রপার্টি:' : 'Property:'}</strong> ${escapeHtml(options.propertyName)}</div>
      <div><strong>${isBn ? 'রুম / দোকান:' : 'Room / Shop:'}</strong> ${escapeHtml(options.unitNumber)}</div>
    </div>

    ${summaryHtml}

    <table style="width:100%;border-collapse:collapse;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>

    <div style="margin-top:20px;font-size:11px;color:#64748b;text-align:center;">
      ${isBn ? 'নিবাস (Nibash) প্রপার্টি হিসাব ও ম্যানেজমেন্ট সিস্টেম' : 'Generated by নিবাস (Nibash) Property Accounting &amp; Management System'}
    </div>
  `;

  host.appendChild(sheet);
  document.body.appendChild(host);

  try {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
    await exportElementAsPdf(sheet, options.filename);
  } finally {
    host.remove();
  }
}
