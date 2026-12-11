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
