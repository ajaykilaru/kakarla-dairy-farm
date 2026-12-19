import { useEffect, useState, type ChangeEvent } from 'react';
import { Activity, AlertCircle, BarChart3, BrainCircuit, CalendarDays, Droplets, Milk, RefreshCw, TrendingUp, Upload } from 'lucide-react';

type Props = { token: string; api: (path: string, token: string, init?: RequestInit) => Promise<any> };
const number = (value: any, digits = 1) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: digits });

export function MlForecastingDashboard({ token, api }: Props) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [trendMode, setTrendMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [selectedCustomer, setSelectedCustomer] = useState('all');
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState('');
  const [importError, setImportError] = useState('');
  const load = async () => { setLoading(true); setError(''); try { setData(await api('/ml/summary', token)); } catch (err: any) { setError(err.message || 'ML service is unavailable.'); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);
  const trend = data?.[`${trendMode}_trend`] || [];
  const history = data?.prediction_history || [];
  const customerRows = (data?.forecast?.customers || []).filter((row: any) => selectedCustomer === 'all' || String(row.customer_id) === selectedCustomer);
  const importHistory = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setError('Choose a CSV smaller than 2 MB.'); return; }
    setImporting(true); setError(''); setImportError(''); setImportMessage('');
    try {
      const result = await api('/ml/import-history', token, { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: await file.text() });
      setImportMessage(`Imported ${result.imported} historical deliveries. ${result.already_present} duplicates skipped; ${result.unmatched_customers} customer codes not matched; ${result.invalid_rows} invalid rows skipped.`);
      await load();
    } catch (err: any) { setImportError(err.message || 'Could not import the delivery history.'); }
    finally { setImporting(false); }
  };
  const forecastReady = data?.model?.status === 'ready' && Boolean(data?.forecast?.forecast_date);
  const maximum = Math.max(1, ...trend.map((row: any) => Number(row.cow_litres || 0) + Number(row.buffalo_litres || 0)));
  return <section className="ml-dashboard">
    <div className="ml-hero"><div><span className="eyebrow"><BrainCircuit size={15} /> SEPARATE ML SERVICE</span><h2>Milk demand forecasting</h2><p>Saved delivery history is analysed by an isolated FastAPI and scikit-learn service. Imported history is stored separately and never changes delivery or billing records.</p></div><div className="ml-actions"><label className={`btn secondary ml-upload ${importing ? 'disabled' : ''}`}><Upload size={15} /> {importing ? 'Importing…' : 'Upload history CSV'}<input type="file" accept=".csv,text/csv" onChange={importHistory} disabled={importing} /></label><button className="btn secondary" onClick={load} disabled={loading}><RefreshCw size={15} /> Refresh data</button></div></div>
    {importMessage && <div className="ml-import-success">{importMessage}</div>}
    {importError && <div className="ml-error"><AlertCircle size={19} /><div><b>History CSV could not be imported</b><p>{importError}</p><small>Use the 5,327 delivery history CSV with customer_code, milk_type, quantity_litres, delivered_at, and routine columns.</small></div></div>}
    {loading && <div className="panel"><p>Loading ML metrics…</p></div>}
    {error && <div className="ml-error"><AlertCircle size={19} /><div><b>Forecast service needs attention</b><p>{error}</p><small>Start the separate service with <code>python -m uvicorn main:app --app-dir ml_service --port 8001</code>.</small></div></div>}
    {data && <>
      <div className="metrics-grid metrics-grid--compact ml-metrics">
        <MlMetric icon={<CalendarDays />} title="Data coverage" value={`${data.dataset?.days || 0} days`} note={`${data.dataset?.records || 0} delivery records`} />
        <MlMetric icon={<TrendingUp />} title="Predicted cow milk" value={forecastReady ? `${number(data.forecast?.cow_litres)} L` : '—'} note={forecastReady ? `For ${data.forecast.forecast_date}` : 'Insufficient real history'} tone="mint" />
        <MlMetric icon={<Droplets />} title="Predicted buffalo milk" value={forecastReady ? `${number(data.forecast?.buffalo_litres)} L` : '—'} note={forecastReady ? `For ${data.forecast.forecast_date}` : 'Insufficient real history'} tone="blue" />
        <MlMetric icon={<Milk />} title="Total farm requirement" value={forecastReady ? `${number(data.forecast?.farm_total_litres)} L` : '—'} note={forecastReady ? `For ${data.forecast.forecast_date}` : 'No prediction generated'} tone="amber" />
        <MlMetric icon={<BarChart3 />} title="Model readiness" value={data.model?.status === 'ready' ? 'Ready' : 'Needs data'} note={data.model?.reason || 'Training status'} tone="blue" />
        <MlMetric icon={<Activity />} title="Validation WAPE" value={data.metrics?.wape == null ? '—' : `${number(data.metrics.wape, 2)}%`} note={data.metrics?.label || 'Not calculated'} tone="amber" />
      </div>
      <div className="ml-grid">
        <article className="panel ml-chart"><div className="panel-head"><div><h3>Recorded farm demand</h3><p>Saved cow and buffalo milk delivery totals</p></div><select aria-label="Trend period" value={trendMode} onChange={event => setTrendMode(event.target.value as 'daily' | 'weekly' | 'monthly')}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></div><div className="trend-bars">{trend.slice(-30).map((row: any) => { const total = Number(row.cow_litres || 0) + Number(row.buffalo_litres || 0); return <div className="trend-day" key={row.date}><div className="trend-column"><i className="cow" style={{ height: `${Math.max(2, Number(row.cow_litres || 0) / maximum * 100)}%` }} /><i className="buffalo" style={{ height: `${Math.max(2, Number(row.buffalo_litres || 0) / maximum * 100)}%` }} /></div><b>{number(total, 0)}L</b><small>{String(row.date).slice(5)}</small></div>; })}</div><div className="chart-legend"><span><i className="cow" /> Cow milk</span><span><i className="buffalo" /> Buffalo milk</span></div></article>
        <article className="panel ml-forecast-card"><div className="panel-head"><div><h3>Forecast output</h3><p>{forecastReady ? `Customer and farm estimates for ${data.forecast.forecast_date}` : 'A prediction will appear when the saved history supports chronological validation.'}</p></div></div>{forecastReady ? <div className="forecast-split"><div><span>Cow milk</span><b>{number(data.forecast?.cow_litres)} L</b></div><div><span>Buffalo milk</span><b>{number(data.forecast?.buffalo_litres)} L</b></div><div><span>Total milk</span><b>{number(data.forecast?.farm_total_litres)} L</b></div></div> : <p className="ml-empty">No prediction generated. {data.model?.reason || 'More complete real delivery history is needed.'}</p>}<div className="ml-note"><AlertCircle size={16} /> <span>{forecastReady ? 'Forecasts are decision support only; verify quantities before planning supply.' : 'Recorded trends are actual saved deliveries. No estimate is presented as a model prediction.'}</span></div></article>
      </div>
      <article className="panel ml-customers"><div className="panel-head"><div><h3>Customer-level next-day predictions</h3><p>Individual customer estimates are summed into the farm totals above.</p></div>{forecastReady && <select value={selectedCustomer} onChange={event => setSelectedCustomer(event.target.value)} aria-label="Filter forecast by customer"><option value="all">All customers</option>{data.forecast.customers.map((row: any) => <option key={row.customer_id} value={row.customer_id}>{row.customer_id}</option>)}</select>}</div>{forecastReady && customerRows.length ? <div className="table-wrap"><table><thead><tr><th>Customer ID</th><th>Cow milk</th><th>Buffalo milk</th><th>Total</th></tr></thead><tbody>{customerRows.map((customer: any) => <tr key={customer.customer_id}><td><b>{customer.customer_id}</b></td><td>{number(customer.cow_litres)} L</td><td>{number(customer.buffalo_litres)} L</td><td><b>{number(customer.total_litres)} L</b></td></tr>)}</tbody></table></div> : <p className="ml-empty">Customer forecasts will appear after enough consecutive real delivery days are available.</p>}</article>
      <article className="panel ml-customers"><div className="panel-head"><div><h3>Prediction history and actual deliveries</h3><p>Actual values appear only after deliveries for a forecast date have been saved.</p></div></div>{history.length ? <div className="table-wrap"><table><thead><tr><th>Forecast date</th><th>Customer</th><th>Predicted cow</th><th>Actual cow</th><th>Predicted buffalo</th><th>Actual buffalo</th></tr></thead><tbody>{history.map((row: any, index: number) => <tr key={`${row.run_id}-${row.customer_id}-${index}`}><td>{String(row.forecast_date).slice(0, 10)}</td><td><b>{row.customer_name || row.customer_id}</b></td><td>{number(row.predicted_cow_litres)} L</td><td>{row.actual_cow_litres == null ? '—' : `${number(row.actual_cow_litres)} L`}</td><td>{number(row.predicted_buffalo_litres)} L</td><td>{row.actual_buffalo_litres == null ? '—' : `${number(row.actual_buffalo_litres)} L`}</td></tr>)}</tbody></table></div> : <p className="ml-empty">Prediction history will appear after the model is ready and creates its first forecast.</p>}</article>
      <article className="panel ml-method"><h3>Model and evaluation details</h3><div><span><b>Algorithm</b>{data.model?.algorithm || 'Multi-output Random Forest Regressor'}</span><span><b>Features</b>{data.model?.features || 'Previous 7 dated delivery days, milk type, and weekday'}</span><span><b>Metrics</b>{data.metrics?.mae == null ? 'MAE, RMSE and WAPE will appear after validation' : `MAE ${number(data.metrics.mae, 2)} L • RMSE ${number(data.metrics.rmse, 2)} L • WAPE ${number(data.metrics.wape, 2)}%`}</span></div></article>
    </>}
  </section>;
}

function MlMetric({ icon, title, value, note, tone = '' }: any) { return <article className={`metric ${tone}`}><span className="metric-icon">{icon}</span><small>{title}</small><strong>{value}</strong><em>{note}</em></article>; }
