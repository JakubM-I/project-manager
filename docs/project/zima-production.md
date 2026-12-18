# M-007 — docelowa aplikacja na Zimie

## Decyzja i konfiguracja

Właściciel rozpoczął M-007 od pustej bazy produkcyjnej i utworzył konto docelowe. Dane próbne z Maca i Zimy zachowano osobno. Dostęp wyłącznie w LAN.

| Element | Stan |
| --- | --- |
| Adres panelu | https://192.168.0.5:3100/ |
| Obraz aplikacji | project-manager:mac-accepted-zima1 (kod i build z M-006) |
| Backend | project-manager, restart unless-stopped, sieć Docker project-manager, port niepublikowany |
| Proxy | project-manager-proxy, Caddy 2.11.9, restart unless-stopped, port hosta 192.168.0.5:3100 |
| Baza SQLite | /DATA/AppData/project-manager/db/project-manager.sqlite |
| Caddy CA i konfiguracja | /DATA/AppData/project-manager/caddy-data i caddy-config |
| Skrypty | /DATA/DockerProjects/project-manager |
| Kopie produkcji | /DATA/DockerProjects/project-manager/backups/production |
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
