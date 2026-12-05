export interface ThumbnailTarget {
  element: HTMLInputElement;
  label: string;
  accept: string;
  files: File[];
  url: string;
}
const formats = ['image/png', 'image/jpeg', 'image/webp'];
const extensions: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
function label(input: HTMLInputElement): string {
  const labels = input.labels ? [...input.labels].map(label => label.textContent).join(' ') : '';
  const root = input.getRootNode() as Document | ShadowRoot;
  const aria = (input.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
    .map(id => root.getElementById(id)?.textContent || '').join(' ');
  return (input.getAttribute('aria-label') || aria || labels || input.name || input.id || 'Image upload').replace(/\s+/g, ' ').trim().slice(0, 160);
}
function usable(input: HTMLInputElement) {
  // Upload widgets commonly keep their native file input hidden behind a button.
  return input.isConnected && input.type === 'file' && !input.matches(':disabled')
    && !input.webkitdirectory && input.getAttribute('aria-disabled') !== 'true'
    && !input.closest('[inert], [data-hirepros-ignore], [data-hirenym-ignore]');
}
function accepts(accept: string, file: File) {
  if (!accept.trim()) return true;
  return accept.toLowerCase().split(',').map(part => part.trim()).some(part =>
    part === 'image/*' || part === file.type || part === extensions[file.type]
      || (part === '.jpeg' && file.type === 'image/jpeg'));
}
export function discoverThumbnailTargets(): ThumbnailTarget[] {
  const targets: ThumbnailTarget[] = [];
  function scan(root: Document | ShadowRoot) {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.id === 'hirepros-host') continue;
      if (element.shadowRoot) scan(element.shadowRoot);
      if (!(element instanceof HTMLInputElement) || !usable(element)) continue;
      const name = label(element);
      const imageAccept = /(^|,)\s*(image\/(\*|png|jpeg|webp)|\.(png|jpe?g|webp))\s*(,|$)/i.test(element.accept);
      if (!imageAccept && !(element.accept.trim() === '' && /\b(thumbnail|cover|banner|image|photo)\b/i.test(name))) continue;
      targets.push({ element, label: name, accept: element.accept, files: [...(element.files || [])], url: location.href });
    }
  }
  scan(document);
  return targets;
}
export function preferredThumbnailTarget(targets: ThumbnailTarget[]): ThumbnailTarget | undefined {
  const thumbnails = targets.filter(target => /\bthumbnail\b/i.test(target.label));
  return thumbnails.length === 1 ? thumbnails[0] : targets.length === 1 ? targets[0] : undefined;
}
export async function prepareThumbnail(file: File): Promise<ImageBitmap> {
  if (!formats.includes(file.type)) throw Error('Choose a PNG, JPEG or WebP image.');
  if (!file.size || file.size > 10 * 1024 * 1024) throw Error('Choose an image smaller than 10 MB.');
  let image: ImageBitmap;
  try { image = await createImageBitmap(file); }
  catch { throw Error('This image could not be read. Choose another PNG, JPEG or WebP.'); }
  if (image.width * image.height > 40_000_000) {
    image.close();
    throw Error('Choose an image smaller than 40 megapixels.');
  }
  return image;
}
export function uploadThumbnail(target: ThumbnailTarget, file: File): string {
  const input = target.element;
  if (!usable(input) || target.url !== location.href || input.accept !== target.accept || label(input) !== target.label
    || input.files?.length !== target.files.length || target.files.some((file, index) => input.files?.[index] !== file)) {
    throw Error('The upload field changed. Scan uploads again before continuing.');
  }
  if (!accepts(target.accept, file)) throw Error('This upload field does not accept that image format.');
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  return target.label;
}
