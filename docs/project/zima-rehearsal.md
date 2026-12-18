# M-006 — próba wdrożenia na Zimie

## Środowisko

- ZimaCube, x86_64 / amd64, ZimaOS 1.8.1, Docker 27.5.1. Brak poleceń Compose i aktywnej usługi cron. Wdrożenie przez odrębne kontenery i timer systemd.
- Zaakceptowana baza kodu `61ac331`; zmiany wdrożeniowe na `codex/zima-deployment`. Otwarte M-004-TASK-002 pozostało lokalnie w `dev`.
- Katalog wdrożenia `/DATA/DockerProjects/project-manager`. Próbny wolumen SQLite w `/DATA/AppData/project-manager/rehearsal/db`, odtworzony wolumen w `/DATA/AppData/project-manager/restore-test`.
- `https://192.168.0.5:3100`, Caddy 2.11.9 z lokalnym CA i ustawieniem `default_sni 192.168.0.5`. Backend w prywatnej sieci kontenerów; MCP odłożone, port backendu niepublikowany. Certyfikat zweryfikowano przez curl z pobranym CA, właściciel potwierdził działanie Safari po dodaniu zaufania.
- Wykonanie Dockerfile przez właściciela na Zimie, obraz `project-manager:mac-accepted-zima1`. Zmiany lokalne przeszły typecheck, produkcyjny build i 124 testy.

## Dowody odtworzenia

- Właściciel zalogował się, utworzył testowy projekt, krok i wpis. Restart kontenera zachował dane.
- SQLite Online Backup API utworzył spójną kopię o rozmiarze 178 kB, skopiowaną poza katalog bazy. Odtworzenie do osobnego wolumenu i uruchomienie `project-manager-restore` zakończono z HTTP 200 na `/healthz`.
- W obu bazach `integrity_check = ok`, `foreign_key_check = 0`. Zgodne liczby i SHA-256 wszystkich rekordów w tabelach projects, project_step, project_history_entry, project_history_correction, project_field_version, project_link i project_step_order. Właściciel potwierdził ponowne logowanie i zgodność panelu odtworzonego po unieważnieniu przeniesionych sesji.
- Caddy wrócił do kontenera próbnego, kontener odtworzony zatrzymano.
- Automatyczny skrypt wykonał kopię `pm-20261218T223640Z.sqlite`. Symulowany brak kontenera 2026-12-18 22:37:25 UTC zapisał wynik FAILED, suma kontrolna ostatniej poprawnej kopii nadal była zgodna.
- Timer systemd aktywny, następny zaplanowany start 2026-12-19 03:30 CET. Test uruchomienia usługi utworzył poprawną kopię `pm-20261218T224008Z.sqlite`. Retencja 14 dni.

- Próba nowszego zapisu: właściciel dodał drugi wpis, backup `pm-20261218T224347Z.sqlite` wykonano poprawnie. Odtworzenie do `/DATA/AppData/project-manager/restore-new` wykazało `integrity_check = ok` i dwa wpisy historii, podczas gdy poprzednia kopia zawierała jeden.

## Decyzja właściciela i dalsze kroki

Właściciel potwierdził 2026-12-18 odłożenie drugiej kopii poza fizycznym nośnikiem Zimy do instalacji dysku zewnętrznego. Obecne kopie są na tym samym NVMe w `/DATA/DockerProjects/project-manager/backups`. Powrócić do zadania po instalacji dysku.

M-006 — próba zakończona pozytywnie w zatwierdzonym zakresie. Przed M-007 właściciel wybiera, czy docelowy rejestr zacznie od nowej bazy, czy od przeniesienia istniejącej bazy z Maca. Następnie należy uzgodnić wersję wdrożeniową i docelową nazwę kontenera.
