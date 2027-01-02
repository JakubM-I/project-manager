# Rejestracja projektu przez MCP i instrukcje serwera: uwagi do poprawy

Data: 2026-12-24. Dotyczy: M-005. Odbiorca: Codex (specyfikacja, architektura, zadanie).

Status: materiał wejściowy, jeszcze nie zadanie. Zbiera uwagi właściciela po dodaniu dwóch projektów z Claude Code 2026-12-23 oraz sugestie z ich analizy. Zastępuje wcześniejsze wersje tekstu dla Codexa z rozmowy.

## 1. Decyzje właściciela

1. Polecenie „Dodaj projekt do bazy” wystarcza do pełnej rejestracji, bez dodatkowych instrukcji i bez działań w konsoli.
2. Historia realizacji jest częścią rejestracji i powstaje od razu.
3. Wpisów historii nie zatwierdza się pojedynczo.
4. Mechanizm powiązania katalogu zostaje bez zmian. Jest uzupełnieniem, więc jego brak nie może być powodem niewykonania polecenia.
5. Poprawiamy instrukcje i aplikację. Nie dodajemy obejść w konfiguracji klienta, np. reguł w `~/.claude/CLAUDE.md`.
6. Historia jest domyślnie wyświetlana według daty wydarzenia, od najnowszego wpisu. Przy odtwarzaniu historii wpis otrzymuje rzeczywistą datę wydarzenia, także gdy jest wcześniejsza od daty rejestracji. Jeśli znany jest dzień, ale nie godzina, domyślną godziną jest 12:00. Ręczna zmiana kolejności wpisów jest pomysłem na później.
7. Zmiany rejestracji i historii realizujemy jako M-005-TASK-007 przed formalnym odbiorem Claude Code i Cursor. Do zbiorczego uzupełniania istniejącej karty użyjemy osobnego narzędzia `append_history_entries`.

## 2. Co się wydarzyło

| Próba w Claude Code | Wynik |
| --- | --- |
| `pdf-to-md`, domyślny limit instrukcji | Karta powstała bez historii. Po osobnym poleceniu każdy wpis wymagał własnego formularza. |
| Kolejny projekt, limit podniesiony do 9000 | Karta znów powstała bez historii. Wpisy dodano po ponownym poleceniu, a właściciel zatwierdził wszystkie pozycje. |

W drugiej próbie Claude uzasadnił pominięcie tym, że `create_project` nie przyjmuje historii, a zgoda na utworzenie karty nie obejmuje dalszych zapisów.

## 3. Przyczyny

1. **Brak historii w `create_project`.** Formularz obejmuje opis, stan, plan, kroki i linki. Historia wymaga osobnych wywołań `append_history_entry`, a bez powiązania katalogu każde z nich otwiera formularz. To luka z projektowania M-005: w M-005-TASK-001 formularz tworzenia rozszerzono o plan i kroki, a historię zostawiono przy starszym narzędziu, które zapisuje po jednym wpisie. Architektura utrwaliła to zapisem, że zdarzenia historyczne agent dopisuje „pojedynczo”.
2. **Treść instrukcji.** Zdanie „utworzenie karty nie nadaje automatycznie prawa do dalszych zapisów” Claude odczytał jako powód do zatrzymania. Instrukcja opisuje odtwarzanie historii, ale nie mówi wprost, że należy ono do rejestracji.
3. **Ucięta instrukcja.** W pierwszej próbie Claude Code przekazał modelowi tylko około 4096 znaków. Zasady odtwarzania historii były dalej. Druga próba pokazała, że samo podniesienie limitu nie rozwiązuje problemu.
4. **Zakres odbioru.** Wcześniejsze próby potwierdziły powstawanie osobnych wpisów, ale nie oceniały liczby zatwierdzeń.

Osobne zapisy historii są zgodne z obecną dokumentacją, więc punkt 3 z sekcji 1 zmienia wymagania, a nie tylko poprawia błąd. Automatyczne dopisanie historii po utworzeniu karty było już w specyfikacji.

## 4. Wymagane zmiany

1. `create_project` przyjmuje opcjonalną, uporządkowaną listę wpisów historii. Opis, stan, plan, kroki, linki i historia są w jednym formularzu i zapisują się atomowo po jednej akceptacji. Odmowa niczego nie zapisuje.
2. Każde zdarzenie pozostaje osobnym wpisem. Agent przekazuje znaną datę wydarzenia w odrębnym polu propozycji oraz zachowuje datę lub zakres dat w treści. Formularz pokazuje datę przypisaną każdemu wpisowi. Karta i odczyt MCP sortują historię według daty wydarzenia malejąco. Jeśli znany jest tylko dzień, używamy godziny 12:00. Przy nieznanej dacie podstawą jest rzeczywisty czas zapisu. Metadane przechowują także rzeczywisty czas utworzenia wpisu, potrzebny do odtworzenia działania agenta. Wpisy z identyczną datą i godziną mają stabilną kolejność.
3. Przy rejestracji istniejącego projektu historia jest obowiązkowa, jeśli są źródła. Agent nie czeka na dodatkowe polecenie i nie zgaduje brakujących dat.
4. Gdy projekt `ongoing` nie ma historii, `create_project` prosi o wpisy albo o jawne potwierdzenie braku źródeł. Formularz pojawia się dopiero potem i pokazuje właścicielowi uzasadnienie braku historii.
5. Do istniejącej karty można dopisać wiele wpisów atomowo po jednej akceptacji przez `append_history_entries`. `append_history_entry` nadal służy bieżącym pojedynczym zapisom postępu.
6. Bez powiązania agent używa formularza i kończy zadanie. Nie pomija danych i nie odsyła właściciela do konsoli.
7. Zdanie z sekcji 3, punkt 2, trzeba usunąć albo zastąpić regułą z punktu 6.
8. Opis `create_project` mówi wprost, że rejestracja istniejącego projektu obejmuje historię. Dziś o niej nie wspomina, więc wymóg zależy od instrukcji serwera, która może nie dotrzeć w całości.
9. Zachować możliwość ponowienia operacji utworzenia wykonanych przed rozszerzeniem o historię. Wpisy zapisane przed dodaniem pola daty wydarzenia nadal korzystają z dotychczasowej daty zapisu.

## 5. Długość instrukcji u poszczególnych agentów

| Klient | Zachowanie lub zalecenie | Pewność |
| --- | --- | --- |
| Claude Code | Instrukcje serwera i opisy narzędzi wczytywanych od razu: domyślnie do 4096 znaków. Opisy narzędzi wczytywanych na żądanie: do 16 384. Nadmiar jest ucinany. Przed wersją 2.1.296 niższy limit wynosił 2048. | Dokumentacja. Ucięcie instrukcji potwierdzone też w sesji `pdf-to-md`. |
| Codex | Pierwsze 512 znaków instrukcji powinno wystarczać samo w sobie. Dokumentacja nie podaje twardego limitu. | Dokumentacja |
| Cursor | Nieznane. Dokumentacji nie udało się otworzyć. | Do sprawdzenia przy M-005-TASK-004 |

Stan produkcji zmierzony 2026-12-23: instrukcja ma **7894 znaki**, a najdłuższy opis narzędzia 1082.

### Tymczasowe ustawienie na Macu właściciela

W `~/.claude/settings.json` jest `CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH` = `9000`. W świeżej sesji instrukcja dotarła w całości.

- Wartość dotyczy wszystkich serwerów MCP i zastępuje oba limity Claude Code, więc obniża limit opisów narzędzi wczytywanych na żądanie z 16 384 do 9000.
- Instrukcja dłuższa niż 9000 znaków znów zostanie ucięta.
- Po skróceniu instrukcji ustawienie można usunąć.

## 6. Zasady dla instrukcji serwera

**Cel: około 2000 znaków, nieprzekraczalnie 4096, najważniejsze zasady w pierwszych 512.** Cel 2000 to propozycja z analizy, a nie wymóg klientów. Mieści się także w limicie starszych wersji Claude Code.

Instrukcja pomaga modelowi, ale nie gwarantuje zachowania. To, co musi się wydarzyć, powinno wynikać z budowy narzędzia i walidacji na serwerze. Klienci różnie obsługują instrukcje, dlatego trzeba sprawdzić każdego osobno.

| Miejsce | Co tam umieścić |
| --- | --- |
| Instrukcja serwera | Przeznaczenie, kolejność użycia narzędzi, zasady wspólne |
| Opisy narzędzi i pól | Jak pisać opis, stan, plan, kroki, linki i historię |
| Odpowiedź narzędzia | Co zrobić dalej, np. w polu `next` używanym już przy wyzwaniach |
| Walidacja na serwerze | Warunki obowiązkowe, w tym historia przy projekcie `ongoing` |

Do usunięcia z instrukcji: powtórzenia opisów narzędzi, długie przykłady oraz opisy rzadkich błędów, które narzędzie zwraca w odpowiedzi.

### Propozycja początku instrukcji

Ma 423 znaki i zakłada, że `create_project` przyjmuje już historię.

```text
Project Manager to rejestr projektów właściciela. „Dodaj projekt do bazy” oznacza pełną rejestrację: search_projects, przegląd README, planu, statusu i Gita, a potem jedno create_project z opisem, stanem, planem, krokami, linkami i historią. Postęp zapisuj w istniejącej karcie. Powiązanie katalogu jest opcjonalne: gdy go brak, użyj trybu propose i dokończ zadanie. Nie pomijaj danych i nie odsyłaj właściciela do konsoli.
```

## 7. Odbiór

1. W Claude Code i Codexie, w niepowiązanym katalogu, samo „Dodaj ten projekt do bazy” daje jeden formularz i pełną kartę z osobnymi, datowanymi wpisami historii.
2. Odmowa nie zostawia karty ani wpisów. Ponowienie tej samej operacji niczego nie powiela.
3. Kilka wpisów do istniejącej karty wymaga jednej akceptacji.
4. Rejestracja projektu bez źródeł historii kończy się po jawnym potwierdzeniu ich braku.
5. Test automatyczny nie przechodzi, gdy instrukcja serwera przekracza 4096 znaków.
6. Próba w Claude Code odbywa się bez podniesionego limitu, czyli z ustawieniem domyślnym.
7. Zbiorczo zapisane wydarzenia z różnych dni są wyświetlane od najnowszego do najstarszego według dat wydarzeń, także gdy zapisano je w jednej chwili. Wydarzenia z samą datą otrzymują godzinę 12:00, a dokładna znana godzina jest zachowana. Wpis z nieznaną datą wykorzystuje czas zapisu. Ponowienie zachowuje zapisane daty i kolejność.
8. Ponowienie operacji utworzenia wykonanej przed zmianą nadal działa, także jeśli karta lub historia zostały później uzupełnione.

## 8. Do rozstrzygnięcia

- Czytelność jednego formularza przy długiej historii oraz ewentualny limit liczby wpisów.
- Szczegóły reprezentacji daty wydarzenia, strefy czasowej dla godziny 12:00 oraz sposobu przypisania daty przy znanym wyłącznie zakresie dat.
- Zachowanie Cursora: limit instrukcji i obsługa formularzy.

## 9. Miejsca do aktualizacji

- [Specyfikacja funkcjonalna](project/functional-spec.md): akapit „Rozszerzenie rejestracji istniejącego projektu”.
- [Architektura](project/technical-architecture.md): sekcja „Uzupełnienie rejestracji i historii w M-005”, w tym zapis o pojedynczym dopisywaniu zdarzeń.
- [Plan wdrożenia](project/implementation-plan.md): nowe zadanie i kolejność w M-005.
- [Specyfikacja ekranów](project/screen-spec.md): prezentacja i kolejność wpisów historii według daty wydarzenia.
- [Serwer MCP](../src/mcp/server.ts): `instructions`, `PROJECT_CONTENT_GUIDANCE` oraz opisy `create_project`, `append_history_entry` i `append_history_entries`.
- Model danych historii, wspólne odczyty oraz sortowanie w panelu: jawna data wydarzenia i rzeczywisty czas utworzenia.

[M-005-TASK-001](tasks/M-005-agent-integration/M-005-TASK-001-project-registration-quality.md) jest zaakceptowane i zawiera dotychczasową regułę zgody. Zmianę lepiej opisać w nowym zadaniu.

## Źródła

- [Claude Code: MCP](https://code.claude.com/docs/en/mcp)
- [Codex: MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- [Blog MCP: instrukcje serwera](https://blog.modelcontextprotocol.io/posts/2025-11-03-using-server-instructions/)
