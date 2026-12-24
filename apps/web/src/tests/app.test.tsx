import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Form } from '@/components/form';
import { Table } from '@/components/kit';
import { apiFetch } from '@/lib/api';
import { countries, timeZones } from '@/lib/places';
import { api, setSession } from '@/lib/session';
import { date, daysUntil, dueState, plural, setDateFormat, today, word } from '@/lib/words';
import { safeNext } from '@/screens/public';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (code: string, message: string, status: number, fields?: Record<string, string[]>) => json({ error: { code, message, fields, requestId: 'request-1' } }, status);
const show = (children: ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>);
const server = vi.fn<typeof fetch>();
beforeEach(() => { server.mockReset(); vi.stubGlobal('fetch', server); });
afterEach(() => { vi.unstubAllGlobals(); setSession(null); setDateFormat(); });

describe('talking to the server', () => {
  it('turns a refusal into an error with a sentence and the fields it is about', async () => {
    server.mockResolvedValueOnce(problem('VALIDATION_ERROR', 'Check the form.', 400, { name: ['Name is too short.'] }));
    await expect(apiFetch('/x')).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR', message: 'Check the form.', fields: { name: ['Name is too short.'] } });
  });
  it('renews an expired session once and repeats the request', async () => {
    setSession({ accessToken: 'old' });
    server.mockResolvedValueOnce(problem('UNAUTHENTICATED', 'Sign in.', 401)).mockResolvedValueOnce(json({ accessToken: 'new', expiresIn: 900 })).mockResolvedValueOnce(json({ ok: true }));
    await expect(api('risks')).resolves.toEqual({ ok: true });
    expect(server).toHaveBeenCalledTimes(3);
    expect(new Headers(server.mock.calls[2][1]?.headers).get('Authorization')).toBe('Bearer new');
  });
});

describe('forms', () => {
  const fields = [{ name: 'title', label: 'Title', required: true }, { name: 'note', label: 'Note', value: 'Old note' }];
  it('asks for missing answers before anything is sent', async () => {
    show(<Form submit="Save" fields={fields} send={values => ['POST', 'risks', values]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Fill this in.')).toBeInTheDocument();
    expect(server).not.toHaveBeenCalled();
  });
  it('sends cleared answers as empty and puts server errors next to their field', async () => {
    server.mockResolvedValueOnce(problem('VALIDATION_ERROR', 'Check the form.', 400, { title: ['This title is taken.'] }));
    show(<Form submit="Save" fields={fields} send={values => ['POST', 'risks', values]} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: ' Lost laptop ' } });
    fireEvent.change(screen.getByLabelText(/Note/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This title is taken.')).toBeInTheDocument();
    expect(JSON.parse(String(server.mock.calls[0][1]?.body))).toEqual({ title: 'Lost laptop', note: null });
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveAttribute('aria-invalid', 'true'));
  });
});

describe('words and dates', () => {
  it('shows codes as words and dates the way the organization chose', () => {
    expect(word('IN_PROGRESS')).toBe('In progress');
    expect([plural(1, 'risk'), plural(2, 'risk')]).toEqual(['1 risk', '2 risks']);
    setDateFormat('DD/MM/YYYY'); expect(date('2026-12-24')).toBe('24/12/2026');
    setDateFormat('MM/DD/YYYY'); expect(date('2026-12-24')).toBe('12/24/2026');
    expect(date(null)).toBe('Not set');
  });
  it('counts whole days, and never calls finished work late', () => {
    expect(daysUntil(today())).toBe(0);
    expect(dueState('2020-01-01', 'COMPLETED', true)).not.toMatch(/OVERDUE/i);
    expect(dueState('2020-01-01', 'OPEN')).toMatch(/OVERDUE/i);
  });
  it('offers countries and time zones the server accepts', () => {
    expect(countries).toContainEqual(['NL', 'Netherlands']);
    expect(countries.length).toBeGreaterThan(200);
    expect(countries.every(([code]) => /^[A-Z]{2}$/.test(code))).toBe(true);
    expect(timeZones.every(([zone]) => /^[A-Za-z_]+(?:\/[A-Za-z_+-]+)+$|^UTC$/.test(zone))).toBe(true);
  });
});

describe('safety and tables', () => {
  it('only returns people to pages inside the app after they sign in', () => {
    expect(safeNext('/risks?status=OPEN')).toBe('/risks?status=OPEN');
    for (const bad of [null, '', 'https://elsewhere.example', '//elsewhere.example', '/\\elsewhere.example', 'javascript:alert(1)', '/login?next=/risks']) expect(safeNext(bad)).toBe('/dashboard');
  });
  it('says so when a list is empty', () => {
    show(<Table rows={[]} id={() => ''} cols={[{ h: 'Name', cell: () => null }]} empty="No risks yet." />);
    expect(screen.getByText('No risks yet.')).toBeInTheDocument();
  });
});
