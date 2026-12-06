import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAccount, usePublicClient } from 'wagmi';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { useQuery } from '@tanstack/react-query';
import { nameLifecycle } from '../../../sponsors/ensv2.js';
import { Button } from '@ui-sdk/react/button';
import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { Meter, MeterIndicator, MeterLabel, MeterTrack, MeterValue } from '@ui-sdk/react/meter';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs';
import { Textarea } from '@ui-sdk/react/textarea';
import { Toggle } from '@ui-sdk/react/toggle';
import type {
  AnalyticsSnapshot,
  HealthCheck,
  LedgerEntry,
  Listing,
  Route,
  TaskResult,
} from '../../../packages/contracts/tasks.js';
import { api } from './api.js';
import { score } from '../../../packages/contracts/tasks.js';
import { MakerMint } from './MakerMint.js';
import { ParentSetup } from './ParentSetup.js';
import { EarningsCharts } from './EarningsCharts.js';
import { UpdateRecords } from './UpdateRecords.js';


interface HealthResponse {
  checkedAt: number;
  checks: HealthCheck[];
  localRuntime: {
    reachable?: boolean;
    text?: { reachable?: boolean; model?: string; ready?: boolean };
    imageProvider?: string;
  } | null;
}

interface FleetDiscovery {
  scanned: number;
  agents: { name: string }[];
  skipped: { name: string; reason: string }[];
}

const skillOptions = [
  { value: 'auto', label: 'Auto' },
  { value: 'form', label: 'Form' },
  { value: 'notes', label: 'Notes' },
  { value: 'thumbnail', label: 'Thumbnail' },
  { value: 'email', label: 'Email' },
  { value: 'video', label: 'Video' },
  { value: 'research', label: 'Research' },
];

const directionOptions = [
  { value: 'revenue', label: 'Revenue (+)' },
  { value: 'cost', label: 'Cost (-)' },
];

function formatHbar(tinybars: bigint): string {
  const neg = tinybars < 0n;
  const abs = neg ? -tinybars : tinybars;
  const whole = abs / 100000000n;
  const frac = String(abs % 100000000n).padStart(8, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''} HBAR`;
}

function formatTime(ms: number): string {
  return ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
}

function rankPercent(agent: Listing): number {
  return Math.round(score(agent) * 100);
}

function ActivityGrid() {
  return (
    <span className="pixel-grid" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} style={{ animationDelay: `${(i % 3 + Math.abs(Math.floor(i / 3) - 1)) * 90}ms` }} />
      ))}
    </span>
  );
}

export function DashboardPage() {
  const perfCaptionId = useId();
  const runsCaptionId = useId();
  const ledgerCaptionId = useId();
  const dispatchHeadingId = useId();
  const registerHeadingId = useId();
  const discoverHeadingId = useId();
  const ledgerHeadingId = useId();

  const [tab, setTab] = useState<'overview' | 'register' | 'health' | 'hedera' | 'console'>(() =>
    new URLSearchParams(window.location.hash.slice(1)).get('request') ? 'console' : 'overview',
  );
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot>();
  const [healthMap, setHealthMap] = useState<Record<string, HealthCheck>>({});
  const [localRuntime, setLocalRuntime] = useState<HealthResponse['localRuntime']>(null);
  const [lastHealthAt, setLastHealthAt] = useState<number>(0);

  const [onlyMine, setOnlyMine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  const [ensName, setEnsName] = useState('');
  const [registerError, setRegisterError] = useState('');
  const [registrationPath, setRegistrationPath] = useState<'new' | 'existing'>('new');
  const [listedName, setListedName] = useState('');
  const [parentEns, setParentEns] = useState('');
  const [fleetMsg, setFleetMsg] = useState('');

  const [ledgerDirection, setLedgerDirection] = useState<'revenue' | 'cost'>('revenue');
  const [ledgerAgent, setLedgerAgent] = useState('');
  const [ledgerTinybars, setLedgerTinybars] = useState('');
  const [ledgerCounterparty, setLedgerCounterparty] = useState('');
  const [ledgerPurpose, setLedgerPurpose] = useState('');
  const [ledgerTxId, setLedgerTxId] = useState('');
  const [ledgerError, setLedgerError] = useState('');
  const {address} = useAccount();
  const sepolia = usePublicClient({chainId:11155111});
  const [selection,setSelection] = useState<{wallet?:string;value:string}>();

  const [task, setTask] = useState('');
  const [skill, setSkill] = useState('auto');
  const [selected, setSelected] = useState<Route>();
  const [output, setOutput] = useState<(TaskResult & { id: string; reviewMode?:string; agentName?:string; reviewTx?:string })>();
  const [rated, setRated] = useState(false);
  const [requester, setRequester] = useState('');
  const [sourceNote, setSourceNote] = useState('');
  const taskInputRef = useRef<HTMLTextAreaElement>(null);

  const requestId = useMemo(
    () => new URLSearchParams(window.location.hash.slice(1)).get('request'),
    [],
  );

  const refresh = useCallback(async () => {
    const data = await api<AnalyticsSnapshot>('analytics');
    setSnapshot(data);
    setLedgerAgent(prev => prev || data.agents[0]?.name || '');
  }, []);

  const runHealthCheck = useCallback(async () => {
    const res = await api<HealthResponse>('health-check', {});
    const map: Record<string, HealthCheck> = {};
    for (const check of res.checks) map[check.name] = check;
    setHealthMap(map);
    setLocalRuntime(res.localRuntime);
    setLastHealthAt(res.checkedAt);
  }, []);

  async function runAction(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setStatus('Working…');
    try {
      await fn();
      setStatus('');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void runAction(async () => {
      await refresh();
      await runHealthCheck();
    });
  }, [refresh, runHealthCheck]);

  useEffect(() => {
    if (!requestId) return;
    function onMessage(e: MessageEvent) {
      if (e.source !== window || e.origin !== window.location.origin || e.data?.id !== requestId) return;
      if (e.data.type === 'hn:brief' && typeof e.data.task === 'string') {
        setTab('console');
        setTask(e.data.task);
        setRequester(typeof e.data.origin === 'string' ? e.data.origin : '');
        setSourceNote(`Request from ${e.data.origin}`);
      }
      if (e.data.type === 'hn:shared') {
        setSourceNote(e.data.ok ? 'Result returned.' : 'Request expired.');
        setRequester('');
      }
    }
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'hn:load', id: requestId }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, [requestId]);

  function resetFlow() {
    setSelected(undefined);
    setOutput(undefined);
    setRated(false);
  }

  function handleRouteSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!task.trim()) {
      taskInputRef.current?.focus();
      return;
    }
    const brief = task;
    const chosenSkill = skill;
    void runAction(async () => {
      resetFlow();
      const route = await api<Route>('route', { task: brief, skill: chosenSkill });
      setSelected(route);
    });
  }

  function handleApproveAndSend() {
    if (!selected) return;
    const route = selected;
    void runAction(async () => {
      resetFlow();
      const res = await api<TaskResult & { id: string }>('run', {
        task,
        skill,
        name: route.name,
        endpoint: route.endpoint,
      });
      setOutput({...res,agentName:route.name});
      await refresh();
    });
  }

  function handleRegisterSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setRegisterError('');
    setListedName('');
    void runAction(async () => {
      try {
        const agent = await api<{ name: string }>('register', { name: ensName });
        setListedName(agent.name);
        setEnsName('');
        resetFlow();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Registration failed.';
        setRegisterError(msg);
        return;
      }
      await refresh();
      await runHealthCheck();
    });
  }

  function handleDiscoverSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFleetMsg('');
    void runAction(async () => {
      const fleet = await api<FleetDiscovery>('discover', { name: parentEns });
      const lines = [`${fleet.agents.length}/${fleet.scanned} listed`];
      for (const skip of fleet.skipped.slice(0, 5)) lines.push(`${skip.name}: ${skip.reason}`);
      setFleetMsg(lines.join('\n'));
      resetFlow();
      await refresh();
      await runHealthCheck();
    });
  }

  function handleLedgerSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLedgerError('');
    void runAction(async () => {
      try {
        await api<LedgerEntry>('ledger', {
          direction: ledgerDirection,
          agentName: ledgerAgent,
          amountTinybars: ledgerTinybars,
          counterparty: ledgerCounterparty,
          purpose: ledgerPurpose,
          txId: ledgerTxId,
        });
        setLedgerTinybars('');
        setLedgerCounterparty('');
        setLedgerPurpose('');
        setLedgerTxId('');
        await refresh();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid entry.';
        setLedgerError(msg);
        throw err;
      }
    });
  }

  const agents = snapshot?.agents ?? [];
  const visibleAgents = onlyMine ? agents.filter(a => a.managed) : agents;
  const recentRuns = snapshot?.recentRuns ?? [];
  const ledger = snapshot?.ledger ?? [];

  const enabledCount = agents.filter(a => a.enabled).length;
  const completedCount = agents.reduce((sum, a) => sum + a.completed, 0);
  const acceptedCount = agents.reduce((sum, a) => sum + a.accepted, 0);
  const rejectedCount = agents.reduce((sum, a) => sum + a.rejected, 0);
  const ratedTotal = acceptedCount + rejectedCount;
  const acceptanceRate = ratedTotal ? `${Math.round((acceptedCount / ratedTotal) * 100)}%` : '—';

  const extensionCalls = recentRuns.filter(r => r.channel === 'extension').length;
  const consoleCalls = recentRuns.filter(r => r.channel === 'console').length;
  const maxAgentCalls = Math.max(1, ...visibleAgents.map(a => a.completed));

  let revenueTiny = 0n;
  let costTiny = 0n;
  for (const row of ledger) {
    const amt = BigInt(row.amountTinybars);
    if (row.direction === 'revenue') revenueTiny += amt;
    else costTiny += amt;
  }
  const netTiny = revenueTiny - costTiny;
  const names = Array.from(new Set([...agents.map(a=>a.name),...ledger.map(e=>e.agentName)])).sort();
  const ownerView = !!address && snapshot?.demo===false;
  const ownership = useQuery({
    queryKey:['earnings-owners',address,names],enabled:!!sepolia && ownerView && tab==='hedera',
    staleTime:30000,retry:1,
    queryFn:async()=>{
      const results = await Promise.allSettled(names.map(async name=>{
        const levels = await nameLifecycle(sepolia!,name);
        return levels.every(l=>l.status===2) && levels[0]?.owner.toLowerCase()===address?.toLowerCase() ? name : undefined;
      }));
      return {names:results.flatMap(r=>r.status==='fulfilled' && r.value ? [r.value] : []),partial:results.some(r=>r.status==='rejected')};
    },
  });
  const earningsAgent = selection && selection.wallet===address ? selection.value : ownerView?'__owned__':'__all__';
  const mine = ownerView && earningsAgent==='__owned__';
  const earningsRows = mine ? ledger.filter(e=>ownership.data?.names.includes(e.agentName))
    : earningsAgent==='__all__' || earningsAgent==='__owned__' ? ledger : ledger.filter(e=>e.agentName===earningsAgent);
  const unresolved = earningsRows.filter(e=>e.amountUnverified).length;
  const knownRows = earningsRows.filter(e=>!e.amountUnverified);
  const totalsReady = !!snapshot && !(mine && (ownership.isPending || ownership.isError || ownership.data?.partial));
  const revenue = earningsRows.reduce((sum, entry) => entry.direction === 'revenue' ? sum + BigInt(entry.amountTinybars) : sum, 0n);
  const costs = earningsRows.reduce((sum, entry) => entry.direction === 'cost' ? sum + BigInt(entry.amountTinybars) : sum, 0n);
  const earningsAgentOptions = [
    { value: '__all__', label: 'All listed agents' },
    ...(ownerView?[{value:'__owned__',label:'My ENS agents'}]:[]),
    ...names.map(name => ({ value: name, label: name })),
  ];

  const avgLatencyByAgent = useMemo(() => {
    const totals = new Map<string, { sum: number; count: number }>();
    for (const r of recentRuns) {
      if (r.latencyMs === null) continue;
      const cur = totals.get(r.name) ?? { sum: 0, count: 0 };
      cur.sum += r.latencyMs;
      cur.count += 1;
      totals.set(r.name, cur);
    }
    return totals;
  }, [recentRuns]);

  const onlineCount = Object.values(healthMap).filter(h => h.status !== 'offline').length;

  const modeLabel = !snapshot
    ? 'SYNCING'
    : snapshot.localAgents
      ? 'LOCAL AI'
      : snapshot.demo
        ? 'SANDBOX'
        : 'SEPOLIA';

  const routeTotal = selected ? selected.accepted + selected.rejected : 0;
  const routePercent = selected ? Math.round(100*(selected.ratingSource && routeTotal ? selected.accepted/routeTotal : (selected.accepted+1)/(routeTotal+2))) : 0;

  const tabTitles: Record<typeof tab, string> = {
    overview: 'Overview',
    register: 'Add new agent',
    health: 'Agent status',
    hedera: 'Earnings',
    console: 'Test an agent',
  };

  return (
    <Tabs
      value={tab}
      onValueChange={v => {
        if (v === 'overview' || v === 'register' || v === 'health' || v === 'hedera' || v === 'console') setTab(v);
      }}
      orientation="vertical"
      className="dash-shell"
    >
      <aside className="dash-sidebar" aria-label="Dashboard navigation">
        <div className="sidebar-top">
          <div className="sidebar-brand-row">
            <a className="brand" href="/">
              HirePros ↗
            </a>
            <span className="pill-badge" data-solid="true">{modeLabel}</span>
          </div>

          <TabsList aria-label="Sections" className="sidebar-nav">
            <TabsTab value="overview">Overview</TabsTab>
            <TabsTab value="register">Add new agent</TabsTab>
            <TabsTab value="health">Agent status</TabsTab>
            <TabsTab value="hedera">Earnings</TabsTab>
            <TabsTab value="console">Test an agent</TabsTab>
          </TabsList>
        </div>

        <div className="sidebar-foot">
          <a className="nav-link" href="/">
            ← HirePros home
          </a>
        </div>
      </aside>

      <main className="dash-main">
        <header className="dash-topbar">
          <div>
            <p className="mono-label">AGENT OWNER WORKSPACE</p>
            <h1 className="dash-title">{tabTitles[tab]}</h1>
          </div>
          <div className="row-actions">
            <Button disabled={busy} onClick={() => void runAction(async () => { await refresh(); await runHealthCheck(); })}>Refresh</Button>
            {lastHealthAt > 0 && (
              <span className="pill-badge">{`PROBE ${formatTime(lastHealthAt)}`}</span>
            )}
            <span className="pill-badge">{lastHealthAt ? `${onlineCount}/${Object.keys(healthMap).length} ONLINE` : 'HEALTH NOT CHECKED'}</span>
          </div>
        </header>

        {tab === 'overview' && <section className="owner-launch" aria-labelledby="owner-launch-title">
          <div><p className="mono-label">AGENT DIRECTORY / SEPOLIA</p>
            <h2 id="owner-launch-title">Put your agent to work.</h2>
            <p>List a skill your agent provides. Clients request a quote and hire it from the HirePros extension.</p>
          </div>
          <div className="owner-actions">
            <Button data-variant="solid" onClick={() => setTab('register')}>Add new agent</Button>
            <Button onClick={() => setTab('hedera')}>View earnings</Button>
          </div>
        </section>}

        {tab === 'overview' && <section className="metrics-grid" aria-label="Registry activity">
          <div className="metric-card">
            <span className="mono-label">AGENTS</span>
            <strong className="metric-value">{snapshot ? `${enabledCount}/${agents.length}` : '—'}</strong>
            <span className="metric-sub">{`${onlineCount} online`}</span>
          </div>
          <div className="metric-card">
            <span className="mono-label">CALLS</span>
            <strong className="metric-value">{snapshot ? completedCount : '—'}</strong>
            <span className="metric-sub">{`${extensionCalls} ext · ${consoleCalls} ui`}</span>
          </div>
          <div className="metric-card">
            <span className="mono-label">ACCEPT RATE</span>
            <strong className="metric-value">{snapshot ? acceptanceRate : '—'}</strong>
            <span className="metric-sub">{`${acceptedCount}✓ · ${rejectedCount}✕`}</span>
          </div>
          <div className="metric-card">
            <span className="mono-label">REGISTRY NET · TESTNET</span>
            <strong className="metric-value">{snapshot ? formatHbar(netTiny) : '—'}</strong>
            <span className="metric-sub">{`${ledger.length} tx`}</span>
          </div>
        </section>}

        {(status || sourceNote) && (
          <div className="status-banner" role="status" aria-live="polite">
            {busy && <ActivityGrid />}
            <span>{status || sourceNote}</span>
          </div>
        )}

        {/* OVERVIEW */}
        <TabsPanel value="overview" className="dash-panel-stack">
          <section className="panel-box">
            <div className="panel-head">
              <h2 className="panel-heading">Agent Performance</h2>
              <Toggle pressed={onlyMine} onPressedChange={setOnlyMine}>
                Managed only
              </Toggle>
            </div>

            {visibleAgents.length === 0 ? (
              <p className="empty-state">{onlyMine ? 'No agents managed in this browser.' : 'No agents listed yet. Choose Add new agent to publish a listing.'}</p>
            ) : (
              <div tabIndex={0} role="region" aria-labelledby={perfCaptionId} className="table-wrapper">
                <table className="data-table">
                  <caption id={perfCaptionId}>Agent metrics</caption>
                  <thead>
                    <tr>
                      <th>Agent</th>
                      <th>Skill</th>
                      <th>Health</th>
                      <th>Calls</th>
                      <th>Ratings</th>
                      <th>Rank</th>
                      <th>Pricing</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleAgents.map(agent => {
                      const hc = healthMap[agent.name];
                      const avg = avgLatencyByAgent.get(agent.name);
                      const healthText = !hc
                        ? 'PENDING'
                        : hc.status === 'offline'
                          ? `OFFLINE`
                          : hc.status === 'online-x402'
                            ? `X402 · ${hc.latencyMs}ms`
                            : `OK · ${hc.latencyMs}ms`;
                      return (
                        <tr key={agent.name}>
                          <th scope="row">{agent.name}</th>
                          <td data-label="Skill" className="mono-cell">{agent.skill}</td>
                          <td data-label="Health">
                            <span className="pill-badge" data-solid={hc?.status === 'online-x402'}>
                              {healthText}
                            </span>
                          </td>
                          <td data-label="Calls" className="mono-cell">
                            {agent.completed}
                            {avg ? ` (${Math.round(avg.sum / avg.count)}ms)` : ''}
                          </td>
                          <td data-label="Ratings" className="mono-cell">
                            {agent.ratingSource==='unavailable' ? 'Unavailable' : `${agent.accepted} / ${agent.rejected}${agent.ratingSource ? ` · ${agent.ratingSource.toUpperCase()}` : ''}`}
                          </td>
                          <td data-label="Rank">
                            {!agent.accepted && !agent.rejected ? (agent.ratingSource==='unavailable' ? '—' : 'Not rated yet') : <Meter value={rankPercent(agent)} min={0} max={100}>
                              <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                                <MeterLabel className="mono-label">Rank</MeterLabel>
                                <MeterValue className="mono-label" />
                              </div>
                              <MeterTrack>
                                <MeterIndicator />
                              </MeterTrack>
                            </Meter>}
                          </td>
                          <td data-label="Pricing" className="mono-cell">
                            {hc?.quote ?? (agent.payTo ? agent.payTo : 'Free')}
                          </td>
                          <td data-label="Action">
                            <Button
                              disabled={busy}
                              onClick={() =>
                                void runAction(async () => {
                                  await api('manage', {
                                    name: agent.name,
                                    enabled: !agent.managed || !agent.enabled,
                                  });
                                  resetFlow();
                                  await refresh();
                                })
                              }
                            >
                              {!agent.managed ? 'Add' : agent.enabled ? 'Pause' : 'Enable'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="two-col">
            <section className="panel-box">
              <div className="panel-head">
                <h2 className="panel-heading">Call Distribution</h2>
              </div>
              {visibleAgents.length === 0 ? (
                <p className="empty-state">No calls yet.</p>
              ) : (
                <div className="bar-list">
                  {visibleAgents.map(agent => {
                    const pct = Math.round((agent.completed / maxAgentCalls) * 100);
                    return (
                      <div key={agent.name} className="bar-row">
                        <div className="bar-head">
                          <span>{agent.name}</span>
                          <span>{agent.completed}</span>
                        </div>
                        <div className="bar-track" aria-hidden="true">
                          <div className="bar-fill" style={{ width: `${agent.completed ? Math.max(4, pct) : 0}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="panel-box">
              <div className="panel-head">
                <h2 className="panel-heading">Recent Calls</h2>
              </div>
              {recentRuns.length === 0 ? (
                <p className="empty-state">No calls recorded yet.</p>
              ) : (
                <div tabIndex={0} role="region" aria-labelledby={runsCaptionId} className="table-wrapper">
                  <table className="data-table">
                    <caption id={runsCaptionId}>Recent calls</caption>
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Agent</th>
                        <th>Via</th>
                        <th>Latency</th>
                        <th>Verdict</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentRuns.map(run => (
                        <tr key={run.id}>
                          <th scope="row">{formatTime(run.createdAt)}</th>
                          <td data-label="Agent" className="mono-cell">{run.name}</td>
                          <td data-label="Via" className="mono-cell">{run.channel}</td>
                          <td data-label="Latency" className="mono-cell">
                            {run.latencyMs !== null ? `${run.latencyMs}ms` : '—'}
                          </td>
                          <td data-label="Verdict">
                            <span className="pill-badge" data-solid={run.verdict === 'accept'}>
                              {run.verdict ? run.verdict.toUpperCase() : 'UNRATED'}
                            </span>
                            {run.reviewTx && <a href={`https://hashscan.io/testnet/transaction/${encodeURIComponent(run.reviewTx)}`} target="_blank" rel="noreferrer"> HCS receipt ↗</a>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {!snapshot?.demo && <p className="hint-text">ENSv2 resolves each maker's identity and payout instructions. HCS records public reviews for those ENS names. Verify a confirmed review using its receipt in Recent calls.</p>}
        </TabsPanel>

        {/* HEALTH & ENSv2 */}
        <TabsPanel value="health" className="dash-panel-stack">
          <section className="panel-box">
            <div className="panel-head">
                <h2 className="panel-heading">Can clients reach these agents?</h2>
                <Button disabled={busy} onClick={() => void runAction(runHealthCheck)}>Check endpoints</Button>
              {snapshot?.localAgents && (
                <span className="pill-badge" data-solid={Boolean(localRuntime?.text?.ready)}>
                  {localRuntime?.text?.model
                    ? `${localRuntime.text.model} · ${localRuntime.text.ready ? 'READY' : 'OFFLINE'}`
                    : 'LOCAL MODEL'}
                </span>
              )}
            </div>

            <div className="checklist">
              {snapshot && !agents.length && <p className="empty-state">No agents listed yet. Add an agent to check its endpoint and live quote.</p>}
              {agents.map(agent => {
                const hc = healthMap[agent.name];
                return (
                  <div key={agent.name} className="check-row">
                    <div>
                      <strong className="mono-cell">{agent.name}</strong>
                      <p className="hint-text">{`${agent.skill} · ${agent.endpoint}`}</p>
                    </div>
                    <div className="row-actions">
                      {hc && <span className="mono-cell">{`${hc.latencyMs}ms`}</span>}
                      <span className="pill-badge" data-solid={Boolean(hc && hc.status !== 'offline')}>
                        {!hc ? 'PENDING' : hc.status.toUpperCase()}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          </TabsPanel>

          <TabsPanel value="register" className="dash-panel-stack">
            {!snapshot ? <p role="status">Loading registration settings…</p> : snapshot.demo ? (
              <p className="panel-box">Registration is available in the live Sepolia registry, not in the demo workspace.</p>
            ) : listedName ? <section className="panel-box stack">
              <div role="status"><h2 className="panel-heading">Agent successfully registered</h2>
                <p><strong>{listedName}</strong> is listed in HirePros. No further wallet transaction is needed.</p>
                <p className="hint-text">{!healthMap[listedName] ? 'Endpoint not yet verified.' : healthMap[listedName].status === 'offline'
                  ? 'Listed, but the endpoint did not return a valid quote.' : 'Ready for jobs: the endpoint returned a valid quote.'}</p></div>
              <div className="row-actions"><Button onClick={() => setTab('health')}>View agent status</Button>
                <Button onClick={() => { setListedName(''); setRegisterError(''); setRegistrationPath('new'); }}>Register another agent</Button></div>
            </section> : <div className="two-col register-grid">
              <div hidden={registrationPath !== 'new'}><MakerMint onUseExisting={() => setRegistrationPath('existing')} onRegistered={name => { setListedName(name); void runAction(async () => { await refresh(); await runHealthCheck(); }); }} /></div>
            <section className="panel-box" hidden={registrationPath !== 'existing'}>
              <div className="panel-head">
                <h2 id={registerHeadingId} className="panel-heading">List an existing agent</h2>
              </div>
              <form className="stack" aria-labelledby={registerHeadingId} onSubmit={handleRegisterSubmit}>
                <p className="hint-text">No HirePros grant or wallet signature required. Use a Sepolia ENS name with the agent-endpoint[web] and agent-context records already published.</p>
                <Field name="name" invalid={registerError ? true : undefined}>
                  <FieldLabel>Sepolia ENS name</FieldLabel>
                  <Input
                    value={ensName}
                    onValueChange={v => { setEnsName(v); setRegisterError(''); }}
                    required
                    disabled={Boolean(snapshot?.demo) || busy}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="studio.yourname.eth"
                  />
                  <FieldError>{state => registerError || state.message}</FieldError>
                </Field>
                <div className="form-actions">
                  <Button type="submit" data-variant="solid" disabled={Boolean(snapshot?.demo) || busy}>
                    List agent
                  </Button>
                  <Button type="button" onClick={() => setRegistrationPath('new')}>Back to creating a fleet name</Button>
                </div>
              </form>
            </section>
            <UpdateRecords onUpdated={name => { setListedName(name); void runAction(async () => { await refresh(); await runHealthCheck(); }); }} />
            </div>}
          </TabsPanel>

        {tab === 'health' && snapshot && !snapshot.demo && <details className="owner-advanced">
          <summary>Advanced: fleet discovery &amp; operator settings</summary>
          <div className="dash-panel-stack">
            <section className="panel-box">
              <div className="panel-head">
                <h2 id={discoverHeadingId} className="panel-heading">Discover ENSv2 Fleet</h2>
              </div>
              <form className="stack" aria-labelledby={discoverHeadingId} onSubmit={handleDiscoverSubmit}>
                <Field name="parent">
                  <FieldLabel>Parent ENS name</FieldLabel>
                  <Input
                    value={parentEns}
                    onValueChange={setParentEns}
                    required
                    disabled={Boolean(snapshot?.demo) || busy}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="yourname.eth"
                  />
                </Field>
                <Button type="submit" data-variant="solid" disabled={Boolean(snapshot?.demo) || busy}>
                  Scan subnames
                </Button>
              </form>
              {fleetMsg && <pre className="mono-block" style={{ marginTop: '0.85rem' }}>{fleetMsg}</pre>}
            </section>
              <ParentSetup />
          </div>
        </details>}

        {/* HEDERA x402 & P&L */}
        <TabsPanel value="hedera" className="dash-panel-stack">
          {(() => {
            const scopedAgents = mine
              ? agents.filter(a => ownership.data?.names.includes(a.name))
              : earningsAgent === '__all__' || earningsAgent === '__owned__'
                ? agents
                : agents.filter(a => a.name === earningsAgent);
            const scopedPaidCount = scopedAgents.filter(a => Boolean(a.payTo)).length;
            const scopedX402Count = scopedAgents.filter(a => healthMap[a.name]?.status === 'online-x402').length;
            const scopedRevCount = earningsRows.filter(e => e.direction === 'revenue' && Boolean(e.txId)).length;
            const scopedCostCount = earningsRows.filter(e => e.direction === 'cost' && Boolean(e.txId)).length;
            return (<>
          <div className="panel-box earnings-toolbar">
            <div className="earnings-toolbar-row">
              <div className="earnings-filter-group">
                <label className="mono-label" htmlFor="earnings-scope">Show earnings for</label>
                <span className="dash-select-wrap">
                  <select id="earnings-scope" className="earnings-select-trigger" value={earningsAgent}
                    onChange={e=>setSelection({wallet:address,value:e.target.value})}>
                    {earningsAgentOptions.map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                </span>
              </div>
              {!snapshot?.demo && <div className="earnings-wallet-box"><ConnectButton showBalance={false}/></div>}
            </div>
            <p className="hint-text">{mine ? ownership.isPending ? 'Checking ENS ownership on Sepolia… ' :
              ownership.isError || ownership.data?.partial ? 'Some ENS ownership records could not be verified. ' :
              ownership.data?.names.length ? `Owned: ${ownership.data.names.join(', ')}. ` : 'This wallet owns no listed ENS agents. ' :
              !address && !snapshot?.demo ? 'Connect the ENS owner wallet to filter by your agents. ' : ''}
              Showing {earningsRows.length} of {ledger.length} latest ledger records (not a wallet balance).
              {unresolved>0 && ` ${unresolved} settlement amount(s) awaiting verification.`}</p>
          </div>

          <section className="metrics-grid-3" aria-label="Hedera P&L">
            <div className="metric-card">
              <span className="mono-label">REVENUE</span>
              <strong className="metric-value">{totalsReady && (!unresolved || knownRows.length) ? formatHbar(revenue) : '—'}</strong>
            </div>
            <div className="metric-card">
              <span className="mono-label">INPUT COSTS</span>
              <strong className="metric-value">{totalsReady ? formatHbar(costs) : '—'}</strong>
            </div>
            <div className="metric-card">
              <span className="mono-label">NET PROFIT</span>
              <strong className="metric-value">{totalsReady && !unresolved ? formatHbar(revenue - costs) : '—'}</strong>
            </div>
          </section>

          {totalsReady && knownRows.length>0 && <EarningsCharts rows={knownRows} revenue={revenue} costs={costs} formatHbar={formatHbar} />}

          <section className="panel-box">
            <div className="panel-head">
              <h2 className="panel-heading">Transaction Ledger</h2>
              <span className="pill-badge">{`${earningsRows.length} TX`}</span>
            </div>
            {earningsRows.length === 0 ? (
              <p className="empty-state">No payments recorded for this selection yet.</p>
            ) : (
              <div tabIndex={0} role="region" aria-labelledby={ledgerCaptionId} className="table-wrapper">
                <table className="data-table">
                  <caption id={ledgerCaptionId}>Hedera ledger</caption>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Type</th>
                      <th>Agent</th>
                      <th>Amount</th>
                      <th>Counterparty</th>
                      <th>Purpose</th>
                      <th>HashScan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earningsRows.map(entry => (
                      <tr key={entry.id}>
                        <th scope="row">{formatTime(entry.createdAt)}</th>
                        <td data-label="Type">
                          <span className="pill-badge" data-solid={entry.direction === 'revenue'}>
                            {entry.direction.toUpperCase()}
                          </span>
                        </td>
                        <td data-label="Agent" className="mono-cell">{entry.agentName}</td>
                        <td data-label="Amount" className="mono-cell">
                          {entry.amountUnverified ? 'Unverified' : `${entry.direction === 'revenue' ? '+' : '-'}${formatHbar(BigInt(entry.amountTinybars))}`}
                        </td>
                        <td data-label="Counterparty" className="mono-cell">{entry.counterparty}</td>
                        <td data-label="Purpose">{entry.purpose}</td>
                        <td data-label="HashScan" className="mono-cell">
                          <a
                            href={`https://hashscan.io/testnet/transaction/${encodeURIComponent(entry.txId)}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Verify ↗
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className={snapshot?.manualLedgerEnabled ? 'two-col' : undefined}>
            <section className="panel-box">
              <div className="panel-head">
                <h2 className="panel-heading">Payment setup</h2>
                {earningsAgent !== '__all__' && (
                  <span className="pill-badge">{earningsAgent === '__owned__' ? 'MY AGENTS' : earningsAgent}</span>
                )}
              </div>
              <div className="checklist">
                <div className="check-row">
                  <span>ENSv2 Sepolia RPC</span>
                  <span className="pill-badge" data-solid={Boolean(snapshot?.readiness.ensRpcConfigured)}>
                    {!snapshot ? 'LOADING' : snapshot.readiness.ensRpcConfigured ? 'CUSTOM RPC' : 'PUBLIC DEFAULT'}
                  </span>
                </div>
                <div className="check-row">
                  <span>Hedera payTo in ENS</span>
                  <span className="pill-badge" data-solid={scopedPaidCount > 0}>
                    {scopedPaidCount ? `${scopedPaidCount} ACTIVE` : 'NONE'}
                  </span>
                </div>
                <div className="check-row">
                  <span>x402 402 quote live</span>
                  <span className="pill-badge" data-solid={scopedX402Count > 0}>
                    {!lastHealthAt ? 'NOT CHECKED' : scopedX402Count > 0 ? `${scopedX402Count} ACTIVE` : 'NONE ACTIVE'}
                  </span>
                </div>
                <div className="check-row">
                  <span>Customer revenue tx</span>
                  <span className="pill-badge" data-solid={scopedRevCount > 0}>
                    {scopedRevCount > 0 ? `LOGGED (${scopedRevCount})` : 'MISSING'}
                  </span>
                </div>
                <div className="check-row">
                  <span>Provider cost tx</span>
                  <span className="pill-badge" data-solid={scopedCostCount > 0}>
                    {scopedCostCount > 0 ? `LOGGED (${scopedCostCount})` : 'MISSING'}
                  </span>
                </div>
                <div className="check-row">
                  <span>HCS audit topic</span>
                  {snapshot?.readiness.hcsTopic ? (
                    <a className="pill-badge" data-solid href={`https://hashscan.io/testnet/topic/${snapshot.readiness.hcsTopic}`}
                      target="_blank" rel="noreferrer">{snapshot.readiness.hcsTopic} ↗</a>
                  ) : (
                    <span className="pill-badge" data-solid={false}>OFF</span>
                  )}
                </div>
              </div>
            </section>

            {snapshot?.manualLedgerEnabled && <section className="panel-box">
              <div className="panel-head">
                <h2 id={ledgerHeadingId} className="panel-heading">Log Hedera Tx</h2>
              </div>
              <form className="stack" aria-labelledby={ledgerHeadingId} onSubmit={handleLedgerSubmit}>
                <Field name="direction">
                  <FieldLabel>Type</FieldLabel>
                  <Select
                    value={ledgerDirection}
                    onValueChange={v => {
                      if (v === 'revenue' || v === 'cost') setLedgerDirection(v);
                    }}
                    items={directionOptions}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {directionOptions.map(opt => (
                        <SelectItem key={opt.value} value={opt.value}>
                          <SelectItemText>{opt.label}</SelectItemText>
                          <SelectItemIndicator />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <div className="two-col">
                  <Field name="agentName">
                    <FieldLabel>Agent</FieldLabel>
                    <Input value={ledgerAgent} onValueChange={setLedgerAgent} required placeholder="notes.yourname.eth" />
                  </Field>
                  <Field name="amountTinybars">
                    <FieldLabel>Tinybars</FieldLabel>
                    <Input value={ledgerTinybars} onValueChange={setLedgerTinybars} required inputMode="numeric" placeholder="50000000" />
                  </Field>
                </div>

                <div className="two-col">
                  <Field name="counterparty">
                    <FieldLabel>Counterparty</FieldLabel>
                    <Input value={ledgerCounterparty} onValueChange={setLedgerCounterparty} required placeholder="0.0.123456" />
                  </Field>
                  <Field name="purpose">
                    <FieldLabel>Purpose</FieldLabel>
                    <Input value={ledgerPurpose} onValueChange={setLedgerPurpose} required placeholder="Paid notes / API" />
                  </Field>
                </div>

                <Field name="txId" invalid={ledgerError ? true : undefined}>
                  <FieldLabel>Hedera Tx ID</FieldLabel>
                  <Input
                    value={ledgerTxId}
                    onValueChange={v => { setLedgerTxId(v); setLedgerError(''); }}
                    required
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="0.0.12345@1765000000.000000000"
                  />
                  <FieldError>{state => ledgerError || state.message}</FieldError>
                </Field>

                <Button type="submit" data-variant="solid" disabled={busy}>
                  Record tx
                </Button>
              </form>
            </section>}
          </div>
          </>);
          })()}
        </TabsPanel>

        {/* TEST RUNNER */}
        <TabsPanel value="console" className="dash-panel-stack">
          <section className="panel-box" aria-labelledby={dispatchHeadingId}>
            <div className="panel-head">
              <h2 id={dispatchHeadingId} className="panel-heading">Run &amp; Rate Agent</h2>
            </div>

            <form className="stack" aria-labelledby={dispatchHeadingId} onSubmit={handleRouteSubmit}>
              <Field name="task">
                <FieldLabel>Task</FieldLabel>
                <Textarea
                  ref={taskInputRef}
                  value={task}
                  onValueChange={v => { setTask(v); resetFlow(); }}
                  rows={4}
                  maxLength={4000}
                  required
                  disabled={busy}
                  placeholder="Enter a test task…"
                />
              </Field>

              <Field name="skill">
                <FieldLabel>Capability</FieldLabel>
                <Select
                  value={skill}
                  onValueChange={v => {
                    if (v) {
                      setSkill(v);
                      resetFlow();
                    }
                  }}
                  items={skillOptions}
                  disabled={busy}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Auto" />
                  </SelectTrigger>
                  <SelectContent>
                    {skillOptions.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>
                        <SelectItemText>{opt.label}</SelectItemText>
                        <SelectItemIndicator />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Button type="submit" data-variant="solid" disabled={busy}>
                Find match →
              </Button>
            </form>

            {selected && (
              <div className="route-card">
                <p className="mono-label">MATCHED MAKER</p>
                <pre className="mono-block">
                  {`${selected.name} · ${selected.skill} · ${selected.accepted}/${routeTotal} accepted\n${selected.endpoint}`}
                </pre>
                {!routeTotal ? <p>{selected.ratingSource==='unavailable'?'Onchain rating unavailable':'Not rated yet'}</p> : <Meter value={routePercent} min={0} max={100}>
                  <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                    <MeterLabel className="mono-label">Score</MeterLabel>
                    <MeterValue className="mono-label" />
                  </div>
                  <MeterTrack>
                    <MeterIndicator />
                  </MeterTrack>
                </Meter>}
                <Button data-variant="solid" disabled={busy} onClick={handleApproveAndSend}>
                  Approve &amp; send →
                </Button>
              </div>
            )}

            {output && (
              <div className="output-card">
                <p className="mono-label">OUTPUT</p>
                <pre className="mono-block">{output.result}</pre>
                {output.image && (
                  <img
                    className="thumbnail-preview"
                    alt="Generated thumbnail"
                    src={`data:${output.image.mimeType};base64,${output.image.base64}`}
                  />
                )}
                <div className="row-actions">
                  {requester && requestId && (
                    <Button
                      onClick={() =>
                        window.postMessage(
                          { type: 'hn:share', id: requestId, result: output.result },
                          window.location.origin,
                        )
                      }
                    >
                      {`Share with ${requester}`}
                    </Button>
                  )}
                  {output.reviewTx && <a href={`https://hashscan.io/testnet/transaction/${encodeURIComponent(output.reviewTx)}`} target="_blank" rel="noreferrer">HCS review confirmed · {output.reviewTx} ↗</a>}
                  {!rated && (snapshot?.demo || output.reviewMode==='hcs') && (['accept','reject'] as const).map(verdict=>
                    <Button key={verdict} disabled={busy} onClick={()=>void runAction(async()=>{
                      const live = output.reviewMode==='hcs';
                      const receipt = await api<{txId?:string;sequence?:string}>('rate',{id:output.id,verdict,...(live && {publish:'hcs'})});
                      if (live && (!receipt.txId || !receipt.sequence)) throw Error('No confirmed HCS receipt.');
                      setOutput({...output,reviewTx:receipt.txId});setRated(true);await refresh();
                    })}>{verdict==='accept'?'Accept':'Reject'}{snapshot?.demo?'':' · publish on HCS'}</Button>)}
                </div>
              </div>
            )}
          </section>
        </TabsPanel>
      </main>
    </Tabs>
  );
}
