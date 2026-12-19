import { dryRunImport, type ImportProduct } from '@managemind/shared/catalog/import';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ImageError } from './images';
import {
  isPhotoName,
  PhotoUploadError,
  photosUsed,
  readPhotos,
  unzipPhotos,
  uploadPhotos,
} from './import-photos';
import { PICTURES_COLUMN, readSheet } from './sheet';
import { readXlsxPictures } from './xlsx-pictures';

const bytes = (text: string) => strToU8(text);
const file = (name: string, data: Uint8Array | string, type = '') =>
  new File([typeof data === 'string' ? bytes(data) : (data as Uint8Array<ArrayBuffer>)], name, {
    type,
  });

describe('photos added with the sheet (generic-import-plan §4.5)', () => {
  it('knows a photo by its name, leaving out hidden files and a Mac’s leftovers', () => {
    expect(isPhotoName('shirt.JPG')).toBe(true);
    expect(isPhotoName('photos/saree (2).webp')).toBe(true);
    expect(isPhotoName('notes.txt')).toBe(false);
    expect(isPhotoName('.hidden.jpg')).toBe(false);
    expect(isPhotoName('__MACOSX/photos/._shirt.jpg')).toBe(false);
  });

  it('reads photos and the photos in a .zip, by their own names', async () => {
    const zip = zipSync({
      'photos/shirt.jpg': bytes('shirt'),
      'photos/sub/saree.png': bytes('saree'),
      '__MACOSX/photos/._shirt.jpg': bytes('junk'),
      'photos/list.txt': bytes('not a photo'),
    });
    expect((await unzipPhotos(zip)).map(([name, blob]) => [name, blob.type])).toEqual([
      ['shirt.jpg', 'image/jpeg'],
      ['saree.png', 'image/png'],
    ]);
    const photos = await readPhotos([
      file('panjabi.jpeg', 'panjabi', 'image/jpeg'),
      file('photos.zip', zip, 'application/zip'),
      file('shirt.jpg', 'another shirt', 'image/jpeg'),
      file('price list.pdf', 'pdf', 'application/pdf'),
    ]);
    expect([...photos.keys()]).toEqual(['panjabi.jpeg', 'shirt.jpg', 'saree.png']);
    // The first of two photos with one name is kept.
    expect(await photos.get('shirt.jpg')?.text()).toBe('shirt');
  });

  const products = () =>
    dryRunImport(
      [
        { 'title:bn': 'শার্ট', price: '500', images: 'shirt.jpg, shirt-2.jpg', sku: 'SH' },
        { 'title:bn': 'শাড়ি', price: '900', images: 'https://example.com/saree.jpg' },
        { 'title:bn': 'পাঞ্জাবি', price: '700', sku: 'PNJ' },
      ],
      { defaultLocale: 'bn', photos: ['shirt.jpg', 'shirt-2.jpg', 'PNJ.png', 'bad.png'] },
    ).products;

  it('uploads each photo the products name once, and names it by its media ID', async () => {
    const sent: string[] = [];
    const photos = new Map(
      ['shirt.jpg', 'shirt-2.jpg', 'PNJ.png', 'bad.png'].map((n) => [n, new Blob([n])]),
    );
    const list = products();
    expect(photosUsed(list).sort()).toEqual(['PNJ.png', 'shirt-2.jpg', 'shirt.jpg']);
    const uploaded = new Map<string, string>();
    const upload = async (blob: Blob) => {
      sent.push(await blob.text());
      return `id-${await blob.text()}`;
    };
    const progress: string[] = [];
    const result = await uploadPhotos(list, photos, uploaded, {
      upload,
      onProgress: (done, total) => progress.push(`${done}/${total}`),
    });
    expect(sent.sort()).toEqual(['PNJ.png', 'shirt-2.jpg', 'shirt.jpg']);
    expect(progress.at(-1)).toBe('3/3');
    expect(result.map((p: ImportProduct) => p.images)).toEqual([
      ['media:id-shirt.jpg', 'media:id-shirt-2.jpg'],
      ['https://example.com/saree.jpg'],
      ['media:id-PNJ.png'],
    ]);
    expect(result[2]?.variants[0]?.image).toBe('media:id-PNJ.png');
    // Tried again, nothing is sent twice.
    await uploadPhotos(list, photos, uploaded, { upload });
    expect(sent).toHaveLength(3);
  });

  it('names the photos it couldn’t upload, and goes on without them when told', async () => {
    const photos = new Map(['shirt.jpg', 'shirt-2.jpg', 'PNJ.png'].map((n) => [n, new Blob([n])]));
    const uploaded = new Map<string, string>();
    const upload = async (blob: Blob) => {
      const name = await blob.text();
      if (name === 'shirt-2.jpg') throw new ImageError('unreadable');
      return `id-${name}`;
    };
    const list = products();
    const error = await uploadPhotos(list, photos, uploaded, { upload }).catch((e) => e);
    expect(error).toBeInstanceOf(PhotoUploadError);
    expect(error.failures).toEqual([{ name: 'shirt-2.jpg', reason: 'unreadable' }]);
    expect([...uploaded.keys()].sort()).toEqual(['PNJ.png', 'shirt.jpg']);
    const result = await uploadPhotos(list, photos, uploaded, {
      upload,
      skip: new Set(['shirt-2.jpg']),
    });
    expect(result[0]?.images).toEqual(['media:id-shirt.jpg']);
  });
});

/** A small .xlsx with a drawing, as Excel writes one. */
function workbookWithPictures() {
  const rel = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
  const rels = (...items: string[]) =>
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join('')}</Relationships>`;
  const anchor = (row: number, col: number, embed: string, kind = 'twoCellAnchor') =>
    `<xdr:${kind} editAs="oneCell"><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
    `<xdr:pic><xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${embed}"/></xdr:blipFill></xdr:pic><xdr:clientData/></xdr:${kind}>`;
  return zipSync({
    'xl/workbook.xml': bytes(
      `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
        `<sheet name="Notes" sheetId="1" r:id="rId1"/><sheet name="Products &amp; photos" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': bytes(
      rels(
        rel('rId1', 'worksheet', 'worksheets/sheet1.xml'),
        rel('rId2', 'worksheet', '/xl/worksheets/sheet2.xml'),
      ),
    ),
    'xl/worksheets/sheet2.xml': bytes('<worksheet/>'),
    'xl/worksheets/_rels/sheet2.xml.rels': bytes(
      rels(rel('rId1', 'drawing', '../drawings/drawing1.xml')),
    ),
    'xl/drawings/drawing1.xml': bytes(
      `<?xml version="1.0"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
        anchor(3, 4, 'rId2') +
        anchor(2, 4, 'rId1', 'oneCellAnchor') +
        anchor(2, 5, 'rId2') +
        `<xdr:absoluteAnchor><xdr:pos x="0" y="0"/><xdr:pic><xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill></xdr:pic></xdr:absoluteAnchor>` +
        '</xdr:wsDr>',
    ),
    'xl/drawings/_rels/drawing1.xml.rels': bytes(
      rels(
        rel('rId1', 'image', '../media/image1.png'),
        rel('rId2', 'image', '../media/image2.jpeg'),
      ),
    ),
    'xl/media/image1.png': bytes('png bytes'),
    'xl/media/image2.jpeg': bytes('jpeg bytes'),
  });
}

describe('pictures pasted into an Excel sheet (generic-import-plan §4.5)', () => {
  it('finds each picture’s sheet and row from the workbook’s drawings', async () => {
    const found = await readXlsxPictures(workbookWithPictures());
    expect([...found.sheets.keys()]).toEqual(['Products & photos']);
    expect(found.sheets.get('Products & photos')).toEqual([
      { row: 2, col: 4, name: 'excel-image1.png' },
      { row: 2, col: 5, name: 'excel-image2.jpeg' },
      { row: 3, col: 4, name: 'excel-image2.jpeg' },
    ]);
    expect(await found.photos.get('excel-image1.png')?.text()).toBe('png bytes');
    expect(found.photos.get('excel-image2.jpeg')?.type).toBe('image/jpeg');
  });

  it('reads them as a photo column, and the import finds them by their row', async () => {
    const found = await readXlsxPictures(workbookWithPictures());
    const parsed = readSheet(
      {
        fileName: 'shop.xlsx',
        sheets: [
          {
            name: 'Products & photos',
            table: [
              ['Rina Fashion'],
              ['Name', 'Price'],
              ['Shirt', '500'],
              ['Saree', '900'],
              ['Panjabi', '700'],
            ],
            pictures: found.sheets.get('Products & photos') ?? [],
          },
        ],
        photos: found.photos,
      },
      0,
      (cells) => cells.filter((c) => c === 'Name' || c === 'Price').length,
    );
    expect(parsed.header).toEqual(['Name', 'Price', PICTURES_COLUMN]);
    expect(parsed.rows).toEqual([
      ['Shirt', '500', 'excel-image1.png, excel-image2.jpeg'],
      ['Saree', '900', 'excel-image2.jpeg'],
      ['Panjabi', '700', ''],
    ]);
    const dry = dryRunImport(
      parsed.rows.map((r) => ({ 'title:bn': r[0] ?? '', price: r[1] ?? '', images: r[2] ?? '' })),
      { defaultLocale: 'bn', photos: [...(parsed.photos?.keys() ?? [])] },
    );
    expect(dry.errors).toEqual([]);
    expect(dry.products.map((p) => p.images)).toEqual([
      ['file:excel-image1.png', 'file:excel-image2.jpeg'],
      ['file:excel-image2.jpeg'],
      [],
    ]);
  });

  it('gives no pictures for a workbook without drawings', async () => {
    const plain = zipSync({
      'xl/workbook.xml': bytes(
        '<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>',
      ),
    });
    const found = await readXlsxPictures(plain);
    expect(found.sheets.size).toBe(0);
    expect(found.photos.size).toBe(0);
  });
});
