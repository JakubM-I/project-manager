import { useState } from 'react';
import { Shell, StatePicker, StatusBadge, AuthorTag, authorLabel, Button, Notice, IconChevronLeft, IconCopy, IconCheck, IconGrip, IconPlus, IconPencil, IconLink, IconBranch, IconAlert, IconMore, IconRefresh, type Author } from './kit';

type View = 'normal' | 'newProject' | 'allDone' | 'conflict' | 'saveError';
type Step = { id: number; text: string; done: boolean; by?: Author };
type Entry = { id: number; author: Author; when: string; text: string; corrected?: string };

const STEPS: Step[] = [
  { id: 1, text: 'Brief projektu', done: true, by: { kind: 'agent', name: 'Codex' } },
  { id: 2, text: 'Specyfikacja produktu i funkcjonalna', done: true, by: { kind: 'agent', name: 'Codex' } },
  { id: 3, text: 'Połączyć MagicPath z kontem prywatnym', done: true, by: { kind: 'owner' } },
  { id: 4, text: 'Zatwierdzić makiety i przekazać do architektury', done: false },
  { id: 5, text: 'Architektura: model danych, MCP, uwierzytelnianie', done: false },
  { id: 6, text: 'Próba panelu i MCP na Macu', done: false },
  { id: 7, text: 'Wdrożenie na Zimie', done: false },
];
const ENTRIES: Entry[] = [
  { id: 1, author: { kind: 'agent', name: 'Claude Code' }, when: 'Dziś, 22:31', text: 'Utworzono projekt „Project Manager – UI” w MagicPath i makiety dashboardu, listy i karty projektu. Czekają na przegląd właściciela.' },
  { id: 2, author: { kind: 'owner' }, when: 'Dziś, 21:05', text: 'Decyzja: pełny projekt wizualny. Motyw jasny i ciemny, średnia gęstość, desktop + telefon.' },
  { id: 3, author: { kind: 'agent', name: 'Codex' }, when: 'Dziś, 20:14', text: 'Specyfikacja produktu i funkcjonalna zamknięta po przeglądzie. Dwie decyzje właściciela zapisane w specyfikacji.', corrected: 'Specyfikacja zamknięta po przeglądzie. Brak otwartych decyzji.' },
  { id: 4, author: { kind: 'owner' }, when: 'Dziś, 12:40', text: 'Blokada: do wyboru klient MCP używany w próbie na Macu.' },
];
const LINKS = [
  { label: 'Makiety MagicPath', host: 'magicpath.ai' },
  { label: 'Repozytorium', host: 'github.com' },
];

const Label = ({ id, children, tone = 'var(--pm-text-3)' }: { id: string; children: string; tone?: string }) => (
  <h2 id={id} className="text-xs font-semibold uppercase tracking-wide" style={{ color: tone }}>{children}</h2>
);
const Empty = ({ children }: { children: string }) => <p className="text-sm" style={{ color: 'var(--pm-text-3)' }}>{children}</p>;

export const ProjectDetail = () => {
  const [view, setView] = useState<View>('normal');
  const [steps, setSteps] = useState(STEPS);
  const [showOld, setShowOld] = useState<number | null>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const fresh = view === 'newProject';
  const list = fresh ? [] : view === 'allDone' ? steps.map(s => ({ ...s, done: true, by: s.by ?? { kind: 'owner' as const } })) : steps;
  const next = list.find(s => !s.done);
  const toggle = (id: number) => setSteps(s => s.map(x => x.id === id ? { ...x, done: !x.done, by: x.done ? undefined : { kind: 'owner' } } : x));
  const move = (id: number, d: -1 | 1) => setSteps(s => {
    const i = s.findIndex(x => x.id === id), j = i + d;
    if (j < 0 || j >= s.length) return s;
    const c = [...s]; [c[i], c[j]] = [c[j], c[i]]; return c;
  });

  return (
    <Shell active="detail" review={
      <StatePicker value={view} onChange={v => { setView(v); setSteps(STEPS); setMenu(null); setEditing(null); }} options={[
        { id: 'normal', label: 'Typowy' }, { id: 'newProject', label: 'Nowy projekt (sama nazwa)' }, { id: 'allDone', label: 'Wszystkie kroki wykonane' },
        { id: 'conflict', label: 'Konflikt zapisu' }, { id: 'saveError', label: 'Błąd zapisu' }]} />
    }>
      <div className="mx-auto max-w-6xl">
        <a href="#" className="pm-focus mb-3 inline-flex min-h-11 md:min-h-10 items-center gap-1 rounded pr-2 text-sm" style={{ color: 'var(--pm-text-2)' }}><IconChevronLeft size={16} />Wszystkie projekty</a>

        <header className="mb-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">{fresh ? 'Aplikacja do nauki hiszpańskiego' : 'Project Manager'}</h1>
            <Button variant="ghost" ariaLabel="Zmień nazwę projektu"><IconPencil size={16} /></Button>
            <button className="pm-focus pm-press inline-flex min-h-11 md:min-h-10 items-center rounded-full" aria-haspopup="menu" aria-label={`Zmień status (obecnie: ${fresh ? 'Planowany' : 'W realizacji'})`}>
              <StatusBadge status={fresh ? 'planned' : 'active'} />
            </button>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs" style={{ color: 'var(--pm-text-3)' }}>
            <button onClick={() => setCopied(true)} className="pm-focus inline-flex min-h-11 md:min-h-10 items-center gap-1.5 rounded-md px-1.5 font-mono hover:bg-[var(--pm-surface-2)]" aria-label={`Kopiuj ID projektu ${fresh ? 'sp-3kd90' : 'pm-7f3k2'}`}>
              ID {fresh ? 'sp-3kd90' : 'pm-7f3k2'} {copied ? <><IconCheck size={13} stroke={2} /><span className="font-sans" role="status">Skopiowano</span></> : <IconCopy size={13} />}
            </button>
            {!fresh && <a href="#" className="pm-focus inline-flex min-h-11 md:min-h-10 items-center gap-1.5 rounded px-1 hover:underline"><IconBranch size={13} />Na podstawie: AI Playground – panel tematów</a>}
            <span className="px-1">Utworzony 10 gru 2026</span>
          </div>
        </header>

        {view === 'saveError' && (
          <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3 text-sm" style={{ background: 'var(--pm-danger-soft)' }}>
            <span style={{ color: 'var(--pm-danger)' }}><IconAlert size={18} /></span>
            <span className="min-w-48 flex-1"><strong className="font-semibold">Nie zapisano zmiany kroku.</strong> Usługa nie potwierdziła zapisu. Zmiana czeka na ponowienie – nic nie zostało nadpisane.</span>
            <Button><IconRefresh size={16} />Ponów</Button>
          </div>
        )}

        {/* Resume band: current state + next step first */}
        <div className="mb-8 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <section className="pm-card p-5" aria-labelledby="state-h">
            <div className="mb-1 flex items-center justify-between">
              <Label id="state-h">Bieżący stan</Label>
              <Button variant="ghost" ariaLabel="Edytuj bieżący stan"><IconPencil size={16} /></Button>
            </div>
            {view === 'conflict' ? (
              <div className="space-y-3">
                <div role="alert" className="flex items-start gap-2 rounded-[10px] px-3 py-2.5 text-sm" style={{ background: 'var(--pm-st-paused-soft)' }}>
                  <span style={{ color: 'var(--pm-st-paused)' }}><IconAlert size={16} /></span>
                  <span>Stan zmienił się po rozpoczęciu Twojej edycji. Twoja wersja nie została zapisana – porównaj i wybierz.</span>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-[10px] p-3" style={{ boxShadow: 'inset 0 0 0 1px var(--pm-line)' }}>
                    <p className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-xs" style={{ color: 'var(--pm-text-3)' }}>
                      <span>Nowsza wersja · Dziś, 22:31</span><AuthorTag author={{ kind: 'agent', name: 'Claude Code' }} />
                    </p>
                    <p className="text-sm">Makiety gotowe w MagicPath, czekają na przegląd.</p>
                  </div>
                  <div className="rounded-[10px] p-3" style={{ boxShadow: 'inset 0 0 0 1.5px var(--pm-accent)' }}>
                    <p className="mb-1.5 text-xs" style={{ color: 'var(--pm-accent-text)' }}>Twoja wersja (niezapisana)</p>
                    <p className="text-sm">Trwa projektowanie dashboardu.</p>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button>Zachowaj nowszą</Button>
                  <Button>Zapisz moją wersję</Button>
                  <Button variant="primary">Edytuj na bazie nowszej</Button>
                </div>
              </div>
            ) : fresh ? (
              <>
                <Empty>Nie opisano jeszcze, gdzie jest projekt.</Empty>
                <div className="mt-3"><Button><IconPencil size={16} />Opisz bieżący stan</Button></div>
              </>
            ) : (
              <>
                <p className="text-[15px] leading-relaxed">Specyfikacja zamknięta. Trwa etap projektowania: dashboard, lista i karta projektu w MagicPath. Klient MCP do próby na Macu nadal do wyboru.</p>
                <p className="mt-3 flex items-center gap-2 text-xs" style={{ color: 'var(--pm-text-3)' }}><AuthorTag author={{ kind: 'agent', name: 'Claude Code' }} />· 12 min temu</p>
              </>
            )}
          </section>

          <section className="rounded-[14px] p-5" aria-labelledby="next-h" style={{ background: next ? 'var(--pm-accent-soft)' : 'var(--pm-surface-2)' }}>
            <div className="mb-2"><Label id="next-h" tone={next ? 'var(--pm-accent-text)' : 'var(--pm-text-3)'}>Następny krok</Label></div>
            <div aria-live="polite">
              {next ? (
                <>
                  <p className="text-lg font-semibold leading-snug">{next.text}</p>
                  <div className="mt-4"><Button variant="primary" onClick={() => toggle(next.id)}><IconCheck size={16} stroke={2} />Oznacz jako wykonany</Button></div>
                </>
              ) : list.length ? (
                <>
                  <p className="text-base font-semibold">Wszystkie kroki wykonane</p>
                  <p className="mt-1 text-sm" style={{ color: 'var(--pm-text-2)' }}>Dodaj kolejny krok albo zmień status projektu.</p>
                  <div className="mt-4"><Button><IconPlus size={16} />Dodaj krok</Button></div>
                </>
              ) : (
                <>
                  <p className="text-base font-semibold">Brak kolejnego kroku</p>
                  <p className="mt-1 text-sm" style={{ color: 'var(--pm-text-2)' }}>Nie musisz układać planu – wystarczy jeden krok.</p>
                  <div className="mt-4"><Button><IconPlus size={16} />Dodaj pierwszy krok</Button></div>
                </>
              )}
            </div>
          </section>
        </div>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-8">
            <section aria-labelledby="steps-h">
              <h2 id="steps-h" className="mb-3 text-sm font-semibold">Kroki {list.length > 0 && <span className="pm-num ml-1 font-normal" style={{ color: 'var(--pm-text-3)' }}>{list.filter(s => s.done).length}/{list.length}</span>}</h2>
              <div className="pm-card">
                {list.length > 0 && (
                  <ol>
                    {list.map((s, i) => {
                      const isNext = next?.id === s.id;
                      const conflict = view === 'conflict' && s.id === 4;
                      return (
                        <li key={s.id} className="group relative" style={{ borderTop: i ? '1px solid var(--pm-line)' : undefined }}>
                          <div className="flex items-center gap-1 px-2 py-0.5">
                            <span className="grid h-11 w-8 shrink-0 cursor-grab md:h-10 place-items-center opacity-50 group-hover:opacity-100 group-focus-within:opacity-100" style={{ color: 'var(--pm-text-3)' }} aria-hidden="true"><IconGrip size={16} /></span>
                            <button onClick={() => toggle(s.id)} role="checkbox" aria-checked={s.done} aria-label={s.text}
                              className="pm-focus pm-press grid size-11 shrink-0 place-items-center rounded-lg md:size-10">
                              <span className="grid size-5 place-items-center rounded-md"
                                style={s.done ? { background: 'var(--pm-st-active)', color: 'var(--pm-on-status)' } : { boxShadow: 'inset 0 0 0 1.5px var(--pm-text-3)' }}>
                                {s.done && <IconCheck size={14} stroke={2.5} />}
                              </span>
                            </button>
                            {editing !== s.id && <span className="pm-num w-5 shrink-0 text-right text-xs" style={{ color: 'var(--pm-text-3)' }}>{i + 1}.</span>}
                            {editing === s.id ? (
                              <form className="flex min-w-0 flex-1 flex-col gap-2 py-2 pl-1 sm:flex-row sm:items-center" onSubmit={e => { e.preventDefault(); setEditing(null); }}>
                                <label className="min-w-0 flex-1"><span className="sr-only">Treść kroku</span>
                                  <input autoFocus defaultValue={s.text} className="pm-input h-11 w-full px-2.5 text-sm md:h-10" onKeyDown={e => e.key === 'Escape' && setEditing(null)} />
                                </label>
                                <span className="flex justify-end gap-2">
                                  <Button onClick={() => setEditing(null)}>Anuluj</Button>
                                  <Button type="submit" variant="primary">Zapisz</Button>
                                </span>
                              </form>
                            ) : (
                              <span className="flex-1 py-2.5 pl-2 text-sm" style={s.done ? { color: 'var(--pm-text-3)', textDecoration: 'line-through' } : { fontWeight: isNext ? 600 : 400 }}>{s.text}</span>
                            )}
                            {isNext && editing !== s.id && <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--pm-accent-soft)', color: 'var(--pm-accent-text)' }}>Następny</span>}
                            {s.done && s.by && editing !== s.id && <span className="shrink-0"><AuthorTag author={s.by} compact /></span>}
                            {editing !== s.id && <Button variant="ghost" hasPopup expanded={menu === s.id} ariaLabel={`Działania dla kroku: ${s.text}`} onClick={() => setMenu(menu === s.id ? null : s.id)}><IconMore size={16} /></Button>}
                          </div>
                          {conflict && (
                            <p role="alert" className="mx-3 mb-2 flex items-start gap-2 rounded-lg px-3 py-2 text-[13px]" style={{ background: 'var(--pm-st-paused-soft)' }}>
                              <span style={{ color: 'var(--pm-st-paused)' }}><IconAlert size={15} /></span>
                              Nie oznaczono kroku: w międzyczasie ktoś go ponownie otworzył. Pokazujemy aktualny stan.
                            </p>
                          )}
                          {menu === s.id && (
                            <div role="menu" aria-label={`Działania dla kroku: ${s.text}`} className="pm-card absolute right-2 top-12 z-20 w-56 p-1.5" style={{ boxShadow: 'var(--pm-shadow-hover)' }}>
                              {[
                                { label: 'Edytuj treść', run: () => setEditing(s.id) },
                                { label: 'Przenieś wyżej', run: () => move(s.id, -1), disabled: i === 0 },
                                { label: 'Przenieś niżej', run: () => move(s.id, 1), disabled: i === list.length - 1 },
                                ...(s.done ? [{ label: 'Otwórz ponownie', run: () => toggle(s.id) }] : []),
                              ].map(m => (
                                <button key={m.label} role="menuitem" disabled={m.disabled} onClick={() => { m.run(); setMenu(null); }}
                                  className="pm-focus flex h-11 w-full items-center rounded-lg px-3 text-left text-sm md:h-10 hover:bg-[var(--pm-surface-2)] disabled:opacity-40">{m.label}</button>
                              ))}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
                <form className="pm-focus-within flex items-center gap-2 rounded-b-[14px] px-3 py-1" style={{ borderTop: list.length ? '1px solid var(--pm-line)' : undefined, borderRadius: list.length ? undefined : 14 }} onSubmit={e => e.preventDefault()}>
                  <span className="grid w-8 place-items-center" style={{ color: 'var(--pm-text-3)' }}><IconPlus size={16} /></span>
                  <label className="flex-1"><span className="sr-only">Nowy krok</span>
                    <input placeholder="Dodaj krok…" className="h-11 w-full md:h-10 bg-transparent text-sm outline-none placeholder:text-[var(--pm-text-3)]" />
                  </label>
                </form>
              </div>
            </section>

            <section aria-labelledby="hist-h">
              <h2 id="hist-h" className="mb-3 text-sm font-semibold">Historia</h2>
              <form className="pm-card pm-focus-within mb-4 p-3" onSubmit={e => e.preventDefault()}>
                <label><span className="sr-only">Nowy wpis w historii</span>
                  <textarea rows={2} placeholder="Co się zmieniło? Wynik, decyzja, blokada…" className="w-full resize-none bg-transparent px-1 text-sm outline-none placeholder:text-[var(--pm-text-3)]" />
                </label>
                <div className="flex justify-end"><Button variant="primary">Dodaj wpis</Button></div>
              </form>
              {fresh ? (
                <Notice tone="empty" title="Brak zapisanych aktualizacji">Wpisy dodane przez Ciebie lub agenta pojawią się tutaj.</Notice>
              ) : (
                <ol className="space-y-1">
                  {ENTRIES.map(e => (
                    <li key={e.id} className="flex gap-3 rounded-[12px] p-3 hover:bg-[var(--pm-surface-2)]">
                      <span className="pt-0.5"><AuthorTag author={e.author} compact /></span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span className="font-semibold" style={{ color: e.author.kind === 'agent' ? 'var(--pm-agent)' : 'var(--pm-text)' }} aria-hidden="true">{authorLabel(e.author)}</span>
                          <span className="pm-num" style={{ color: 'var(--pm-text-3)' }}>{e.when}</span>
                          {e.corrected && (
                            <button onClick={() => setShowOld(showOld === e.id ? null : e.id)} aria-expanded={showOld === e.id}
                              className="pm-focus inline-flex min-h-11 md:min-h-10 items-center rounded font-medium underline decoration-dotted underline-offset-2" style={{ color: 'var(--pm-st-paused)' }}>
                              Skorygowano · {showOld === e.id ? 'ukryj' : 'pokaż'} pierwotną treść
                            </button>
                          )}
                        </div>
                        <p className="mt-1 text-sm leading-relaxed">{e.text}</p>
                        {showOld === e.id && <p className="mt-2 rounded-lg px-3 py-2 text-[13px]" style={{ background: 'var(--pm-surface-2)', color: 'var(--pm-text-2)' }}><span className="sr-only">Pierwotna treść: </span><s>{e.corrected}</s></p>}
                      </div>
                      <Button variant="ghost" ariaLabel="Koryguj wpis" className="self-start"><IconPencil size={15} /></Button>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <aside className="space-y-6">
            <section className="pm-card p-5" aria-labelledby="desc-h">
              <div className="mb-1 flex items-center justify-between"><Label id="desc-h">Opis</Label><Button variant="ghost" ariaLabel="Edytuj opis"><IconPencil size={15} /></Button></div>
              {fresh ? <Empty>Brak opisu.</Empty> : <p className="text-sm leading-relaxed" style={{ color: 'var(--pm-text-2)' }}>Osobisty rejestr projektów z dashboardem, listą i kartą projektu. Agenci odczytują i aktualizują kontekst przez lokalny MCP.</p>}
            </section>
            <section className="pm-card p-5" aria-labelledby="plan-h">
              <div className="mb-1 flex items-center justify-between"><Label id="plan-h">Plan</Label><Button variant="ghost" ariaLabel="Edytuj plan"><IconPencil size={15} /></Button></div>
              {fresh ? <Empty>Plan jest opcjonalny. Możesz prowadzić same kroki.</Empty>
                : <p className="text-sm leading-relaxed" style={{ color: 'var(--pm-text-2)' }}>Faza 1: aplikacja i MCP na Macu. Faza 2: stała instalacja na Zimie z przeniesieniem danych.</p>}
            </section>
            <section className="pm-card p-5" aria-labelledby="links-h">
              <div className="mb-1 flex items-center justify-between"><Label id="links-h">Szczegóły i linki</Label><Button variant="ghost" ariaLabel="Edytuj szczegóły i linki"><IconPencil size={15} /></Button></div>
              {fresh ? <Empty>Brak szczegółów i linków.</Empty> : (
                <>
                  <p className="mb-3 text-sm leading-relaxed" style={{ color: 'var(--pm-text-2)' }}>Repozytorium project-manager, gałąź dev. Faza 1 na Macu, docelowo Zima w sieci lokalnej.</p>
                  <ul className="space-y-1">
                    {LINKS.map(l => (
                      <li key={l.label}>
                        <a href="#" className="pm-focus flex min-h-11 md:min-h-10 items-center gap-2 rounded-[10px] px-2 text-sm hover:bg-[var(--pm-surface-2)]">
                          <span style={{ color: 'var(--pm-text-3)' }}><IconLink size={15} /></span>
                          <span className="flex-1 truncate font-medium">{l.label}</span>
                          <span className="text-xs" style={{ color: 'var(--pm-text-3)' }}>{l.host}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </aside>
        </div>
      </div>
    </Shell>
  );
};
