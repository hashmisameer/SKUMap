import { useMemo, useRef, useState } from 'react';
import { readFileRows, buildReport, getCountries, exportReportXlsx, ALL_COUNTRIES } from './parsePO.js';

const fmt = (n) => n.toLocaleString('en-GB');

function OptionBlock({ o }) {
  return (
    <div className="option">
      <div className="option-title">
        <strong>{o.garment}</strong> · Option ID: <span className="opt-id">{o.optionId}</span>
      </div>
      {o.description && <div className="option-desc">{o.description}</div>}
      <div className="table-wrap">
        <table className="grid">
          <tbody>
            <tr className="sku-row">
              <td className="label">SKU</td>
              {o.skus.map((sku, i) => (
                <td key={i}>{sku}</td>
              ))}
              <td></td>
            </tr>
            <tr className="head-row">
              <th className="label">PO Number</th>
              {o.sizes.map((s, i) => (
                <th key={i}>{s}</th>
              ))}
              <th>Total</th>
            </tr>
            {o.poRows.map((r, i) => (
              <tr key={i}>
                <td className="label">{r.po}</td>
                {r.cells.map((v, j) => (
                  <td key={j} className="num">{fmt(v)}</td>
                ))}
                <td className="num total">{fmt(r.total)}</td>
              </tr>
            ))}
            <tr className="sub-row">
              <td className="label">Subtotal</td>
              {o.subtotal.map((v, j) => (
                <td key={j} className="num">{fmt(v)}</td>
              ))}
              <td className="num total">{fmt(o.grandTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function App() {
  const [rows, setRows] = useState(null);
  const [countries, setCountries] = useState([]);
  const [country, setCountry] = useState(ALL_COUNTRIES);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  const report = useMemo(() => (rows ? buildReport(rows, country) : null), [rows, country]);

  async function handleFile(file) {
    if (!file) return;
    setError('');
    setRows(null);
    setFileName(file.name);
    if (!/\.(csv|xlsx)$/i.test(file.name)) {
      setError('Please upload a .csv or .xlsx file.');
      return;
    }
    setLoading(true);
    try {
      const parsed = await readFileRows(file);
      const full = buildReport(parsed); // validates header + data before showing anything
      if (!full.styles.length) throw new Error('No data rows found below the header row.');
      const list = getCountries(parsed);
      const india = list.find((c) => c.toLowerCase() === 'india');
      setCountries(list);
      setCountry(india || ALL_COUNTRIES);
      setRows(parsed);
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">
          <span className="logo-sku">SKU</span>
          <span className="logo-map">Map</span>
        </div>
        <div className="subtitle">Size Breakdown Builder</div>
      </header>

      <main className="content">
        <section
          className="upload no-print"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFile(e.dataTransfer.files[0]);
          }}
        >
          <p>Upload a PO export (.csv or .xlsx) to build the size breakdown.</p>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx"
            hidden
            onChange={(e) => {
              handleFile(e.target.files[0]);
              e.target.value = '';
            }}
          />
          <button className="btn primary" onClick={() => inputRef.current.click()}>
            {loading ? 'Reading…' : 'Choose file'}
          </button>
          <span className="hint">or drag &amp; drop it here</span>
        </section>

        {error && <div className="error no-print">{error}</div>}

        {report && (
          <>
            <div className="status">
              <div className="status-info">
                <span className="ready">● Report ready</span>
                <span className="file">{fileName}</span>
                <span className="meta">
                  {report.styles.length} {report.styles.length === 1 ? 'style' : 'styles'}
                </span>
                <span className="meta">{fmt(report.totalUnits)} units</span>
              </div>
              <div className="status-actions no-print">
                <label className="country-filter">
                  Country of Manufacture
                  <select value={country} onChange={(e) => setCountry(e.target.value)}>
                    <option value={ALL_COUNTRIES}>All</option>
                    {countries.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="btn primary" onClick={() => exportReportXlsx(report, fileName)}>
                  Download Excel
                </button>
                <button className="btn" onClick={() => window.print()}>
                  Print / PDF
                </button>
              </div>
            </div>

            {!report.styles.length && <div className="error">No rows match this Country of Manufacture.</div>}

            {report.styles.map((s) => (
              <section key={s.style} className="style-section">
                <div className="style-bar">
                  <span className="style-name">{s.style}</span>
                  <span className="style-tag">STYLE</span>
                </div>
                {s.options.map((o) => (
                  <OptionBlock key={o.optionId} o={o} />
                ))}
              </section>
            ))}
          </>
        )}
      </main>
    </div>
  );
}
