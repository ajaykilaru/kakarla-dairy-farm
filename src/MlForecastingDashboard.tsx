import { useEffect, useState } from 'react';
import { Activity, AlertCircle, BarChart3, BrainCircuit, CalendarDays, RefreshCw, TrendingUp } from 'lucide-react';

type Props = { token: string; api: (path: string, token: string, init?: RequestInit) => Promise<any> };
const number = (value: any, digits = 1) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: digits });

export function MlForecastingDashboard({ token, api }: Props) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = async () => { setLoading(true); setError(''); try { setData(await api('/ml/summary', token)); } catch (err: any) { setError(err.message || 'ML service is unavailable.'); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);
  const trend = data?.daily_trend || [];
  const maximum = Math.max(1, ...trend.map((row: any) => Number(row.cow_litres || 0) + Number(row.buffalo_litres || 0)));
  return <section className="ml-dashboard">
    <div className="ml-hero"><div><span className="eyebrow"><BrainCircuit size={15} /> SEPARATE ML SERVICE</span><h2>Milk demand forecasting</h2><p>Customer delivery history is analysed by an isolated FastAPI and scikit-learn service. It never changes delivery or billing records.</p></div><button className="btn secondary" onClick={load} disabled={loading}><RefreshCw size={15} /> Refresh data</button></div>
    {loading && <div className="panel"><p>Loading ML metrics…</p></div>}
    {error && <div className="ml-error"><AlertCircle size={19} /><div><b>Forecast service needs attention</b><p>{error}</p><small>Start the separate service with <code>python -m uvicorn main:app --app-dir ml_service --port 8001</code>.</small></div></div>}
    {data && <>
      <div className="metrics-grid metrics-grid--compact ml-metrics">
        <MlMetric icon={<CalendarDays />} title="Data coverage" value={`${data.dataset?.days || 0} days`} note={`${data.dataset?.records || 0} delivery records`} />
        <MlMetric icon={<TrendingUp />} title="Next-day demand" value={`${number(data.forecast?.farm_total_litres)} L`} note={data.forecast?.forecast_date ? `Forecast for ${data.forecast.forecast_date}` : 'Forecast unavailable'} tone="mint" />
        <MlMetric icon={<BarChart3 />} title="Model readiness" value={data.model?.status === 'ready' ? 'Ready' : 'Needs data'} note={data.model?.reason || 'Training status'} tone="blue" />
        <MlMetric icon={<Activity />} title="Validation WAPE" value={data.metrics?.wape == null ? '—' : `${number(data.metrics.wape, 2)}%`} note={data.metrics?.label || 'Not calculated'} tone="amber" />
      </div>
      <div className="ml-grid">
        <article className="panel ml-chart"><div className="panel-head"><div><h3>Recorded farm demand</h3><p>Cow and buffalo milk litres by delivery date</p></div></div><div className="trend-bars">{trend.map((row: any) => { const total = Number(row.cow_litres || 0) + Number(row.buffalo_litres || 0); return <div className="trend-day" key={row.date}><div className="trend-column"><i className="cow" style={{ height: `${Math.max(2, Number(row.cow_litres || 0) / maximum * 100)}%` }} /><i className="buffalo" style={{ height: `${Math.max(2, Number(row.buffalo_litres || 0) / maximum * 100)}%` }} /></div><b>{number(total, 0)}L</b><small>{String(row.date).slice(5)}</small></div>; })}</div><div className="chart-legend"><span><i className="cow" /> Cow milk</span><span><i className="buffalo" /> Buffalo milk</span></div></article>
        <article className="panel ml-forecast-card"><div className="panel-head"><div><h3>Forecast output</h3><p>Farm aggregate prediction from the trained model</p></div></div><div className="forecast-split"><div><span>Cow milk</span><b>{number(data.forecast?.cow_litres)} L</b></div><div><span>Buffalo milk</span><b>{number(data.forecast?.buffalo_litres)} L</b></div></div><div className="ml-note"><AlertCircle size={16} /> <span>{data.model?.status === 'ready' ? 'Forecasts are decision support only; verify quantities before planning supply.' : 'The dashboard shows real recorded trends. Forecast accuracy appears only after sufficient dated customer history is available.'}</span></div></article>
      </div>
      <article className="panel ml-method"><h3>Model and evaluation details</h3><div><span><b>Algorithm</b>{data.model?.algorithm || 'Multi-output Random Forest Regressor'}</span><span><b>Features</b>{data.model?.features || 'Previous 7 dated delivery days, milk type, and weekday'}</span><span><b>Metrics</b>{data.metrics?.mae == null ? 'MAE, RMSE and WAPE will appear after validation' : `MAE ${number(data.metrics.mae, 2)} L • RMSE ${number(data.metrics.rmse, 2)} L • WAPE ${number(data.metrics.wape, 2)}%`}</span></div></article>
    </>}
  </section>;
}

function MlMetric({ icon, title, value, note, tone = '' }: any) { return <article className={`metric ${tone}`}><span className="metric-icon">{icon}</span><small>{title}</small><strong>{value}</strong><em>{note}</em></article>; }
