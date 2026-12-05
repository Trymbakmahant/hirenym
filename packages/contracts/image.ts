export interface ImageArtifact {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  fileName: string;
  base64: string;
}
export const ratios = { '16:9': [768, 432], '1:1': [768, 768], '9:16': [432, 768] } as const;
export interface ImageBrief { ratio: keyof typeof ratios; changes: string; reference?: ImageArtifact }
export function imageBrief(value: unknown): ImageBrief | undefined {
  if (value === undefined) return undefined;
  const b = value as Partial<ImageBrief> | null;
  if (!b || typeof b.ratio !== 'string' || !Object.hasOwn(ratios, b.ratio) || typeof b.changes !== 'string' || b.changes.length > 800)
    throw Error('Choose a supported image ratio and keep changes under 800 characters.');
  const reference = parseImageArtifact(b.reference);
  if (reference && (reference.mimeType !== 'image/jpeg' || reference.base64.length > 400000 || !reference.base64.startsWith('/9j/')))
    throw Error('Reference must be a JPEG preview under 300 KB.');
  return { ratio: b.ratio, changes: b.changes, reference };
}
export function parseImageArtifact(value: unknown): ImageArtifact | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object') throw Error('Invalid agent image.');
  const image = value as Record<string, unknown>;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(String(image.mimeType))
    || typeof image.fileName !== 'string' || !/^[a-zA-Z0-9_-]{1,80}\.(png|jpe?g|webp)$/.test(image.fileName)
    || typeof image.base64 !== 'string' || !image.base64.length || image.base64.length > 2_800_000
    || image.base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.base64)) throw Error('Invalid or oversized agent image.');
  return { mimeType: image.mimeType as ImageArtifact['mimeType'], fileName: image.fileName, base64: image.base64 };
}
