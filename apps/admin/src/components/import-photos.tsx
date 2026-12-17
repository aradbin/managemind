// The import's photos (generic-import-plan §4.5): add files, a folder or a
// .zip with the sheet; say which photos no product uses; and, when some
// couldn't be uploaded, which ones and how to go on without them.
import { FolderUp, ImagePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocale } from '../i18n';
import type { PhotoFailure, Photos } from '../lib/import-photos';
import { Notice } from './notice';
import { Button } from './ui/button';

const FIRST = 8;
const list = (names: readonly string[]) =>
  names.slice(0, FIRST).join(', ') + (names.length > FIRST ? ` +${names.length - FIRST}` : '');

export function PhotoPicker({
  count,
  removable,
  onAdd,
  onClear,
}: {
  count: number;
  /** Whether some were added (the sheet's own pictures stay). */
  removable: boolean;
  onAdd: (files: File[]) => Promise<void>;
  onClear: () => void;
}) {
  const { t } = useLocale();
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const take = async (input: HTMLInputElement | null) => {
    const chosen = [...(input?.files ?? [])];
    if (input) input.value = '';
    if (!chosen.length) return;
    setBusy(true);
    setError(false);
    try {
      await onAdd(chosen);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="import-photos" className="flex flex-col gap-2">
      <h3 id="import-photos" className="text-sm font-medium">
        {t('import.photos')}
      </h3>
      <p className="text-sm text-muted-foreground">
        {count ? t('import.photosAdded', { count }) : t('import.photosHint')}
      </p>
      <input
        ref={files}
        type="file"
        multiple
        accept="image/*,.zip,application/zip"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void take(e.currentTarget)}
      />
      <input
        ref={folder}
        type="file"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        {...{ webkitdirectory: '' }}
        onChange={(e) => void take(e.currentTarget)}
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => files.current?.click()}>
          <ImagePlus aria-hidden />
          {busy ? t('import.photosReading') : t('import.addPhotos')}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => folder.current?.click()}>
          <FolderUp aria-hidden />
          {t('import.addPhotoFolder')}
        </Button>
        {removable && (
          <Button variant="ghost" disabled={busy} onClick={onClear}>
            {t('import.removePhotos')}
          </Button>
        )}
      </div>
      {error && <Notice tone="error">{t('import.photosUnreadable')}</Notice>}
    </section>
  );
}

/** Photos that came with the sheet but that no product names. */
export function UnusedPhotos({ names }: { names: readonly string[] }) {
  const { t } = useLocale();
  if (!names.length) return null;
  return <Notice>{t('import.photosUnused', { count: names.length, names: list(names) })}</Notice>;
}

/** Photos that couldn't be uploaded: go on without them, or fix and try again. */
export function PhotoFailures({
  failures,
  onSkip,
}: {
  failures: readonly PhotoFailure[];
  onSkip: () => void;
}) {
  const { t } = useLocale();
  return (
    <Notice tone="error">
      <span className="flex flex-col gap-2">
        <span>{t('import.photosFailed', { count: failures.length })}</span>
        <ul className="list-disc ps-5">
          {failures.slice(0, FIRST).map((f) => (
            <li key={f.name}>{t(`images.error.${f.reason}`, { name: f.name })}</li>
          ))}
          {failures.length > FIRST && <li>+{failures.length - FIRST}</li>}
        </ul>
        <span>
          <Button variant="secondary" onClick={onSkip}>
            {t('import.photosSkip')}
          </Button>
        </span>
      </span>
    </Notice>
  );
}

/** A link the page can show each photo by, while it has the photo. */
export function usePhotoUrls(photos: Photos): ReadonlyMap<string, string> {
  const cache = useRef(new Map<Blob, string>());
  const urls = new Map<string, string>();
  for (const [name, blob] of photos) {
    let url = cache.current.get(blob);
    if (!url) {
      url = URL.createObjectURL(blob);
      cache.current.set(blob, url);
    }
    urls.set(name, url);
  }
  useEffect(() => {
    const live = new Set(photos.values());
    for (const [blob, url] of cache.current) {
      if (live.has(blob)) continue;
      URL.revokeObjectURL(url);
      cache.current.delete(blob);
    }
  });
  useEffect(
    () => () => {
      for (const url of cache.current.values()) URL.revokeObjectURL(url);
      cache.current.clear();
    },
    [],
  );
  return urls;
}
