import { useMemo, useState } from 'react';
import type { LedgerEntry } from '../../../packages/contracts/tasks.js';

interface Props {
  rows: LedgerEntry[];
  revenue: bigint;
  costs: bigint;
  formatHbar: (tinybars: bigint) => string;
}

interface ChartPoint {
  entry: LedgerEntry;
  hbar: number;
  signedHbar: number;
  cumulativeNetHbar: number;
  label: string;
}

function tinybarsToHbarNumber(tinybars: string | bigint): number {
  const val = typeof tinybars === 'bigint' ? tinybars : BigInt(tinybars);
  const whole = val / 100000000n;
  const frac = val % 100000000n;
  return Number(whole) + Number(frac) / 1e8;
}

function shortClock(ms: number): string {
  if (!ms) return '—';
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function fmtShortHbar(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs === 0) return '0';
  if (abs >= 100) return `${sign}${abs.toFixed(0)}`;
  if (abs >= 1) return `${sign}${abs.toFixed(2).replace(/\.?0+$/, '')}`;
  return `${sign}${abs.toFixed(4).replace(/\.?0+$/, '')}`;
}

export function EarningsCharts({ rows, revenue, costs, formatHbar }: Props) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const series = useMemo<ChartPoint[]>(() => {
    const ordered = [...rows].sort((a, b) => a.createdAt - b.createdAt).slice(-24);
    let running = 0;
    return ordered.map(entry => {
      const mag = tinybarsToHbarNumber(entry.amountTinybars);
      const signed = entry.direction === 'revenue' ? mag : -mag;
      running += signed;
      return {
        entry,
        hbar: mag,
        signedHbar: signed,
        cumulativeNetHbar: running,
        label: shortClock(entry.createdAt),
      };
    });
  }, [rows]);

  const byAgent = useMemo(() => {
    const map = new Map<string, { name: string; revenue: bigint; costs: bigint; count: number }>();
    for (const entry of rows) {
      const cur = map.get(entry.agentName) ?? { name: entry.agentName, revenue: 0n, costs: 0n, count: 0 };
      const amt = BigInt(entry.amountTinybars);
      if (entry.direction === 'revenue') cur.revenue += amt;
      else cur.costs += amt;
      cur.count += 1;
      map.set(entry.agentName, cur);
    }
    return Array.from(map.values()).sort((a, b) => {
      const va = a.revenue + a.costs;
      const vb = b.revenue + b.costs;
      return vb > va ? 1 : vb < va ? -1 : a.name.localeCompare(b.name);
    });
  }, [rows]);

  const revCount = rows.filter(r => r.direction === 'revenue').length;
  const costCount = rows.length - revCount;
  const totalVol = revenue + costs;
  const revPct = totalVol > 0n ? Number((revenue * 1000n) / totalVol) / 10 : 0;
  const costPct = totalVol > 0n ? Math.max(0, Math.round((100 - revPct) * 10) / 10) : 0;
  const marginPct = revenue > 0n ? Math.round(Number(((revenue - costs) * 100n) / revenue)) : 0;
  const avgHbarNum = rows.length ? tinybarsToHbarNumber(totalVol / BigInt(rows.length)) : 0;
  const avgLabel = rows.length ? `${fmtShortHbar(avgHbarNum)} HBAR` : '0 HBAR';

  const activePoint = series.find(p => p.entry.id === hoveredId) ?? series[series.length - 1];

  // SVG coordinate space
  const W = 680;
  const H = 230;
  const padL = 56;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = [0, ...series.flatMap(p => [p.signedHbar, p.cumulativeNetHbar])];
  const rawMax = Math.max(0.05, ...allVals);
  const rawMin = Math.min(0, ...allVals);
  const span = Math.max(0.05, rawMax - rawMin);
  const yMax = rawMax + span * 0.12;
  const yMin = rawMin < 0 ? rawMin - span * 0.12 : 0;
  const yRange = Math.max(0.05, yMax - yMin);

  const toY = (val: number) => padT + ((yMax - val) / yRange) * plotH;
  const zeroY = toY(0);
  const stepX = series.length > 0 ? plotW / series.length : plotW;
  const barW = Math.min(28, Math.max(8, stepX * 0.52));

  const polyPoints = series
    .map((p, i) => `${(padL + stepX * i + stepX / 2).toFixed(1)},${toY(p.cumulativeNetHbar).toFixed(1)}`)
    .join(' ');

  const areaPoints = series.length
    ? `${(padL + stepX / 2).toFixed(1)},${zeroY.toFixed(1)} ${polyPoints} ${(padL + stepX * (series.length - 1) + stepX / 2).toFixed(1)},${zeroY.toFixed(1)}`
    : '';

  const maxAgentTiny = byAgent.reduce((m, a) => {
    const big = a.revenue > a.costs ? a.revenue : a.costs;
    return big > m ? big : m;
  }, 1n);

  return (
    <>
      <div className="charts-grid">
        <section className="panel-box chart-card" aria-label="Cashflow and net profit over time">
          <div className="panel-head">
            <div>
              <h2 className="panel-heading">Cashflow &amp; Cumulative Net</h2>
              <p className="hint-text">
                {activePoint
                  ? `${activePoint.entry.agentName} · ${activePoint.entry.direction === 'revenue' ? '+' : '-'}${formatHbar(BigInt(activePoint.entry.amountTinybars))} (${activePoint.entry.purpose})`
                  : 'Chronological Hedera settlements across listed agents'}
              </p>
            </div>
            <div className="chart-legend">
              <span className="legend-item"><i className="legend-swatch swatch-rev" aria-hidden="true" />Revenue</span>
              <span className="legend-item"><i className="legend-swatch swatch-cost" aria-hidden="true" />Cost</span>
              <span className="legend-item"><i className="legend-swatch swatch-net" aria-hidden="true" />Net line</span>
            </div>
          </div>

          {series.length === 0 ? (
            <div className="chart-empty">
              <svg viewBox={`0 0 ${W} 140`} className="cashflow-svg" role="img" aria-label="Empty cashflow chart">
                <title>No Hedera transactions yet</title>
                <line x1={padL} y1={70} x2={W - padR} y2={70} stroke="var(--line)" strokeDasharray="4 4" />
                <text x={W / 2} y={62} textAnchor="middle" className="svg-muted">0 HBAR</text>
              </svg>
              <p className="empty-state">No Hedera payments recorded yet. Run an x402 agent or log a transaction below to plot cashflow.</p>
            </div>
          ) : (
            <div className="svg-wrap">
              <svg viewBox={`0 0 ${W} ${H}`} className="cashflow-svg" role="img" aria-label="Revenue bars, cost bars, and cumulative net HBAR line chart">
                <title>Cashflow and cumulative net P&amp;L</title>
                <defs>
                  <linearGradient id="netFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#dcf576" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#dcf576" stopOpacity="0.04" />
                  </linearGradient>
                </defs>

                {[yMax, yMax / 2, 0, ...(yMin < 0 ? [yMin] : [])].map((tick, idx) => {
                  const y = toY(tick);
                  const isZero = Math.abs(tick) < 1e-9;
                  return (
                    <g key={idx}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={W - padR}
                        y2={y}
                        stroke={isZero ? 'var(--ink)' : 'var(--line)'}
                        strokeOpacity={isZero ? 0.55 : 0.45}
                        strokeDasharray={isZero ? undefined : '3 4'}
                      />
                      <text x={padL - 8} y={y + 3} textAnchor="end" className="svg-axis">
                        {fmtShortHbar(tick)}
                      </text>
                    </g>
                  );
                })}

                <text x={padL} y={11} className="svg-unit">HBAR</text>

                {areaPoints && <polygon points={areaPoints} fill="url(#netFill)" />}

                {series.map((p, i) => {
                  const cx = padL + stepX * i + stepX / 2;
                  const valY = toY(p.signedHbar);
                  const barTop = Math.min(zeroY, valY);
                  const barH = Math.max(3, Math.abs(valY - zeroY));
                  const isRev = p.entry.direction === 'revenue';
                  const isSelected = activePoint?.entry.id === p.entry.id;
                  const showTick = series.length <= 8 || i === 0 || i === series.length - 1 || i % Math.ceil(series.length / 6) === 0;
                  return (
                    <g
                      key={p.entry.id}
                      className="svg-bar-group"
                      onMouseEnter={() => setHoveredId(p.entry.id)}
                      onFocus={() => setHoveredId(p.entry.id)}
                      tabIndex={0}
                      aria-label={`${p.entry.agentName} ${p.entry.direction} ${fmtShortHbar(p.signedHbar)} HBAR`}
                    >
                      <title>{`${p.entry.agentName}: ${isRev ? '+' : '-'}${fmtShortHbar(p.hbar)} HBAR (${p.entry.purpose})`}</title>
                      <rect
                        x={cx - barW / 2}
                        y={barTop}
                        width={barW}
                        height={barH}
                        fill={isRev ? '#dcf576' : '#f0b89e'}
                        stroke={isRev ? '#203e33' : '#7b321a'}
                        strokeWidth={isSelected ? 2 : 1.25}
                      />
                      {showTick && (
                        <text x={cx} y={H - 8} textAnchor="middle" className="svg-axis">
                          {p.label}
                        </text>
                      )}
                    </g>
                  );
                })}

                {series.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#203e33"
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={polyPoints}
                  />
                )}

                {series.map((p, i) => {
                  const cx = padL + stepX * i + stepX / 2;
                  const cy = toY(p.cumulativeNetHbar);
                  const isSelected = activePoint?.entry.id === p.entry.id;
                  return (
                    <circle
                      key={`dot-${p.entry.id}`}
                      cx={cx}
                      cy={cy}
                      r={isSelected ? 5 : 3.5}
                      fill={p.cumulativeNetHbar >= 0 ? '#dcf576' : '#c85a32'}
                      stroke="#203e33"
                      strokeWidth="2"
                      pointerEvents="none"
                    />
                  );
                })}
              </svg>
            </div>
          )}
        </section>

        <section className="panel-box chart-card" aria-label="Revenue vs cost split">
          <div className="panel-head">
            <h2 className="panel-heading">Margin &amp; Volume Split</h2>
            <span className="pill-badge" data-solid={marginPct >= 50}>{`${marginPct}% MARGIN`}</span>
          </div>

          <div className="donut-layout">
            <div
              className="split-donut"
              style={{
                background: totalVol > 0n
                  ? `conic-gradient(#203e33 0% ${revPct}%, #c85a32 ${revPct}% 100%)`
                  : 'conic-gradient(var(--line) 0% 100%)',
              }}
              aria-hidden="true"
            >
              <div className="split-donut-hole">
                <span className="mono-label">REV SHARE</span>
                <strong>{totalVol > 0n ? `${Math.round(revPct)}%` : '—'}</strong>
              </div>
            </div>

            <dl className="split-legend">
              <div className="split-row">
                <dt><i className="legend-swatch swatch-net" aria-hidden="true" />Revenue</dt>
                <dd>{`${formatHbar(revenue)} (${revPct.toFixed(0)}% · ${revCount} tx)`}</dd>
              </div>
              <div className="split-row">
                <dt><i className="legend-swatch swatch-cost-solid" aria-hidden="true" />Input costs</dt>
                <dd>{`${formatHbar(costs)} (${costPct.toFixed(0)}% · ${costCount} tx)`}</dd>
              </div>
              <div className="split-row">
                <dt>Total volume</dt>
                <dd>{formatHbar(totalVol)}</dd>
              </div>
              <div className="split-row">
                <dt>Avg settlement</dt>
                <dd>{avgLabel}</dd>
              </div>
            </dl>
          </div>
        </section>
      </div>

      <section className="panel-box" aria-label="Earnings breakdown by agent">
        <div className="panel-head">
          <h2 className="panel-heading">P&amp;L by Agent</h2>
          <span className="pill-badge">{`${byAgent.length} ACTIVE`}</span>
        </div>

        {byAgent.length === 0 ? (
          <p className="empty-state">No agent settlements recorded for this filter yet.</p>
        ) : (
          <div className="agent-pnl-list">
            {byAgent.map(item => {
              const net = item.revenue - item.costs;
              const revW = maxAgentTiny > 0n ? Number((item.revenue * 100n) / maxAgentTiny) : 0;
              const costW = maxAgentTiny > 0n ? Number((item.costs * 100n) / maxAgentTiny) : 0;
              return (
                <div key={item.name} className="agent-pnl-row">
                  <div className="agent-pnl-meta">
                    <strong className="mono-cell">{item.name}</strong>
                    <span className="hint-text">{`${item.count} tx · +${formatHbar(item.revenue)} rev / -${formatHbar(item.costs)} cost`}</span>
                  </div>
                  <div className="agent-pnl-bars" aria-hidden="true">
                    <div className="pnl-track">
                      {item.revenue > 0n && <div className="pnl-fill-rev" style={{ width: `${Math.max(4, revW)}%` }} />}
                    </div>
                    <div className="pnl-track">
                      {item.costs > 0n && <div className="pnl-fill-cost" style={{ width: `${Math.max(4, costW)}%` }} />}
                    </div>
                  </div>
                  <span className="pill-badge" data-solid={net > 0n}>
                    {`${net >= 0n ? '+' : ''}${formatHbar(net)}`}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
