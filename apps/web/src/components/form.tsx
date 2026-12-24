import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, type ApiOptions } from '@/lib/api';
import { complain, useGet, useSend, type Request } from '@/lib/data';
import { api } from '@/lib/session';
import { fileSize } from '@/lib/words';
import { Icon } from './icons';
import { Button, Chip, Dialog, Go, Note, Panel, Split, type Look } from './kit';

export type Value = string | number | boolean | string[] | null;
export type Values = Record<string, Value>;
export interface Field {
  name: string; label: string; hint?: ReactNode; required?: boolean; full?: boolean; placeholder?: string; value?: Value;
  /** pick and picks choose existing records; list takes one entry per line; file and files upload and return file ids. */
  type?: 'text' | 'area' | 'select' | 'date' | 'number' | 'email' | 'password' | 'url' | 'tel' | 'time' | 'color' | 'check' | 'pick' | 'picks' | 'list' | 'file' | 'files';
  options?: Array<[value: string, label: string]>; lookup?: string; min?: number | string; max?: number | string; maxLength?: number; rows?: number; autoComplete?: string;
  show?(values: Values): boolean;
}
interface Option { id: string; label: string; detail: string | null }

/** Finds a record by typing part of its name. */
export function Picker({ id, lookup, value, onChange, invalid, describedBy, placeholder = 'Type to search' }: { id: string; lookup: string; value: string | null; onChange(value: string | null, label?: string): void; invalid?: boolean; describedBy?: string; placeholder?: string }) {
  const [text, setText] = useState<string | null>(null), [term, setTerm] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), box = useRef<HTMLDivElement>(null);
  useEffect(() => { const timer = setTimeout(() => setTerm(text ?? ''), 200); return () => clearTimeout(timer); }, [text]);
  const list = useGet<Option[]>(open ? `lookups/${lookup}${term ? `?q=${encodeURIComponent(term)}` : ''}` : null, { keep: true }), current = useGet<Option[]>(value ? `lookups/${lookup}?id=${value}` : null);
  const options = list.data ?? [], shown = text ?? (value ? current.data?.[0]?.label ?? '' : '');
  const choose = (option?: Option) => { if (!option) return; onChange(option.id, option.label); setText(null); setOpen(false); };
  return <div className="combo" ref={box} onBlur={event => { if (!box.current?.contains(event.relatedTarget)) { setOpen(false); setText(null); } }}>
    <input id={id} className="input" role="combobox" autoComplete="off" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open && options[at] ? `${id}-${at}` : undefined} aria-invalid={invalid || undefined} aria-describedby={describedBy} placeholder={placeholder} value={shown} style={{ paddingRight: value ? 72 : 12 }}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={event => { setText(event.target.value); setOpen(true); setAt(0); }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setAt(Math.max(0, Math.min(options.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))); }
        else if (event.key === 'Enter' && open) { event.preventDefault(); choose(options[at]); }
        else if (event.key === 'Escape' && open) { event.stopPropagation(); event.preventDefault(); setOpen(false); setText(null); }
      }} />
    {value ? <button type="button" className="clear" aria-label="Clear this choice" onClick={() => { onChange(null); setText(null); }}>Clear</button> : null}
    {open ? <ul id={`${id}-list`} role="listbox">{options.map((option, index) => <li key={option.id} id={`${id}-${index}`} role="option" aria-selected={index === at} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setAt(index)} onClick={() => choose(option)}>{option.label}{option.detail ? <small>{/^[A-Z_]+$/.test(option.detail) ? <Plain code={option.detail} /> : option.detail}</small> : null}</li>)}{!options.length ? <li className="muted" aria-disabled="true">{list.isFetching ? 'Searching…' : list.isError ? 'The list could not be loaded.' : term ? 'Nothing matches.' : 'There is nothing to choose yet.'}</li> : null}</ul> : null}
  </div>;
}
const Plain = ({ code }: { code: string }) => <>{code[0] + code.slice(1).toLowerCase().replace(/_/g, ' ')}</>;
function MultiPicker({ id, lookup, value, onChange, invalid, describedBy }: { id: string; lookup: string; value: string[]; onChange(value: string[]): void; invalid?: boolean; describedBy?: string }) {
  return <div className="col tight">{value.length ? <ul className="picked">{value.map(item => <Picked key={item} lookup={lookup} id={item} remove={() => onChange(value.filter(other => other !== item))} />)}</ul> : null}
    <Picker id={id} lookup={lookup} value={null} invalid={invalid} describedBy={describedBy} placeholder={value.length ? 'Add another' : 'Type to search'} onChange={next => { if (next && !value.includes(next)) onChange([...value, next]); }} /></div>;
}
function Picked({ lookup, id, remove }: { lookup: string; id: string; remove(): void }) { const label = useGet<Option[]>(`lookups/${lookup}?id=${id}`).data?.[0]?.label ?? '…'; return <li>{label}<button type="button" aria-label={`Remove ${label}`} onClick={remove}><Icon name="x" size={14} /></button></li>; }

interface Limits { maxBytes: number; types: Record<string, string> }
export interface Uploaded { id: string; name: string; size: number }
interface FileState { scanState?: string }
/** Uploads straight away and waits for the virus scan, so a form can only use a file that is safe. */
export function Upload({ id, onDone, label = 'Choose file', invalid }: { id: string; onDone(file: Uploaded | null): void; label?: string; invalid?: boolean }) {
  const limits = useGet<Limits>('/files/limits').data, [state, setState] = useState<{ name?: string; size?: number; step: 'none' | 'sending' | 'scanning' | 'ready' | 'refused'; error?: string }>({ step: 'none' }), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const send = async (file?: File) => {
    if (!file) return;
    const type = limits?.types[file.name.slice(file.name.lastIndexOf('.')).toLowerCase()] || file.type || 'application/octet-stream';
    onDone(null);
    if (limits && file.size > limits.maxBytes) { setState({ step: 'refused', name: file.name, size: file.size, error: `This file is larger than ${fileSize(limits.maxBytes)}.` }); return; }
    setState({ step: 'sending', name: file.name, size: file.size });
    try {
      const options: ApiOptions = { method: 'POST', body: file, headers: { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, timeout: 120_000 }, saved = await api<{ id: string } & FileState>('/files/upload', options);
      let status = saved.scanState ?? 'PENDING';
      for (let round = 0; status === 'PENDING' && round < 60 && alive.current; round += 1) { setState({ step: 'scanning', name: file.name, size: file.size }); await new Promise(resolve => setTimeout(resolve, 1000)); status = (await api<FileState>(`/files/${saved.id}/status`)).scanState ?? status; }
      if (!alive.current) return;
      if (status !== 'CLEAN') throw new Error(status === 'INFECTED' ? 'A virus was found in this file, so it cannot be used.' : status === 'PENDING' ? 'The virus check is taking too long. Try again in a few minutes.' : 'The virus check did not finish. Try again in a few minutes.');
      setState({ step: 'ready', name: file.name, size: file.size }); onDone({ id: saved.id, name: file.name, size: file.size });
    } catch (error) { if (alive.current) setState({ step: 'refused', name: file.name, size: file.size, error: error instanceof Error ? error.message : 'The upload failed.' }); }
    finally { if (input.current) input.current.value = ''; }
  };
  return <div className={`drop${over ? ' over' : ''}`} onDragOver={event => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={event => { event.preventDefault(); setOver(false); void send(event.dataTransfer.files[0]); }}>
    <div style={{ minWidth: 0, flex: '1 1 200px' }}><strong style={{ overflowWrap: 'anywhere' }}>{state.name ?? 'Drop a file here'}</strong><div className="small" aria-live="polite">{state.step === 'sending' ? 'Uploading…' : state.step === 'scanning' ? 'Checking for viruses…' : state.step === 'ready' ? `${fileSize(state.size)}, checked and safe` : state.step === 'refused' ? <span className="err">{state.error}</span> : limits ? `${[...new Set(Object.keys(limits.types).map(ext => ext.slice(1).toUpperCase()))].join(', ')}, up to ${fileSize(limits.maxBytes)}` : ''}</div></div>
    <div className="row">{state.step === 'ready' ? <Chip code="CLEAN" /> : null}<Button icon="up" busy={state.step === 'sending' || state.step === 'scanning'} onClick={() => input.current?.click()}>{state.name ? 'Choose another file' : label}</Button></div>
    <input ref={input} id={id} type="file" className="sr" tabIndex={-1} aria-invalid={invalid || undefined} accept={limits ? Object.keys(limits.types).join(',') : undefined} onChange={event => void send(event.target.files?.[0])} />
  </div>;
}
function ManyFiles({ id, value, onChange }: { id: string; value: string[]; onChange(value: string[]): void }) {
  const [names, setNames] = useState<Record<string, string>>({}), [round, setRound] = useState(0);
  return <div className="col tight">{value.length ? <ul className="picked">{value.map(file => <li key={file}>{names[file] ?? 'File'}<button type="button" aria-label={`Remove ${names[file] ?? 'file'}`} onClick={() => onChange(value.filter(other => other !== file))}><Icon name="x" size={14} /></button></li>)}</ul> : null}<Upload key={round} id={id} onDone={file => { if (file) { setNames(before => ({ ...before, [file.id]: file.name })); onChange([...value, file.id]); setRound(before => before + 1); } }} /></div>;
}

export function FieldInput({ field, value, error, onChange }: { field: Field; value: Value; error?: string; onChange(value: Value): void }) {
  const id = useId(), type = field.type ?? 'text', described = [field.hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  if (type === 'check') return <div className={`field${field.full ? ' full' : ''}`}><label className="tick"><input type="checkbox" checked={value === true} aria-describedby={error ? `${id}-error` : undefined} onChange={event => onChange(event.target.checked)} /><span>{field.label}{field.hint ? <small>{field.hint}</small> : null}</span></label>{error ? <span id={`${id}-error`} className="err">{error}</span> : null}</div>;
  const common = { id, className: 'input', 'aria-invalid': error ? true : undefined, 'aria-describedby': described, required: field.required };
  const text = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
  return <div className={`field${field.full || ['area', 'file', 'files', 'picks', 'list'].includes(type) ? ' full' : ''}`}>
    <label htmlFor={id}>{field.label}{field.required ? null : <span> (optional)</span>}</label>
    {field.hint ? <span id={`${id}-hint`} className="hint">{field.hint}</span> : null}
    {type === 'area' || type === 'list' ? <textarea {...common} rows={field.rows ?? 3} maxLength={field.maxLength} placeholder={field.placeholder} value={type === 'list' && Array.isArray(value) ? value.join('\n') : text} onChange={event => onChange(type === 'list' ? event.target.value.split('\n') : event.target.value)} />
      : type === 'select' ? <select {...common} value={text} onChange={event => onChange(event.target.value)}>{field.required && text ? null : <option value="">{field.required ? 'Choose one' : 'Not set'}</option>}{field.options?.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        : type === 'pick' ? <Picker id={id} lookup={field.lookup!} value={text || null} invalid={Boolean(error)} describedBy={described} onChange={next => onChange(next ?? '')} />
          : type === 'picks' ? <MultiPicker id={id} lookup={field.lookup!} value={Array.isArray(value) ? value : []} invalid={Boolean(error)} describedBy={described} onChange={onChange} />
            : type === 'file' ? <Upload id={id} invalid={Boolean(error)} onDone={file => onChange(file?.id ?? '')} />
              : type === 'files' ? <ManyFiles id={id} value={Array.isArray(value) ? value : []} onChange={onChange} />
                : <input {...common} type={type} min={field.min} max={field.max} step={type === 'number' ? 'any' : undefined} maxLength={field.maxLength} placeholder={field.placeholder} autoComplete={field.autoComplete ?? 'off'} value={text} onChange={event => onChange(event.target.value)} />}
    {error ? <span id={`${id}-error`} className="err">{error}</span> : null}
  </div>;
}
export const blank = (field: Field): Value => field.value ?? (field.type === 'check' ? false : ['picks', 'list', 'files'].includes(field.type ?? '') ? [] : field.type === 'select' && field.required && field.options?.length === 1 ? field.options[0][0] : '');
/** What gets sent: empty optional answers are left out, or sent as null when they clear a stored value. */
export function clean(fields: Field[], values: Values): Values {
  const out: Values = {};
  for (const field of fields) {
    if (field.show && !field.show(values)) continue;
    const value = values[field.name];
    if (Array.isArray(value)) out[field.name] = value.map(item => item.trim()).filter(Boolean);
    else if (typeof value === 'string') { const text = field.type === 'password' ? value : value.trim(); if (text) out[field.name] = field.type === 'number' ? Number(text) : text; else if (field.value !== undefined && field.value !== null && field.value !== '') out[field.name] = null; }
    else out[field.name] = value;
  }
  return out;
}
export function missing(field: Field, values: Values): string | undefined {
  if (field.show && !field.show(values)) return undefined;
  const value = values[field.name], empty = value === '' || value === null || value === undefined || (Array.isArray(value) && !value.some(item => item.trim())) || (field.type === 'check' && field.required && value !== true);
  if (empty) return field.required ? field.type === 'file' ? 'Choose a file and wait until it has been checked.' : field.type === 'check' ? 'Tick this to continue.' : ['select', 'pick', 'picks'].includes(field.type ?? '') ? 'Choose one.' : 'Fill this in.' : undefined;
  if (typeof value !== 'string') return undefined;
  if (field.type === 'email' && !/^\S+@\S+\.\S+$/.test(value.trim())) return 'Enter an email address, like name@example.com.';
  if (field.type === 'url' && !/^https?:\/\/\S+\.\S+/.test(value.trim())) return 'Enter a full address that starts with https://.';
  if (field.type === 'number') { const number = Number(value); if (Number.isNaN(number)) return 'Enter a number.'; if (field.min !== undefined && number < Number(field.min)) return `Enter ${field.min} or more.`; if (field.max !== undefined && number > Number(field.max)) return `Enter ${field.max} or less.`; }
  return undefined;
}
export interface FormProps {
  fields?: Field[]; sections?: Array<{ title: string; note?: ReactNode; fields: Field[] }>;
  submit: ReactNode; send(values: Values): Request | Promise<Request>; done?: string; then?(result: Record<string, unknown>, values: Values): void; to?: string | ((result: Record<string, unknown>) => string);
  cancel?: string | (() => void); side?(values: Values): ReactNode; headers?: HeadersInit; look?: Look; check?(values: Values): Record<string, string | undefined>; actions?: ReactNode; reset?: boolean;
}
export function Form({ fields, sections, submit, send, done, then, to, cancel, side, headers, look = 'pri', check, actions, reset }: FormProps) {
  const groups = sections ?? [{ title: '', note: undefined, fields: fields ?? [] }], all = groups.flatMap(group => group.fields), first = () => Object.fromEntries(all.map(field => [field.name, blank(field)])) as Values;
  const [values, setValues] = useState<Values>(first), [errors, setErrors] = useState<Record<string, string | undefined>>({}), [problem, setProblem] = useState(''), [round, setRound] = useState(0), { run, busy } = useSend(), navigate = useNavigate(), form = useRef<HTMLFormElement>(null);
  const focusError = () => setTimeout(() => form.current?.querySelector<HTMLElement>('[aria-invalid=true], .err')?.focus(), 0);
  const submitForm = async () => {
    const found: Record<string, string | undefined> = { ...Object.fromEntries(all.map(field => [field.name, missing(field, values)])), ...check?.(values) };
    for (const key of Object.keys(found)) if (!found[key]) delete found[key];
    setErrors(found); setProblem('');
    if (Object.keys(found).length) { focusError(); return; }
    const ready = clean(all, values);
    try {
      const result = await run(await send(ready), done, { quiet: true, headers });
      if (!result) return;
      if (reset) { setValues(first()); setRound(before => before + 1); }
      then?.(result, ready);
      if (to) navigate(typeof to === 'function' ? to(result) : to);
    } catch (error) {
      const given = error instanceof ApiError ? error.fields ?? {} : {}, mapped: Record<string, string> = {}, rest: string[] = [];
      for (const [key, messages] of Object.entries(given)) { const field = all.find(item => item.name === key || key.startsWith(`${item.name}.`) || key.endsWith(`.${item.name}`)); if (field) mapped[field.name] = messages[0]; else rest.push(...messages); }
      setErrors(mapped); setProblem(rest[0] ?? (Object.keys(mapped).length ? '' : error instanceof Error ? error.message : 'This was not saved. Please try again.')); focusError();
    }
  };
  const body = <form ref={form} noValidate className="col" style={{ gap: 26 }} onSubmit={event => { event.preventDefault(); event.stopPropagation(); void submitForm(); }}>
    {groups.map((group, index) => { const visible = group.fields.filter(field => !field.show || field.show(values)); if (!visible.length) return null; const grid = <div className="fields">{visible.map(field => <FieldInput key={`${field.name}-${round}`} field={field} value={values[field.name]} error={errors[field.name]} onChange={value => { setValues(before => ({ ...before, [field.name]: value })); if (errors[field.name]) setErrors(before => ({ ...before, [field.name]: undefined })); }} />)}</div>; return group.title ? <Panel key={group.title} title={group.title}>{group.note}{grid}</Panel> : <div key={index} className="col">{group.note}{grid}</div>; })}
    {problem ? <div role="alert"><Note kind="bad">{problem}</Note></div> : null}
    <div className="row"><button type="submit" className={`btn ${look}`} disabled={busy} aria-busy={busy || undefined}>{submit}</button>{typeof cancel === 'string' ? <Go to={cancel}>Cancel</Go> : cancel ? <Button onClick={cancel}>Cancel</Button> : null}{actions}</div>
  </form>;
  return side ? <Split main={body} side={side(values)} /> : body;
}
/** A button that opens a form in a dialog. */
export function FormButton({ label, title, look, icon, note, ...form }: FormProps & { label: ReactNode; title?: ReactNode; look?: Look; icon?: 'plus' | 'up'; note?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <><Button look={look} icon={icon} onClick={() => setOpen(true)}>{label}</Button>{open ? <Dialog title={title ?? label} onClose={() => setOpen(false)}>{note ? <div className="p">{note}</div> : null}<Form {...form} cancel={() => setOpen(false)} then={(result, values) => { setOpen(false); form.then?.(result, values); }} /></Dialog> : null}</>;
}
/** For actions that need several requests in a row. Stops at the first one that fails. */
export function useSeries() {
  const client = useQueryClient(), [busy, setBusy] = useState(false);
  return { busy, async run(requests: Request[], done: () => void) { setBusy(true); try { for (const [method, path, body] of requests) await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }); done(); } catch (error) { complain(error); } finally { await client.invalidateQueries(); setBusy(false); } } };
}
