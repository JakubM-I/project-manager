# M-007 — docelowa aplikacja na Zimie

## Decyzja i konfiguracja

Właściciel rozpoczął M-007 od pustej bazy produkcyjnej i utworzył konto docelowe. Dane próbne z Maca i Zimy zachowano osobno. Dostęp wyłącznie w LAN.

| Element | Stan |
| --- | --- |
| Adres panelu | https://192.0.2.10:3100/ |
| Obraz aplikacji | project-manager:card-4dede61 (M-008-TASK-002, aktywacja po ID obrazu) |
| Backend | project-manager, restart unless-stopped, sieć Docker project-manager, port niepublikowany |
| Proxy | project-manager-proxy, Caddy 2.11.9, restart unless-stopped, port hosta 192.0.2.10:3100 |
| Baza SQLite | /srv/AppData/project-manager/db/project-manager.sqlite |
| Caddy CA i konfiguracja | /srv/AppData/project-manager/caddy-data i caddy-config |
| Skrypty | /srv/DockerProjects/project-manager |
| Kopie produkcji | /srv/DockerProjects/project-manager/backups/production |
| Harmonogram | project-manager-backup.timer, 02:30 UTC, retencja 14 dni |

Klucz lokalnego CA pozostał na Zimie. Produkcyjny proxy używa kopii CA z próby, więc zaufanie ustanowione na Macu nadal działa. Kontenery próbne zatrzymano i zachowano ich dane.

## Dowody odbioru

- Świeży backend zwrócił HTTP 200 na /healthz oraz zero rekordów w tabeli projects. Właściciel ręcznie utworzył konto, potwierdził logowanie do produkcji i ponownie potwierdził je po restarcie backendu oraz proxy.
- Codex sprawdził z Maca produkcyjne HTTPS z zaufanym certyfikatem. /healthz i panel zwróciły HTTP 200. Chroniony /api/projects bez sesji zwrócił HTTP 401. POST /mcp zwrócił HTTP 404.
- Kopia produkcyjna `pm-20261218T225603Z.sqlite` wykonana przez systemd z wynikiem OK. Właściciel potwierdził zgodną sumę SHA-256. Timer pozostał aktywny po restarcie kontenerów, najbliższy termin 2026-12-19 03:30 CET.
- Odtwarzanie kopii, próba zachowania nowszych wpisów i symulacja awarii backupu zostały zaliczone w odrębnym środowisku [M-006](zima-rehearsal.md). Produkcja rozpoczęta od pustej bazy; nowe projekty może samodzielnie wprowadzać właściciel.
- Logowanie po restarcie potwierdził właściciel 2026-12-18. Potwierdzenie automatycznego startu po pełnym restarcie Zimy można wykonać przy najbliższym planowym restarcie hosta. Ustawienie restart unless-stopped jest aktywne dla obu kontenerów produkcyjnych.

## Odbiór i dalsze kroki

M-007 zakończony pomyślnie w zakresie samodzielnego panelu. MCP (M-004-TASK-002, pozostałe M-004 i M-005) oraz próby z klientami pozostają otwarte. Kopia na drugi fizyczny nośnik jest odłożona do instalacji dysku zewnętrznego. Dostęp zewnętrzny pozostaje odłożony zgodnie z decyzją właściciela.

## Odbiór odczytowego MCP po wdrożeniu

- Wersja `project-manager:mcp-read1` na tym samym wolumenie, z jawnym `PM_MCP_ENABLED=true`. Przed zmianą wykonano kopię produkcji i zachowano poprzedni kontener. Lokalnie przeszło 125 testów, typecheck oraz build.
- Produkcyjne HTTPS i panel działały po przełączeniu. MCP bez tokenu odpowiedziało HTTP 403. Właściciel wydał token klienta Codex i skonfigurował natywny serwer w aplikacji Codex.
- Po ponownym uruchomieniu Codexa narzędzia `search_projects` i `read_project_card` zadziałały na Zimie. Odczyt nieznanego ID zwrócił `not_found`. Po ręcznym utworzeniu pierwszej karty przez właściciela wyszukiwanie i odczyt po dokładnym ID zwróciły zgodną kartę, stan, kroki i historię. Dane rzeczywiste i poświadczenia pozostają poza dokumentacją.
- Kolejny zakres to wiarygodne rozpoznanie powiązania katalogu oraz zapisy w M-004-TASK-002–004.


## Aktualizacja pełnego MCP — 2026-12-20

Wersja `project-manager:mcp-accepted-16c0327` z zaakceptowanego commita `16c0327` (M-004, DL-039) uruchomiona w produkcji. Dotychczasowy adres, nazwa backendu, sieć, proxy i ścieżka DB pozostają obowiązujące. Wdrożenie przez właściciela z paczki `.local-data/zima-release/project-manager-zima-mcp-16c0327.tar.gz` (SHA-256 `844eb07ea1827d926a02738f9c65f5e451876e1c633a5c1b574ebd38bf59db92`), z osobnym krokiem `prepare` i `activate` skryptu `deploy/zima/mcp-upgrade.sh` z paczki.

- Przygotowanie: obraz zbudowany, kopia SQLite `backups/mcp-16c0327/prepare-20261220T163932Z/pm-20261220T163933Z.sqlite` zweryfikowana SHA-256; migracja kopii 007 → 010 zachowała wszystkie stare kolumny 14 tabel, 1 projekt i 1 token, integralność i relacje poprawne. Produkcja pozostawała na `mcp-read1` do przełączenia.
- Przełączenie: przy zatrzymanym proxy świeża kopia `backups/mcp-16c0327/activate-20261220T164016Z/pm-20261220T164027Z.sqlite` zweryfikowana; migracja osobnego kandydata ponownie przeszła, aktywna baza ma wersję 010, jeden projekt, integralność OK i zero błędów FK. Poprzedni zatrzymany kontener `project-manager-pre-mcp-16c0327`, poprzedni katalog `/srv/AppData/project-manager/db-pre-mcp-16c0327` i kopie zachowane. Aktywny backend `project-manager` korzysta ze zwykłego `/srv/AppData/project-manager/db`. Po ponownym otwarciu dostępu ewentualny powrót do starej wersji wymaga uwzględnienia późniejszych produkcyjnych zapisów.
- Niezależny odczyt przez zaufany LAN HTTPS z Maca: `/healthz` 200, panel 200, `/api/projects` bez sesji 401; MCP bez tokena 403; dotychczasowe poświadczenie klienta Codex uzyskało listę 10 narzędzi, w tym `create_project`, powiązanie/poświadczenie kontekstu i wszystkie 4 operacje postępu. Bez mutacji karty.
- Lokalny pomocnik z zaakceptowanego buildu przygotowany w `.local-data/mcp-client/16c0327/dist/mcp-device.js` z osobnym trwałym stanem `.local-data/local-state`. Poświadczenie klienta skonfigurowane przez stdin z istniejącego wpisu `project_manager`, bez ujawniania. Wniosek urządzenia „Mac Codex Project Manager” zaakceptowany na Zimie i lokalnie zakończony (`registered`); niezależne `status` zwraca prawidłowe urządzenie i `no_binding` w dotychczas niepowiązanym katalogu. Nie wiązano rzeczywistych katalogów ani nie tworzono rzeczywistych projektów.
- Właściciel potwierdził logowanie i widoczność dotychczasowej karty. Produkcyjny `project-manager-backup.service` po migracji zakończył się OK (`pm-20261220T164300Z.sqlite`, 16:43 UTC), timer aktywny, kolejny termin 2026-12-21 03:30 CET.
- Po ponownym uruchomieniu Codex Desktop rzeczywista rozmowa udostępnia wszystkie 10 narzędzi produkcyjnego MCP. Wywołanie `read_project_card` z nieistniejącym syntetycznym ID zwróciło `not_found`. Odbiór wdrożenia zakończony. M-005 obejmuje zgodność Claude Code/Cursor oraz próbę rzeczywistego projektu wskazanego przez właściciela.


## Aktualizacja linków przez MCP — 2026-12-20

Wersja `project-manager:mcp-accepted-ea5f4e4` z zaakceptowanego commita `ea5f4e4` (M-004-TASK-005, DL-048) aktywna na produkcyjnej Zimie. Zawiera nowe pole `links` w `create_project`, narzędzie `change_project_link`, nowy cel podpisu, poprzednie operacje oraz poprawkę HTTP `0b85d23`. Paczka `.local-data/zima-release/project-manager-zima-mcp-ea5f4e4.tar.gz`, SHA-256 `5f3fcceea901dd268f4bf9c4279bd5376b036c96add5d7b4462cb7f5012174bc`; użyto `prepare` i `activate` skryptu `deploy/zima/mcp-upgrade.sh` z paczki. Schemat SQLite pozostaje 010.

- Przygotowanie: kopia `backups/mcp-ea5f4e4/prepare-20261220T212824Z/pm-20261220T212825Z.sqlite` (292 kB) z potwierdzoną sumą SHA-256. Próba na osobnej kopii zachowała wszystkie stare kolumny/wiersze 20 tabel, dwa projekty i jeden token, integralność OK i relacje poprawne. Produkcja pozostawała dostępna.
- Przełączenie: przy zatrzymanym proxy świeża kopia `backups/mcp-ea5f4e4/activate-20261220T213217Z/pm-20261220T213228Z.sqlite` z poprawną sumą. Powtórzenie kontroli 20 tabel i zdrowia SQLite 010 przeszło, dwa projekty zachowane. Nowy backend `project-manager`, dotychczasowe środowisko sieciowe, proxy i katalog `/srv/AppData/project-manager/db`. Zachowano zatrzymany `project-manager-pre-mcp-ea5f4e4` i katalog `/srv/AppData/project-manager/db-pre-mcp-ea5f4e4`. Ewentualny powrót po otwarciu dostępu wymaga zachowania późniejszych zapisów.
- Niezależny odczyt przez zaufane LAN HTTPS: `/healthz` 200, panel 200, API panelu bez sesji 401, MCP bez tokena 403. Dotychczasowy token Codexa zwraca jedenaście narzędzi, w tym `change_project_link`, `create_project.links`, `get_write_challenge` z celem `change_project_link`. Bez mutacji rzeczywistej karty.
- Lokalny helper zaakceptowanego buildu zainstalowany w `.local-data/mcp-client/ea5f4e4/`. Stały lokalny launcher `.local-data/mcp-client/pm-device` wskazuje bieżący build przez `current`, zachowuje katalog roboczy rozmowy, włącza zaufanie systemowe TLS i używa domyślnie dotychczasowego `.local-data/local-state`. Wywołanie `pm-device status --directory <katalog>` potwierdziło to samo zarejestrowane produkcyjne urządzenie; nowy cel podpisu dostępny. Dla podpisu wyzwania użyć z katalogu rozmowy `/Users/example/Kodowanie/project-manager/.local-data/mcp-client/pm-device attest --challenge <nonce>`. Zachowano stare poświadczenie i dotychczasowy stan, nie ponawiano rejestracji urządzenia. Przy kolejnych aktualizacjach launcher pozostaje pod stałą ścieżką.
- Po ponownym uruchomieniu Codex Desktop rozmowa udostępnia pełnych 11 narzędzi, w tym `change_project_link` i `create_project.links`; rzeczywiste wywołanie odczytu syntetycznego nieznanego ID zwróciło `not_found`. Właściciel potwierdził uruchomienie produkcji i kopię `pm-20261220T221030Z.sqlite` z wynikiem OK (22:10:30 UTC). Kontrola montowań potwierdziła `/srv/AppData/project-manager/db` dla backendu oraz produkcyjny `Caddyfile`, `caddy-data` i `caddy-config` dla proxy. Właściwe wdrożenie zakończone. Następnie M-005.


## Aktualizacja jakości rejestracji przez MCP — 2026-12-22

Wersja `project-manager:mcp-accepted-75deb4e` z zaakceptowanego i wypchniętego commita `75deb4e` (M-005-TASK-001, DL-054) aktywna na produkcyjnej Zimie. Zawiera wspólne instrukcje treści, początkowy plan i uporządkowane kamienie milowe w `create_project`, w tym równoważność brak/null/pusty plan. Schemat SQLite pozostaje 010. Paczka z `git archive` bez metadanych macOS `.local-data/zima-release/project-manager-zima-mcp-75deb4e.tar.gz`, SHA-256 `b4a3c4bb1fc8e681091bf413f594c68f62d2fa210d3ec0c1e9b88a0486aa62a5`; przesłana przez dedykowane SSH `agent`. Właściciel uruchomił procedurę `prepare` i `activate` jednym skryptem administracyjnym w konsoli Zimy.

- Przygotowanie: obraz `sha256:44f7a2440cb4082e856bb261e15faa8620112b725e0aae3acb95c5f57bab3d5d`, spójna kopia `backups/mcp-75deb4e/prepare-20261222T185709Z/pm-20261222T185720Z.sqlite`, SHA-256 poprawna. Próba odtworzenia na oddzielnej kopii zachowała wszystkie wiersze 20 tabel, dwa projekty i jeden token. Schemat 010, integralność OK i relacje poprawne. Produkcja pozostawała dostępna.
- Przełączenie: przy zatrzymanym proxy świeża kopia `backups/mcp-75deb4e/activate-20261222T185720Z/pm-20261222T185730Z.sqlite`, zweryfikowana SHA-256. Ponowna próba zachowania wszystkich wierszy 20 tabel zaliczona, dwa projekty i jeden token zachowane. Backend i proxy działają, backend używa `/srv/AppData/project-manager/db:/data`. Zachowany zatrzymany poprzedni kontener `project-manager-pre-mcp-75deb4e` i katalog `/srv/AppData/project-manager/db-pre-mcp-75deb4e`. Ewentualny powrót po ponownym otwarciu dostępu wymaga zachowania późniejszych zapisów.
- Kopia produkcyjna po aktualizacji `pm-20261222T185732Z.sqlite`, 18:57:33 UTC — backup service `success`, timer `active`. Niezależny odczyt przez zaufany LAN HTTPS: `/healthz` 200, panel 200, `/api/projects` bez sesji 401, MCP bez tokena 403. Produkcyjne dotychczasowe poświadczenie Codexa uzyskało 11 narzędzi, schemat `create_project.plan` i `steps`, uzupełnione instrukcje historii. Odczyt nieistniejącego testowego ID `not_found`; bez mutacji danych rzeczywistych.
- Lokalny helper z zaakceptowanego buildu zainstalowany w `.local-data/mcp-client/75deb4e/`; launcher i trwały stan bez zmiany. `current` wskazuje `75deb4e`, odczyt `pm-device status` potwierdził dotychczasowe urządzenie i `no_binding` w katalogu Project Manager. Nowe połączenia MCP otrzymują aktualny kontrakt. Dowody poza Git: `.local-data/verification/m005-task001-production/`.
- Wdrożenie zakończone. Następne zadanie M-005-TASK-002 — usuwanie wpisów historii przez właściciela.


## Aktualizacja kontekstu istniejącej karty przez MCP — 2026-12-22

Wersja `project-manager:mcp-accepted-2c69b7f` z zaakceptowanego i wypchniętego commita `2c69b7f` (M-005-TASK-006, DL-055) aktywna na produkcyjnej Zimie. Udostępnia `update_project_context` z chronioną aktualizacją opisu, planu i dopisaniem brakujących kamieni milowych, wersje sekcji w odczycie oraz nowy cel podpisu. Schemat SQLite pozostaje 010. Paczka z `git archive` bez metadanych macOS `.local-data/zima-release/project-manager-zima-mcp-2c69b7f.tar.gz`, SHA-256 `aca002f40e89e72b1af34df2802f445d2da3cc3debb41ca2bb555ad1bbbca749`. Przesłana przez dedykowane SSH, uruchomiona przez właściciela z konsoli administracyjnej.

- Przygotowanie: obraz `sha256:1325ec5e9b11ee1f6a12e5ba150e0f518d008aa39117bde0f6b9671d7d6560f6`, zweryfikowana kopia `backups/mcp-2c69b7f/prepare-20261222T221955Z/pm-20261222T222000Z.sqlite`. Próba odtworzenia na odrębnej kopii zachowała wszystkie wiersze 20 tabel, dwa projekty i jeden token. Schemat 010, integralność OK i relacje poprawne.
- Przełączenie: przy zatrzymanym proxy świeża kopia `backups/mcp-2c69b7f/activate-20261222T222000Z/pm-20261222T222000Z.sqlite` z poprawną sumą SHA-256. Powtórzenie kontroli 20 tabel i zdrowia SQLite 010 przeszło, dwa projekty i jeden token zachowane. Backend i proxy działają, backend używa `/srv/AppData/project-manager/db:/data`. Zachowano poprzedni zatrzymany kontener `project-manager-pre-mcp-2c69b7f` i katalog `/srv/AppData/project-manager/db-pre-mcp-2c69b7f`. Ewentualny powrót po otwarciu dostępu wymaga zachowania późniejszych zapisów.
- Kopia produkcyjna po aktualizacji `pm-20261222T222002Z.sqlite`, 22:20:02 UTC — backup service `success`, timer `active`. Niezależny odczyt przez zaufane LAN HTTPS: `/healthz` 200, panel 200, `/api/projects` bez sesji 401; MCP bez tokena 403. Dotychczasowe poświadczenie klienta Codex uzyskało 12 narzędzi, w tym `update_project_context`, nowy cel wyzwania i aktualne instrukcje. Odczyt nieistniejącego testowego ID `not_found`, odczyt istniejącej karty odnalezionej po „Python” zwraca liczbowe wersje `description`, `plan` i `stepOrder`. Bez mutacji rzeczywistych kart.
- Lokalny helper z zaakceptowanego buildu zainstalowany w `.local-data/mcp-client/2c69b7f/`; stały launcher i stan urządzenia zachowane. `current` wskazuje `2c69b7f`, nowy cel podpisu dostępny, `pm-device status` potwierdził dotychczasowe urządzenie i `no_binding` w katalogu Project Manager. Nowe połączenia MCP otrzymują aktualny kontrakt. Dowody poza Git: `.local-data/verification/m005-task006-production/`.
- Wdrożenie zakończone. Następne zadanie M-005-TASK-002 — usuwanie wpisów historii przez właściciela.

## Usuwanie wpisów historii przez właściciela — 2026-12-24

Wersja `project-manager:mcp-accepted-539f52b` z zaakceptowanego i wypchniętego commita `539f52b` (M-005-TASK-002 rewizja 4, DL-066) aktywna na produkcyjnej Zimie. Wprowadza potwierdzane usuwanie logiczne pojedynczych wpisów historii w panelu oraz ochronę odpowiedzi asynchronicznych między kartami. SQLite migrowane z 010 do 011. Paczka `.local-data/zima-release/project-manager-zima-mcp-539f52b.tar.gz` z zaakceptowanego źródła, SHA-256 `efdf29eefbe2f6545d0f9c80ca884ff3f25efe31cdac266337a03976bbc2e038`, zweryfikowana na Zimie i uruchomiona przez właściciela skryptem `rollout-539f52b-console.sh`.

- Przygotowanie: obraz `sha256:bad5410f9cc4fcc5f2747c0abedffc3ef9dbcfd292af287feb83420dc6d9da9a`; spójna kopia `backups/mcp-539f52b/prepare-20261223T231944Z/pm-20261223T231945Z.sqlite`, poprawna suma SHA-256. Migracja niezależnej kopii 010→011 zachowała wszystkie oryginalne rekordy 20 tabel i wcześniejszy rejestr migracji; 5 projektów i 3 tokeny MCP zachowane, rejestr usunięć pusty, integralność OK i relacje poprawne. Produkcja pozostawała dostępna podczas przygotowania.
- Przełączenie: przy zatrzymanym proxy świeża kopia `backups/mcp-539f52b/activate-20261223T231945Z/pm-20261223T231956Z.sqlite` z poprawną sumą SHA-256. Ponowna migracja osobnego kandydata zachowała te same 20 tabel, 5 projektów, 3 tokeny; integralność oraz FK OK. Nowy backend `project-manager` działa z `/srv/AppData/project-manager/db:/data`, schema 011; proxy uruchomione. Poprzedni zatrzymany kontener `project-manager-pre-mcp-539f52b`, katalog `/srv/AppData/project-manager/db-pre-mcp-539f52b` i obie zweryfikowane kopie zachowane. Powrót do poprzedniego obrazu wymaga zachowania zapisów wykonanych po ponownym otwarciu dostępu.
- Kopia produkcyjna po aktualizacji `pm-20261223T231958Z.sqlite`, 23:19:58 UTC (24 grudnia 00:19:58 CET): backup service `success`, timer `active`. Niezależny odczyt przez zaufany LAN HTTPS z Maca: `/healthz` 200, panel 200, `/api/projects` bez sesji 401; MCP bez tokena 403. Produkcyjny build zawiera akcję usuwania i potwierdzenie, trasa usunięcia bez sesji właściciela zwraca 401. MCP udostępnia 12 dotychczasowych narzędzi, bez operacji usunięcia historii; wcześniejsze poświadczenie klienta, odczyt syntetycznego nieznanego ID, wersje istniejącej karty i cel podpisu `update_project_context` zweryfikowane. Dane rzeczywiste nie zostały zmienione podczas kontroli.
- Lokalny helper pozostaje na zaakceptowanej wersji `2c69b7f`, ponieważ pomiędzy wydaniami kod helpera i kontrakt MCP są identyczne. Dotychczasowy launcher i stan urządzenia działają (`pm-device status --directory` potwierdza istniejące urządzenie, `no_binding` w katalogu Project Manager). Dowody poza Git: `.local-data/verification/m005-task002-production/`.
- Wdrożenie zakończone. Następny etap M-005-TASK-003 — konfiguracja i odbiór Claude Code, następnie M-005-TASK-004.

## M-005-TASK-007 — produkcja 2026-12-26

Na Zimie działa obraz `project-manager:mcp-accepted-220fff3` z lokalnego commita dev `220fff3` (DL-078). SHA-256 paczki `6b13a6ed8f991029aaf5dc0541927478b477fdd337f13cbfe9c3fcedc158339f` sprawdzona na Zimie. Właściciel uruchomił rollout-220fff3-console.sh.

- Przygotowanie i aktywacja przeszły migrację 011 → 012 na osobnych kopiach. Zachowano wszystkie rekordy 21 tabel, 5 projektów i 3 tokeny MCP. Kontrole integralności i kluczy obcych poprawne. Zweryfikowane kopie w backups/mcp-220fff3/prepare-20261226T192617Z/pm-20261226T192622Z.sqlite i backups/mcp-220fff3/activate-20261226T192622Z/pm-20261226T192632Z.sqlite.
- Poprzedni kontener project-manager-pre-mcp-220fff3 i db-pre-mcp-220fff3 zachowane. Przy powrocie uwzględnić zapisy po przełączeniu. Kopia po wdrożeniu pm-20261226T192634Z.sqlite OK, timer aktywny, usługa success.
- HTTPS z Maca: panel i healthz 200, API bez sesji 401, MCP bez tokena 403. Dotychczasowe poświadczenie działa, 13 narzędzi, historia w create_project, append_history_entries i odczyt istniejącej karty. Helper current na Macu przełączony z 2c69b7f na 220fff3, status no_binding w katalogu repozytorium. Próby bez zapisu do kart. Dowody lokalne .local-data/verification/m005-task007-production/.
- Właściciel korzysta już z Claude na produkcji. Aktualizacja klienta i formalny odbiór Claude Code pozostają osobnym etapem.

### 2026-12-27 - Zima 602e1e3

Poprawka TASK-008 wymaga 013 przed otwarciem bazy. 437/437 testów, build i typecheck OK. DL-083 PASS na danych syntetycznych, restart i odtworzenie 013 OK. Obraz próby i produkcji ma ten sam identyfikator sha256:4c7505e6c85c59dbc48e98413416d5a9432e12ead6b7e07e5b90085a989a0238.

Obraz project-manager:mcp-accepted-602e1e3 aktywny. Kopie 164327Z i 164337Z zweryfikowane, migracja 012 → 013 zachowała dane 22 tabel, 5 projektów i 3 tokeny MCP. Integralność i klucze obce OK. Zachowane project-manager-pre-mcp-602e1e3 i /srv/AppData/project-manager/db-pre-mcp-602e1e3. Kopia pm-20261227T164340Z.sqlite OK, timer aktywny. HTTPS panel i healthz 200, API bez sesji 401, MCP bez tokenu 403. Z tokenem 13 narzędzi i odczyt karty OK. Do odbioru pozostaje T10-7 w obu klientach.

### 2026-12-27 — 0a42c28

Aktywny project-manager:mcp-accepted-0a42c28, proxy działa. Schemat 013 bez migracji, 23 tabele zachowane, 5 projektów, 3 tokeny. Kopia po zmianie pm-20261227T183725Z.sqlite OK. Poprzedni kontener project-manager-pre-mcp-0a42c28 i katalog db-pre-mcp-0a42c28 zachowane. HTTPS healthz i panel 200, API bez sesji 401, MCP bez tokenu 403. server/discover zwraca regułę konfliktu ID, tools/list 13 narzędzi. Ręczna próba initialize zwróciła 404. Pozostaje próba w nowej sesji Codexa.

### 2026-12-31 — stan przed próbą migracji 014

Właściciel odczytał przez docker inspect stan running kontenera project-manager. Obraz project-manager:mcp-accepted-5ba5a33 ma identyfikator sha256:0a85217f98efc2b5cf61af969f4f35564ef2cece540b177ed7fc3ee545a7a165. Tag wskazuje commit 5ba5a3383ffcedd02d57db261027249d13070aba.

Kandydat 4dede61478cf3451dcbf3b166c44783fc7d76010, archiwum pm-card-4dede61-7e26bf65.tar.gz, SHA-256 7e26bf65da74a3b87a25c8af7d47b297eb69a8e7ddfd105f8eef7d3d4f6c6751 potwierdzone po transferze. Próba lokalna na danych syntetycznych przeszła migrację 013 → 014, zapis technologii, zmianę linku i tekstu w poprzedniej wersji i ponowną weryfikację w nowej wersji (SQLite, API panelu i MCP).

### 2026-12-31 — T2-16 zaliczone

Właściciel przekazał wynik próby z /srv/DockerProjects/pm-check-4dede61.2Uijc6bw. Obraz kandydujący sha256:255c81959feff033c9ef3ac5d6f4fec51256575dcac287c32b339cdc27250a5b. Kontrola SHA-256 kopii backup/pm-20261231T144434Z.sqlite przeszła. Migracja 013 → 014 zachowała liczebność danych w 24 tabelach z uwzględnieniem nowego wpisu migracji. Etapy new, old i final zakończyły się powodzeniem. Próba dotyczyła oddzielnej kopii. Przed przełączeniem potrzebna będzie świeża kopia.

### 2026-12-31 — aktywacja 4dede61, schemat 014

Właściciel potwierdził zakończenie aktywacji obrazu sha256:255c81959feff033c9ef3ac5d6f4fec51256575dcac287c32b339cdc27250a5b. Procedura wymagała świeżej kopii, sprawdzenia liczby wierszy przy migracji, integralności SQLite i kluczy obcych. Timer aktywny. Zweryfikowana kopia po aktywacji: /srv/DockerProjects/project-manager/backups/mcp-4dede61/after-20261231T182627Z/pm-20261231T182639Z.sqlite. Poprzedni kontener project-manager-pre-mcp-4dede61 i katalog db-pre-mcp-4dede61 zachowane zgodnie ze skryptem. Przy powrocie zachować zapisy po przełączeniu na bieżącej bazie 014.

Niezależna kontrola HTTPS z Maca z systemowym zaufaniem: panel i healthz 200, oba pliki JS i CSS identyczne z lokalnym buildem, API bez sesji 401, MCP bez tokena 403. tools/list 200, 13 narzędzi, technologies w create_project i update_project_context. Karta Project Managera odczytana po ID, nameMatch current, lista technologii pusta przed T2-18.

### 2026-12-31 — aktywacja 28cc4a1, schemat 014

O 19:13 UTC właściciel zakończył wdrożenie poprawek logotypów technologii i instrukcji rejestracji MCP. Na Zimie działa obraz `sha256:0ee2e86ba32c0eddca2019b48265dd58b4a07c0a7b4356ca4af7e6994c486e8b`. Sumy SHA-256 paczki `pm-28cc4a1.tar.gz` i skryptu `activate-28cc4a1.sh` na Zimie zgadzały się z lokalnymi. Przed wdrożeniem przeszły kontrola typów, 475 testów i build.

Skrypt potwierdził zgodność liczby wierszy w 24 tabelach, integralność SQLite, poprawność kluczy obcych i obecność 6 projektów. Timer kopii aktywny. Zweryfikowane kopie w `/srv/DockerProjects/project-manager/backups/mcp-28cc4a1/`:

- przed przełączeniem `activate-20261231T191344Z/pm-20261231T191354Z.sqlite`
- po przełączeniu `after-20261231T191344Z/pm-20261231T191356Z.sqlite`

Zachowano kontener `project-manager-pre-mcp-28cc4a1` i katalog `/srv/AppData/project-manager/db-pre-mcp-28cc4a1`. Przy powrocie do poprzedniego obrazu zachować późniejsze zapisy w bieżącej bazie 014.

Kontrola HTTPS z Maca z weryfikacją certyfikatu potwierdziła status `ok` pod `/healthz` oraz identyczną zawartość produkcyjnych plików JS i CSS z lokalnym buildem.

### 2027-01-01 — aktywacja a93cff5, schemat 015

Próba na kopii z Zimy zakończyła się powodzeniem (T1-11). Po migracji nowa wersja rozpoczęła dwa kroki, poprzednia wykonała i otworzyła pierwszy, a nowa potwierdziła zachowanie danych i wersji. Aktywny obraz `sha256:dc9db147343661040bec2093b2af43fcf3bf259d244082142ac198c8ada4b5be`. Zachowano kontener `project-manager-pre-mcp-a93cff5` i katalog `/srv/AppData/project-manager/db-pre-mcp-a93cff5`. Przy powrocie zachować zapisy po przełączeniu na bazie 015. Po aktualizacji odświeżyć otwarte karty panelu.

Skrypt potwierdził liczbę wierszy w 24 tabelach aplikacji, w tym 6 projektów i 39 kroków, integralność bazy i klucze obce. Timer aktywny. Zweryfikowane kopie w `/srv/DockerProjects/project-manager/backups/mcp-a93cff5/`:

- przed aktywacją `activate-20270101T130146Z/pm-20270101T130156Z.sqlite`
- po aktywacji `after-20270101T130146Z/pm-20270101T130158Z.sqlite`

HTTPS z Maca potwierdził healthz OK oraz zgodność HTML dla /, /projects i /tasks oraz JS i CSS z buildem. Dostępnych 13 narzędzi MCP, odczyt karty Project Managera po ID udany.
