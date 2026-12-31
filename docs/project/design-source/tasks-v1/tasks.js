/* Makieta S-006 „Zadania”. Dane przykładowe. Plik jest wspólny dla podglądu lokalnego i MagicPath. */
export function mountTasks(root) {
  const off = new AbortController(), on = (t, f) => root.addEventListener(t, f, { signal: off.signal });
  const IC = {
    house: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    list: '<path d="M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13"/>',
    board: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 7v7M12 7v4M16 7v9"/>',
    plus: '<path d="M5 12h14M12 5v14"/>', check: '<path d="M20 6 9 17l-5-5"/>', play: '<path d="M6 4v16l13-8z"/>', back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    open: '<path d="M5 12h14M13 6l6 6-6 6"/>', more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
    flag: '<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/>',
    search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
    moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    spark: '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/>' };
  const ic = (n, s = 16, w = 1.5) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;
  const COLS = { planned: 'Planowane', active: 'W realizacji', done: 'Zakończone' };
  const DONE_LIMIT = 5; /* w panelu 10; tu mniej, żeby pokazać „Pokaż starsze” */
  /* Projekty od ostatnio zmienionego. Krok: [treść, kolumna, autor (null = Ty), godziny od zmiany] */
  const SAMPLE = [
    ['Project Manager', 'active', [['Panel i logowanie', 'done', null, 300], ['Serwer MCP na Zimie', 'done', 'Codex', 120], ['Nowy układ karty projektu i osobne pole technologii', 'active', 'Codex', 3], ['Nowy układ dashboardu i listy projektów', 'planned'], ['Tablica zadań ze wszystkich projektów', 'planned']]],
    ['PDF to Markdown', 'active', [['Silnik konwersji', 'done', 'Claude Code', 210], ['Interfejs aplikacji', 'done', 'Claude Code', 27], ['Sprawdzenie na prawdziwych dokumentach i zamknięcie wersji 1.0', 'active', null, 5], ['Przygotowanie do publikacji w App Store', 'planned']]],
    ['one-sheet', 'active', [['Etap 5 — Synchronizacja', 'done', 'Claude Code', 49], ['Etap 6 — Wykończenie i instalacja', 'done', 'Claude Code', 22], ['Etap 7 — Przygotowanie do publikacji w App Store', 'planned']]],
    ['Python ADK Learning – kurs i platforma nauki', 'active', [['Materiały modułów 1–2', 'done', 'Codex', 260], ['Opracowanie materiałów modułów 3–4: klasy, modele obiektowe, typowanie, walidacja i API', 'planned'], ['Ćwiczenia i testy do modułów 3–4', 'planned'], ['Publikacja platformy w sieci lokalnej', 'planned']]],
    ['Sterowanie flow agenta YoouTubeR', 'planned', [['Spisać etapy, którymi ma sterować agent', 'planned']]],
    ['Remont łazienki (przykład)', 'paused', [['Wybrać płytki', 'done', null, 400], ['Potwierdzić termin z hydraulikiem', 'planned']]],
    ['Strona wizytówka (przykład)', 'done', [['Opublikować stronę', 'done', null, 2600]]]];
  const VIEWS = [['typowy', 'Typowy'], ['start', 'Pierwsze otwarcie'], ['wszystkie', 'Wszystkie projekty'], ['menu', 'Menu zadania'], ['dodawanie', 'Dodawanie zadania'], ['przeniesiono', 'Po przeniesieniu'], ['konflikt', 'Konflikt'], ['blad-zapisu', 'Błąd zapisu'], ['brak-wynikow', 'Brak wyników'], ['pusty', 'Brak zadań'], ['ladowanie', 'Ładowanie'], ['blad', 'Błąd odczytu']];
  const q = new URLSearchParams(location.hash.slice(1));
  if (q.get('motyw') === 'dark') document.documentElement.classList.add('dark');
  let view = q.get('stan') || 'typowy', T, scope, text, tab, menu, adding, addErr, toast, note, older, dragId;

  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const ago = h => h < 1 ? 'teraz' : h < 24 ? `${Math.floor(h)} godz. temu` : h < 48 ? 'wczoraj' : h < 168 ? `${Math.floor(h / 24)} dni temu` : h < 840 ? `${Math.floor(h / 168)} tyg. temu` : '10 wrz 2026';
  const mark = a => `<span class="pm-author ${a ? 'pm-author--agent' : ''}" title="${a ? 'Agent · ' + a : 'Ty'}"><span class="pm-author__mark">${ic(a ? 'spark' : 'user', 12, 2)}</span><span class="pm-sr-only">${a ? 'Agent · ' + a : 'Ty'},</span></span>`;
  const load = () => {
    T = [];
    SAMPLE.forEach(([p, ps, steps], pi) => steps.forEach(([x, c, a = null, h = 0], i) => T.push({ id: `${pi}-${i}`, p, ps, pi, i, x, c: view === 'start' && c === 'active' ? 'planned' : c, a, h })));
    scope = 'open'; text = ''; tab = view === 'start' ? 'planned' : 'active'; menu = adding = addErr = toast = note = null; older = false;
    if (view === 'wszystkie') scope = 'all';
    if (view === 'menu') { menu = '2-2'; tab = 'planned'; }
    if (view === 'dodawanie') adding = true;
    if (view === 'przeniesiono') { move('1-2', 'done'); tab = 'active'; }
    if (view === 'konflikt') { Object.assign(byId('0-2'), { c: 'done', a: 'Codex', h: 0 }); note = { id: '0-2', k: 'conflict' }; tab = 'done'; }
    if (view === 'blad-zapisu') { note = { id: '2-2', k: 'error', to: 'active' }; tab = 'planned'; }
    if (view === 'brak-wynikow') text = 'faktura';
    if (view === 'pusty') T = [];
  };
  const byId = id => T.find(t => t.id === id);
  const isNext = t => t.c !== 'done' && !T.some(o => o.pi === t.pi && o.i < t.i && o.c !== 'done');
  const visible = () => T.filter(t => (scope === 'all' || (scope === 'open' ? ['active', 'planned'].includes(t.ps) : t.pi === +scope)) && (t.x + ' ' + t.p).toLowerCase().includes(text.trim().toLowerCase()));
  function move(id, to) {
    const t = byId(id); if (!t || t.c === to) return;
    toast = { id, from: { c: t.c, a: t.a, h: t.h }, to }; note = null;
    Object.assign(t, { c: to, a: null, h: 0 });
  }

  const pick = (t, c) => ({ planned: ['Przenieś do planowanych', 'back'], active: [t.c === 'done' ? 'Wznów realizację' : 'Rozpocznij', 'play'], done: ['Oznacz jako zakończone', 'check'] })[c];
  function card(t, badge = false) {
    const total = T.filter(o => o.pi === t.pi).length, n = note?.id === t.id ? note : null;
    const meta = t.c === 'planned' ? `${badge && isNext(t) ? '<span class="t-next">Następny</span>' : ''}<span class="pm-num">Krok ${t.i + 1} z ${total}</span>`
      : `${mark(t.a)}<span><span class="pm-sr-only">${t.c === 'active' ? 'rozpoczęto' : 'zakończono'} </span><time class="pm-num">${ago(t.h)}</time></span>`;
    const act = t.c === 'planned' ? `<button class="pm-btn pm-btn--ghost pm-focus pm-press" data-move="active" data-id="${t.id}" aria-label="Rozpocznij: ${esc(t.x)}">Rozpocznij</button>`
      : t.c === 'active' ? `<button class="pm-btn pm-btn--ghost pm-focus pm-press" data-move="done" data-id="${t.id}" aria-label="Zakończ: ${esc(t.x)}">Zakończ</button>` : '';
    return `<li class="t-card t-card--${t.c}" draggable="true" data-card="${t.id}">
      <div class="t-card__top"><a href="#" class="t-card__project pm-focus" title="${esc(t.p)}"><span><span class="pm-sr-only">Projekt: </span>${esc(t.p)}</span></a>
      ${['paused', 'done'].includes(t.ps) ? `<span class="pm-status pm-status--sm pm-status--${t.ps}"><span class="pm-status__dot"></span>${t.ps === 'done' ? 'Zakończony' : 'Wstrzymany'}</span>` : ''}
      <button class="pm-btn pm-btn--ghost pm-focus pm-press t-card__menu" data-menu="${t.id}" aria-haspopup="menu" aria-expanded="${menu === t.id}" aria-label="Działania zadania: ${esc(t.x)}">${ic('more', 18, 2)}</button></div>
      <p class="t-card__text" title="${esc(t.x)}">${esc(t.x)}</p>
      ${n ? `<div role="alert" class="pm-step__notice pm-step__notice--${n.k}"><span class="pm-step__notice-icon">${ic('alert')}</span><span class="pm-step__notice-text">${n.k === 'conflict' ? 'Nie przeniesiono. W międzyczasie Codex oznaczył to zadanie jako wykonane. Widzisz aktualny stan.' : 'Nie zapisano zmiany. Zadanie zostało w kolumnie „Planowane”.'}</span>${n.k === 'error' ? `<button class="pm-btn pm-btn--secondary pm-focus pm-press" data-move="${n.to}" data-id="${t.id}">Ponów</button>` : ''}</div>` : ''}
      <div class="t-card__foot"><span class="t-card__meta">${meta}</span>${act}</div>
      ${menu === t.id ? `<div class="t-menu" role="menu" aria-label="Działania zadania">${Object.keys(COLS).filter(c => c !== t.c).map(c => `<button role="menuitem" data-move="${c}" data-id="${t.id}">${ic(pick(t, c)[1])}${pick(t, c)[0]}</button>`).join('')}<hr><button role="menuitem">${ic('open')}Otwórz projekt</button></div>` : ''}</li>`;
  }
  /* Odznaka „Następny” tylko tam, gdzie nie mówi o tym nagłówek grupy. */
  const ul = (a, badge = false) => `<ul class="t-list">${a.map(t => card(t, badge)).join('')}</ul>`;
  function column(c, all) {
    let a = all.filter(t => t.c === c), body;
    if (view === 'ladowanie') body = `<div class="t-list" aria-hidden="true">${'<div class="t-skel"><i style="width:40%"></i><i style="width:90%"></i><i style="width:60%"></i></div>'.repeat(c === 'active' ? 2 : 3)}</div>`;
    else if (!a.length) body = `<p class="t-empty">${c === 'planned' ? 'Brak planowanych zadań. Dodaj zadanie albo zaplanuj kroki na karcie projektu.' : c === 'active' ? 'Nic nie jest w realizacji. Wybierz „Rozpocznij” przy zadaniu, które zaczynasz.' : 'Tu pojawią się zakończone zadania.'}</p>`;
    else if (c === 'planned') {
      const nx = a.filter(isNext), rest = a.filter(t => !isNext(t));
      body = !/^\d/.test(scope) && nx.length && rest.length ? `<h3 class="t-group">Następne w projektach</h3>${ul(nx)}<h3 class="t-group">Dalsze</h3>${ul(rest)}` : ul(a, true);
    } else {
      a.sort((x, y) => x.h - y.h);
      const cut = c === 'done' && !older && a.length > DONE_LIMIT;
      body = ul(cut ? a.slice(0, DONE_LIMIT) : a) + (cut ? `<button class="pm-btn pm-btn--ghost pm-focus pm-press t-more" data-older>Pokaż starsze (${a.length - DONE_LIMIT})</button>` : '');
    }
    return `<section class="t-col" data-col="${c}" ${tab === c ? '' : 'data-hidden'} aria-labelledby="h-${c}"><h2 class="t-col__head" id="h-${c}"><span class="t-col__dot" style="background:var(--pm-st-${c})"></span>${COLS[c]}${view === 'ladowanie' ? '' : `<span class="t-col__count pm-num">${a.length}</span>`}</h2>${body}</section>`;
  }
  const notice = (tone, t, b, act = '') => `<div class="pm-notice pm-notice--${tone}" ${tone === 'error' ? 'role="alert"' : ''}>${ic(tone === 'error' ? 'alert' : 'board', 20)}<div class="pm-notice__body"><p class="pm-notice__title">${t}</p><p class="pm-notice__text">${b}</p></div>${act}</div>`;
  const projects = () => SAMPLE.map((s, i) => [i, s[0], s[1]]);
  const form = () => `<form class="pm-card pm-add-form" novalidate aria-labelledby="add-h"><div class="pm-add-form__head"><h2 id="add-h" class="pm-add-form__title">Nowe zadanie</h2></div>
    <div class="pm-field"><label for="ap">Projekt</label><select id="ap" class="pm-input">${projects().filter(p => p[2] !== 'done').map(([i, n]) => `<option value="${i}" ${String(i) === scope ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
    <div class="pm-field"><label for="ax">Zadanie <span class="pm-field__hint">Trafi na koniec listy kroków w tym projekcie</span></label><input id="ax" class="pm-input" placeholder="np. Sprawdzić eksport na telefonie" aria-invalid="${!!addErr}" ${addErr ? 'aria-describedby="axe"' : ''}>${addErr ? '<p id="axe" class="pm-field__error">Wpisz treść zadania, żeby je zapisać.</p>' : ''}</div>
    <div class="pm-add-form__actions"><button type="button" class="pm-btn pm-btn--secondary pm-focus pm-press" data-cancel>Anuluj</button><button type="submit" class="pm-btn pm-btn--primary pm-focus pm-press">Dodaj zadanie</button></div></form>`;
  function content() {
    const none = !T.length && view === 'pusty', v = visible(), broken = view === 'blad';
    const head = `<div class="pm-page-header"><div><h1 class="pm-page-title">Zadania</h1><p class="pm-page-subtitle">Kroki ze wszystkich projektów w jednym miejscu</p></div>${none || broken || adding ? '' : `<button class="pm-btn pm-btn--primary pm-focus pm-press" data-add aria-label="Dodaj zadanie">${ic('plus', 16, 2)}<span class="pm-add-label">Dodaj zadanie</span></button>`}</div>`;
    if (broken) return head + notice('error', 'Nie udało się wczytać zadań', 'To błąd odczytu. Twoje zadania nie zostały usunięte.', '<button class="pm-btn pm-btn--secondary pm-focus pm-press" data-reset>Spróbuj ponownie</button>');
    if (none) return head + (adding ? form() : '') + notice('empty', 'Nie masz jeszcze zadań', 'Zadania powstają z kroków projektów. Dodaj pierwsze tutaj albo na karcie projektu.', adding ? '' : `<button class="pm-btn pm-btn--primary pm-focus pm-press" data-add>${ic('plus', 16, 2)}Dodaj pierwsze zadanie</button>`);
    const opt = (k, l) => `<option value="${k}" ${String(scope) === String(k) ? 'selected' : ''}>${esc(l)}</option>`;
    const bar = `<div class="t-toolbar"><label class="pm-search"><span class="pm-sr-only">Szukaj w zadaniach</span><span class="pm-search__icon">${ic('search')}</span><input id="sq" class="pm-input pm-search__input" placeholder="Szukaj w zadaniach" value="${esc(text)}"></label>
      <label><span class="pm-sr-only">Projekty</span><select id="sc" class="pm-input">${opt('open', 'Planowane i prowadzone projekty')}${opt('all', 'Wszystkie projekty')}<optgroup label="Jeden projekt">${projects().map(([i, n]) => opt(i, n)).join('')}</optgroup></select></label></div>`;
    if (!v.length) return head + (adding ? form() : '') + bar + notice('empty', 'Brak pasujących zadań', text ? `Nic nie pasuje do „${esc(text)}” w wybranych projektach.` : 'Wybrany projekt nie ma jeszcze zadań.', '<button class="pm-btn pm-btn--secondary pm-focus pm-press" data-clear>Wyczyść wyszukiwanie i filtr</button>');
    const tabs = `<div class="t-tabs" role="tablist" aria-label="Kolumna tablicy">${Object.entries(COLS).map(([c, l]) => `<button role="tab" class="t-tab pm-focus" aria-selected="${tab === c}" tabindex="${tab === c ? 0 : -1}" data-tab="${c}">${l}${view === 'ladowanie' ? '' : `<span class="pm-num">${v.filter(t => t.c === c).length}</span>`}</button>`).join('')}</div>`;
    return head + (adding ? form() : '') + bar + tabs + `<div class="t-board" ${view === 'ladowanie' ? 'aria-busy="true"' : ''}>${Object.keys(COLS).map(c => column(c, v)).join('')}</div>`;
  }
  function render(focus = '') {
    const nav = (c, s) => [['house', 'Dashboard', 'Dashboard'], ['list', 'Wszystkie projekty', 'Projekty'], ['board', 'Zadania', 'Zadania']].map(([i, l, m]) => { const cur = i === 'board'; return `<a href="#" class="${c} pm-focus ${cur ? c + '--current' : ''}" ${cur ? 'aria-current="page"' : ''}>${ic(i, s, cur ? 2 : 1.5)}${s === 20 ? m : l}</a>`; }).join('');
    const brand = `<div class="pm-brand"><span class="pm-brand__mark">${ic('flag', 16, 2)}</span><span>Project Manager</span></div>`, theme = `<button class="pm-btn pm-btn--ghost pm-focus" data-theme aria-label="Zmień motyw">${ic('moon', 18)}</button>`;
    root.innerHTML = `<div class="pm-root pm-shell"><aside class="pm-sidebar">${brand}<nav class="pm-nav">${nav('pm-nav__item', 18)}</nav><div class="pm-sidebar__footer">${theme}</div></aside><div class="pm-main-column"><header class="pm-topbar">${brand}${theme}</header><main class="pm-content"><div class="pm-content__inner">
      ${q.get('embed') ? '' : `<div class="rv"><span>Podgląd stanu</span><select id="vs" aria-label="Stan makiety">${VIEWS.map(([k, l]) => `<option value="${k}" ${k === view ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`}${content()}</div></main><nav class="pm-bottom-nav">${nav('pm-bottom-nav__item', 20)}</nav></div>
      <div class="t-toast" role="status">${toast ? `<span>Przeniesiono do „${COLS[toast.to]}”</span><button class="pm-btn pm-focus" data-undo>Cofnij</button>` : ''}</div></div>`;
    if (focus) root.querySelector(focus)?.focus();
  }
  on('click', e => {
    const t = e.target.closest('a,button');
    if (!t) { if (menu) { menu = null; render(); } return; }
    if (t.matches('a')) return e.preventDefault();
    const d = t.dataset;
    if (d.menu) { menu = menu === d.menu ? null : d.menu; render(menu ? '[role=menuitem]' : `[data-menu="${d.menu}"]`); }
    else if (d.move) { menu = null; move(d.id, d.move); render('[data-undo]'); }
    else if (d.tab) { tab = d.tab; render(`[data-tab=${tab}]`); }
    else if ('undo' in d) { const id = toast.id; Object.assign(byId(id), toast.from); toast = null; render(`[data-menu="${id}"]`); }
    else if ('add' in d) { adding = true; render('#ap'); }
    else if ('cancel' in d) { adding = addErr = null; render('[data-add]'); }
    else if ('clear' in d) { text = ''; scope = 'open'; render('#sq'); }
    else if ('older' in d) { older = true; render(); }
    else if ('reset' in d) { view = 'typowy'; load(); render(); }
    else if ('theme' in d) document.documentElement.classList.toggle('dark');
    else if (t.type !== 'submit' && menu) { menu = null; render(); }
  });
  on('keydown', e => {
    if (menu) {
      const items = [...root.querySelectorAll('[role=menuitem]')], i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { const id = menu; menu = null; render(`[data-menu="${id}"]`); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
    } else if (e.target.dataset?.tab && /^Arrow(Left|Right)$/.test(e.key)) {
      const k = Object.keys(COLS); tab = k[(k.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : 2)) % 3]; render(`[data-tab=${tab}]`);
    }
  });
  on('submit', e => {
    e.preventDefault();
    const x = root.querySelector('#ax').value.trim(), pi = +root.querySelector('#ap').value;
    if (!x) { addErr = true; render('#ax'); return; }
    T.push({ id: `n${T.length}`, p: SAMPLE[pi][0], ps: SAMPLE[pi][1], pi, i: T.filter(t => t.pi === pi).length, x, c: 'planned', a: null, h: 0 });
    adding = addErr = null; tab = 'planned'; if (view === 'pusty') view = 'typowy'; render('[data-add]');
  });
  on('change', e => {
    if (e.target.id === 'vs') { view = e.target.value; load(); render(); }
    if (e.target.id === 'sc') { scope = e.target.value; render('#sc'); }
  });
  on('input', e => { if (e.target.id === 'sq') { text = e.target.value; const c = e.target.selectionStart; render('#sq'); root.querySelector('#sq').setSelectionRange(c, c); } });
  /* Przeciąganie zmienia tylko kolumnę. Kolejność ustala się na karcie projektu. */
  on('dragstart', e => { const c = e.target.closest?.('[data-card]'); if (c) { dragId = c.dataset.card; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); c.classList.add('t-card--drag'); } });
  on('dragover', e => { const c = e.target.closest('[data-col]'); root.querySelectorAll('.t-col--over').forEach(x => x !== c && x.classList.remove('t-col--over')); if (c && dragId && byId(dragId).c !== c.dataset.col) { e.preventDefault(); c.classList.add('t-col--over'); } });
  on('drop', e => { const c = e.target.closest('[data-col]'); if (c && dragId) { e.preventDefault(); move(dragId, c.dataset.col); dragId = null; render(); } });
  on('dragend', () => { dragId = null; render(); });
  load(); render();
  return () => off.abort();
}
