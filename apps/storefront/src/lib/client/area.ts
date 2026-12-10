// The Area search (phase-4-plan §3.5): a few letters of the thana, upazila
// or district, in either language, list the matching areas with their
// district and division. The geography file is cached for a year, so the
// search runs in the browser. No DOM: a theme draws the list.
import type { Locale } from './format';

export interface GeoFile {
  v: string;
  /** Divisions: [id, bn, en]. */
  d: [number, string, string][];
  /** Districts: [id, divisionId, bn, en]. */
  s: [number, number, string, string][];
  /** Areas: [id, districtId, bn, en]. */
  a: [number, number, string, string][];
}
export type GeoArea = GeoFile['a'][number];

let geo: Promise<GeoFile> | null = null;

/** The geography file, fetched once per page. */
export function loadGeo(url = '/geo/bd.json'): Promise<GeoFile> {
  geo ??= fetch(url).then((r) => r.json() as Promise<GeoFile>);
  return geo;
}

/** A row's name in the page's language (rows end with the Bangla, then the English name). */
export const placeName = (locale: Locale, n: readonly unknown[]) =>
  String(locale === 'bn' ? n[n.length - 2] : n[n.length - 1]);

const fold = (text: string) => text.normalize('NFC').toLowerCase();

export interface Place {
  area: GeoArea;
  /** The area's name. */
  name: string;
  /** "District, Division". */
  place: string;
  districtId: number;
  divisionId: number;
}

export function geoIndex(file: GeoFile, locale: Locale) {
  const districts = new Map(file.s.map((x) => [x[0], x]));
  const divisions = new Map(file.d.map((x) => [x[0], x]));
  const describe = (area: GeoArea): Place | null => {
    const s = districts.get(area[1]);
    if (!s) return null;
    const d = divisions.get(s[1]);
    return {
      area,
      name: placeName(locale, area),
      place: [placeName(locale, s), d ? placeName(locale, d) : ''].filter(Boolean).join(', '),
      districtId: s[0],
      divisionId: s[1],
    };
  };
  return {
    /** An area by its ID, with its district and division. */
    find(areaId: number): Place | null {
      const a = file.a.find((x) => x[0] === areaId);
      return a ? describe(a) : null;
    },
    /**
     * The areas matching what was typed, best first: a name that starts
     * with it, one that contains it, then those whose district starts with
     * it. Nothing under 2 letters.
     */
    search(typed: string, limit = 8): Place[] {
      const q = fold(typed.trim());
      if (q.length < 2) return [];
      const found: { area: GeoArea; rank: number }[] = [];
      for (const area of file.a) {
        const own = [fold(area[2]), fold(area[3])];
        const s = districts.get(area[1]);
        const parent = s ? [fold(s[2]), fold(s[3])] : [];
        const rank = own.some((n) => n.startsWith(q))
          ? 0
          : own.some((n) => n.includes(q))
            ? 1
            : parent.some((n) => n.startsWith(q))
              ? 2
              : -1;
        if (rank >= 0) found.push({ area, rank });
      }
      found.sort(
        (x, y) =>
          x.rank - y.rank ||
          placeName(locale, x.area).localeCompare(placeName(locale, y.area), locale),
      );
      return found
        .slice(0, limit)
        .map((m) => describe(m.area))
        .filter((p): p is Place => p !== null);
    },
  };
}
