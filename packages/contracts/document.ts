export const maxDocumentBytes = 2 * 1024 * 1024;
export const maxDocumentChars = 12000;
export interface DocumentInfo { format: 'md' | 'pdf'; bytes: number; sha256: string }
export function documentInfo(value: unknown): DocumentInfo | undefined {
  if (value === undefined) return;
  const info = value as Partial<DocumentInfo> | null;
  if (!info || (info.format !== 'md' && info.format !== 'pdf') || !Number.isInteger(info.bytes)
    || !info.bytes || info.bytes < 1 || info.bytes > maxDocumentBytes
    || typeof info.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(info.sha256))
    throw Error('Choose a non-empty Markdown or PDF document up to 2 MiB.');
  return { format: info.format, bytes: info.bytes, sha256: info.sha256 };
}
