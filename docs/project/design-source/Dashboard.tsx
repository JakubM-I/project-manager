import { useState } from 'react';
import { Shell, StatePicker, StatusBadge, AuthorTag, Progress, Button, Notice, PROJECTS, IconPlus, IconArrowRight, IconRefresh, type Author, type Status } from './kit';

type View = 'normal' | 'empty' | 'noActive' | 'error';

const ACTIVITY: { project: string; status: Status; what: string; author: Author; when: string }[] = [
  { project: 'Project Manager', status: 'active', what: 'Zaktualizowano bieżący stan i oznaczono krok „Specyfikacja” jako wykonany', author: { kind: 'agent', name: 'Claude Code' }, when: '12 min' },
  { project: 'CalTracking', status: 'active', what: 'Dodano krok „Dodać zapis do HealthKit”', author: { kind: 'owner' }, when: '2 godz.' },
  { project: 'Expanse Tracker', status: 'active', what: 'Wpis: import CSV rozpoznaje trzy formaty wyciągów', author: { kind: 'agent', name: 'Codex' }, when: 'wczoraj' },
  { project: 'Jesienne spacery', status: 'paused', what: 'Zmieniono status na Wstrzymany', author: { kind: 'owner' }, when: '3 dni' },
  { project: 'Command Cheatsheet', status: 'done', what: 'Zakończono projekt', author: { kind: 'owner' }, when: '2 tyg.' },
];

export const Dashboard = () => {
  const [view, setView] = useState<View>('normal');
  const active = view === 'normal' ? PROJECTS.filter(p => p.status === 'active') : [];
  const activity = view === 'normal' || view === 'noActive' ? ACTIVITY : [];

  return (
    <Shell active="dashboard" review={
      <StatePicker value={view} onChange={setView} options={[
        { id: 'normal', label: 'Typowy' }, { id: 'noActive', label: 'Brak projektów w realizacji' },
        { id: 'empty', label: 'Pusty rejestr' }, { id: 'error', label: 'Błąd odczytu' }]} />
    }>
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--pm-text-2)' }}>Projekty w toku i ostatnie zmiany</p>
          </div>
          <Button variant="primary" ariaLabel="Dodaj projekt"><IconPlus size={16} stroke={2} /><span className="hidden sm:inline">Dodaj projekt</span></Button>
        </div>

        {view === 'error' ? (
          <Notice tone="error" title="Nie udało się wczytać projektów"
            action={<Button><IconRefresh size={16} />Spróbuj ponownie</Button>}>
            Usługa nie odpowiada. Twoje projekty nie zostały usunięte – spróbuj ponownie za chwilę.
          </Notice>
        ) : view === 'empty' ? (
          <Notice tone="empty" title="Rejestr jest pusty"
            action={<Button variant="primary"><IconPlus size={16} stroke={2} />Dodaj pierwszy projekt</Button>}>
            Wystarczy nazwa. Opis, stan i kroki możesz dodać później – albo poproś agenta, żeby dodał prowadzony projekt.
          </Notice>
        ) : (
          <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
            <section aria-labelledby="active-h">
              <div className="mb-3 flex items-baseline justify-between">
                <h2 id="active-h" className="text-sm font-semibold">W realizacji <span className="pm-num ml-1 font-normal" style={{ color: 'var(--pm-text-3)' }}>{active.length}</span></h2>
                <a href="#" className="pm-focus inline-flex min-h-11 items-center rounded px-1 text-sm font-medium md:min-h-10" style={{ color: 'var(--pm-accent-text)' }}>Wszystkie projekty</a>
              </div>
              {active.length === 0 ? (
                <Notice tone="empty" title="Żaden projekt nie jest w realizacji">
                  Wstrzymane i planowane projekty znajdziesz na liście wszystkich projektów.
                </Notice>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {active.map(p => (
                    <a key={p.id} href="#" className="pm-card pm-card-hover pm-focus group flex flex-col gap-4 p-5">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-base font-semibold">{p.name}</h3>
                        <StatusBadge status={p.status} size="sm" />
                      </div>
                      <p className="line-clamp-3 text-sm leading-relaxed" style={{ color: p.state ? 'var(--pm-text-2)' : 'var(--pm-text-3)' }}>{p.state || 'Bez opisu bieżącego stanu'}</p>
                      <div className="rounded-[10px] px-3 py-2.5" style={{ background: p.next ? 'var(--pm-accent-soft)' : 'var(--pm-surface-2)' }}>
                        <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: p.next ? 'var(--pm-accent-text)' : 'var(--pm-text-3)' }}>Następny krok</p>
                        <p className="mt-0.5 text-sm font-medium" style={{ color: p.next ? 'var(--pm-text)' : 'var(--pm-text-2)' }}>
                          {p.next ?? (p.stepsTotal > 0 ? 'Wszystkie kroki wykonane' : 'Brak zaplanowanego kroku')}
                        </p>
                      </div>
                      <div className="mt-auto flex items-center justify-between gap-2">
                        <Progress done={p.stepsDone} total={p.stepsTotal} />
                        <span className="flex items-center gap-2 text-xs" style={{ color: 'var(--pm-text-3)' }}>
                          <AuthorTag author={p.updatedBy} compact />{p.updated}
                        </span>
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </section>

            <section aria-labelledby="activity-h">
              <h2 id="activity-h" className="mb-3 text-sm font-semibold">Ostatnia aktywność</h2>
              {activity.length === 0 ? (
                <Notice tone="empty" title="Brak aktywności" />
              ) : (
                <ol className="pm-card divide-y" style={{ borderColor: 'var(--pm-line)' }}>
                  {activity.map((a, i) => (
                    <li key={i} style={{ borderColor: 'var(--pm-line)' }}>
                      <a href="#" className="pm-focus flex gap-3 px-4 py-3.5 hover:bg-[var(--pm-surface-2)]" style={{ borderRadius: i === 0 ? '14px 14px 0 0' : i === activity.length - 1 ? '0 0 14px 14px' : 0 }}>
                        <span className="pt-0.5"><AuthorTag author={a.author} compact /></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold">{a.project}</span>
                            <span className="pm-num shrink-0 text-xs" style={{ color: 'var(--pm-text-3)' }}>{a.when}</span>
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug" style={{ color: 'var(--pm-text-2)' }}>{a.what}</span>
                          <span className="mt-1.5 block"><StatusBadge status={a.status} size="sm" /></span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ol>
              )}
              <a href="#" className="pm-focus mt-2 inline-flex min-h-11 items-center gap-1 rounded px-1 text-sm font-medium md:min-h-10" style={{ color: 'var(--pm-accent-text)' }}>
                Wszystkie projekty <IconArrowRight size={14} />
              </a>
            </section>
          </div>
        )}
      </div>
    </Shell>
  );
};
