import { QueryClient, QueryClientProvider, keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { ApiError, type ApiFile } from './api';
import { api } from './session';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (count, error) => count < 1 && error instanceof ApiError && (error.status === 0 || error.status >= 500) }, mutations: { retry: false } } });
export function DataProvider({ children }: { children: ReactNode }) { return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>; }

/** Reads a path. Pass null to wait. */
export function useGet<T>(path: string | null, options: { every?: number | ((data: T | undefined) => number | false); keep?: boolean } = {}) {
  const { every } = options;
  return useQuery<T>({ queryKey: [path], queryFn: ({ signal }) => api<T>(path!, { signal }), enabled: path !== null, placeholderData: options.keep ? keepPreviousData : undefined, refetchInterval: typeof every === 'function' ? query => every(query.state.data) : every });
}
export interface Page<T> { data: T[]; total: number; page: number; limit: number }

interface Toast { id: number; text: string; bad?: boolean }
export const useToasts = create<{ list: Toast[]; add(text: string, bad?: boolean): void; remove(id: number): void }>((set, get) => ({
  list: [],
  add(text, bad) { const id = Date.now() + Math.random(); set({ list: [...get().list.slice(-2), { id, text, bad }] }); setTimeout(() => get().remove(id), bad ? 12_000 : 5_000); },
  remove(id) { set({ list: get().list.filter(toast => toast.id !== id) }); },
}));
export const say = (text: string) => useToasts.getState().add(text);
export const complain = (error: unknown) => useToasts.getState().add(error instanceof Error ? error.message : 'Something went wrong. Please try again.', true);

export type Method = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Request = [method: Method, path: string, body?: unknown];
/** Saves something, says how it went and refreshes everything on screen. `run` answers undefined when it failed. */
export function useSend() {
  const client = useQueryClient(), [busy, setBusy] = useState(false);
  const run = useCallback(async <T = Record<string, unknown>>(request: Request, done?: string, options: { quiet?: boolean; headers?: HeadersInit } = {}): Promise<T | undefined> => {
    const [method, path, body] = request;
    setBusy(true);
    try {
      const result = await api<T>(path, { method, headers: options.headers, body: body === undefined ? undefined : JSON.stringify(body) });
      if (done) say(done);
      await client.invalidateQueries();
      return result ?? ({} as T);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONCURRENCY_CONFLICT') void client.invalidateQueries();
      if (options.quiet) throw error;
      complain(error);
      return undefined;
    } finally { setBusy(false); }
  }, [client]);
  return { run, busy };
}
/** Hands a protected file to the browser as a download, or opens it. */
export async function download(path: string, name?: string) {
  try {
    const { blob, filename } = await api<ApiFile>(path, { as: 'file', timeout: 120_000 }), url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = name ?? filename; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) { complain(error); }
}
export async function downloadFile(fileId: string, name?: string) {
  try { const grant = await api<{ token: string }>('/files/grants', { method: 'POST', body: JSON.stringify({ fileId }) }); await download(`/files/download?token=${encodeURIComponent(grant.token)}`, name); }
  catch (error) { complain(error); }
}
