---
artifact: product-spec
version: 1
status: ready-for-design-and-architecture
stage: product-functional-spec
created: 2026-12-10
updated: 2026-12-27
sources:
  - docs/project/brief.md
related:
  - docs/project/brief.md
  - docs/project/functional-spec.md
---

# Product Specification: Project Manager

## Product Summary

Project Manager to osobisty rejestr projektów dostępny w przeglądarce. Właściciel widzi tematy w toku, ostatnie zmiany i najbliższe kroki. Agenci korzystają z tego samego rejestru przez MCP i zapisują postępy, żeby kolejną sesję można było rozpocząć od aktualnej karty projektu.

## Product Context

Właściciel prowadzi równolegle kilka tematów i planuje kolejne. Wartość rejestru polega na tym, że po przerwie właściciel lub agent może rozpoznać stan projektu i wrócić do pracy bez odtwarzania poprzedniej rozmowy. Projekt na etapie pomysłu można zapisać, zanim powstaną opis i plan.

## Users And Roles

- **Właściciel** prowadzi rejestr, wybiera projekty do dodania i może samodzielnie zmieniać ich stan oraz korygować wpisy.
- **Podłączony agent** odczytuje kontekst i może samodzielnie dopisać postęp, zaktualizować bieżący stan lub oznaczyć wykonany krok w projekcie planowanym albo w realizacji. Status takiego projektu zmienia na polecenie właściciela lub po potwierdzeniu przez niego propozycji. Przed każdą zmianą w projekcie wstrzymanym lub zakończonym przedstawia ją do potwierdzenia, także gdy właściciel polecił zmianę statusu tego projektu. Projekt zakłada na wyraźne polecenie, także gdy chodzi o wcześniejszy temat lub nowy projekt oparty na istniejącym.

## Product Principles

- Przy wznowieniu pracy najważniejsze są bieżący stan, najbliższy krok i ostatnie istotne aktualizacje.
- Właściciel wybiera, które tematy stają się projektami w rejestrze. Agenci przejmują rutynowe zapisy o postępie, kiedy projekt jest jednoznacznie ustalony.
- Karta pokazuje stan bieżący, a historia zachowuje przebieg pracy i pochodzenie aktualizacji.
- Projekt może zacząć się od samej nazwy. Plan, kroki, szczegóły i linki dochodzą wraz z rozwojem tematu.

## First-Version Scope

### In Scope

- Dashboard z projektami w toku i niedawną aktywnością, pełna lista z wyszukiwaniem i filtrem statusu oraz karta projektu.
- Opis, bieżący stan, szczegóły i odnośniki, opcjonalny plan i kroki oraz historia aktualizacji.
- Odczyt i zapis przez lokalny MCP zgodnie z zasadami dla agenta, w tym rejestracja projektu na polecenie właściciela oraz uzupełnianie jego linków (decyzja właściciela 2026-12-20).
- Próba panelu i MCP na Macu, a następnie stałe uruchomienie na Zimie z zachowaniem wpisów rejestru, ich historii oraz ID używanych w dotychczasowych powiązaniach.

### Out Of Scope

- Dostęp publiczny, obsługa zespołów, osobne REST API dla zewnętrznych aplikacji oraz automatyczny lub zbiorczy import istniejących projektów.
- Na potrzeby szkicu przyjęto też wyłączenie automatycznej synchronizacji z innymi rejestrami, powiadomień poza aplikacją i zarządzania zadaniami niezależnymi od projektu.

## Product Areas

### Dashboard

Punkt wejścia do pracy. Projekty w realizacji pokazują bieżący stan i najbliższy krok. Niedawna aktywność pokazuje, gdzie zaszła zmiana, także poza projektami w realizacji. Pełna lista zapewnia dostęp do wcześniejszych pozycji.

### Wszystkie projekty

Rejestr do znalezienia projektu po nazwie lub statusie i przejścia do jego karty. Z tego miejsca można dodać temat na etapie pomysłu albo projekt już prowadzony.

### Karta projektu

Wspólne miejsce do opisania celu i bieżącego stanu, sprawdzenia kolejnego kroku, śledzenia opcjonalnego planu oraz przejrzenia historii. Właściciel może uzupełnić dane samodzielnie.

### Zmiany danych i samodzielna praca agentów (decyzje 2026-12-27)

[Decyzje właściciela](../mcp-autonomous-writes.md) wyznaczają docelowe zasady MCP i mają pierwszeństwo przed wcześniejszym wymogiem wiązania katalogu. Po wdrożeniu każdy aktywny token pozwoli dopisywać postęp w zakresie sekcji 4.1. Agent ustala kartę na podstawie pliku projektu i sprawdza zgodność danych. Właściciel akceptuje ryzyko odziedziczenia ID przez kopię. Powiązanie pozostaje opcjonalne.

Właściciel może ustalić, kto i kiedy zmienił dane, dzięki osobnemu logowi technicznemu. Serwer przechowuje go przez 30 dni od zapisu i codziennie usuwa starsze pozycje. Historia postępu pozostaje na karcie. Pierwszy etap obejmuje zapis logu. Podgląd i ewentualne przywracanie wartości przewidziano do oceny przy pracach nad panelem.

### MCP

Każdy projekt w rejestrze ma stałe, unikalne ID. Przy powiązaniu projektu z katalogiem roboczym zapisuje się tam ID odpowiedniego wpisu. Agent odczytuje je w kolejnych sesjach i używa go do pobrania kontekstu oraz zapisania postępu. Projekt bez katalogu roboczego właściciel może wskazać w bieżącej sesji. Gdy kopia katalogu jest podstawą nowego projektu, zapisane w niej ID identyfikuje projekt źródłowy. Nowa karta powstaje na polecenie właściciela, ma własne ID i odwołanie do karty źródłowej.

Każdy powiązany katalog wskazuje jedną kartę. Właściciel może jawnie powiązać tę samą kartę z kilkoma katalogami, również na różnych urządzeniach. Każde powiązanie ustanawia osobno.

Po pierwszej próbie produkcyjnego tworzenia właściciel zatwierdził rozszerzenie V1 o linki. Agent może dołączyć linki do propozycji nowej karty (np. repozytorium), dodawać kolejne podczas pracy nad zweryfikowanym projektem i na polecenie właściciela aktualizować lub usuwać zapisane odnośniki. Obowiązują zasady statusu, potwierdzeń i konfliktów z F-005.

Po rejestracji istniejącego projektu `python-sdk` właściciel rozszerzył wymagania dotyczące jakości karty (2026-12-20). Opis ma być podzielony na akapity, bieżący stan ma być krótki i uporządkowany, a kolejne prace mają wynikać z planu i kroków. Przy rejestracji agent korzysta z istniejącego planu wdrożeniowego, uzupełnia plan i listę głównych kamieni milowych wraz z potwierdzonym stanem wykonania, dodaje adres repozytorium do linków oraz odtwarza historię jako odrębne wpisy o istotnych zdarzeniach. Właściciel może usunąć pojedynczy wpis historii w panelu. Usuwanie historii przez MCP jest niedostępne.

Po wdrożeniu korekty rejestracji właściciel doprecyzował 2026-12-22, że te same dane muszą dać się uzupełnić również w już zarejestrowanej karcie. Na wyraźne polecenie aktualizacji agent może zaproponować poprawiony opis, aktualny plan oraz brakujące kamienie milowe ze stanem wykonania. Właściciel potwierdza jedną konkretną propozycję zmiany; karta zachowuje swoje ID i dotychczasowe kroki, historię oraz pozostałe dane. Rutynowy zapis postępu korzysta z istniejących uprawnień.

## Product Lifecycle

Wersja pierwsza używa statusów **Planowany**, **W realizacji**, **Wstrzymany** i **Zakończony**. Właściciel może dodać projekt na etapie odpowiadającym faktycznemu stanowi, wstrzymać go i wrócić do niego później. Projekty zakończone pozostają dostępne do odczytu z listy. Zapis kolejnego kroku lub postępu może mieć miejsce bez zmiany statusu całego projektu.

## Success Criteria

- Właściciel znajduje projekt na dashboardzie lub liście i podejmuje kolejny krok na podstawie karty. W świeżej sesji podłączony agent potrafi odczytać ten sam stan i samodzielnie dopisać wynik pracy, widoczny potem w panelu.
- Na wyraźne polecenie właściciela agent dodaje wybrany już prowadzony projekt z jego bieżącym stanem. Projekt pojawia się na liście.
- Po potwierdzeniu lokalnej próby przez właściciela można przejść do wdrożenia na Zimie. Usterka, która uniemożliwia którykolwiek z głównych scenariuszy, wraca do poprawy i powtórzenia tej próby.
- Po wdrożeniu panel i MCP są osiągalne z sieci lokalnej niezależnie od pracy Maca. Projekty zachowują swoje ID, stan, kroki i historię.

## Constraints And Dependencies

- Próba z rzeczywiście używanym klientem MCP odbywa się na Macu. W drugiej fazie aplikacja i MCP działają na Zimie, a użytkownik i agent łączą się z sieci lokalnej.
- Opis produktu zakłada jednego właściciela. Dostęp agentów jest delegowany przez właściciela.

## References And Inspiration

- DevBase i n8n są odniesieniem dla sposobu lokalnego dostępu. Wcześniejszy panel tematów jest odniesieniem dla zebrania projektów, a jego rola przy równoległym prowadzeniu projektów pozostaje do ustalenia, jeśli zajdzie taka potrzeba.

## Assumptions To Validate

- Kilka ostatnich pozycji w każdej sekcji dashboardu jest wystarczające, jeśli pozostałe projekty można od razu znaleźć na liście.
- Krótki, aktualny opis stanu i kolejne kroki dają wystarczający kontekst zarówno właścicielowi, jak i agentowi. Weryfikacja obejmuje nową sesję na rzeczywistym projekcie.

## Open Product Decisions

- Wybrać klienta MCP do próby przed jej wykonaniem. Wybór konkretnego klienta nie zmienia zakresu funkcjonalnego szkicu.

## Handoff To Functional Specification

Panel i MCP pracują na wspólnej karcie projektu. Status i plan mogą ewoluować niezależnie. Powiązanie katalogu z kartą odbywa się jawnie, po stałym identyfikatorze. Właściciel może zobaczyć, które zmiany pochodzą od agenta.

## Handoff To Design And Architecture

Projekt interfejsu powinien ułatwić odczyt bieżącego stanu i najbliższego kroku oraz dostęp do historii i korekty wpisów. Architektura powinna uwzględnić rozpoznawanie źródła zapisu, lokalny dostęp i uprawnienia, ochronę istniejących zapisów, przeniesienie na Zimę i możliwość odtworzenia danych.
