// Photos that come with the sheet (generic-import-plan §4.5): files, a
// folder or a .zip the seller adds, and pictures pasted into an Excel sheet.
// The dry run names them `file:<name>`; before the products are staged each
// one is uploaded once and named by its media ID instead (`media:<id>`).
import { type ImportProduct, photoFile } from '@managemind/shared/catalog/import';
import { unzip } from 'fflate';
import { ImageError, MAX_ORIGINAL_BYTES, prepareImage, uploadImage } from './images';

/** Photos by file name. */
export type Photos = ReadonlyMap<string, Blob>;

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
};
const extension = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
export const photoMime = (name: string) => MIME[extension(name)] ?? '';

/** The file's own name, without its folders. */
export const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** A photo, not a hidden file or one a Mac left in a zip. */
export function isPhotoName(path: string): boolean {
  if (!photoMime(path)) return false;
  return !path.split(/[\\/]/).some((part) => part.startsWith('.') || part === '__MACOSX');
}

export const isZip = (file: File) =>
  extension(file.name) === 'zip' || /zip/.test(file.type) || false;

/** A zip's photos, by name. */
export async function unzipPhotos(data: Uint8Array): Promise<[string, Blob][]> {
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(
      data,
      { filter: (f) => isPhotoName(f.name) && f.originalSize <= MAX_ORIGINAL_BYTES },
      (error, out) => (error ? reject(error) : resolve(out)),
    ),
  );
  return Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, bytes]) => [
      baseName(path),
      new Blob([bytes as Uint8Array<ArrayBuffer>], { type: photoMime(path) }),
    ]);
}

/**
 * The photos among the files: each photo by its name, each .zip's photos by
 * theirs. A name met twice keeps its first photo.
 */
export async function readPhotos(files: Iterable<File>): Promise<Map<string, Blob>> {
  const photos = new Map<string, Blob>();
  const add = (name: string, blob: Blob) => {
    if (!photos.has(name)) photos.set(name, blob);
  };
  for (const file of files) {
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (isZip(file)) {
      for (const [name, blob] of await unzipPhotos(new Uint8Array(await file.arrayBuffer())))
        add(name, blob);
    } else if (isPhotoName(path) || file.type.startsWith('image/')) {
      add(file.name, file);
    }
  }
  return photos;
}

/** Every photo the products name that came with the sheet. */
export function photosUsed(products: readonly ImportProduct[]): string[] {
  const names = new Set<string>();
  const take = (ref: string | null) => {
    const name = ref ? photoFile(ref) : null;
    if (name !== null) names.add(name);
  };
  for (const p of products) {
    p.images.forEach(take);
    for (const v of p.variants) take(v.image);
  }
  return [...names];
}

export type PhotoFailure = { name: string; reason: ImageError['reason'] };

/** Photos that couldn't be uploaded; the rest were. */
export class PhotoUploadError extends Error {
  constructor(readonly failures: PhotoFailure[]) {
    super(`photos not uploaded: ${failures.map((f) => f.name).join(', ')}`);
  }
}

/**
 * Uploads the photos the products name, each once (`uploaded` remembers them
 * between tries), and gives the products with `media:<id>` in their place.
 * A photo in `skip` is left out. Throws `PhotoUploadError` naming the photos
 * that couldn't be read or sent; the others stay uploaded for the next try.
 */
export async function uploadPhotos(
  products: readonly ImportProduct[],
  photos: Photos,
  uploaded: Map<string, string>,
  options: {
    skip?: ReadonlySet<string>;
    onProgress?: (done: number, total: number) => void;
    concurrency?: number;
    upload?: (blob: Blob) => Promise<string>;
  } = {},
): Promise<ImportProduct[]> {
  const skip = options.skip ?? new Set<string>();
  const send =
    options.upload ?? (async (blob: Blob) => (await uploadImage(await prepareImage(blob))).id);
  const todo = photosUsed(products).filter((n) => !skip.has(n) && !uploaded.has(n));
  const failures: PhotoFailure[] = [];
  let done = 0;
  options.onProgress?.(0, todo.length);
  const queue = [...todo];
  const worker = async () => {
    for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
      const blob = photos.get(name);
      try {
        if (!blob) throw new ImageError('unreadable');
        uploaded.set(name, await send(blob));
      } catch (e) {
        failures.push({ name, reason: e instanceof ImageError ? e.reason : 'upload_failed' });
      }
      done += 1;
      options.onProgress?.(done, todo.length);
    }
  };
  await Promise.all(Array.from({ length: options.concurrency ?? 3 }, worker));
  if (failures.length) {
    failures.sort((a, b) => a.name.localeCompare(b.name));
    throw new PhotoUploadError(failures);
  }
  const swap = (ref: string): string | null => {
    const name = photoFile(ref);
    if (name === null) return ref;
    const id = uploaded.get(name);
    return id ? `media:${id}` : null;
  };
  return products.map((p) => ({
    ...p,
    images: [...new Set(p.images.map(swap).filter((r): r is string => r !== null))],
    variants: p.variants.map((v) => ({ ...v, image: v.image ? swap(v.image) : null })),
  }));
}
