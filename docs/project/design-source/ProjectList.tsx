import { useMemo, useState } from 'react';
import { Shell, StatePicker, StatusBadge, AuthorTag, Progress, Button, Notice, PROJECTS, STATUS, IconPlus, IconSearch, IconRefresh, IconX, type Status } from './kit';

type View = 'normal' | 'empty' | 'error' | 'adding';
const FILTERS: (Status | 'all')[] = ['all', 'active', 'planned', 'paused', 'done'];

export const ProjectList = () => {
  const [view, setView] = useState<View>('normal');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const source = view === 'empty' ? [] : PROJECTS;
  const rows = useMemo(() => source.filter(p => (filter === 'all' || p.status === filter) && p.name.toLowerCase().includes(q.toLowerCase())), [source, q, filter]);
  const count = (f: Status | 'all') => source.filter(p => f === 'all' || p.status === f).length;
  const adding = view === 'adding';

  return (
    <Shell active="list" review={
      <StatePicker value={view} onChange={v => { setView(v); setQ(''); setFilter('all'); }} options={[
        { id: 'normal', label: 'Typowy' }, { id: 'adding', label: 'Dodawanie projektu' },
        { id: 'empty', label: 'Pusty rejestr' }, { id: 'error', label: 'Błąd odczytu' }]} />
    }>
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Wszystkie projekty</h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--pm-text-2)' }}>Wyszukaj projekt po nazwie lub statusie</p>
          </div>
          {!adding && <Button variant="primary" ariaLabel="Dodaj projekt" onClick={() => setView('adding')}><IconPlus size={16} stroke={2} /><span className="hidden sm:inline">Dodaj projekt</span></Button>}
        </div>

        {adding && (
          <form className="pm-card mb-6 grid gap-4 p-5" onSubmit={e => { e.preventDefault(); setTouched(true); }} aria-labelledby="add-h">
            <div className="flex items-center justify-between">
              <h2 id="add-h" className="text-base font-semibold">Nowy projekt</h2>
              <Button variant="ghost" ariaLabel="Zamknij" onClick={() => setView('normal')}><IconX size={16} /></Button>
            </div>
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_200px]">
              <label className="grid gap-1.5 text-sm font-medium">Nazwa
                <input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="np. Aplikacja do nauki hiszpańskiego"
                  aria-invalid={touched && !name.trim()} className="pm-input h-11 px-3 text-sm font-normal md:h-10" />
                {touched && !name.trim() && <span className="text-xs font-normal" style={{ color: 'var(--pm-danger)' }}>Podaj nazwę projektu, żeby go zapisać.</span>}
              </label>
              <label className="grid gap-1.5 text-sm font-medium">Status
                <select className="pm-input h-11 px-3 text-sm font-normal md:h-10" defaultValue="planned">
                  {(Object.keys(STATUS) as Status[]).map(s => <option key={s} value={s}>{STATUS[s].label}</option>)}
                </select>
              </label>
            </div>
            <label className="grid gap-1.5 text-sm font-medium">Opis <span className="text-xs font-normal" style={{ color: 'var(--pm-text-3)' }}>Opcjonalnie – czego dotyczy projekt?</span>
              <textarea rows={2} className="pm-input px-3 py-2 text-sm font-normal" placeholder="np. Aplikacja webowa do codziennych powtórek słówek" />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Bieżący stan <span className="text-xs font-normal" style={{ color: 'var(--pm-text-3)' }}>Opcjonalnie – gdzie jesteś teraz?</span>
              <textarea rows={2} className="pm-input px-3 py-2 text-sm font-normal" placeholder="np. Mam działający prototyp, brakuje logowania" />
            </label>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setView('normal')}>Anuluj</Button>
              <Button type="submit" variant="primary">Dodaj i otwórz kartę</Button>
            </div>
          </form>
        )}

        {view === 'error' ? (
          <Notice tone="error" title="Nie udało się wczytać listy projektów" action={<Button><IconRefresh size={16} />Spróbuj ponownie</Button>}>
            Brak połączenia z usługą. To nie znaczy, że rejestr jest pusty.
          </Notice>
        ) : view === 'empty' ? (
          <Notice tone="empty" title="Nie masz jeszcze projektów" action={<Button variant="primary" onClick={() => setView('adding')}><IconPlus size={16} stroke={2} />Dodaj projekt</Button>}>
            Zacznij od nazwy pomysłu albo poproś agenta o dodanie prowadzonego projektu.
          </Notice>
        ) : (
          <>
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
              <label className="relative block lg:w-80">
                <span className="sr-only">Szukaj po nazwie</span>
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--pm-text-3)' }}><IconSearch size={16} /></span>
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj po nazwie" className="pm-input h-11 w-full pl-9 pr-3 text-sm md:h-10" />
              </label>
              <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0" role="radiogroup" aria-label="Filtr statusu">
                {FILTERS.map(f => {
                  const on = filter === f;
                  return (
                    <button key={f} role="radio" aria-checked={on} onClick={() => setFilter(f)}
                      className="pm-press pm-focus inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm md:h-10"
                      style={on ? { background: 'var(--pm-text)', color: 'var(--pm-bg)', fontWeight: 600 } : { background: 'var(--pm-surface)', boxShadow: 'var(--pm-shadow)', color: 'var(--pm-text-2)' }}>
                      {f === 'all' ? 'Wszystkie' : STATUS[f].label}<span className="pm-num" style={{ color: on ? 'inherit' : 'var(--pm-text-3)' }}>{count(f)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {rows.length === 0 ? (
              <Notice tone="empty" title="Brak pasujących projektów"
                action={<Button onClick={() => { setQ(''); setFilter('all'); }}>Wyczyść wyszukiwanie i filtr</Button>}>
                {q ? `Żaden projekt nie pasuje do „${q}”` : 'Żaden projekt nie ma wybranego statusu'}{q && filter !== 'all' ? ` ze statusem ${STATUS[filter].label}` : filter !== 'all' ? ` (${STATUS[filter].label})` : ''}.
              </Notice>
            ) : (
              <div className="pm-card overflow-hidden">
                <div className="hidden grid-cols-[minmax(0,2.2fr)_130px_minmax(0,1.6fr)_110px_150px] gap-4 px-5 py-2.5 text-xs font-medium md:grid" style={{ color: 'var(--pm-text-3)', borderBottom: '1px solid var(--pm-line)' }}>
                  <span>Projekt</span><span>Status</span><span>Następny krok</span><span>Kroki</span><span>Ostatnia zmiana</span>
                </div>
                <ul>
                  {rows.map((p, i) => (
                    <li key={p.id} style={{ borderTop: i ? '1px solid var(--pm-line)' : undefined }}>
                      <a href="#" className="pm-focus grid gap-2 px-5 py-4 hover:bg-[var(--pm-surface-2)] md:grid-cols-[minmax(0,2.2fr)_130px_minmax(0,1.6fr)_110px_150px] md:items-center md:gap-4 md:py-3.5">
                        <span className="min-w-0">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold">{p.name}</span>
                            <span className="md:hidden"><StatusBadge status={p.status} size="sm" /></span>
                          </span>
                          <span className="mt-0.5 block truncate text-[13px]" style={{ color: 'var(--pm-text-2)' }}>{p.state || 'Bez opisu stanu'}</span>
                        </span>
                        <span className="hidden md:block"><StatusBadge status={p.status} size="sm" /></span>
                        <span className="truncate text-[13px]" style={{ color: p.next ? 'var(--pm-text)' : 'var(--pm-text-3)' }}>
                          <span className="md:hidden" style={{ color: 'var(--pm-text-3)' }}>Następny krok: </span>{p.next ?? (p.stepsTotal > 0 ? 'Wszystkie kroki wykonane' : 'Brak kroku')}
                        </span>
                        <span className="hidden md:block"><Progress done={p.stepsDone} total={p.stepsTotal} /></span>
                        <span className="flex items-center gap-2 text-xs" style={{ color: 'var(--pm-text-3)' }}><AuthorTag author={p.updatedBy} compact />{p.updated}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </Shell>
  );
};
