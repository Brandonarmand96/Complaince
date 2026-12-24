const PATHS = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10', work: 'M4 6h16v13H4zM9 6V4h6v2M4 12h16', check: 'M4 12l5 5L20 6', cal: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4', program: 'M3 6h7l2 2h9v11H3z', framework: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z', control: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M8 15v4',
  assessment: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3', file: 'M6 3h8l4 4v14H6zM14 3v4h4', policy: 'M12 4v16M7 20h10M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z', risk: 'M12 4l9 16H3zM12 10v4M12 17v.5', vendor: 'M4 21V5h9v16M13 10h7v11M7 9h3M7 13h3M7 17h3M16 14h1M16 17h1', asset: 'M4 5h16v6H4zM4 13h16v6H4zM8 8h.5M8 16h.5',
  audit: 'M9 4h6v3H9zM9 5H5v16h14V5h-4M8 14l3 3 5-6', finding: 'M5 21V4h13l-3 4 3 4H5', capa: 'M20 12a8 8 0 11-3-6M20 4v5h-5', task: 'M4 6l2 2 3-3M4 14l2 2 3-3M12 7h8M12 15h8', report: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6', settings: 'M12 9a3 3 0 100 6 3 3 0 000-6zM12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2',
  bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5', plus: 'M12 5v14M5 12h14', menu: 'M4 7h16M4 12h16M4 17h16', right: 'M9 6l6 6-6 6', up: 'M12 16V4M7 9l5-5 5 5M4 20h16', x: 'M6 6l12 12M18 6L6 18',
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}><path d={PATHS[name]} /></svg>;
}
export function Mark({ size = 26 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 26 26" fill="none" aria-hidden="true"><path d="M4 7h7l4 6h7M4 19h7l4-6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /><circle cx="4" cy="7" r="2.6" fill="currentColor" /><circle cx="4" cy="19" r="2.6" fill="currentColor" /><circle cx="22" cy="13" r="2.6" fill="currentColor" /></svg>;
}
