/** Time zones and countries, from the browser's own data. */
export const timeZones: Array<[string, string]> = ['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? []).filter(zone => /^[A-Za-z_]+(\/[A-Za-z_+-]+)+$/.test(zone))].map(zone => [zone, zone.replace(/_/g, ' ')]);
const NOT_COUNTRIES = new Set(['AC', 'CP', 'CQ', 'DG', 'EA', 'EU', 'EZ', 'IC', 'QO', 'TA', 'UN', 'XA', 'XB', 'ZZ']);
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
export const countries: Array<[string, string]> = LETTERS.flatMap(first => LETTERS.map(second => first + second)).flatMap((code): Array<[string, string]> => { const name = names.of(code); return name && !NOT_COUNTRIES.has(code) && new Intl.Locale(`und-${code}`).region === code ? [[code, name]] : []; }).sort((a, b) => a[1].localeCompare(b[1]));
export const countryName = (code: string | null | undefined) => countries.find(([key]) => key === code)?.[1] ?? code ?? null;
export const localZone = () => { const zone = Intl.DateTimeFormat().resolvedOptions().timeZone; return timeZones.some(([key]) => key === zone) ? zone : 'UTC'; };
/** Adds the stored value when the list does not have it, so an old value is never lost. */
export const withValue = (list: Array<[string, string]>, value?: string | null) => value && !list.some(([key]) => key === value) ? [[value, value] as [string, string], ...list] : list;
