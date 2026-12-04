export interface ImageArtifact {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  fileName: string;
  base64: string;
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
