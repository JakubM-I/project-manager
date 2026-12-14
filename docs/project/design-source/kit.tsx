import { useState, type ReactNode } from 'react';
import './pm.css';

/* ---------- Icons (one outline set, 1.5px stroke, currentColor) ---------- */
type IconProps = { size?: number; stroke?: number; className?: string };
const mk = (d: ReactNode) => ({ size = 18, stroke = 1.5, className = '' }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}
    strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">{d}</svg>
);
export const IconHome = mk(<><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20h14V9.5" /></>);
export const IconList = mk(<><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3.5" cy="6" r="1" /><circle cx="3.5" cy="12" r="1" /><circle cx="3.5" cy="18" r="1" /></>);
export const IconPlus = mk(<><path d="M12 5v14M5 12h14" /></>);
export const IconSearch = mk(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>);
export const IconSun = mk(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>);
export const IconMoon = mk(<><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" /></>);
export const IconArrowRight = mk(<><path d="M5 12h14M13 6l6 6-6 6" /></>);
export const IconChevronLeft = mk(<><path d="m15 6-6 6 6 6" /></>);
export const IconCheck = mk(<><path d="m5 12.5 4.5 4.5L19 7.5" /></>);
export const IconSpark = mk(<><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></>);
export const IconUser = mk(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>);
export const IconCopy = mk(<><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>);
export const IconLink = mk(<><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>);
export const IconAlert = mk(<><path d="M12 3 2.5 20h19L12 3Z" /><path d="M12 10v4M12 17.5v.01" /></>);
export const IconRefresh = mk(<><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16" /><path d="M20 20v-4h-4" /></>);
export const IconGrip = mk(<><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>);
export const IconPencil = mk(<><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>);
export const IconMore = mk(<><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>);
export const IconFlag = mk(<><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></>);
export const IconX = mk(<><path d="M6 6l12 12M18 6 6 18" /></>);
export const IconBranch = mk(<><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="8" r="2" /><path d="M6 7v10M18 10c0 4-6 3-12 7" /></>);

/* ---------- Domain ---------- */
export type Status = 'planned' | 'active' | 'paused' | 'done';
export const STATUS: Record<Status, { label: string; fg: string; bg: string }> = {
  planned: { label: 'Planowany', fg: 'var(--pm-st-planned)', bg: 'var(--pm-st-planned-soft)' },
  active: { label: 'W realizacji', fg: 'var(--pm-st-active)', bg: 'var(--pm-st-active-soft)' },
  paused: { label: 'Wstrzymany', fg: 'var(--pm-st-paused)', bg: 'var(--pm-st-paused-soft)' },
  done: { label: 'Zakończony', fg: 'var(--pm-st-done)', bg: 'var(--pm-st-done-soft)' },
};

export type Author = { kind: 'owner' } | { kind: 'agent'; name?: string };

export type Project = {
  id: string; name: string; status: Status; state: string; next?: string;
  updated: string; updatedBy: Author; stepsDone: number; stepsTotal: number;
};

export const PROJECTS: Project[] = [
  { id: 'pm-7f3k2', name: 'Project Manager', status: 'active', state: 'Specyfikacja zamknięta. Trwa etap projektowania: dashboard, lista i karta projektu w MagicPath.', next: 'Zatwierdzić makiety i przekazać do architektury', updated: '12 min temu', updatedBy: { kind: 'agent', name: 'Claude Code' }, stepsDone: 3, stepsTotal: 7 },
  { id: 'ct-91mxa', name: 'CalTracking', status: 'active', state: 'Ekran dziennika posiłków działa. Brakuje synchronizacji z Apple Health.', next: 'Dodać zapis do HealthKit', updated: '2 godz. temu', updatedBy: { kind: 'owner' }, stepsDone: 5, stepsTotal: 9 },
  { id: 'ex-44pq1', name: 'Expanse Tracker', status: 'active', state: 'Import CSV z banku rozpoznaje 3 formaty. Kategorie wymagają ręcznej korekty.', updated: 'wczoraj', updatedBy: { kind: 'agent', name: 'Codex' }, stepsDone: 4, stepsTotal: 4 },
  { id: 'js-2b8vn', name: 'Jesienne spacery', status: 'paused', state: 'Wstrzymane do wiosny. Trasy zebrane w 18 kartach.', next: 'Wybrać trasy na pierwszą edycję', updated: '3 dni temu', updatedBy: { kind: 'owner' }, stepsDone: 2, stepsTotal: 5 },
  { id: 'cc-0ty6e', name: 'Command Cheatsheet', status: 'done', state: 'Opublikowana wersja 1.0 z wyszukiwarką komend.', updated: '2 tyg. temu', updatedBy: { kind: 'owner' }, stepsDone: 6, stepsTotal: 6 },
  { id: 'ai-5hh3r', name: 'AI Playground – panel tematów', status: 'planned', state: 'Pomysł: przenieść tematy z panelu do rejestru.', updated: '3 tyg. temu', updatedBy: { kind: 'owner' }, stepsDone: 0, stepsTotal: 0 },
  { id: 'zm-8cc1d', name: 'Migracja usług na Zimę', status: 'planned', state: '', next: 'Spisać usługi działające na Macu', updated: 'miesiąc temu', updatedBy: { kind: 'owner' }, stepsDone: 0, stepsTotal: 1 },
];

/* ---------- Small components ---------- */
export function StatusBadge({ status, size = 'md' }: { status: Status; size?: 'sm' | 'md' }) {
  const s = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-medium whitespace-nowrap ${size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'}`}
      style={{ color: s.fg, background: s.bg }}>
      <span className="size-1.5 rounded-full" style={{ background: s.fg }} />{s.label}
    </span>
  );
}

export const authorLabel = (a: Author) => a.kind === 'owner' ? 'Ty' : `Agent${a.name ? ` · ${a.name}` : ''}`;

export function AuthorTag({ author, compact = false }: { author: Author; compact?: boolean }) {
  const label = authorLabel(author);
  const owner = author.kind === 'owner';
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${owner ? '' : 'font-medium'}`} title={compact ? label : undefined}
      style={{ color: owner ? 'var(--pm-text-2)' : 'var(--pm-agent)' }}>
      <span className="grid size-5 place-items-center rounded-full"
        style={owner ? { background: 'var(--pm-surface-2)', color: 'var(--pm-text-2)', boxShadow: 'inset 0 0 0 1px var(--pm-line)' } : { background: 'var(--pm-agent-soft)' }}>
        {owner ? <IconUser size={12} stroke={2} /> : <IconSpark size={12} stroke={2} />}
      </span>
      {compact ? <span className="sr-only">{label}</span> : label}
    </span>
  );
}

export function Progress({ done, total }: { done: number; total: number }) {
  if (total === 0) return <span className="text-xs" style={{ color: 'var(--pm-text-3)' }}>Brak kroków</span>;
  return (
    <span className="inline-flex items-center gap-2 text-xs pm-num" style={{ color: 'var(--pm-text-3)' }}>
      <span className="h-1 w-14 overflow-hidden rounded-full" style={{ background: 'var(--pm-line)' }}>
        <span className="block h-full rounded-full" style={{ width: `${(done / total) * 100}%`, background: 'var(--pm-st-active)' }} />
      </span>
      {done}/{total}
    </span>
  );
}

export function Button({ children, variant = 'secondary', onClick, className = '', type = 'button', ariaLabel, hasPopup, expanded }:
  { children: ReactNode; variant?: 'primary' | 'secondary' | 'ghost'; onClick?: () => void; className?: string; type?: 'button' | 'submit'; ariaLabel?: string; hasPopup?: boolean; expanded?: boolean }) {
  const style = variant === 'primary'
    ? { background: 'var(--pm-accent)', color: 'var(--pm-on-accent)' }
    : variant === 'secondary'
      ? { background: 'var(--pm-surface)', color: 'var(--pm-text)', boxShadow: 'var(--pm-shadow)' }
      : { color: 'var(--pm-text-2)' };
  return (
    <button type={type} aria-label={ariaLabel} aria-haspopup={hasPopup ? 'menu' : undefined} aria-expanded={hasPopup ? !!expanded : undefined} onClick={onClick}
      className={`pm-press pm-focus inline-flex h-11 min-w-11 md:h-10 md:min-w-10 items-center justify-center gap-1.5 rounded-[10px] px-3 text-sm font-medium ${variant === 'ghost' ? 'hover:bg-[var(--pm-surface-2)]' : ''} ${className}`}
      style={style}>{children}</button>
  );
}

export function ThemeToggle() {
  const [dark, setDark] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));
  return (
    <Button variant="ghost" ariaLabel={dark ? 'Włącz jasny motyw' : 'Włącz ciemny motyw'}
      onClick={() => { document.documentElement.classList.toggle('dark'); setDark(!dark); }}>
      {dark ? <IconSun /> : <IconMoon />}
    </Button>
  );
}

/** Design-review only: switch between key screen states. Not part of the product UI. */
export function StatePicker<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="pm-review flex flex-wrap items-center gap-1 rounded-xl p-1 text-xs" role="group" aria-label="Podgląd stanu (tylko do przeglądu projektu)">
      <span className="px-2 font-medium" style={{ color: 'var(--pm-text-3)' }}>Podgląd stanu</span>
      {options.map(o => (
        <button key={o.id} onClick={() => onChange(o.id)} className="pm-focus rounded-lg px-2 py-1"
          style={o.id === value ? { background: 'var(--pm-surface)', boxShadow: 'var(--pm-shadow)', color: 'var(--pm-text)' } : { color: 'var(--pm-text-2)' }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Notice({ tone, title, children, action }: { tone: 'empty' | 'error' | 'warn'; title: string; children?: ReactNode; action?: ReactNode }) {
  const c = tone === 'error' ? { fg: 'var(--pm-danger)', bg: 'var(--pm-danger-soft)' } : tone === 'warn' ? { fg: 'var(--pm-st-paused)', bg: 'var(--pm-st-paused-soft)' } : { fg: 'var(--pm-text-3)', bg: 'var(--pm-surface-2)' };
  return (
    <div className="flex flex-col items-center gap-3 rounded-[14px] px-6 py-10 text-center" style={{ background: c.bg }} role={tone === 'error' ? 'alert' : undefined}>
      <span style={{ color: c.fg }}>{tone === 'empty' ? <IconList size={22} /> : <IconAlert size={22} />}</span>
      <div className="space-y-1">
        <p className="text-sm font-semibold">{title}</p>
        {children && <p className="mx-auto max-w-sm text-sm" style={{ color: 'var(--pm-text-2)' }}>{children}</p>}
      </div>
      {action}
    </div>
  );
}

/* ---------- App shell: sidebar on desktop, top bar + bottom tabs on mobile ---------- */
export function Shell({ active, children, review }: { active: 'dashboard' | 'list' | 'detail'; children: ReactNode; review?: ReactNode }) {
  const nav = [
    { id: 'dashboard', label: 'Dashboard', icon: IconHome },
    { id: 'list', label: 'Wszystkie projekty', icon: IconList },
  ] as const;
  const isActive = (id: string) => id === active || (active === 'detail' && id === 'list');
  return (
    <div className="pm-root flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-6 px-4 py-5 md:flex" style={{ borderRight: '1px solid var(--pm-line)' }}>
        <div className="flex items-center gap-2 px-2">
          <span className="grid size-7 place-items-center rounded-lg" style={{ background: 'var(--pm-accent)', color: 'var(--pm-on-accent)' }}><IconFlag size={16} stroke={2} /></span>
          <span className="text-sm font-semibold">Project Manager</span>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="Główna nawigacja">
          {nav.map(n => (
            <a key={n.id} href="#" aria-current={isActive(n.id) ? 'page' : undefined}
              className="pm-focus flex h-10 items-center gap-2.5 rounded-[10px] px-2.5 text-sm"
              style={isActive(n.id) ? { background: 'var(--pm-surface)', boxShadow: 'var(--pm-shadow)', fontWeight: 600 } : { color: 'var(--pm-text-2)' }}>
              <n.icon stroke={isActive(n.id) ? 2 : 1.5} />{n.label}
            </a>
          ))}
        </nav>
        <div className="mt-auto flex items-center justify-end px-1">
          <ThemeToggle />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center justify-between px-4 md:hidden" style={{ background: 'var(--pm-bg)', borderBottom: '1px solid var(--pm-line)' }}>
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg" style={{ background: 'var(--pm-accent)', color: 'var(--pm-on-accent)' }}><IconFlag size={16} stroke={2} /></span>
            <span className="text-sm font-semibold">Project Manager</span>
          </div>
          <ThemeToggle />
        </header>
        {review && <div className="px-4 pt-4 md:px-10 md:pt-6">{review}</div>}
        <main className="flex-1 px-4 pb-24 pt-5 md:px-10 md:pb-12 md:pt-6">{children}</main>
        <nav className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-2 md:hidden" aria-label="Główna nawigacja"
          style={{ background: 'var(--pm-surface)', borderTop: '1px solid var(--pm-line)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
          {nav.map(n => (
            <a key={n.id} href="#" aria-current={isActive(n.id) ? 'page' : undefined}
              className="pm-focus flex h-14 flex-col items-center justify-center gap-0.5 text-[11px]"
              style={{ color: isActive(n.id) ? 'var(--pm-accent-text)' : 'var(--pm-text-3)', fontWeight: isActive(n.id) ? 600 : 400 }}>
              <n.icon stroke={isActive(n.id) ? 2 : 1.5} />{n.id === 'list' ? 'Projekty' : n.label}
            </a>
          ))}
        </nav>
      </div>
    </div>
  );
}
