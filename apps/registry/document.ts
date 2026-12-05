import { createHash } from 'node:crypto';
import { maxDocumentChars, type DocumentInfo } from '../../packages/contracts/document.js';

function readable(text: string) {
  text = text.trim();
  if (!text) throw Error('No selectable text found. For a scanned PDF, run OCR or attach Markdown.');
  if (text.length > maxDocumentChars) throw Error('Document exceeds 12,000 characters. Attach just the relevant section.');
  return text;
}

export async function extractDocument(info: DocumentInfo, encoded: unknown): Promise<string> {
  if (typeof encoded !== 'string' || encoded.length !== 4 * Math.ceil(info.bytes / 3)) throw Error('Invalid document upload.');
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length !== info.bytes || createHash('sha256').update(bytes).digest('hex') !== info.sha256)
    throw Error('The document changed. Request fresh quotes.');
  if (info.format === 'md') {
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw Error('Markdown must be UTF-8 text.'); }
    if (/[\x00-\x08\x0e-\x1f]/.test(text) || text.startsWith('%PDF-')) throw Error('Choose a UTF-8 Markdown file.');
    return readable(text);
  }
  if (bytes.toString('ascii', 0, 5) !== '%PDF-') throw Error('This file is not a PDF.');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = getDocument({ data: Uint8Array.from(bytes), isEvalSupported: false, useSystemFonts: false,
    disableFontFace: true, useWorkerFetch: false, verbosity: 0 });
  try {
    const pdf = await loading.promise.catch(() => { throw Error('Cannot read PDF. Choose an unlocked PDF with selectable text.'); });
    if (pdf.numPages > 40) throw Error('PDF exceeds 40 pages. Attach just the relevant pages.');
    let text = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const stream = page.streamTextContent().getReader();
      try {
        for (;;) {
          const { done, value } = await stream.read();
          if (done) break;
          for (const item of value.items) if ('str' in item) {
            text += item.str + (item.hasEOL ? '\n' : ' ');
            if (text.length > maxDocumentChars + 1) throw Error('PDF exceeds 12,000 characters. Attach just the relevant pages.');
          }
        }
      } finally { await stream.cancel().catch(() => {}); page.cleanup(); }
      text += '\n';
    }
    return readable(text);
  } finally { await loading.destroy(); }
}
