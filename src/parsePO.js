import * as XLSX from 'xlsx';

const GARMENT_WORDS = ['waistcoat', 'jacket', 'blazer', 'trousers', 'trouser', 'shorts', 'shirt', 'co-ord'];

const norm = (v) => String(v ?? '').trim().toLowerCase();

/** Render a cell value as display text. Numbers become plain integer strings (no exponent/decimals). */
export function cellText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return String(v);
    return BigInt(Math.round(v)).toString();
  }
  return String(v).trim();
}

function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

export function garmentType(description) {
  const d = String(description ?? '').toLowerCase();
  for (const w of GARMENT_WORDS) {
    if (d.includes(w)) return w.charAt(0).toUpperCase() + w.slice(1);
  }
  return 'Item';
}

/** Read an uploaded File into a 2D array of rows (first sheet). */
export async function readFileRows(file) {
  const buf = await new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsArrayBuffer(file);
  });
  const isCsv = /\.csv$/i.test(file.name);
  // For CSV keep raw text so values like "5.00038E+11" are displayed exactly as exported.
  const wb = XLSX.read(buf, { type: 'array', raw: isCsv });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
}

export const ALL_COUNTRIES = 'All';

/** Distinct, non-blank Country of Manufacture values in the data rows, sorted alphabetically. */
export function getCountries(rows) {
  const { headerIdx, c } = locateColumns(rows);
  if (c.country < 0) return [];
  const set = new Set();
  for (const row of rows.slice(headerIdx + 1)) {
    const v = cellText(row[c.country]);
    if (v) set.add(v);
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

function locateColumns(rows) {
  const headerIdx = rows.findIndex((r) => {
    const cells = r.map(norm);
    return cells.includes('option id') && cells.includes('sku');
  });
  if (headerIdx === -1) {
    throw new Error('Could not find the header row (a row containing both "Option ID" and "Sku").');
  }

  const headers = rows[headerIdx].map(norm);
  const col = (name) => headers.indexOf(name);
  const c = {
    style: col('supplier ref'),
    desc: col('description'),
    option: col('option id'),
    sku: col('sku'),
    brandSize: col('brand size'),
    ukSize: col('uk standard size'),
    units: col('units'),
    po: col('po number'),
    country: col('country of manufacture'),
  };
  return { headerIdx, c };
}

/** Build the grouped report structure from raw rows, optionally limited to one Country of Manufacture. */
export function buildReport(rows, country = ALL_COUNTRIES) {
  const { headerIdx, c } = locateColumns(rows);
  const get = (row, i) => (i >= 0 ? row[i] : '');
  const filterByCountry = country !== ALL_COUNTRIES && c.country >= 0;

  const styles = new Map(); // style -> Map(optionId -> group)
  let totalUnits = 0;

  for (const row of rows.slice(headerIdx + 1)) {
    const optionId = cellText(get(row, c.option));
    const sku = cellText(get(row, c.sku));
    if (!optionId && !sku) continue; // skip empty / footer rows
    if (filterByCountry && cellText(get(row, c.country)) !== country) continue;

    const style = cellText(get(row, c.style)) || '(No style)';
    let size = cellText(get(row, c.brandSize));
    if (!size) size = cellText(get(row, c.ukSize));
    const units = toNumber(get(row, c.units));
    const po = cellText(get(row, c.po));
    const desc = cellText(get(row, c.desc));

    if (!styles.has(style)) styles.set(style, new Map());
    const options = styles.get(style);
    if (!options.has(optionId)) {
      options.set(optionId, {
        optionId,
        description: desc,
        sizes: [], // all distinct sizes across the Option ID, first-seen order
        skuBySize: {},
        pos: new Map(), // po -> { size: units }
      });
    }
    const g = options.get(optionId);
    if (!g.description && desc) g.description = desc;
    if (!g.sizes.includes(size)) g.sizes.push(size);
    if (!g.skuBySize[size] && sku) g.skuBySize[size] = sku;
    if (!g.pos.has(po)) g.pos.set(po, {});
    const bySize = g.pos.get(po);
    bySize[size] = (bySize[size] || 0) + units;
    totalUnits += units;
  }

  const report = [...styles.entries()].map(([style, options]) => ({
    style,
    options: [...options.values()].map((g) => {
      const poRows = [...g.pos.entries()].map(([po, bySize]) => {
        const cells = g.sizes.map((s) => bySize[s] || 0);
        return { po, cells, total: cells.reduce((a, b) => a + b, 0) };
      });
      const subtotal = g.sizes.map((_, i) => poRows.reduce((a, r) => a + r.cells[i], 0));
      return {
        optionId: g.optionId,
        description: g.description,
        garment: garmentType(g.description),
        sizes: g.sizes,
        skus: g.sizes.map((s) => g.skuBySize[s] || ''),
        poRows,
        subtotal,
        grandTotal: subtotal.reduce((a, b) => a + b, 0),
      };
    }),
  }));

  return { styles: report, totalUnits };
}

/** Export the report as an .xlsx workbook mirroring the on-screen layout. */
export function exportReportXlsx(report, fileName) {
  const aoa = [];
  const merges = [];
  let maxCols = 2;

  for (const s of report.styles) {
    aoa.push([`${s.style}  (STYLE)`]);
    for (const o of s.options) {
      aoa.push([]);
      aoa.push([`${o.garment} · Option ID: ${o.optionId}`]);
      aoa.push([o.description]);
      maxCols = Math.max(maxCols, o.sizes.length + 2);
      aoa.push(['SKU', ...o.skus, '']);
      aoa.push(['PO Number', ...o.sizes, 'Total']);
      for (const r of o.poRows) aoa.push([r.po, ...r.cells, r.total]);
      aoa.push(['Subtotal', ...o.subtotal, o.grandTotal]);
    }
    aoa.push([]);
    aoa.push([]);
  }

  // Merge style / title / description lines across the table width.
  aoa.forEach((row, r) => {
    if (row.length === 1 && maxCols > 1) merges.push({ s: { r, c: 0 }, e: { r, c: maxCols - 1 } });
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = merges;
  ws['!cols'] = [{ wch: 16 }, ...Array.from({ length: maxCols - 1 }, () => ({ wch: 13 }))];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Size Breakdown');
  const base = (fileName || 'report').replace(/\.[^.]+$/, '');
  XLSX.writeFile(wb, `${base}-size-breakdown.xlsx`);
}
