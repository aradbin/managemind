# Generic import plan: spreadsheets from custom stores and Facebook sellers

- Status: **In progress.** The owner decided D1–D6 (§6) on Dec 17, and added order history, attributes from plain columns, customer addresses and old-URL redirects (§4.2, §4.4, §4.6–§4.8) the same day. Steps 1–7 (§4.1–§4.7) are built (Dec 17). On Dec 18 the owner deferred redirects from old URLs (§4.8) until a client needs them; what remains is in §4.9 and §8.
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

No client has sent a real file yet. The test set in §4.9 is built from these patterns until real files arrive; each real file joins it.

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
| F14 | The customer import has no matching screen and knows few headers (`full_name` isn't one) | `apps/admin/src/pages/customer-import.tsx`, `packages/shared/src/orders/customer-import.ts` |
| F15 | An attribute must exist before the import, and only a header written "Attribute: fabric" is recognised; a plain "Fabric" column has to be set up in settings first | `matchHeader`, `writeAttributes` |
| F16 | A customer gets one address; a second row with the same phone is rejected as a duplicate | `processCustomerChunk` |
| F17 | Orders can't be imported at all, so a moved store's reports, customer histories and order counts start at zero | no import |
| F18 | Links to the old site's pages (Google results, Facebook posts) lead nowhere: redirects only cover slugs renamed inside managemind | `slug_redirects` in `packages/db/src/schema/catalog.ts` |

**What can be imported today**, by kind of data: products, variants, brands, categories and tags (✓); attributes, images and stock (partly: F15, F13, main location only); customers (partly: F14, F16); suppliers with opening dues and past expenses (✓). Orders, returns, collections, related products, coupons, delivery zones, pages, staff and redirects can't be. Coupons, delivery zones, pages and staff are a handful of items and stay manual (§7).

A probe on Dec 17 ran 11 typical product sheets and 3 customer sheets through today's code. No product sheet imports with the wizard's own matching: it never recognises a name column. With the best manual matching, 21 of 26 products and 21 of 33 variants come in, and 5 sheets lose data (sizes in one cell are dropped silently, rows per size, "1800/-" prices, unpriced products, "Size: M" cells). Two of the three customer sheets import; the third fails on `full_name`.

## 4. The steps

Each step is one PR with its tests. Estimates are the agent's guesses.

### 4.1 Recognise more (1–2 days) — built Dec 17

**What was built**, besides the items below:
- the dictionary is `packages/shared/src/catalog/import-headers.ts`;
- `matchHeaders` and `mapRows` in `catalog/import.ts` settle what headers alone can't;
- `findHeaderRow` is in `packages/shared/src/spreadsheet.ts`;
- the sheet picker is `SheetChoice` in `apps/admin/src/components/import-frame.tsx`, used by the product, customer, supplier and expense imports.

**Beyond the plan:**
- "Image 1", "Image 2" columns are joined.
- Headers with the language written out ("Name (English)", "Title in Bangla") are read.
- "Price (Tk)" counts as "Price".
- With two price columns, the offer price is the price and the other the compare-at price; a lone "Regular price" or "MRP" is the price.
- A row whose only price is the compare-at one (an empty sale price) sells at it.
- The customer, supplier and expense imports match headers as loosely (`headerText`), and the customer list knows more names (`full_name`, "Mobile No.", "ক্রেতার নাম").

**Left out on purpose**, as aliases that would turn good rows into errors: "VAT" (it holds a rate), "URL" (a full link, for §4.8), "Model" and "Style" (often with spaces, which SKUs can't have), "Available" (often yes/no) and "Weight" without a unit.

**Moved or left for later:**
- Guessing a variant column from short repeated values moves to §4.2, with the variant columns it fills.
- Errors from the queued job (server side) name their column in the user's language but keep their English words; they get keys with §4.2's server changes.

**Tests:** the probe's sheets are `packages/shared/src/catalog/import-sheets.test.ts`. FB4, FB5, FB8 and C2 wait there as `todo` for §4.2.

**Checked in the browser:** an .xlsx with a notes sheet, then a products sheet with the shop's name above the header, Banglish headers, "1800/-" prices and two photo columns. The wizard read the right sheet from row 3 and matched every column. It swapped reversed prices with a warning and named the bad "inbox" price under the file's own header, in Bangla.


- **F1:** a localized column without a language suffix goes to the store's default language, in `matchHeader` (given the store's locale) and in the wizard's initial choices. The sample file then imports as it is.
- **Header dictionary** in English, Bangla and Banglish for every field, matched loosely: case, punctuation, spacing and digits ignored. Examples: name, product name, item, পণ্যের নাম, নাম; price, selling price, offer price, dam, daam, mullo, দাম, মূল্য; regular price, MRP, আগের দাম; stock, qty, quantity, poriman, পরিমাণ, স্টক; photo, image, picture, chobi, ছবি; category, ক্যাটাগরি; code, product code, কোড. Kept as data in `shared`, with a test that no alias maps to two fields.
- **Guess from contents** for columns the dictionary doesn't know, using the first 50 values: image links → photos; short values repeated within a product (S/M/L/XL, colour names, sizes in Bangla) → a variant column (§4.2). The guess is preselected in the wizard; the user can change it.
- **F5:** find the header row in the first 10 rows (the row that matches the most known headers), and list a file's sheets so the user picks one when there are several.
- **F3:** strip "/-" and similar trailing marks in `parseAmount`.
- **F4:** when both prices are present and the compare-at price is the lower one, swap them and warn, instead of rejecting.
- **F10:** errors carry a code and parameters, and the admin renders them from i18n in Bangla or English. The column shows as the user's own header.

### 4.2 Variants and re-imports the way sellers write them (2–3 days) — built Dec 17

**What was built:**
- **Variant columns.** "Size", "Color", "রং", "সাইজ", "কালার" and similar headers become an option named after the header, in the option slots the file's own "Option1 value" columns leave free (`VARIANT_NAME_ALIASES`, `optionHeader`, `matchHeaders`). A column with no known header whose values are sizes (S–XXL, "Free size", "4Y") or colours (English and Bangla) is guessed the same way. `mapRows` now takes the headers, to name the options.
- **"Variant" column** (`variant`, `variation`, `options`, `ভ্যারিয়েন্ট`): "Size: M / Color: Red" splits into options (`parseVariantCell`); a plain value is one option named after the column.
- **Lists in one cell:** "M, L, XL" (also `،`, `;`, `|`; not `/`) gives one variant per value, every combination across options; a second language's labels go along when they list as many. The row's SKU and barcode are left out, and its stock left empty, each with a warning. Over 3 options or 100 variants is an error.
- **Grouping:** handle, then **product group ID** (`product id`, `parent`, `parent sku`, `group`…; never becomes a URL), then the **same name anywhere in the file** (case and spaces aside), then a nameless row with a variant continues the one above. Same-name rows with no variants are an error ("the same name as row N"), unless each has its own SKU: then they're different products that share a name.
- **Match by name on the server:** a product with no handle and no SKU updates the store's product with that name (not archived). A name two of the store's products share is an error on that row. `lookupProducts` and `existingProduct` in `core/imports/service.ts` serve both the job and the new `POST /v1/admin/imports/match`, which the wizard calls after the check (1,000 products a call) to show "X new, Y updated" and how many names are ambiguous.
- **Publish choice (D2):** the wizard asks, Publish preselected; the dry run takes it as `status`. Products carry `statusGiven`: without a Status column an existing product keeps its status, and the choice applies to new ones only.
- **No price (D1):** a blank price, a word with no digits ("inbox", "call", "-") or 0 imports the variant at ৳0 with a warning, and an active product becomes a draft. Text with digits that isn't a price ("1o0") is still an error. The product list has a "Needs a price" filter (`noPrice`: a live variant at ৳0), and a finished import links to it when there are any.
- **Publish rule on the server (F9):** a product that would be active with no variant above ৳0, or with an imported variant at ৳0, is saved as a draft and the job records a warning (code `warning`, not counted as failed). The job screen lists warnings apart from errors.
- **Server errors in Bangla (from §4.1):** every row error the job writes uses an `IMPORT_MESSAGES` text; `importMessageKey` finds the key and values again from the stored words, so the admin shows its own Bangla or English.

**Also fixed:** CSV files kept blank lines out, so rows after a blank line were numbered one too low in problems; they're kept now, and the customer, supplier and expense imports skip blank rows themselves (an .xlsx with a blank row used to give them a false "not a mobile number").

**Tests:** FB4, FB5, FB8 and C2 pass, plus FB5b (Bangla headers and an unnamed colour column). With step 1, all 11 sample product sheets now import without matching columns by hand; FB9's Drive photos still need step 5 (§4.5) to download. API tests cover name matching, a shared name, a kept status, the server's publish rule, the match endpoint and the filter.

**Checked in the browser:** a CSV with a shop name and blank row above the header, "M, L, XL" sizes, a Bangla colour column, "1450/-" and an "inbox" price. 3 products, 8 variants; "3 new" before importing and "0 new, 3 updated" on the second upload; the unpriced lehenga imported as a draft and listed under "Needs a price"; problems on the file's own row numbers.

**Planned:**

- **F2, variant columns:** a column can be mapped as "Variant: <its header>". The header is the option's name ("Size", "রং"), and each cell is a value. Up to 3 per file. The existing `Option1 name` / `Option1 value` columns keep working.
- **Lists in one cell:** on a product's only row, "M, L, XL" makes one variant per value, combined across variant columns and capped at the store's variants-per-product limit. Price, cost and compare-at apply to each. Stock can't be split, so it's left empty with a warning.
- **"Name: value" cells:** a variant cell written "Size: M" or "Size: M / Color: Red", as custom stores export them, splits into option names and values.
- Rows that continue the product above (blank or repeated name) keep working as today, now with variant columns. A parent or group ID column (`product_id`, `parent`) groups rows the way a handle does.
- **F6, match by name:** with no handle and no SKU, a product matches an existing one by its name in the store's language (normalized), so importing again updates instead of duplicating. Two products in the file with the same name and no variants are flagged. The check step shows "X new, Y updated" before anything is sent. The server matches the same way, in `chunkContext`, so the dry run and the job agree.
- **F7, D2:** the wizard asks "Publish now or keep as drafts?", with Publish preselected. A Status column in the sheet wins over the answer.
- **F8, D1:** a product without a price is imported as a hidden draft at price 0, with a warning, and the products list can filter for "needs a price".
- **F9:** the import runs the publish rule. A product that asks to be active but has no price above zero, or no title in the store's language, stays a draft with a warning. This applies to the Publish answer too.

### 4.3 Faster imports (1–2 days)

**Built (Dec 17).** A chunk's products are written together (`writeProductsTogether`, `core/imports/batch.ts`):

- **Load:** one locked read of the products the chunk updates, and one query for their slugs, options, values and live variants, the slugs their names would take, and the categories and attribute values they name.
- **Plan:** each product is worked out in memory by the same rules as one at a time (`writeProduct`): matching, slugs (a taken handle gives way to the title's, the chunk's own slugs count as taken), options and values, variants by SKU then combination, the publish rule, cost history, categories, tags, attributes and images. A product that breaks a rule gets its error on its row and is left out alone.
- **Write:** each table once for the chunk, parents first, and the outbox events in one insert per kind (`emitMany`).
- **Fallback:** if the database refuses the batch, it is rolled back and the chunk is written one product at a time, which reports the refusal on the product's own row. The same product twice in one chunk (by match or SKU, only from a file that skipped the dry run) goes one at a time from the start, since the second must see the first's writes.
- What both paths share moved to `core/imports/write-shared.ts`. Brand and attribute columns are all checked before any value is created, so a product with a bad column leaves no new value behind.

**Measured** (round trips to the database, the preview's cost at about 190 ms each; the API test counts them):

| 500-product fixture | Before | After | Per chunk |
|---|---|---|---|
| New products | 18,331 | 2,193 | ~367 → ~44 |
| Updates | 18,062 | 1,610 | ~361 → ~32 |

At 190 ms a trip that's about 7 minutes for 500 new products on the preview, from about 58. What's left per chunk is mostly the job's own work, which was already one statement each: the transaction and job lock, the lookups, the stock ledger, the job's progress, the audit row and the outbox. New categories and attribute values still cost a few trips each, the first time a file names them.

**Measured on #114's preview (Dec 18)**, with the 500-product fixture (1,500 variants) through the real queue, signed in as the E2E's desktop owner. The preview was on its direct database connection, without Hyperdrive, as a preview is after its full run (ADR 0011); production goes through Hyperdrive.

| Run | Before (Oct 16, phase-2-report §3) | Now |
|---|---|---|
| 500 new products | about 50–58 min, some chunks stopped for CPU and retried | **16 min 9 s** (plus 78 s staging the chunks), 500 created, 0 failed |
| The same 500 again, as updates | about the same | **12 min 56 s**, 500 updated, 0 failed |
| 300 past orders (3 chunks of 100) | not possible | **47 s**, 300 created, 0 failed |
| A 10-product chunk, median | about 70 s wall, 191 ms CPU | **16 s wall, 64 ms CPU** (max 212 ms) |

All 103 chunks ended `ok` in Workers Observability: none was stopped for CPU. That beats the old preview by a factor of 3–4 but misses the 7 minutes above: each round trip took about 400 ms on the direct connection, not the 190 ms measured through Hyperdrive in October. Production should land between the two.

**Tests:** the same 10-product file imported together and one at a time (forced by a tag the test database refuses) gives the same products, variants, options, slugs, categories, tags, attributes, images and stock, new and updated; a refused chunk fails only the refused product; the same SKU in two products of a chunk still updates the first; and the 500-product tests cap the round trips (3,000 new, 2,250 updates). Not yet measured on the preview itself.

**Planned:**

- **F12:** batch the write path so each chunk inserts each table's rows at once: about 10 round trips per chunk instead of about 360 (phase-2-report §3). Products still fail one by one: a chunk validates first, writes the valid products in batches, and falls back to one product at a time only for a chunk whose batch fails.
- The 500-product fixture is the measure: minutes on the preview, not 50, and no chunk stopped for CPU.

### 4.4 Easier matching and fixing (3–4 days)

**Built (Dec 17).**

- **Plain-word menu (F11):** each column's menu lists the fields in the seller's words, in three groups: Basic (product name, price, regular price, stock, photos, category, description), Variants (a variant column such as size or colour, SKU or code, the variant's photo, "Size: M" cells, product group ID) and More (the name and description in the other language, brand, tags, cost, the store's attributes, a new attribute, and the rest). "Option1" and per-language columns no longer appear; a column already matched to one (our own export) keeps it, in the export's words. The admin's select learned option groups for this (`components/ui/select.tsx`).
- **Variant column:** choosing "Variant" puts the column in the first free option slot of 3, named after its header; with 3 taken the choice is greyed out and says so.
- **Attributes from plain columns (F15):** a column whose header is one of the store's attributes' names, in either language, or its key, is matched to it (`matchAttributeColumns`). Any other column can become "New attribute: <header>": a Latin key is made from the header (`attributeKeyFor`; a Bangla header gets `attribute`, `attribute_2`…), and the type is guessed from the cells (`guessAttributeType`: yes/no words, numbers, comma lists, a few repeated words, else text; a column per language is text). The seller can change the type. The attributes are created, named after their columns, only when the import starts, not when the file is checked.
- **Preview:** the first 6 products as cards: photo (a placeholder when the link isn't an image the browser can show, such as a Drive page), name, price range with the regular price crossed out, each variant column's values, Live or Draft, and the category.
- **Fix in place:** the problems list the cell each one is about (`problemCell`), as an input; the seller corrects it and checks again. Import is disabled while there are changes that haven't been checked. The file itself isn't changed; the downloaded problems list still covers everything beyond the first 50.
- **Paste:** "Paste cells" takes cells copied from Google Sheets or Excel (tab-separated, or comma-separated) as well as a file, with title rows above the headers skipped as for files. It's in the shared drop zone, so the customer, supplier and expense imports have it too.
- **Remembered matching:** when an import starts, its matching is kept for the store, keyed by the file's headers (case and spacing aside); the next file with the same headers opens matched the same way, with "Match again" to start over. It's kept in the browser (the 20 most recent per store and kind of import), so it applies **on the same device only**; keeping it on the server would need a table and is left for when sellers ask.
- **Phone width:** the matching list, preview cards and fix list stack in one column; checked at 390 px with no sideways scrolling.

**Tests:** shared unit tests for attribute matching, type guessing and keys; admin tests for the menu, variant slots, remembered matchings, problem cells and pasted cells. The E2E's import step now checks the guessed types of the fixture's four new attributes instead of clicking "create as" buttons; it needs the preview's seed, so it wasn't run here.

**Checked in the browser:** pasted cells with a shop name above the headers, Bangla headers, an unknown "Fit" column (made a variant) and "কাপড়" (made a new attribute, guessed as a choice). The preview showed the products, the bad price "1o0" was fixed in place to 1100, and all 3 products imported with the attribute created and its three values. Pasting again opened with the same matching. At phone width, the page fit the screen and fixing worked.

**Planned:**

- **F11:** a short field list in plain words, grouped as Basic (name, price, stock, photos, category), Variants and More, in Bangla and English. No "Option1".
- **Preview:** the first products as cards (photo, name, price, variants), so the seller sees what the shop will show.
- **Fix in place:** the failing rows open in an editable table; the seller corrects cells and checks again without changing the file.
- **Paste:** cells copied from Google Sheets or Excel are accepted (tab-separated text), as well as a file.
- **Remember the matching** per store, keyed by the file's headers, so the next file of the same shape needs no work.
- **F15, attributes from plain columns:** a column the wizard can't place ("Fabric", "কাপড়", "Material") can be matched as "New attribute: <header>". The wizard asks its type (choice, several choices, number, text, yes/no), guessing from the values, and creates it before the job starts, as it already does for "Attribute: x" headers. An existing attribute is matched by its name in either language, not only by its key.
- Works at phone width, which the E2E already covers for imports.

### 4.5 Photos (2–3 days)

**Built (Dec 17).**

- **Shared links:** a Google Drive file link (`/file/d/<id>/view`, `open?id=`, `uc?id=`) becomes Drive's direct download, and a Dropbox link gets `raw=1` (`directImageUrl`, in the dry run). A Drive or Dropbox *folder* link is a row error ("a link to a folder, not to one photo"). A Facebook photo link is kept, with a warning on the product that it stops working after a few days. When a Drive photo fails in the image step, the problem says to share it with "Anyone with the link" (Drive answers an unshared file with a sign-in page). The image fetch (`POST /media/fetch`) now takes a photo served as `application/octet-stream` or with no type, as Drive and many stores do, by reading its first bytes; anything that isn't a photo is still refused.
- **Photos added with the sheet:** the drop zone takes the sheet together with photos or a .zip of them, and the matching step has "Add photos or a .zip" and "Add a folder". Zips are read in the browser (`fflate`, now a direct dependency of the admin; hidden files and a Mac's `__MACOSX` are left out). Each photo is matched by the name written in the photo column (extension, case and `-`/`_`/spaces aside); a product with no photo then takes the photos named after its SKUs, else after its name, with numbered copies in order (`GK-1.jpg`, `GK-1 (2).jpg`). A name in the photo column with no such photo is a row error naming it, and photos no product uses are listed after the check. The preview cards show these photos.
- **Uploaded before staging:** when the import starts, each photo the products use is resized and uploaded once, as the image step does for links, and the products are staged with `media:<id>` in its place (`uploadPhotos`, `lib/import-photos.ts`). A photo that can't be read stops the start before anything is created, names the photos, and offers "Import without these photos"; those already uploaded aren't sent again. On the server the chunk schema refuses a `file:` name (`stagedProduct`), both write paths record an uploaded photo as a done image (`importImageRows`) and attach it to the product and its variant right away, after the product's own photos and at most 10 (`attachUploadedPhotos`). A media ID the store doesn't have fails only that product ("its uploaded photo is missing").
- **Pictures pasted into an .xlsx:** the workbook's drawings are read (workbook → sheet → drawing → media), and each picture belongs to the row its top-left corner sits on (`readXlsxPictures`, `lib/xlsx-pictures.ts`). They come in as one more column, "Pictures in the sheet", matched to Photos, so they are previewed, uploaded and attached like added photos. Excel's newer "Place in cell" pictures and WPS's cell images aren't read: those sheets import without the pictures.
- **F13** stays: the browser does the resizing, for links and for added photos.

**Tests:** shared tests for the link rules, photos by cell name, SKU and product name, and the staged-product schema; admin tests for reading photos and zips, uploading each once, the failure list and skipping, and a workbook's pictures by row; API tests for uploaded photos attached in the import (with a link left for the image step), added after a product's photos on re-import, a missing upload failing only its product, a `file:` name refused, and an octet-stream photo accepted.

**Checked in the browser:** an .xlsx with a notes sheet first, a shop name above the headers, three pictures pasted beside two products, and a .zip with two photos named after the third product's SKU plus an unrelated one. The wizard opened the products sheet, matched the pictures column to Photos, showed all three cards with their photos and listed the unrelated photo as unused; the import created the 3 products with 5 photos, the SKU-named photo also on the variant. Phone width wasn't checked for the photo controls.

**Planned:**

- **Shared links:** Google Drive share links (`/file/d/<id>/view`, `open?id=`) and Dropbox links (`?dl=0`) become direct downloads. Facebook image links are accepted with a warning that they expire.
- **A folder or zip of photos** dropped with the sheet, matched by the file name in the photo column, else by SKU, else by product name.
- **Photos pasted into an .xlsx**, read from the file's drawings and anchored to their rows.
- **F13** (the browser does the work) stays for now, because resizing in the Worker costs CPU. The page keeps saying to stay open, and continuing after a reload already works.

### 4.6 Customers (1–2 days)

**Built (Dec 17).**

- **Matching screen (F14):** the customer import has the product import's steps: each column with its first values and a menu of fields in plain words (Basic: name, mobile number, address, area or thana, district; More: first and last name, email, address line 2, division, tags, note). A field belongs to one column, so choosing it again moves it. A column of mobile numbers under a header we don't know is matched as the phone. The matching is remembered per store and file shape, as for products, and the file is checked only when the seller presses Check.
- **Headers:** more English, Bangla and Banglish names (`kretar nam`, `mobile nambar`, `thikana`, `jela`, `recipient`, `যোগাযোগ`, `এরিয়া`…).
- **The area found in a whole address:** a sheet with one address cell ("House 7, Road 3, Mirpur 10, Dhaka", "বাসা ১২, ধানমন্ডি ৮, ঢাকা") gets its area from the text (`matchPlaceInText`): the district it names, or the district column, and the last area of that district it names; a district's own-name area (Cumilla Sadar) only when no other is named. Without a district, only when every area named is the same one, so "4th tala, Mirpur" isn't taken for Tala in Satkhira. When nothing is found, the address stays in the note with a warning, as before. Bangla vowel signs are now kept when names are compared, which also makes Bangla area columns stricter and more exact.
- **One customer a phone (F16):** rows with the same phone become one customer on the row it first appears (`groupCustomers`): its first name and email, every tag and note, and each address, up to 10, the first being the default when the customer has none. A different name on a later row, and an address past the tenth, are warnings on that row. The server groups a chunk the same way and inserts each address in order, after the customer's own, with one default and at most 10 (`processCustomerChunk`). Combined rows are no longer counted as failed.
- **Order sheets:** a sheet with a phone column and order columns (date, product, quantity, amount, status, order number, delivery charge, in English, Bangla or Banglish) is recognised: the screen says its customers are imported now and its orders with order history (§4.7), and its order columns say "left out for now". Their header names also help find the header row.
- **Fix in place and preview:** problems open as editable cells and are checked again (the fix list now takes a cell locator, so both imports share it); the first 6 customers are shown with each address, its area and district, and which is the default.
- **In Bangla:** the customer problems have message keys, so the check and the job's problem list are worded in the seller's language with the file's column names; the job page says customers, not products.

**Tests:** shared tests for addresses in one cell (English, Bangla, district column, Sadar, ambiguous), Banglish headers, the phone column guess, order sheets, grouping by phone and the 10-address limit; core test for a chunk with repeated phones (merged, both addresses, one default, the name warning); admin test for a remembered customer matching.

**Checked in the browser:** an .xlsx order sheet with a title row and a blank row above the headers, English and Bangla one-cell addresses, a repeat buyer, a bad phone and an address with no area. The wizard found the header row, said it was an order sheet, matched name, mobile and address and left the order columns out. The check combined the repeat buyer into one customer with two addresses (Mirpur, the default, and Gulshan), found Dhanmondi in the Bangla address and Cumilla Sadar for "Kandirpar, Comilla", and the bad phone was fixed in place; all 5 customers imported as previewed. At 390 px the page fit the screen.

**Not handled:** "Uttara" alone isn't matched, since the list has Uttara East and Uttara West; such an address stays in the note with a warning.

**Planned:**

- **F14:** the customer import gets the same matching screen and the Banglish header dictionary.
- **F16:** rows with the same phone are one customer. Their different addresses are all kept (up to the 10 a customer can have), the first being the default, instead of the later rows being rejected.
- A typical Facebook order sheet (date, name, phone, address, product, amount) is recognised, and its customers are imported, matched by phone. Its orders come in with §4.7.

### 4.7 Order history (4–5 days)

**F17.** Past orders come in as history: they count in reports and customer histories, and they change nothing else.

**The files.** One row per order line, rows of an order sharing an order number; or one row per order with the products in a cell ("Cotton Panjabi x2, Silk Saree"). A Facebook order sheet without order numbers groups by date and phone. Columns: order number, date, customer name, phone, address, product, SKU, variant, quantity, unit price or line amount, delivery charge, discount, total, status, payment method, note. The same dictionary, guessing and matching screen as products (§4.1, §4.4).

**What an imported order is:**

- A normal order with `source` from the sheet (website, facebook, phone, walk-in) or `other`, the tag `imported`, and the job's ID in `metadata`.
- **The customer** is matched or created by phone, as the customer import does, with the order's address.
- **Lines** match a variant by SKU, then by product name and variant labels. A line that matches nothing follows D4.
- **Status** from the sheet's words, in Bangla and English: delivered or completed → completed and paid (a COD order that was delivered was paid); cancelled → cancelled; returned → completed with a returned status; anything else (pending, shipped) → the owner's choice in the wizard, completed or left out, since an open order needs follow-up the import can't do.
- **Totals** from the lines, the delivery charge and the discount. When the sheet's total disagrees by more than a taka, the row gets a warning and the sheet's total wins, as a rounding line.
- **Cost** for profit: the sheet's cost if it has one, else the variant's current cost, marked as estimated.
- **Numbers:** D5.

**What it doesn't do:** no stock movements, no messages to customers or staff, no courier bookings, no promotion usage, no outbox events that trigger any of these, no Meta purchase events. The order service gets an import path that writes orders, lines and payments in batches and skips those effects, rather than calling `placeOrder`.

**Afterwards:** `refreshSummaries` rebuilds the daily report tables for the imported dates, and the month-end stock values stay as they are. Re-importing the same sheet skips orders whose old number (or date, phone and total, without numbers) is already there, so a sheet can be sent again after fixing its errors.

**Limits:** 20,000 orders a file, in the same job and chunk machinery (`import_jobs.kind` gains `orders`). Returns and refunds aren't imported beyond the status.

**Built (Dec 17).** `shared/orders/order-import.ts` reads the sheet, `core/imports/orders.ts` writes it, and the admin page is Orders → Import past orders (`/orders/import`).

- **The three shapes:** rows with one order number are one order; without numbers, rows with one date and phone are; a row with nothing but products continues the order above. A products cell is split at commas, pluses, semicolons and new lines (never inside a number or brackets), reading quantities written `x2`, `×2`, `2 pcs`, `2x`, `৩টি` or `- 2 pcs`, and the variant in brackets after the name (`Panjabi (Size: XL)`). Several variant columns (Size and Color) are joined.
- **Headers** in English, Bangla and Banglish for every field (`কি নিলো`, `টাকা`, `ডেলিভারি চার্জ`, `স্ট্যাটাস`, `Billing Phone`, `Lineitem quantity`…); the customer's columns are read by the customer import's own parser, so names, phones and one-cell addresses behave the same.
- **Dates:** `2025-03-14`, `14/03/2025`, `14-3-25`, `14 Mar 2025`, `March 14, 2025`, `১৪ মার্চ ২০২৫`, Bangla digits, Excel day numbers, with an optional time; day first unless the column has a day above 12 in the second place. In Dhaka time, at noon without a time. A future date or one before 2000 is refused.
- **Amounts:** prices like `৩,৫৬০/-`. Lines without a price share what the total leaves after delivery and discount, by quantity, with a warning; a price column beside a cell of several products is shared the same way. When one order's rows each carry a different amount in the total column and no price, each is its line's. A total below the lines becomes the discount and one above them the delivery charge when the sheet gives none, each with a warning; a total above lines and delivery is an error.
- **Status words:** delivered/completed, cancelled, fake, returned and pending/shipped, in both languages; blank is delivered. Pending and shipped orders follow the wizard's choice (left out, the default, or completed). Payment words map to cash on delivery, bKash, Nagad, Rocket, bank, cash or other; source words to the store's sources, with the wizard's default for the rest.
- **As written:** a delivered order is completed and paid (a payment of its method, settled on the day) with a delivered shipment and shipped lines, so the sales, profit and COD reports and the phone's record count it on its day. **A returned order is a cancelled order whose shipment came back** (the order's delivery is failed), not a completed one as first planned: that is how a parcel that came back undelivered looks after a real return, and it is what the phone's delivery record and the customer's failed deliveries count. Cancelled is cancelled; fake is cancelled with the fake code, which counts against the phone. A discount is one manual adjustment, shared between lines. No stock moves, no messages, no courier bookings, no promotion uses and no outbox events; each order gets one history entry, `import`.
- **Lines** match by SKU, then by product title (either language, archived products too) and the variant whose labels include every label the sheet wrote, else the product's first variant with the sheet's labels kept on the line. An item that matches nothing gets one archived product per title in the chunk, priced as first sold, without stock tracking (D4); archived products don't count against the plan.
- **Customers** are matched or created by phone; a known customer keeps its name and details, gaining only a missing email or note and the order's address. Order counts, spend on delivered orders, failed deliveries and first and last order dates are added.
- **Numbers (D5):** each chunk takes a block of numbers from the store's counter, oldest order first, so an empty store's history starts at 1001 and new orders follow it. The old number stays in `metadata.importNumber`, which the orders search finds (with its own index).
- **Again:** an order already imported, by its old number or else by day, phone and total, is left out with a note, so a fixed sheet can be sent again.
- **Speed and failure:** a chunk of 100 orders is written in about 20 statements; when the database refuses the chunk, it is rolled back and written one order at a time, so only the order at fault fails. `refreshSummaries` then rebuilds the chunk's days.
- **Permissions:** orders.write and customers.write. The customer import's order-sheet notice now points here.

**Tests:** shared tests for headers (three shapes, Bangla wording, phone guess), dates, status and payment words, the products cell, grouping, shared prices, discount and delivery from the total, per-line amounts, pending orders and row problems; a core test that imports four orders in two chunks and checks numbers, statuses, payments, shipments, line variants and discount shares, the archived product, customer totals, the phone record, the daily report and a second import that skips everything; an API test through the queue that finds an order by its old number.

**Checked in the browser:** a CSV order sheet with a title and a blank row above Bangla headers, a cell with two products, a repeat buyer, a cancelled, a returned and a pending order, and an impossible date (31/02). Every column was matched (after adding `কি নিলো`, which the first run missed), the date was fixed in place, the pending order was left out, and all 4 orders imported: the delivered one at ৳3,560 with its total shared by quantity, the returned one cancelled with a failed delivery; the repeat buyer has one delivered order and ৳3,560 spent. At 390 px the page fit the screen.

### 4.8 Redirects from old URLs (1–2 days) — deferred Dec 18

**Deferred** until a custom-store client keeps their domain (points it at managemind) and has real search traffic or shared links; it is built before that client moves, from their real old links. Facebook sellers have no old site, and a client who moves to a new address keeps its old links on the old server, where no redirect of ours can help. Without it, old search results show "page not found" for a few weeks while search engines read the new sitemap. managemind's own renamed links already redirect (`slug_redirects`).

**As planned:**


**F18.** Custom-store clients have old product and category links in Google and on Facebook.

- **An "Old URL" column** in the product import (and categories, through their own small sheet) records the old path for the product.
- **A sheet of old → new links** covers anything else (pages, campaigns).
- A new `url_redirects` table (old path → product, category or path) beside `slug_redirects`, checked by the storefront only when a page isn't found, so it costs nothing on normal pages. A 301 to the current URL, so a later slug change doesn't break it.
- The import accepts full URLs and keeps the path and query, since the old domain points at the store once it moves.

### 4.9 Throughout

- **A test set of messy sheets** in `packages/shared` and the API test: Bangla, English and Banglish headers; one row per product with lists; continuation rows; title rows above the header; two price columns; no price; Drive links; "Size: M" cells; customer lists with repeated phones; order sheets with and without order numbers, with unmatched products and with every status word. Each step adds the cases it fixes.
- The E2E imports one Facebook-style sheet through the wizard at phone width.

## 5. Order

1. §4.1 Recognise more
2. §4.2 Variants, re-imports, publishing
3. §4.3 Faster imports
4. §4.4 Matching and fixing
5. §4.5 Photos
6. §4.6 Customers
7. §4.7 Order history
8. §4.8 Redirects (deferred Dec 18, §4.8)

Making files import at all comes first. Speed comes before the screens, so a seller's first import of a few hundred products takes minutes (D3). Orders follow customers, which they depend on (D6).

## 6. Decisions

| # | Question | Decision (Dec 17) |
| --- | --- | --- |
| D1 | A product with no price | Imported as a hidden draft at price 0, with a warning and a "needs a price" filter. Publishing stays blocked until it has a price above zero |
| D2 | Publish status of imported products | The wizard asks, with Publish preselected. Products that can't be published stay drafts. A Status column wins |
| D3 | Order of work | §5: recognise, variants and re-imports, speed, screens, photos, customers. Orders and redirects were added after it |
| D4 | An old order's line whose product no longer exists (every order line must point to a variant) | One archived product per unmatched item name, holding the line's title and price. Archived products don't count against the plan's product limit, and reports keep the item's name. Lines without a variant were rejected: they change a not-null column that many queries rely on |
| D5 | Numbers of imported orders (order numbers are unique per store) | The old number is kept in `metadata`, searchable. Imported orders take numbers from the store's counter in date order, before the first new order if the store has none yet, otherwise from the counter as it stands |
| D6 | Where orders and redirects go in the order of work | After customers, as in §5. Moved up to after step 3 if the first client to move runs a custom store with a long order history |

## 7. Later

- **WooCommerce and Shopify:** converters that turn their exports into mapped rows, chosen by their header fingerprint, when a client needs them. Then possibly a direct WooCommerce connection through its REST API, the only way to bring orders across without a file.
- **Set up by hand**, a handful of items each: coupons and promotions, delivery zones, pages, staff. Collections and related products too, until a client has many.

## 8. Inputs wanted

- Two or three real files from the clients lined up, with personal data blurred if needed. They decide which of the patterns in §2 matter most.
