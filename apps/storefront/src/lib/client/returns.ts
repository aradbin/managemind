// A return request (phase-5a-plan §3.12): the delivered lines and how many
// of each, a reason, a note and up to 3 photos. Photos are resized in the
// browser (1600 px, JPEG), which also drops their EXIF data, uploaded by
// their SHA-256, then attached by name. No markup: a theme draws the form.
import type { Api } from './api';
import { ShopError } from './api';
import type { Localized } from './format';

export interface ReturnOptions {
  open: boolean;
  until: string | null;
  turnstileSiteKey: string | null;
  reasons: string[];
  lines: {
    orderLineId: string;
    title: Localized;
    optionLabels: Localized[];
    returnable: number;
    excluded: boolean;
  }[];
}

export const MAX_SIDE = 1600;
export const MAX_PHOTOS = 3;

/** The lines a shopper can still return. */
export const returnableLines = (o: ReturnOptions) =>
  o.lines.filter((l) => l.returnable > 0 && !l.excluded);

/** A photo at most 1600 px on its longer side, as JPEG (no EXIF). */
export async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('resize'))), 'image/jpeg', 0.82),
  );
}

/** Uploads a photo under its SHA-256 and answers its name. */
export async function upload(blob: Blob, token: string): Promise<string> {
  const bytes = await blob.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const name = `${hash}.jpg`;
  const res = await fetch(`/api/returns/photos/${name}`, {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg', 'x-order-token': token },
    body: bytes,
    credentials: 'same-origin',
  });
  if (!res.ok) throw new ShopError(res.status, 'upload_failed', {});
  return name;
}

export function returnCalls(api: Api) {
  return {
    options: (token: string) => api<ReturnOptions>('/returns/options', { body: { token } }),
    create: (body: {
      token: string;
      reason: string;
      lines: { orderLineId: string; quantity: number }[];
      photos: string[];
      note?: string;
      turnstileToken?: string;
    }) => api<{ number: string }>('/returns', { body }),
  };
}

export const returnProblem = (err: unknown): 'tooMany' | 'uploadFailed' | 'error' => {
  const code = err instanceof ShopError ? err.code : '';
  return code === 'rate_limited' ? 'tooMany' : code === 'upload_failed' ? 'uploadFailed' : 'error';
};
