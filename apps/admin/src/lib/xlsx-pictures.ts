// Pictures pasted into an Excel sheet (generic-import-plan §4.5). They live
// beside the cells, in the sheet's drawing: each is anchored to a cell, and
// the row it sits on is the product's. read-excel-file reads only cells, so
// the workbook's parts are read here: workbook → sheet → drawing → media.
// Excel's newer "Place in cell" pictures (rich values) aren't read.
import { unzip } from 'fflate';
import { photoMime } from './import-photos';

/** A picture on a sheet: the 0-based row and column of its top-left cell, and its name. */
export interface SheetPicture {
  row: number;
  col: number;
  name: string;
}

export interface WorkbookPictures {
  /** Pictures by sheet name. */
  sheets: Map<string, SheetPicture[]>;
  /** Each picture's bytes by its name. */
  photos: Map<string, Blob>;
}

const decoder = new TextDecoder();
const unescapeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&amp;/g, '&');

/** An element's attributes, without their namespace prefixes. */
function attributes(tag: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const name = (m[1] as string).replace(/^[\w.-]+:/, '');
    // A prefixed attribute (r:id) wins over a plain one of the same name.
    if (!found.has(name) || (m[1] as string).includes(':'))
      found.set(name, unescapeXml(m[2] ?? m[3] ?? ''));
  }
  return found;
}

/** A path inside the package, from a part's path and a relationship target. */
function resolve(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

const relsPath = (part: string) => {
  const at = part.lastIndexOf('/');
  return `${part.slice(0, at + 1)}_rels/${part.slice(at + 1)}.rels`;
};

/** A part's relationships: ID → type and the path they point to. */
function relationships(
  files: Record<string, Uint8Array>,
  part: string,
): Map<string, { type: string; path: string }> {
  const rels = new Map<string, { type: string; path: string }>();
  const xml = files[relsPath(part)];
  if (!xml) return rels;
  for (const m of decoder.decode(xml).matchAll(/<(?:[\w.-]+:)?Relationship\b([^>]*)>/g)) {
    const a = attributes(m[1] as string);
    const id = a.get('Id');
    const target = a.get('Target');
    if (!id || !target || a.get('TargetMode') === 'External') continue;
    rels.set(id, { type: a.get('Type') ?? '', path: resolve(part, target) });
  }
  return rels;
}

const ANCHOR = /<((?:[\w.-]+:)?)(twoCellAnchor|oneCellAnchor)\b[^>]*>([\s\S]*?)<\/\1\2>/g;
const FROM = /<(?:[\w.-]+:)?from>([\s\S]*?)<\/(?:[\w.-]+:)?from>/;
const number = (xml: string, tag: string) => {
  const m = new RegExp(`<(?:[\\w.-]+:)?${tag}>\\s*(\\d+)\\s*<`).exec(xml);
  return m ? Number(m[1]) : null;
};

/** The pictures of every sheet of an .xlsx, or none when it has none. */
export async function readXlsxPictures(data: Uint8Array): Promise<WorkbookPictures> {
  const files = await new Promise<Record<string, Uint8Array>>((done, fail) =>
    unzip(
      data,
      {
        filter: (f) =>
          /\.(xml|rels)$/i.test(f.name)
            ? /^xl\/(workbook\.xml|_rels\/|worksheets\/_rels\/|drawings\/)/.test(f.name)
            : /^xl\/media\//.test(f.name) && Boolean(photoMime(f.name)),
      },
      (error, out) => (error ? fail(error) : done(out)),
    ),
  );
  const result: WorkbookPictures = { sheets: new Map(), photos: new Map() };
  const workbook = files['xl/workbook.xml'];
  if (!workbook) return result;
  const workbookRels = relationships(files, 'xl/workbook.xml');
  for (const m of decoder.decode(workbook).matchAll(/<(?:[\w.-]+:)?sheet\b([^>]*)>/g)) {
    const a = attributes(m[1] as string);
    const name = a.get('name');
    const sheetPath = workbookRels.get(a.get('id') ?? '')?.path;
    if (!name || !sheetPath) continue;
    const pictures: SheetPicture[] = [];
    for (const rel of relationships(files, sheetPath).values()) {
      if (!rel.type.endsWith('/drawing')) continue;
      const drawing = files[rel.path];
      if (!drawing) continue;
      const media = relationships(files, rel.path);
      for (const anchor of decoder.decode(drawing).matchAll(ANCHOR)) {
        const body = anchor[3] as string;
        const from = FROM.exec(body)?.[1];
        const row = from ? number(from, 'row') : null;
        const col = from ? number(from, 'col') : null;
        if (row === null || col === null) continue;
        // A group of pictures sits in one anchor: each counts.
        for (const blip of body.matchAll(/<(?:[\w.-]+:)?blip\b([^>]*)>/g)) {
          const path = media.get(attributes(blip[1] as string).get('embed') ?? '')?.path;
          const bytes = path ? files[path] : undefined;
          if (!path || !bytes) continue;
          // Named apart from photos added as files: "excel-image3.png".
          const pictureName = `excel-${path.split('/').pop()}`;
          if (!result.photos.has(pictureName)) {
            result.photos.set(
              pictureName,
              new Blob([bytes as Uint8Array<ArrayBuffer>], { type: photoMime(path) }),
            );
          }
          pictures.push({ row, col, name: pictureName });
        }
      }
    }
    if (pictures.length) {
      pictures.sort((x, y) => x.row - y.row || x.col - y.col);
      result.sheets.set(name, pictures);
    }
  }
  return result;
}
