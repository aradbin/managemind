# Generic import plan: spreadsheets from custom stores and Facebook sellers

- Status: **Planned.** The owner decided D1–D3 (§6) on Dec 17. Nothing is built yet.
- Date: 2026-12-17
- Branch: `claude/pensive-gates-7jbsfc`. One PR per step of §4, in the order of §5. No PR until the owner asks.
- Builds on the catalog import (phase-2-plan §3.7) and the customer import (phase-4-plan §3.10). The job, queue, chunk and error machinery stays as it is.

## 1. Why

The clients lined up to move onto managemind don't come from Shopify or WooCommerce. They come from custom e-commerce sites and from Facebook pages. So the import has to take the files those sellers actually have, with no platform-specific converter. WooCommerce and Shopify converters come later, if a client needs them, as thin layers that turn an export into the same mapped rows (§7).

Industry practice backs this: Shopify and Squarespace keep one import pipeline with converters per source, and Wix's CSV-only import, where the merchant reshapes the file, is the one merchants ask to change.

## 2. The files we expect

**Custom e-commerce exports.** English headers in no standard form, one row per product or per variant, sometimes IDs or SKUs, image URLs.

**Facebook sellers' sheets**, kept by hand in Excel or Google Sheets:

- headers in Bangla, English or Banglish ("পণ্যের নাম", "dam", "poriman");
- one row per product, with sizes or colours listed in one cell ("M, L, XL");
- prices written "1450/-", "Tk 1,450", "১৪৫০ টাকা", sometimes two prices (regular and offer), sometimes none ("inbox for price");
- no SKU and no handle;
- a title row or the shop's name above the header; several sheets in one file;
- photos as Google Drive or Facebook links, pasted into the sheet, or sitting in a folder on the phone.

No client has sent a real file yet. The test set in §4.7 is built from these patterns until real files arrive; each real file joins it.

## 3. What fails today

Checked against the code on Dec 17. The probe ran our own sample file, a Shopify export and a WooCommerce export through `dryRunImport`.

| # | Problem | Where |
| --- | --- | --- |
| F1 | A header without "(bn)"/"(en)" ("Title", "Option1 name") gets no language, so every product fails with "a title in the store's language is needed". Our own downloadable sample file fails this way | `matchHeader` in `packages/shared/src/catalog/import.ts`; the wizard's initial choices in `apps/admin/src/pages/import.tsx` |
| F2 | Variants need `Option1 name` / `Option1 value` column pairs. A "Size" or "Color" column isn't recognised | `IMPORT_HEADERS`, `ALIASES`, `buildProduct` |
| F3 | "1450/-" doesn't parse as a price | `parseAmount` in `packages/shared/src/money.ts` |
| F4 | Regular and offer prices mapped the wrong way round reject the row ("must be above the price") | `importProduct` refinement |
| F5 | Only the first sheet is read, and the header must be on row 1 | `readXlsx` in `apps/admin/src/lib/xlsx.ts`, `parseFile` in `apps/admin/src/lib/sheet.ts` |
| F6 | Without a handle or SKU, every row gets the handle `row-N`, so importing the same sheet again creates every product again | `dryRunImport`, `writeProduct` in `packages/core/src/imports/service.ts` |
| F7 | Imported products default to draft; the seller publishes each one afterwards | `buildProduct` |
| F8 | A product without a price is rejected | `buildProduct` (`amount('price', true)`) |
| F9 | The import doesn't run the publish check: price "0" with status "active" goes live at ৳0 | `writeProduct` skips `checkPublishable` (`packages/core/src/catalog/products.ts`) |
| F10 | Row errors are English strings, shown as they are in the Bangla admin, under internal column IDs like `option1Value:bn` | `ImportRowError.message`, `ErrorTable` |
| F11 | The matching menu lists about 50 technical choices ("Option1 value (bn)") | `Mapping` in `import.tsx` |
| F12 | About 50 minutes per 500 products on the Free plan, with chunks stopped for CPU | phase-2-report §3 |
| F13 | The image step runs in the browser tab and accepts only direct image links | `ImageStep` in `import.tsx` |
| F14 | The customer import has no matching screen and knows few headers | `apps/admin/src/pages/customer-import.tsx`, `packages/shared/src/orders/customer-import.ts` |

## 4. The steps

Each step is one PR with its tests. Estimates are the agent's guesses.

### 4.1 Recognise more (1–2 days)

- **F1:** a localized column without a language suffix goes to the store's default language, in `matchHeader` (given the store's locale) and in the wizard's initial choices. The sample file then imports as it is.
- **Header dictionary** in English, Bangla and Banglish for every field, matched loosely: case, punctuation, spacing and digits ignored. Examples: name, product name, item, পণ্যের নাম, নাম; price, selling price, offer price, dam, daam, mullo, দাম, মূল্য; regular price, MRP, আগের দাম; stock, qty, quantity, poriman, পরিমাণ, স্টক; photo, image, picture, chobi, ছবি; category, ক্যাটাগরি; code, product code, কোড. Kept as data in `shared`, with a test that no alias maps to two fields.
- **Guess from contents** for columns the dictionary doesn't know, using the first 50 values: image links → photos; short values repeated within a product (S/M/L/XL, colour names, sizes in Bangla) → a variant column (§4.2). The guess is preselected in the wizard; the user can change it.
- **F5:** find the header row in the first 10 rows (the row that matches the most known headers), and list a file's sheets so the user picks one when there are several.
- **F3:** strip "/-" and similar trailing marks in `parseAmount`.
- **F4:** when both prices are present and the compare-at price is the lower one, swap them and warn, instead of rejecting.
- **F10:** errors carry a code and parameters, and the admin renders them from i18n in Bangla or English. The column shows as the user's own header.

### 4.2 Variants and re-imports the way sellers write them (2–3 days)

- **F2, variant columns:** a column can be mapped as "Variant: <its header>". The header is the option's name ("Size", "রং"), and each cell is a value. Up to 3 per file. The existing `Option1 name` / `Option1 value` columns keep working.
- **Lists in one cell:** on a product's only row, "M, L, XL" makes one variant per value, combined across variant columns and capped at the store's variants-per-product limit. Price, cost and compare-at apply to each. Stock can't be split, so it's left empty with a warning.
- Rows that continue the product above (blank or repeated name) keep working as today, now with variant columns.
- **F6, match by name:** with no handle and no SKU, a product matches an existing one by its name in the store's language (normalized), so importing again updates instead of duplicating. Two products in the file with the same name and no variants are flagged. The check step shows "X new, Y updated" before anything is sent. The server matches the same way, in `chunkContext`, so the dry run and the job agree.
- **F7, D2:** the wizard asks "Publish now or keep as drafts?", with Publish preselected. A Status column in the sheet wins over the answer.
- **F8, D1:** a product without a price is imported as a hidden draft at price 0, with a warning, and the products list can filter for "needs a price".
- **F9:** the import runs the publish rule. A product that asks to be active but has no price above zero, or no title in the store's language, stays a draft with a warning. This applies to the Publish answer too.

### 4.3 Faster imports (1–2 days)

- **F12:** batch the write path so each chunk inserts each table's rows at once: about 10 round trips per chunk instead of about 360 (phase-2-report §3). Products still fail one by one: a chunk validates first, writes the valid products in batches, and falls back to one product at a time only for a chunk whose batch fails.
- The 500-product fixture is the measure: minutes on the preview, not 50, and no chunk stopped for CPU.

### 4.4 Easier matching and fixing (3–4 days)

- **F11:** a short field list in plain words, grouped as Basic (name, price, stock, photos, category), Variants and More, in Bangla and English. No "Option1".
- **Preview:** the first products as cards (photo, name, price, variants), so the seller sees what the shop will show.
- **Fix in place:** the failing rows open in an editable table; the seller corrects cells and checks again without changing the file.
- **Paste:** cells copied from Google Sheets or Excel are accepted (tab-separated text), as well as a file.
- **Remember the matching** per store, keyed by the file's headers, so the next file of the same shape needs no work.
- Works at phone width, which the E2E already covers for imports.

### 4.5 Photos (2–3 days)

- **Shared links:** Google Drive share links (`/file/d/<id>/view`, `open?id=`) and Dropbox links (`?dl=0`) become direct downloads. Facebook image links are accepted with a warning that they expire.
- **A folder or zip of photos** dropped with the sheet, matched by the file name in the photo column, else by SKU, else by product name.
- **Photos pasted into an .xlsx**, read from the file's drawings and anchored to their rows.
- **F13** (the browser does the work) stays for now, because resizing in the Worker costs CPU. The page keeps saying to stay open, and continuing after a reload already works.

### 4.6 Customers (1–2 days)

- **F14:** the customer import gets the same matching screen and the Banglish header dictionary.
- A typical Facebook order sheet (date, name, phone, address, product, amount) is recognised, and its customers are imported, matched by phone. Importing past orders is later work.

### 4.7 Throughout

- **A test set of messy sheets** in `packages/shared` and the API test: Bangla, English and Banglish headers; one row per product with lists; continuation rows; title rows above the header; two price columns; no price; Drive links. Each step adds the cases it fixes.
- The E2E imports one Facebook-style sheet through the wizard at phone width.

## 5. Order

1. §4.1 Recognise more
2. §4.2 Variants, re-imports, publishing
3. §4.3 Faster imports
4. §4.4 Matching and fixing
5. §4.5 Photos
6. §4.6 Customers

Making files import at all comes first. Speed comes before the screens, so a seller's first import of a few hundred products takes minutes (D3).

## 6. Decisions

| # | Question | Decision (Dec 17) |
| --- | --- | --- |
| D1 | A product with no price | Imported as a hidden draft at price 0, with a warning and a "needs a price" filter. Publishing stays blocked until it has a price above zero |
| D2 | Publish status of imported products | The wizard asks, with Publish preselected. Products that can't be published stay drafts. A Status column wins |
| D3 | Order of work | §5: recognise, variants and re-imports, speed, screens, photos, customers |

## 7. Later

- **WooCommerce and Shopify:** converters that turn their exports into mapped rows, chosen by their header fingerprint, when a client needs them. Then possibly a direct WooCommerce connection through its REST API, the only way to bring orders across without a file.
- **Past orders** from Facebook order sheets.
- **Redirects** from a previous site's URLs.

## 8. Inputs wanted

- Two or three real files from the clients lined up, with personal data blurred if needed. They decide which of the patterns in §2 matter most.
