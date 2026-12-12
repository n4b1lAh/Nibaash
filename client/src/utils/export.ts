import { toJpeg, toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

export async function exportElementAsJpg(element: HTMLElement, filename: string): Promise<void> {
  const dataUrl = await toJpeg(element, {
    quality: 0.95,
    backgroundColor: '#ffffff',
    pixelRatio: 2,
  });
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename.endsWith('.jpg') ? filename : `${filename}.jpg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function exportElementAsPdf(element: HTMLElement, filename: string): Promise<void> {
  // Using high-res rasterized PNG embedded into PDF preserves Bangla (Unicode Bengali script) 100% accurately!
  const imgData = await toPng(element, {
    backgroundColor: '#ffffff',
    pixelRatio: 2,
  });
  const pdf = new jsPDF({
    orientation: element.scrollWidth > 900 ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const maxWidth = pageWidth - margin * 2;
  const imgProps = pdf.getImageProperties(imgData);
  const imgHeight = (imgProps.height * maxWidth) / imgProps.width;

  let heightLeft = imgHeight;
  let position = margin;

  pdf.addImage(imgData, 'PNG', margin, position, maxWidth, imgHeight);
  heightLeft -= pageHeight - margin * 2;

  while (heightLeft > 0) {
    position = heightLeft - imgHeight + margin;
    pdf.addPage();
    pdf.addImage(imgData, 'PNG', margin, position, maxWidth, imgHeight);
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
}): Promise<void> {
  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-9999px';
  wrapper.style.top = '0';
  wrapper.style.width = '820px';
  wrapper.style.background = '#ffffff';
  wrapper.style.padding = '28px';
  wrapper.style.fontFamily = "'Hind Siliguri', 'Inter', system-ui, sans-serif";
  wrapper.style.color = '#0f172a';

  const escapeHtml = (s: string) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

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

  wrapper.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f766e;padding-bottom:12px;margin-bottom:16px;">
      <div>
        <div style="font-size:22px;font-weight:800;color:#0f766e;">নিবাস (Nibash)</div>
        <div style="font-size:15px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(options.title)}</div>
      </div>
      <div style="text-align:right;font-size:12px;color:#475569;">
        <div><strong>Date:</strong> ${escapeHtml(options.generatedDate)}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:12px 14px;margin-bottom:16px;font-size:13px;">
      <div><strong>Tenant:</strong> ${escapeHtml(options.tenantName)}</div>
      <div><strong>Mobile:</strong> ${escapeHtml(options.mobile)}</div>
      <div><strong>Property:</strong> ${escapeHtml(options.propertyName)}</div>
      <div><strong>Room / Shop:</strong> ${escapeHtml(options.unitNumber)}</div>
    </div>

    ${summaryHtml}

    <table style="width:100%;border-collapse:collapse;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>

    <div style="margin-top:20px;font-size:11px;color:#64748b;text-align:center;">
      Generated by নিবাস (Nibash) Property Accounting &amp; Management System
    </div>
  `;

  document.body.appendChild(wrapper);
  try {
    await exportElementAsPdf(wrapper, options.filename);
  } finally {
    wrapper.remove();
  }
}
