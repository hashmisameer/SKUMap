import { useRef, useState } from 'react';
import { readFileRows, buildReport, exportReportXlsx } from './parsePO.js';

const fmt = (n) => n.toLocaleString('en-GB');

function OptionBlock({ o }) {
  return (
    <div className="option">
      <div className="option-title">
        <strong>{o.garment}</strong> · Option ID: <span className="opt-id">{o.optionId}</span>
      </div>
      {o.description && <div className="option-desc">{o.description}</div>}
      {o.poBlocks.map((b, i) => (
        <div key={i} className="po-block">
          <div className="po-bar">
            PO Number: <span className="po-num">{b.po}</span>
          </div>
          <div className="table-wrap">
            <table className="grid">
              <tbody>
                <tr className="sku-row">
                  <td className="label">SKU</td>
                  {b.skus.map((sku, j) => (
                    <td key={j}>{sku}</td>
                  ))}
                  <td></td>
                </tr>
                <tr className="head-row">
                  <th className="label">Size</th>
                  {b.sizes.map((s, j) => (
                    <th key={j}>{s}</th>
                  ))}
                  <th>Total</th>
                </tr>
                <tr className="units-row">
                  <td className="label">Units</td>
                  {b.units.map((v, j) => (
                    <td key={j} className="num">{fmt(v)}</td>
                  ))}
                  <td className="num total">{fmt(b.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ))}
      <div className="garment-total">
        {o.garment} total: {fmt(o.grandTotal)} units
      </div>
    </div>
  );
}

export default function App() {
  const [report, setReport] = useState(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  async function handleFile(file) {
    if (!file) return;
    setError('');
    setReport(null);
    setFileName(file.name);
    if (!/\.(csv|xlsx)$/i.test(file.name)) {
      setError('Please upload a .csv or .xlsx file.');
      return;
    }
    setLoading(true);
    try {
      const rows = await readFileRows(file);
      const r = buildReport(rows);
      if (!r.styles.length) throw new Error('No data rows found below the header row.');
      setReport(r);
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
                <button className="btn primary" onClick={() => exportReportXlsx(report, fileName)}>
                  Download Excel
                </button>
                <button className="btn" onClick={() => window.print()}>
                  Print / PDF
                </button>
              </div>
            </div>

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
