/** PDF files start with `%PDF-`. Check every upload, including ZIP entries. */
export const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

export function hasPdfMagic(bytes: Uint8Array | null | undefined): boolean {
  if (!bytes || bytes.byteLength < PDF_MAGIC.length) return false;
  for (let i = 0; i < PDF_MAGIC.length; i += 1) {
    if (bytes[i] !== PDF_MAGIC[i]) return false;
  }
  return true;
}

export function pdfMagicError(): string {
  return 'That file is not a PDF.';
}
