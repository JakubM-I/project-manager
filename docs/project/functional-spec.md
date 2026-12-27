---
artifact: functional-spec
version: 1
status: ready-for-design-and-architecture
stage: product-functional-spec
created: 2026-12-10
updated: 2026-12-27
sources:
  - docs/project/brief.md
related:
  - docs/project/brief.md
  - docs/project/product-spec.md
---

# Functional Specification: Project Manager

## Functional Summary

Właściciel może dodać projekt, znaleźć go na dashboardzie lub liście, wznowić pracę z jego karty i zapisać postęp. Podłączony agent identyfikuje projekt po jego stałym ID i może uzupełnić ten sam wpis podczas pracy.

## Roles And Permissions

- Właściciel może przeglądać, dodawać i aktualizować projekty, zmieniać ich status, prowadzić kroki i korygować wpisy.
- Podłączony agent może odnajdywać i odczytywać projekty. Projekt zakłada na wyraźne polecenie właściciela. Zakres samodzielnego zapisu i wymagane potwierdzenia określa F-005.
- Dostęp z sieci lokalnej jest przeznaczony dla właściciela i agentów, którym go udzielił. Próba odczytu lub zapisu bez uprawnień jest odrzucana. Sposób uwierzytelniania pozostaje do rozstrzygnięcia w architekturze.

## Capabilities

### F-001 - Dodawanie i prowadzenie projektu

**Opis i użytkownicy.** Właściciel rejestruje pomysł albo już trwający projekt. Agent może dodać wskazany projekt na jego polecenie.

**Zachowanie**

- W panelu wystarczy wpisać nazwę. Przy rejestracji właściciel może wybrać status, dodać opis i uzupełnić bieżący stan. Domyślny status to Planowany. Każdy zapisany projekt otrzymuje stałe, unikalne ID.
- Statusy w V1 to Planowany, W realizacji, Wstrzymany i Zakończony. Można wstrzymać i ponownie otworzyć projekt z zachowaniem historii i planu. Otwarte kroki zachowują swój stan po zakończeniu projektu.
- Agent rejestruje projekt ze statusem wskazanym przez właściciela. Gdy właściciel nie poda statusu już prowadzonego projektu, agent ustala go na podstawie jednoznacznego, bieżącego kontekstu. Jeśli stan lub status pozostaje niejasny, agent pyta przed zapisem. Nowy pomysł bez podanego statusu otrzymuje Planowany.

**Stany i przypadki brzegowe.** Pusta nazwa blokuje zapis. Podobny projekt jest wskazówką do sprawdzenia, czy temat już istnieje. Przy rzeczywistej niejednoznaczności agent zwraca właścicielowi pasujące projekty i czeka na decyzję o utworzeniu kolejnego. Informacja o udanym zapisie pojawia się po jego potwierdzeniu.

**Kryteria akceptacji**

- AC-001 - Po dodaniu nazwanego pomysłu bez planu właściciel widzi go na liście jako Planowany i może otworzyć kartę.
- AC-002 - Wstrzymanie i ponowne otwarcie projektu zachowuje jego kroki i historię. Zakończony projekt pozostaje na pełnej liście i wypada z sekcji W realizacji.
- AC-003 - Praca nad niezarejestrowanym tematem pozostawia listę projektów bez zmian. Na wyraźne polecenie agent dodaje kartę z bieżącym stanem i ustalonym statusem. Jeśli projekt jest w realizacji, karta pojawia się też w tej sekcji dashboardu.
- AC-016 - Jeśli przy dodawaniu już prowadzonego projektu brakuje bieżącego stanu, nie można ustalić statusu albo istnieje możliwy duplikat, agent przedstawia problem i zatrzymuje tworzenie do czasu wyjaśnienia. Po skutecznym zapisie potwierdza nazwę, status i ID projektu.
- AC-017 - Ponowienie tej samej operacji dodania projektu po utracie odpowiedzi zwraca wcześniej utworzoną kartę z tym samym ID. Na liście pozostaje jedna karta utworzona przez tę operację.

### F-002 - Przegląd i wyszukiwanie projektów

**Opis i użytkownicy.** Właściciel znajduje projekt w panelu. Agent może wyszukać go przez MCP.

**Zachowanie**

- Dashboard ma sekcje W realizacji i Ostatnia aktywność. Pierwsza zbiera projekty o statusie W realizacji, a druga pokazuje kilka projektów według czasu ich ostatniej istotnej zmiany. Projekt może być obecny w obu sekcjach.
- Dodanie projektu, zmiana jego stanu lub kroków i zapis aktualizacji zmieniają jego pozycję w ostatniej aktywności. Sam odczyt karty ani nieudany zapis nie zmienia tej kolejności.
- Pełna lista obejmuje wszystkie statusy. Wyszukiwanie po nazwie można łączyć z filtrem statusu. Z wyniku da się otworzyć kartę, a z dashboardu przejść do listy.

**Stany i przypadki brzegowe.** Pusty rejestr, brak aktywnych projektów, brak wyników wyszukiwania i błąd odczytu wymagają osobnych komunikatów. Brak wyniku przy ustawionym filtrze pozwala go wyczyścić.

**Kryteria akceptacji**

- AC-004 - Po aktualizacji wstrzymanego projektu widać go w ostatniej aktywności oraz na liście. Sekcja W realizacji nadal pokazuje tylko projekty o tym statusie. Otwarcie innego projektu nie podbija go w ostatniej aktywności.
- AC-005 - Wyszukiwanie po nazwie i filtr statusu zwracają wspólnie pasujące projekty, z których można wejść do karty.

### F-003 - Karta, plan i następny krok

**Opis i użytkownicy.** Właściciel prowadzi kartę projektu. Agent może odczytać ją przez MCP i użyć bieżącego kontekstu w kolejnej sesji.

**Zachowanie**

- Karta udostępnia nazwę, status, opis, bieżący stan, szczegóły i linki, opcjonalny plan oraz kroki i historię. Bieżący stan opisuje sytuację teraz. Wpisy w historii opisują poszczególne zmiany i decyzje.
- Bieżący stan jest zwięzłym obrazem aktualnego etapu, potwierdzonych rezultatów i istotnych blokad; planowane prace znajdują się w Planie/Krokach. Agent dzieli dłuższe opisy i stan na akapity, krótkie podpisane grupy oraz listy, zapisując rzeczywiste nowe linie.
- Roboczo kroki mają kolejność i dwa stany, otwarty lub wykonany. Pierwszy otwarty krok w ustalonej kolejności jest następnym krokiem. Można mieć jeden krok bez wypełniania planu. Właściciel może zmienić kolejność lub ponownie otworzyć wykonany krok.
- Kiedy brak otwartych kroków, karta sygnalizuje brak kolejnego kroku. Jeśli wszystkie zapisane kroki są wykonane, karta odróżnia tę sytuację od pustej listy.

**Kryteria akceptacji**

- AC-006 - Projekt bez planu pozwala dodać jeden krok i pokazuje go jako następny. Po oznaczeniu pierwszego z dwóch otwartych kroków jako wykonanego następny zmienia się na drugi.
- AC-007 - Właściciel w panelu i uprawniony agent przez MCP odczytują ten sam bieżący stan oraz tę samą listę kroków i ostatnich aktualizacji.

### F-004 - Historia aktualizacji i korekty

**M-005-TASK-007.** Data wpisu na karcie i w MCP oznacza datę wydarzenia. Najnowsze wydarzenie jest na górze. Dla samego dnia przyjmujemy 12:00 w Europe/Warsaw, dla braku daty czas zapisu. Czas faktycznej rejestracji pozostaje dostępny w metadanych. Ręczne przestawianie wpisów odkładamy.

**Opis i użytkownicy.** Właściciel i agent zapisują informacje potrzebne przy powrocie do projektu. Właściciel może skorygować błędny wpis.

**Zachowanie**

- Wpis ma treść, datę, źródło zapisu i autora możliwego do rozpoznania z panelu. Istotna aktualizacja opisuje wynik, decyzję, nową blokadę lub propozycję dalszego kroku. Agent może opisać propozycję nowego kroku w historii lub przedstawić do zatwierdzenia uzupełnienie karty zgodnie z F-005. Właściciel może sam edytować plan i kroki. Rutynowe odczyty i ponowienia tego samego zapisu nie tworzą kolejnego wpisu.
- Roboczo korekta pozostawia w historii informację o zastąpieniu wpisu i pozwala użyć poprawionej treści jako kontekstu. Jeśli błąd trafił też do bieżącego stanu lub kroku, właściciel może skorygować to pole osobno. Korekta wpisu nie przelicza samodzielnie pozostałych danych projektu.

- Przy odtwarzaniu przebiegu istniejącego projektu każde istotne zdarzenie lub spójny etap prac staje się samodzielnym wpisem. Potwierdzoną datę lub zakres dat prac zapisuje się w treści; metadane utworzenia opisują rzeczywisty moment rejestracji. Zwykła późniejsza aktualizacja opisuje istotną zmianę od ostatniego zapisu, zachowując poprzednie wpisy.
- Właściciel może usunąć konkretny wpis (także skorygowany lub dodany przez agenta) w panelu po potwierdzeniu. Wpis znika z historii karty, kontekstu MCP i niedawnej aktywności, razem z widocznymi korektami. Pozostałe wpisy i pola karty są zachowane. Usunięcia ani korekty wpisów agent nie wykonuje przez MCP.

**Stany i przypadki brzegowe.** Pusta historia pokazuje brak zapisanych aktualizacji. Nieudana próba zapisu nie pojawia się jako aktualizacja projektu. Jeśli użytkownik ponawia zapis po utracie odpowiedzi, wcześniej potwierdzony wpis ma pozostać pojedynczy.

**Kryteria akceptacji**

- AC-008 - W historii widać, które wpisy dodał właściciel, a które agent, oraz datę wpisu. Skorygowana treść staje się treścią do odczytu przy ponownym wejściu w kontekst.
- AC-009 - Ponowienie po utracie odpowiedzi tej samej, już zrealizowanej operacji zostawia jeden wpis. Osobna, uprawniona operacja dodania aktualizacji tworzy drugi wpis także wtedy, gdy treść obu aktualizacji jest podobna.

### F-005 - Ustalanie projektu i zapisy przez MCP

**Opis i użytkownicy.** Agent pracuje na jednoznacznie ustalonym projekcie. Właściciel może też zlecić konkretny wpis lub założenie projektu.

**Zachowanie**

- Przy jawnym powiązaniu katalogu roboczego z kartą wskazaną przez właściciela w katalogu zapisuje się stałe ID wpisu. Właściciel może odczytać ID na karcie. Miejsce i format zapisu powiązania pozostają do ustalenia w architekturze.
- Katalog ma najwyżej jedno aktywne powiązanie. Tę samą kartę można jawnie powiązać z kilkoma katalogami, ustanawiając każde powiązanie osobno. Jawna zmiana powiązania zastępuje poprzednie odwołanie w konkretnym katalogu. Kopia katalogu może zostać jawnie powiązana z tą samą kartą lub kartą nowego projektu.
- Rejestracja wpisu i zapis powiązania są osobnymi operacjami, które właściciel może zlecić razem. Gdy karta powstała, a powiązanie nie zostało zapisane, agent podaje ID utworzonej karty i zgłasza brak powiązania. Ponowienie obejmuje wtedy samo powiązanie z istniejącą kartą.
- W kolejnej sesji agent odczytuje zapisane ID, pobiera dokładnie ten wpis i używa tego samego ID przy zapisie. Nazwa projektu, nazwa katalogu i adres repozytorium mogą pomóc w wyszukiwaniu, ale nie zastępują ID.
- Powiązanie pozwala na samodzielny zapis w katalogu, dla którego zostało ustalone. Jeśli otwarty katalog jest kopią albo jego powiązania nie da się zweryfikować jako ustalonego dla tego katalogu, przeniesione ID służy do odczytu projektu źródłowego. Zapis do tej karty wymaga ponownego jawnego wskazania przez właściciela i podlega zwykłym regułom zapisu. Projekt założony na polecenie właściciela na podstawie kopii dostaje własne ID i odwołanie do karty źródłowej. Jej szczegóły i historię można sprawdzić przez to odwołanie. Nowe aktualizacje trafiają do nowej karty po jej powiązaniu z kopią.
- Gdy ID brakuje, wskazuje nieistniejący wpis lub koliduje ze wskazaniem właściciela, agent wstrzymuje zapis i prosi o wskazanie właściwej karty. Jeżeli właściciel wskazuje projekt dla bieżącej sesji, agent ustala jego ID. Trwałe utworzenie lub zmiana powiązania wymaga jawnego działania właściciela. Brak lub błąd powiązania sam w sobie nie jest poleceniem założenia projektu.
- W projekcie planowanym lub w realizacji agent może sam dopisać wpis do historii, zaktualizować bieżący stan i oznaczyć istniejący krok jako wykonany, gdy potwierdza to wynik pracy. Status całego projektu zmienia na wyraźne polecenie właściciela lub po zaakceptowaniu przez niego konkretnej propozycji zmiany statusu.
- Przy projekcie wstrzymanym lub zakończonym agent przedstawia proponowaną zmianę i czeka na potwierdzenie przed zapisem. Po konkretnym poleceniu zmiany statusu takiego projektu również podaje właścicielowi zmianę do potwierdzenia. W czasie oczekiwania karta zachowuje dotychczasowe dane. Brak lub odmowa potwierdzenia kończy próbę zapisu bez zmian.
- Zmiana treści istniejącego kroku, jego porządkowanie i ponowne otwieranie oraz edycja nazwy i tekstu szczegółów pozostają działaniami właściciela. Agent może zaproponować taką zmianę właścicielowi lub opisać ją w historii zgodnie z regułą zapisu dla statusu projektu. Edycja opisu, planu i dopisanie brakujących kamieni milowych przez MCP podlegają rozszerzeniu z 2026-12-22 poniżej.
- **Rozszerzenie linków (decyzja właściciela 2026-12-20):** agent może uwzględnić opcjonalną uporządkowaną listę linków (etykieta i adres) w propozycji utworzenia karty; potwierdzony zapis utworzenia obejmuje dokładnie te linki. W projekcie planowanym lub w realizacji agent może sam dodać link związany z pracą, gdy katalog ma zweryfikowane powiązanie. Aktualizacja lub usunięcie konkretnego istniejącego linku zawsze wymaga jawnego polecenia właściciela i potwierdzenia dokładnej zmiany. Przy braku zweryfikowanego powiązania obowiązuje dotychczasowe jawne wskazanie i tryb propozycji; w projekcie wstrzymanym lub zakończonym każde dodanie, edycja lub usunięcie linku wymaga potwierdzenia. Agent zachowuje tekst szczegółów i inne linki. Linki zapisane na źródłowej karcie nie są kopiowane automatycznie do pochodnej.
- **Rozszerzenie rejestracji istniejącego projektu (M-005-TASK-007, decyzja właściciela):** po poleceniu dodania agent wyszukuje duplikaty, sprawdza README, dokumentację, plan, status, Git i rezultaty. Proponuje opis, stan, wiarygodne linki (w tym repozytorium), dostępny plan i uporządkowane kamienie milowe (done wyłącznie przy potwierdzonym wykonaniu, pozostałe open). Szacunki i przyszłe prace należą do planu. Dołącza oddzielne wpisy o potwierdzonych wydarzeniach. Jedna zgoda obejmuje całą kartę i historię w jednej transakcji. Przy braku źródeł właściciel jawnie zatwierdza ten wyjątek w formularzu. Powiązanie katalogu jest osobne i opcjonalne. Uzupełnienie historii istniejącej karty wymaga jednej zgody na całą przedstawioną listę. Bieżące pojedyncze aktualizacje zachowują swoje uprawnienia.
- **Uzupełnianie istniejącej karty (doprecyzowanie właściciela 2026-12-22):** na wyraźne polecenie aktualizacji agent odczytuje dokładne ID i aktualną kartę, sprawdza istniejące materiały projektu, proponuje wybrane zmiany opisu i planu oraz uporządkowaną listę brakujących kamieni milowych ze stanem `open` lub potwierdzonym `done`. W każdym statusie zmiana wymaga natywnego formularza MCP z konkretnymi danymi do potwierdzenia przez właściciela. Zatwierdzona propozycja jest jedną atomową aktualizacją tej samej karty, z kontrolą wersji każdego pola i kolejności kroków. Istniejące kroki zachowują ID, treść, stan i kolejność; nowe pozycje dopisuje się w kolejności z planu. Przy pokrywających się krokach agent używa istniejących ID i zwykłego wykonania kroku, a zmiana treści lub zmiana kolejności pozostają do decyzji właściciela w panelu. Brak wiarygodnego źródła, odmowa i konflikt chronią wcześniejsze dane. Aktualizacja bieżącego stanu, linków i historii nadal korzysta z istniejących operacji. Usunięcia wpisu historii dokonuje właściciel w panelu.
- Zapis oparty na starszym stanie nie nadpisuje nowszej wartości. Panel sygnalizuje konflikt i zachowuje próbę edycji do porównania z nowszym stanem. Agent otrzymuje informację o konflikcie i odświeża kartę przed ewentualną kolejną zmianą. Zmiana kolejności nie przenosi zapisu wykonania na inny krok. Ponowne otwarcie tego samego kroku przez właściciela zatrzymuje wcześniejszy zapis wykonania oparty na starym stanie. Gdy usługa jest niedostępna, agent jasno wskazuje brak potwierdzenia zapisu.

**Kryteria akceptacji**

- AC-010 - Jeśli zapisane ID jest nieznane lub sprzeczne ze wskazaniem, albo dostępne są jedynie podobne nazwy, agent prosi o wskazanie przed zapisaniem zmian. Rejestr i zapisane powiązanie pozostają w tej sytuacji bez zmian.
- AC-011 - W jednoznacznie ustalonym projekcie planowanym lub w realizacji agent zapisuje wynik pracy i w razie potrzeby aktualizuje stan lub oznacza krok jako wykonany. Status całego projektu pozostaje ten sam do wyraźnego polecenia właściciela albo potwierdzenia przez niego konkretnej propozycji.
- AC-012 - Gdy właściciel albo agent próbuje nadpisać zmienione pole na podstawie starej wersji, próba jest zgłaszana jako konflikt. W panelu można przejrzeć nowszą wartość i zachowaną próbę edycji. Agent widzi, że zapis nie został wykonany.
- AC-013 - Po jawnym powiązaniu w katalogu roboczym da się odczytać ID wpisu. Nowa sesja w tym samym katalogu identyfikuje kartę przez to ID bez ponownego wyboru projektu. Zmiana nazwy wpisu nie przerywa powiązania. Zapis zgodny z regułą statusu trafia do wskazanego projektu, a inny projekt o podobnej nazwie pozostaje bez zmian.
- AC-018 - Po udanym utworzeniu karty i nieudanym powiązaniu agent podaje jej ID oraz informację, że katalog nie został powiązany. Ponowienie powiązania wskazuje tę kartę i nie tworzy drugiej.
- AC-019 - Jeśli właściciel zmienił kolejność kroków, zapis wykonania nadal dotyczy pierwotnie wskazanego kroku. Jeśli właściciel w międzyczasie ponownie otworzył ten krok, zapis oparty na wcześniejszym stanie zostaje odrzucony jako konflikt.
- AC-021 - Dla projektu wstrzymanego i zakończonego agent przedstawia konkretną zmianę i zapisuje ją dopiero po potwierdzeniu. Dotyczy to również bezpośredniego polecenia zmiany statusu, na przykład wznowienia projektu. Przy odmowie lub braku potwierdzenia karta zachowuje dotychczasowe dane. Reguła obowiązuje też, gdy projekt został wstrzymany lub zakończony po odczycie karty, ale przed próbą zapisu.
- AC-022 - Kopia katalogu zawierająca ID źródłowego projektu pozwala odczytać jego kontekst bez przepisywania źródłowej karty. Po poleceniu utworzenia i powiązania nowego projektu kopia wskazuje nową kartę z odrębnym ID i odwołaniem do źródła. Aktualizacja z kopii trafia wtedy do nowej karty, a źródłowa karta zachowuje swój stan i historię.
- AC-023 - Po jawnym powiązaniu dwóch katalogów z tą samą kartą nowe sesje z obu katalogów korzystają z jej ID i wspólnego stanu. Po jawnym przepięciu jednego katalogu do innej karty wskazuje on tylko nową kartę. Powiązanie drugiego katalogu pozostaje przy pierwotnej karcie.
- AC-024 - Po potwierdzonym utworzeniu z linkami panel i MCP pokazują te same odnośniki, bez duplikacji przy ponowieniu. W zweryfikowanym projekcie planowanym lub w realizacji agent sam dodaje poprawny link, a zmiana lub usunięcie konkretnego linku następuje dopiero po poleceniu i potwierdzeniu właściciela. Przy niepoprawnym adresie, niejednoznacznym celu, odmowie, braku wymaganej autoryzacji lub konflikcie wersji nie zmieniają się linki, tekst szczegółów ani inne dane. Ponowienie zatwierdzonej mutacji jest idempotentne. Zachowane są reguły AC-010–AC-013, AC-021–AC-023.
- AC-025 - Na polecenie aktualizacji istniejącej karty agent przedstawia jedną dokładną propozycję opisu, planu i brakujących kamieni milowych wraz z ich stanami. Po potwierdzeniu panel i MCP pokazują te same dane, zachowując ID projektu, dotychczasowe kroki i inne pola. Odmowa, brak potwierdzenia, nieaktualna wersja, sprzeczna propozycja lub błąd zapisu zostawiają wszystkie dane bez zmian. Ponowienie tej samej zatwierdzonej operacji odtwarza jej efekt bez dodawania duplikatów.

## Main User Flows

### Flow-001 - Dodanie projektu w panelu

Właściciel otwiera listę projektów, wpisuje nazwę i w razie potrzeby stan lub opis. Po zapisaniu przechodzi do nowej karty, na której może dopisać krok. Przy błędzie pozostaje przy formularzu z możliwością poprawy albo ponowienia zapisu. Kryteria AC-001 i AC-006.

### Flow-002 - Wznowienie pracy i samodzielna aktualizacja przez agenta

Agent odczytuje ID z zapisanego powiązania lub ustala je z właścicielem. Następnie odczytuje kartę i wykonuje uzgodnioną pracę. Jeśli projekt jest wstrzymany lub zakończony, agent prosi o potwierdzenie proponowanego zapisu. Właściciel widzi zapisaną aktualizację po ponownym otwarciu lub odświeżeniu panelu. Przy niejednoznacznym projekcie agent prosi o wskazanie. Przy błędzie zapisu informuje o braku potwierdzenia i może ponowić próbę bez dublowania wpisu. Kryteria AC-007, AC-009–AC-013 i AC-021.

```mermaid
flowchart TD
  Start[Wznowienie pracy] --> Project{Właściwe ID potwierdzone?}
  Project -->|Nie| Ask[Poproś o wskazanie projektu]
  Ask --> Project
  Project -->|Tak| Work[Odczytaj kartę i wykonaj pracę]
  Work --> Status{Wstrzymany lub zakończony?}
  Status -->|Nie| Write[Zapisz istotny postęp]
  Status -->|Tak| Confirm{Właściciel potwierdził zmianę?}
  Confirm -->|Tak| Write
  Confirm -->|Nie| Unchanged[Zakończ próbę bez zapisu]
  Write --> Result{Zapis potwierdzony?}
  Result -->|Tak| Panel[Postęp widoczny w panelu]
  Result -->|Nie| Recover[Zgłoś brak zapisu lub sprawdź nowszy stan]
```

### Flow-003 - Rejestracja istniejącego projektu przez agenta

Właściciel wskazuje temat i zleca jego dodanie. Agent sprawdza istniejące projekty, ustala bieżący stan i status, a następnie zapisuje kartę. Potwierdza nazwę, status i ID nowego projektu. Jeśli brakuje istotnych informacji albo pasuje istniejąca karta, agent wyjaśnia to przed utworzeniem potencjalnego duplikatu. Właściciel może w tym samym poleceniu zlecić powiązanie katalogu. Kryteria AC-003, AC-016–AC-018.

### Flow-004 - Nowy projekt na podstawie kopii katalogu

Agent odczytuje z kopii ID źródłowej karty i korzysta z jej zapisów jako kontekstu. Na polecenie właściciela tworzy osobny wpis, zapisuje odwołanie do projektu źródłowego i po zleceniu powiązania zapisuje nowe ID w kopii katalogu. Przy nieudanym powiązaniu zgłasza ID nowej karty i stan operacji zgodnie z AC-018. Dotychczasowy katalog i karta źródłowa zachowują swoje powiązanie. Kryterium AC-022.

### Uzupełnienie F-005 i operacji panelu z 2026-12-27

**Obowiązująca kolejność zmian.** [Decyzje właściciela](../mcp-autonomous-writes.md) §4.1–4.3 po wdrożeniu M-005-TASK-009/010 na Zimie zastąpią wymóg wiązania i formularza w dotychczasowym zakresie AC-013, AC-018, AC-022–024 i Flow-002. Wiązanie pozostanie opcjonalne. AC-014 dla obecnej wersji zamknięto w zakresie DL-082. Przy braku potwierdzenia poprzedniej nazwy w dostępnym logu agent pyta właściciela. Do czasu wdrożenia na produkcji obowiązują dotychczasowe zasady dostępu. Nowe zasady zapisu opisują AC-028 i AC-029.

- AC-026 - Każda rzeczywista zmiana danych karty z panelu i MCP zapisuje w tej samej transakcji czas serwera, projekt, autora, źródło, operację, element i zakres danych opisany w §4.4. Odrzucenie, wycofanie zmiany i ponowienie nie tworzą pozycji. Awaria zapisu logu wycofuje zmianę. Dla wcześniejszych kart rejestracja zaczyna się przy wdrożeniu. Pierwsza aktualizacja zawiera dotychczasowe wartości zmienianych pól.
- AC-027 - Raz dziennie serwer usuwa z aktywnej bazy wyłącznie pozycje logu starsze niż 30 dni od zapisu. Na granicy 30 dni pozycja pozostaje. Data wydarzenia nie wpływa na retencję. Historia, stan kart i ochrona przed ponowieniem pozostają nienaruszone. Panel i MCP nie udostępniają treści ani operacji na logu.
- AC-028 - Agent z aktywnym tokenem, podając dokładne ID i bieżącą nazwę karty, w projekcie planowanym lub w realizacji zapisuje bez formularza i wiązania katalogu: wpis historii, grupę wpisów, bieżący stan, wykonanie kroku i dodanie linku. Formularza wymagają: utworzenie karty, zmiana statusu, opisu, planu i listy kroków, zmiana lub usunięcie linku oraz każdy zapis w projekcie wstrzymanym lub zakończonym. Unieważnienie tokenu kończy prawo zapisu.
- AC-029 - Zapis z nazwą inną niż bieżąca nazwa karty nie zmienia danych. Przy dawnej nazwie potwierdzonej w logu agent poprawia plik projektu i ponawia zapis. Przy nazwie nieznanej pyta właściciela.

## Screens Or Interaction Areas

| Obszar | Działania i informacje | Istotne stany |
| --- | --- | --- |
| Dashboard | Przejście do projektu lub listy. Projekty w realizacji, ostatnie zmiany, bieżący stan i następny krok, jeśli jest znany. | Pusty rejestr, brak projektów w toku, brak aktywności, błąd odczytu. |
| Wszystkie projekty | Wyszukanie, filtrowanie, otwarcie karty lub dodanie projektu. Nazwa, status i ostatnia zmiana. | Pusty rejestr, brak dopasowań, błąd odczytu. |
| Karta projektu | Odczyt ID i odwołania do projektu źródłowego, odczyt i edycja kontekstu, zarządzanie krokami, wpisy, korekty. | Projekt bez planu, brak następnego kroku, wszystkie kroki wykonane, błąd lub konflikt zapisu. |
| Interakcja przez MCP | Wyszukanie i ustalenie projektu, odczyt, prośba o potwierdzenie, potwierdzenie lub opis niepowodzenia zapisu. | Brak dostępu, niedostępna usługa, niejednoznaczny projekt, oczekiwanie na właściciela, nowsza zmiana. |

## Data Expectations

- Projekt zachowuje ID, nazwę, status, opis, bieżący stan, opcjonalne szczegóły i linki, plan, kroki oraz historię. Projekt utworzony na podstawie innego projektu zachowuje również jego ID jako odwołanie do źródła. Po powiązaniu katalog roboczy przechowuje odwołanie do bieżącej karty przez jej ID. Przeniesienie rejestru na Zimę zachowuje identyfikatory oraz odwołania do źródeł.
- Wpis zachowuje treść, datę i informację o autorze oraz ewentualnej korekcie. Dane potrzebne do wznowienia projektu mają zostać zachowane przy przenoszeniu na Zimę.
- Roboczo trwałe usuwanie projektów i eksport z panelu są poza zakresem V1. Projekty zakończone można nadal odczytać. Sposób przeniesienia i odtworzenia danych rozstrzyga architektura.

## Notifications, Integrations, And External Touchpoints

- MCP umożliwia dostęp do tego samego rejestru co panel. Wynik zmiany jest widoczny w panelu i zwracany agentowi odpowiednio jako potwierdzenie albo stan wymagający reakcji.
- Błędy i potwierdzenia są pokazywane w kanale, w którym wykonano operację. Powiadomienia zewnętrzne pozostają poza zakresem szkicu.

## Cross-Cutting Behavior

- Odczyt, błąd i zapis mają odróżnialne stany. Nieudana operacja nie wygląda jak sukces. Utrata połączenia nie oznacza, że rejestr jest pusty.
- Informacja o autorze, czasie i wyniku zapisu jest dostępna przy przeglądaniu historii. Odczyt i nawigacja nie zmieniają zapisanych danych.

## Product-Level Acceptance Criteria

- AC-014 - W próbie na Macu właściciel wybiera rzeczywisty projekt i powiązuje go z katalogiem roboczym. Nowa sesja używanego klienta MCP odnajduje kartę po zapisanym ID i odczytuje z niej bieżący stan oraz następny krok. Agent zapisuje wynik pracy i właściciel widzi go w panelu. Próba obejmuje też Flow-003. Wynik ocenia właściciel przed wdrożeniem na Zimie.
- AC-015 - Po wdrożeniu i restarcie Zimy można z urządzenia w sieci lokalnej odczytać przeniesiony projekt po jego dotychczasowym ID, otworzyć panel oraz zapisać aktualizację przez MCP przy wyłączonym Macu. Stan, kroki i historia projektu pozostają dostępne.
- AC-020 - Odczyt lub zapis bez uprawnień jest odrzucany. Odpowiedź nie zawiera danych projektu, a rejestr pozostaje bez zmian.

## Out Of Scope For Functionality

- Publiczny dostęp, osobne REST API dla zewnętrznych klientów, zbiorczy import istniejących projektów, praca wieloosobowa i niezależny system zadań.

## Assumptions To Validate

- Pierwszy otwarty krok w ustalonej kolejności odpowiada temu, co właściciel chce widzieć jako następne. Można to sprawdzić w próbie na projekcie z kilkoma krokami.
- Przy korekcie wpisu warto zachować informację, że doszło do zmiany, i udostępniać poprawioną wersję jako kontekst. Właściciel musi móc osobno poprawić błędny stan karty, jeśli także został zapisany.
- Do pierwszej próby wystarczy rozróżnić właściciela od agenta. Jeśli klient przekazuje rozpoznaną nazwę agenta, panel może ją pokazać. Architektura określi, jak wiarygodnie rozpoznać autora. Korekta istniejącego wpisu pozostaje działaniem właściciela w tym szkicu.

## Open Functional Decisions

- Wybrać klienta MCP do próby przed jej wykonaniem.

## Handoff To Design

Uwzględnić trzy widoki panelu i przepływy Flow-001–Flow-004. W karcie najpierw potrzebny jest odczyt bieżącego stanu i następnego kroku. Historia, tożsamość autora, odwołanie do projektu źródłowego, korekty oraz komunikaty o błędach powinny być dostępne w kontekście pracy nad projektem.

## Handoff To Architecture

Zachować wspólny stan panelu i MCP, rozpoznawać uprawnionego autora zapisu, obsłużyć ponowienie i równoległą zmianę bez utraty danych oraz utrzymać dane po restarcie i przeniesieniu na Zimę. Rozstrzygnąć weryfikację powiązania konkretnego katalogu, powiązanie potwierdzenia właściciela z konkretną zmianą oraz ponowne sprawdzenie statusu przed zapisem. Ustalić dostęp z sieci lokalnej, kopie zapasowe i odtwarzanie. Dobór sposobu przeniesienia danych należy do architektury i planu wdrożenia.
