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

/** Build the grouped report structure from raw rows. */
export function buildReport(rows) {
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
  };
  const get = (row, i) => (i >= 0 ? row[i] : '');

  const styles = new Map(); // style -> Map(optionId -> group)
  let totalUnits = 0;

  for (const row of rows.slice(headerIdx + 1)) {
    const optionId = cellText(get(row, c.option));
    const sku = cellText(get(row, c.sku));
    if (!optionId && !sku) continue; // skip empty / footer rows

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
        pos: new Map(), // po -> { sizes: [], skuBySize: {}, unitsBySize: {} }
      });
    }
    const g = options.get(optionId);
    if (!g.description && desc) g.description = desc;
    if (!g.pos.has(po)) g.pos.set(po, { sizes: [], skuBySize: {}, unitsBySize: {} });
    const p = g.pos.get(po);
    if (!p.sizes.includes(size)) p.sizes.push(size);
    if (!p.skuBySize[size] && sku) p.skuBySize[size] = sku;
    p.unitsBySize[size] = (p.unitsBySize[size] || 0) + units;
    totalUnits += units;
  }

  const report = [...styles.entries()].map(([style, options]) => ({
    style,
    options: [...options.values()].map((g) => {
      // Each PO block uses its own sizes, SKUs and units.
      const poBlocks = [...g.pos.entries()].map(([po, p]) => {
        const units = p.sizes.map((s) => p.unitsBySize[s] || 0);
        return {
          po,
          sizes: p.sizes,
          skus: p.sizes.map((s) => p.skuBySize[s] || ''),
          units,
          total: units.reduce((a, b) => a + b, 0),
        };
      });
      return {
        optionId: g.optionId,
        description: g.description,
        garment: garmentType(g.description),
        poBlocks,
        grandTotal: poBlocks.reduce((a, b) => a + b.total, 0),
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
      for (const b of o.poBlocks) {
        maxCols = Math.max(maxCols, b.sizes.length + 2);
        aoa.push([`PO Number: ${b.po}`]);
        aoa.push(['SKU', ...b.skus, '']);
        aoa.push(['Size', ...b.sizes, 'Total']);
        aoa.push(['Units', ...b.units, b.total]);
        aoa.push([]);
      }
      aoa.push([`${o.garment} total: ${o.grandTotal} units`]);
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
