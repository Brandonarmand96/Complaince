import type { UseQueryResult } from '@tanstack/react-query';
import { Component, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/lib/api';
import { useGet, useSend, useToasts, type Page, type Request } from '@/lib/data';
import { initials, tone, word, type Tone } from '@/lib/words';
import { Icon, type IconName } from './icons';

/* Text */
export function Head({ title, sub, chip, children }: { title: ReactNode; sub?: ReactNode; chip?: ReactNode; children?: ReactNode }) {
  return <header className="head"><div className="head-text"><div className="row"><h1>{title}</h1>{chip}</div>{sub ? <p className="p">{sub}</p> : null}</div>{children ? <div className="row">{children}</div> : null}</header>;
}
export function Panel({ title, action, children }: { title?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return <section className="panel">{title ? <div className="panel-head"><h2>{title}</h2>{action ? <div className="row">{action}</div> : null}</div> : null}{children}</section>;
}
export const Zone = ({ title, children }: { title?: ReactNode; children: ReactNode }) => <div className="zone">{title ? <h2>{title}</h2> : null}{children}</div>;
export const P = ({ children }: { children: ReactNode }) => <p className="p">{children}</p>;
export const Note = ({ kind = 'info', children }: { kind?: Tone; children: ReactNode }) => <div role="note" className={`note ${kind}`}>{children}</div>;
export const Split = ({ main, side }: { main: ReactNode; side: ReactNode }) => <div className="split"><div>{main}</div><div>{side}</div></div>;
export function Chip({ code, kind, children }: { code?: string | null; kind?: Tone; children?: ReactNode }) { return code || children ? <span className={`chip ${kind ?? tone(code)}`}>{children ?? word(code)}</span> : null; }
export function Who({ name, sub }: { name: string | null | undefined; sub?: ReactNode }) { return name ? <span className="who"><i aria-hidden="true">{initials(name)}</i><span>{name}{sub ? <small>{sub}</small> : null}</span></span> : <span className="muted">Nobody</span>; }
export function Name({ to, sub, children }: { to?: string | null; sub?: ReactNode; children: ReactNode }) { const inside = <>{children}{sub ? <small>{sub}</small> : null}</>; return to ? <Link className="name" to={to}>{inside}</Link> : <span className="name">{inside}</span>; }
export function Facts({ rows }: { rows: Array<[label: string, value: ReactNode] | null | false> }) { return <dl className="dl">{rows.filter((row): row is [string, ReactNode] => Boolean(row)).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? <span className="muted">Not set</span>}</dd></div>)}</dl>; }

/* Buttons */
export type Look = 'pri' | 'sec' | 'bad' | 'ghost' | 'light';
export const Go = ({ to, look = 'sec', icon, children }: { to: string; look?: Look; icon?: IconName; children: ReactNode }) => <Link className={`btn ${look}`} to={to}>{icon ? <Icon name={icon} /> : null}{children}</Link>;
export function Button({ look = 'sec', icon, busy, children, ...rest }: { look?: Look; icon?: IconName; busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) { return <button type="button" {...rest} className={`btn ${look}`} disabled={rest.disabled || busy} aria-busy={busy || undefined}>{icon ? <Icon name={icon} /> : null}{children}</button>; }
export function Dialog({ title, onClose, children }: { title: ReactNode; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); } }, []);
  return <dialog ref={ref} className="dialog" aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }}><div className="dialog-in"><div className="row between"><h2 id={id}>{title}</h2><Button look="ghost" aria-label="Close" onClick={onClose}><Icon name="x" /></Button></div>{children}</div></dialog>;
}
/** A button that does one thing. With `confirm` it asks first and explains what will happen. */
export function Act({ label, send, done, look, icon, confirm, to, then, headers, disabled }: { label: ReactNode; send: Request; done?: string; look?: Look; icon?: IconName; confirm?: ReactNode; to?: string | ((result: Record<string, unknown>) => string); then?(result: Record<string, unknown>): void; headers?: HeadersInit; disabled?: boolean }) {
  const { run, busy } = useSend(), [asking, setAsking] = useState(false), navigate = useNavigate();
  const go = async () => { const result = await run(send, done, { headers }); if (!result) return; setAsking(false); then?.(result); if (to) navigate(typeof to === 'function' ? to(result) : to); };
  return <><Button look={look} icon={icon} busy={busy} disabled={disabled} onClick={() => confirm ? setAsking(true) : void go()}>{label}</Button>
    {asking ? <Dialog title={label} onClose={() => setAsking(false)}><P>{confirm}</P><div className="row"><Button look={look === 'bad' ? 'bad' : 'pri'} busy={busy} onClick={() => void go()}>{label}</Button><Button onClick={() => setAsking(false)}>Cancel</Button></div></Dialog> : null}</>;
}

/* Lists */
export interface Col<T> { h: string; w?: number; right?: boolean; cell(row: T): ReactNode }
export function Table<T>({ cols, rows, id, min = 680, empty = 'Nothing here yet.', label }: { cols: Col<T>[]; rows: T[]; id(row: T, index: number): string; min?: number; empty?: ReactNode; label?: string }) {
  if (!rows.length) return <P>{empty}</P>;
  return <div className="table-wrap"><table className="table" aria-label={label} style={{ minWidth: min }}><thead><tr>{cols.map((col, index) => <th key={index} scope="col" className={col.right ? 'right' : undefined} style={{ width: col.w ? `${col.w}%` : undefined }}>{col.h || <span className="sr">Actions</span>}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={id(row, index)}>{cols.map((col, column) => column ? <td key={column} data-l={col.h} className={col.right ? 'right' : undefined}>{col.cell(row)}</td> : <th key={column} scope="row">{col.cell(row)}</th>)}</tr>)}</tbody></table></div>;
}
export interface Item { key: string; title: ReactNode; sub?: ReactNode; to?: string | null; end?: ReactNode }
export function Items({ list, empty = 'Nothing here yet.' }: { list: Item[]; empty?: ReactNode }) { return list.length ? <ul className="items">{list.map(item => <li key={item.key}><Name to={item.to} sub={item.sub}>{item.title}</Name>{item.end ? <span className="row">{item.end}</span> : null}</li>)}</ul> : <P>{empty}</P>; }
export function Log({ list, empty = 'No activity yet.' }: { list: Array<{ key: string; who: ReactNode; what: ReactNode; at: ReactNode }>; empty?: string }) { return list.length ? <ol className="log">{list.map(item => <li key={item.key}><strong>{item.who}</strong> {item.what}<small>{item.at}</small></li>)}</ol> : <P>{empty}</P>; }
export function Bar({ label, value, max, text, to, color }: { label: ReactNode; value: number; max: number; text?: ReactNode; to?: string; color?: string }) { const share = max > 0 ? Math.min(100, Math.max(0, value / max * 100)) : 0; return <div className="bar"><div><span style={{ fontWeight: 600 }}>{to ? <Link to={to}>{label}</Link> : label}</span><span className="muted">{text}</span></div><div aria-hidden="true"><i style={{ width: `${share}%`, background: color }} /></div></div>; }
export function Steps({ list, at }: { list: string[]; at: number }) { return <ol className="steps">{list.map((name, index) => <li key={name} className={index < at ? 'done' : undefined} aria-current={index === at ? 'step' : undefined}>{name}{index < at ? ' (done)' : ''}</li>)}</ol>; }
export function Trace({ list }: { list: Array<{ kind: string; title: ReactNode; sub: ReactNode; to?: string | null; here?: boolean }> }) {
  return <nav className="trace" aria-label="How this is connected">{list.map(node => { const inside = <><span>{node.kind}</span><strong>{node.title}</strong><span>{node.sub}</span></>; return node.to && !node.here ? <Link key={node.kind} to={node.to}>{inside}</Link> : <div key={node.kind} aria-current={node.here ? 'page' : undefined}>{inside}</div>; })}</nav>;
}
export const Figure = ({ n, label, sub, to, bad }: { n: ReactNode; label: string; sub?: ReactNode; to: string; bad?: boolean }) => <Link className={`figure${bad ? ' bad' : ''}`} to={to}><b>{n}</b><span>{label}</span>{sub ? <small>{sub}</small> : null}</Link>;
export function Tabs({ list, at, onPick }: { list: Array<[key: string, label: ReactNode, to?: string]>; at: string; onPick?(key: string): void }) { return <div className="tabs">{list.map(([key, label, to]) => to ? <Link key={key} to={to} aria-current={key === at ? 'page' : undefined}>{label}</Link> : <button key={key} type="button" aria-pressed={key === at} onClick={() => onPick?.(key)}>{label}</button>)}</div>; }

/* Loading */
export function Failed({ error, retry }: { error: unknown; retry?(): void }) {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 404) return <div className="col"><h2>This record is not here</h2><P>It may have been removed, or the link may be wrong.</P></div>;
  if (status === 403) return <div className="col"><h2>You cannot open this</h2><P>{error instanceof Error ? error.message : 'Your role does not include this.'}</P></div>;
  return <div className="col" role="alert"><h2>This did not load</h2><P>{error instanceof Error ? error.message : 'Please try again.'}</P>{error instanceof ApiError && error.requestId ? <span className="small">Reference {error.requestId}</span> : null}{retry ? <div className="row"><Button look="pri" onClick={retry}>Try again</Button></div> : null}</div>;
}
export const Waiting = ({ children = 'Loading…' }: { children?: ReactNode }) => <div className="wait" role="status">{children}</div>;
export function Load<T>({ q, children }: { q: UseQueryResult<T>; children(data: T): ReactNode }) { if (q.data !== undefined) return <>{children(q.data)}</>; return q.isError ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Waiting />; }
export class ErrorBoundary extends Component<{ children: ReactNode; at?: string }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidUpdate(before: { at?: string }) { if (before.at !== this.props.at && this.state.error) this.setState({ error: null }); }
  render() { return this.state.error ? <div className="col" role="alert" style={{ padding: 24 }}><h1>Something broke on this page</h1><P>Your saved work is safe. Load the page again, and if it keeps happening tell whoever runs ComplyOS for you.</P><div className="row"><Button look="pri" onClick={() => window.location.reload()}>Load again</Button></div></div> : this.props.children; }
}
export function Toasts() { const { list, remove } = useToasts(); return <div className="toasts" aria-live="polite">{list.map(toast => <div key={toast.id} role={toast.bad ? 'alert' : 'status'} className={`toast${toast.bad ? ' bad' : ''}`}><span>{toast.text}</span><button type="button" aria-label="Dismiss" onClick={() => remove(toast.id)}><Icon name="x" size={16} /></button></div>)}</div>; }

/* Registers: a search box, filters, a table and pages, all kept in the address bar */
export type Filter = [param: string, label: string, options: Array<[value: string, label: string]>];
export function useParam(name: string, fallback = ''): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams();
  return [params.get(name) ?? fallback, value => setParams(before => { const next = new URLSearchParams(before); if (value && value !== fallback) next.set(name, value); else next.delete(name); if (name !== 'page') next.delete('page'); return next; }, { replace: true })];
}
export function SearchBox({ label }: { label: string }) {
  const [q, setQ] = useParam('q'), [text, setText] = useState(q), send = useRef(setQ);
  send.current = setQ;
  useEffect(() => setText(q), [q]);
  useEffect(() => { if (text === q) return; const timer = setTimeout(() => send.current(text), 300); return () => clearTimeout(timer); }, [text, q]);
  return <div className="search"><Icon name="search" size={16} /><input type="search" aria-label={label} placeholder={label} value={text} onChange={event => setText(event.target.value)} /></div>;
}
export function Filters({ search, filters = [], children }: { search?: string; filters?: Filter[]; children?: ReactNode }) {
  const [params] = useSearchParams();
  return <div className="row">{search ? <SearchBox label={search} /> : null}{filters.map(([param, label, options]) => <FilterSelect key={param} param={param} label={label} options={options} value={params.get(param) ?? ''} />)}{children ? <div style={{ marginLeft: 'auto' }}>{children}</div> : null}</div>;
}
function FilterSelect({ param, label, options, value }: { param: string; label: string; options: Array<[string, string]>; value: string }) { const [, set] = useParam(param); return <select className="input auto" aria-label={label} value={value} onChange={event => set(event.target.value)}><option value="">{label}</option>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>; }
export function Pager({ page, limit, total, what }: { page: number; limit: number; total: number; what: string }) {
  const [, setPage] = useParam('page', '1');
  if (total === 1) what = what.endsWith('ies') ? `${what.slice(0, -3)}y` : what.replace(/s$/, '');
  if (total <= limit && page === 1) return total ? <p className="small">{total} {what}</p> : null;
  return <div className="row between small"><span>{(page - 1) * limit + 1} to {Math.min(page * limit, total)} of {total} {what}</span><span className="row"><Button disabled={page <= 1} onClick={() => setPage(String(page - 1))}>Previous</Button><Button disabled={page * limit >= total} onClick={() => setPage(String(page + 1))}>Next</Button></span></div>;
}
export function usePage<T, Extra = unknown>(path: string, params: string[] = ['q', 'status']) {
  const [search] = useSearchParams(), query = new URLSearchParams({ page: search.get('page') ?? '1' });
  for (const name of params) { const value = search.get(name); if (value) query.set(name, value); }
  return useGet<Page<T> & Extra>(`${path}${path.includes('?') ? '&' : '?'}${query}`, { keep: true });
}
export function Register<T extends { id: string }>({ path, cols, what, search, filters, min, empty, params, extra }: { path: string; cols: Col<T>[]; what: string; search: string; filters?: Filter[]; min?: number; empty: ReactNode; params?: string[]; extra?: ReactNode }) {
  const names = params ?? ['q', ...(filters ?? []).map(([param]) => param)], q = usePage<T>(path, names), [search_] = useSearchParams(), narrowed = names.some(name => search_.get(name));
  return <><Filters search={search} filters={filters}>{extra}</Filters><Load q={q}>{data => <><Table cols={cols} rows={data.data} id={row => row.id} min={min} empty={narrowed ? `No ${what} match this search.` : empty} /><Pager page={data.page} limit={data.limit} total={data.total} what={what} /></>}</Load></>;
}

/* Risk scores */
export interface Scale { likelihood: Array<{ value: number; label: string }>; impact: Array<{ value: number; label: string }>; thresholds: { low?: number; medium?: number; high?: number; critical?: number } }
export function riskLevel(score: number | null | undefined, scale?: Scale | null): { code: string; at: number } | null {
  if (score === null || score === undefined) return null;
  const { low = 5, medium = 10, high = 15 } = scale?.thresholds ?? {};
  return score >= high ? { code: 'HIGH', at: 3 } : score >= medium ? { code: 'MEDIUM', at: 2 } : score >= low ? { code: 'MODERATE', at: 1 } : { code: 'LOW', at: 0 };
}
export function Score({ score, scale }: { score: number | null | undefined; scale?: Scale | null }) { const level = riskLevel(score, scale); return level ? <Chip kind={(['ok', 'ok', 'warn', 'bad'] as const)[level.at]}>{score} {level.code === 'MODERATE' ? 'Moderate' : word(level.code)}</Chip> : <span className="muted">Not scored</span>; }
export function Heat({ scale, counts, marks = [], label }: { scale: Scale; counts?: Record<string, number>; marks?: Array<{ at?: [number | null | undefined, number | null | undefined]; text: string }>; label: string }) {
  const impact = [...scale.impact].sort((a, b) => a.value - b.value), likelihood = [...scale.likelihood].sort((a, b) => b.value - a.value);
  return <div className="heat" role="img" aria-label={label} style={{ gridTemplateColumns: `minmax(64px, 84px) repeat(${impact.length}, minmax(0, 1fr))` } as CSSProperties}>
    {likelihood.map(row => [<span key={`l${row.value}`}>{row.label}</span>, ...impact.map(column => { const here = marks.filter(mark => mark.at?.[0] === row.value && mark.at[1] === column.value); return <i key={`${row.value}-${column.value}`} className={`l${riskLevel(row.value * column.value, scale)!.at}`}>{here.length ? <mark>{here.map(mark => mark.text).join(', ')}</mark> : counts?.[`${row.value}-${column.value}`] || ''}</i>; })])}
    <span />{impact.map(column => <span className="x" key={column.value}>{column.label}</span>)}</div>;
}
