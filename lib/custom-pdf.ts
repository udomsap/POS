export const CUSTOM_PDF_LIMIT = 5 * 1024 * 1024;

export function isCustomProduct(subcategory: unknown) {
  return typeof subcategory === 'string' && subcategory.trim().toLowerCase() === 'custom';
}

export async function isCustomPdf(file: File) {
  if (!/\.pdf$/i.test(file.name) || file.size < 12 || file.size > CUSTOM_PDF_LIMIT) return false;
  const header = await file.slice(0, 8).text();
  const tail = await file.slice(-1024).text();
  return /^%PDF-\d\.\d$/.test(header) && /%%EOF[\x00\t\r\n\f ]*$/.test(tail);
}
