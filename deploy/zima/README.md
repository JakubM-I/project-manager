# Próba M-006 na ZimaOS

Adres i ścieżki są przykładowe. Podstaw lokalne wartości również w jednostce systemd przed instalacją. Dla próby wybierz osobny katalog danych.

Próba używa osobnego katalogu `/srv/pm-trial` i dwóch kontenerów. Caddy udostępnia prywatne HTTPS na adresie `https://192.0.2.10:3100`. Backend pozostaje w sieci Docker. Na Zimie nie jest potrzebna wtyczka Compose.

## Uruchomienie

Rozpakuj przekazaną paczkę do `/srv/apps/project-manager`. Uruchom:

```sh
cd /srv/apps/project-manager
sudo env PM_LAN_IP=192.0.2.10 PM_TRIAL_ROOT=/srv/pm-trial sh deploy/zima/start.sh
```

Sprawdź gotowość i pobierz **publiczny certyfikat urzędu** Caddy:

```sh
sudo docker inspect --format '{{.State.Health.Status}}' project-manager-test
sudo docker cp project-manager-proxy-test:/data/caddy/pki/authorities/local/root.crt ./project-manager-ca.crt
curl --cacert ./project-manager-ca.crt https://192.0.2.10:3100/healthz
```

Certyfikat można przenieść na Maca i zaufać mu w systemie przed logowaniem. Klucz prywatny CA pozostaje na Zimie. Użyj osobnego konta próbnego, z własnym hasłem podanym na stdin do polecenia:

```sh
sudo docker exec -it project-manager-test node dist/owner-init.js
```

Proces inicjalizacji jednorazowo tworzy konto. Próbę odtworzenia bazy przeprowadzimy na osobnym katalogu zgodnie z M-006. Żaden kontener ani dane dotychczasowych aplikacji nie są modyfikowane przez skrypt.

## Produkcja M-007

Docelowa instancja działa z nową bazą w `/srv/data/project-manager/db`, kontenerem `project-manager`, prywatną siecią Docker `project-manager` i kontenerem `project-manager-proxy`. Przebieg przełączenia i dowody są w [raporcie M-007](../../docs/project/zima-production.md).

## Harmonogram kopii produkcyjnych

Na Zimie skopiuj plik `deploy/zima/backup.sh` do katalogu wdrożenia jako `backup.sh`. W systemd zainstaluj jednostki z `deploy/zima/`:

```sh
sudo install -m 755 deploy/zima/backup.sh /srv/apps/project-manager/backup.sh
sudo install -m 644 deploy/zima/project-manager-backup.service /etc/systemd/system/
sudo install -m 644 deploy/zima/project-manager-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now project-manager-backup.timer
sudo systemctl start project-manager-backup.service
```

Jednostka produkcyjna kopiuje kontener `project-manager` i zapisuje kopie do `backups/production` poza katalogiem aktywnej bazy. Kopie mają retencję 14 dni, wynik w `backups/production/last-success`, błąd w `backups/production/last-failure`, historię w `backups/production/backup.log` i komunikat systemowy przez logger. Kopie automatyczne znajdują się na tym samym fizycznym NVMe co baza. Właściciel odłożył kopię na drugi nośnik do momentu instalacji dysku zewnętrznego na Zimie.
