---
artifact: project-brief
version: 1
status: ready-for-functional-spec
stage: brief
created: 2026-12-10
updated: 2026-12-10
sources:
  - Rozmowa z właścicielem projektu w tym wątku Codex, 2026-12-10
related: []
---

# Project Brief: Project Manager

## Project Summary

Project Manager to osobista aplikacja webowa, w której właściciel zbiera aktywne i planowane projekty. Pozwala sprawdzić, czym się zajmuje, co się ostatnio zmieniło i od czego zacząć po powrocie do projektu. Agenci mogą korzystać z tego samego kontekstu i zapisywać postępy przez MCP.

## Problem And Opportunity

Właściciel prowadzi kilka tematów równolegle i ma kolejne w planach. Brakuje mu jednego miejsca, w którym ma pod ręką opis każdego projektu, istotne szczegóły i informacje o postępach. Wspólny zapis pozwoli wrócić do tematu po przerwie i przekazać agentowi aktualny kontekst bez odtwarzania poprzedniej rozmowy.

## Target Users And Context

Pierwsza wersja służy właścicielowi projektów i agentom, z których korzysta przy pracy. Właściciel decyduje, które tematy trafią do rejestru, i może samodzielnie prowadzić projekty w przeglądarce. Agent korzysta z zapisanego kontekstu i uzupełnia go w trakcie wspólnej pracy nad istniejącym projektem.

## Desired Outcomes And Priorities

- Po otwarciu aplikacji właściciel widzi tematy w realizacji i ostatnie zmiany. W wybranym projekcie szybko ustala, gdzie skończył i co zrobić dalej.
- Przy kolejnej sesji właściciel lub agent może podjąć pracę od ostatniego zapisanego stanu projektu. Agent sam uzupełnia istotne postępy istniejącego projektu i może zapisać informacje wskazane przez właściciela.
- Właściciel może dodać zaplanowany temat, zanim ułoży plan, albo wprowadzić wybrany istniejący projekt z jego bieżącym stanem.
- Próba na Macu ma pokazać, że z karty wybranego projektu da się odczytać bieżący stan i podjąć kolejny krok bez odtwarzania poprzedniej rozmowy. Przy pracy nad tym projektem agent sam dopisuje wynik, który właściciel widzi w panelu. Osobno właściciel zleca agentowi dodanie wybranego projektu z jego aktualnym stanem i widzi go na liście.
- Po przeniesieniu na Zimę właściciel może otworzyć panel z innego urządzenia w sieci lokalnej przy wyłączonym Macu. Agent pracujący z urządzenia w tej sieci może odczytać i zaktualizować projekt.

## Initial Product Direction

Każdy zarejestrowany projekt ma kartę z opisem, szczegółami, bieżącym stanem i kolejnym krokiem, jeśli jest znany. Opcjonalny plan i kroki pokazują, co zaplanowano i co już zrobiono. Historia wpisów pozwala wrócić do tego, co się wydarzyło. Dashboard pokazuje projekty w toku i niedawną aktywność. Pełna lista daje dostęp także do pozostałych projektów. Lokalny MCP daje agentom dostęp do tego samego rejestru już w pierwszej wersji.

## Scope Boundaries

### In Scope

- Osobisty rejestr aktywnych i planowanych projektów z dashboardem, pełną listą oraz kartą projektu.
- Opis, szczegóły, opcjonalny plan, kolejne kroki z ich realizacją i historia aktualizacji.
- Lokalny MCP do odczytu kontekstu i aktualizowania istniejącego projektu z inicjatywy agenta lub na prośbę właściciela.
- Zakładanie projektu przez agenta wyłącznie na wyraźne polecenie właściciela. Dotyczy to zarówno nowego tematu, jak i wybranego, już prowadzonego projektu, który agent dodaje wraz z jego aktualnym stanem.
- Dwie fazy dostarczenia. Najpierw działająca aplikacja i MCP sprawdzone lokalnie na Macu, potem samodzielna instalacja na Zimie. Jeśli podczas pierwszej fazy powstaną rzeczywiste wpisy, powinny być dostępne po przeniesieniu.

### Out Of Scope

- Publiczny dostęp i łączenie agentów spoza sieci lokalnej. Dostęp w V1 ma działać lokalnie.
- Osobne REST API dla zewnętrznych aplikacji. Uzgodnione punkty dostępu w V1 to panel w przeglądarce i lokalny MCP.
- Automatyczny lub zbiorczy import istniejących projektów. Właściciel wybiera pojedyncze tematy do dodania.
- Na potrzeby briefu przyjęto zakres osobisty. Przypisywanie pracy członkom zespołu i współdzielone konta można rozważyć, jeśli pojawi się taka potrzeba.

## Constraints And Dependencies

- W pierwszej fazie aplikacja i serwer MCP działają na Macu. Próba obejmuje klienta MCP używanego przez właściciela, który łączy się z usługą na tym samym Macu. Konkretny klient pozostaje do wyboru.
- W drugiej fazie panel i MCP działają na Zimie. Przeglądarka i klient MCP mogą łączyć się z innego urządzenia w sieci lokalnej, zgodnie ze sposobem korzystania z DevBase i n8n.

## References And Inspiration

- Wcześniejszy panel tematów, prawdopodobnie z `ai-playground`, jest punktem odniesienia dla zebrania tematów w jednym miejscu. Aktualny projekt rozwija ten pomysł o bieżący stan, plan, dalsze kroki i historię pracy nad każdym tematem.
- DevBase i n8n są odniesieniem dla lokalnego sposobu podłączenia. Właściciel nie wskazał wzorca interfejsu do odtworzenia.

## Assumptions To Validate

- Jedna osoba zarządza rejestrem i współpracuje z kilkoma agentami. Założenie wynika z opisanego osobistego sposobu pracy.
- Opis, bieżący stan i ostatnie wpisy powinny wystarczyć do wznowienia pracy. Próba na wybranym aktywnym projekcie pokaże, czy właściciel i agent rozpoznają następny krok bez odtwarzania poprzedniej rozmowy.
- Samodzielne aktualizacje powinny utrzymywać projekt w aktualnym stanie. Przy przeglądzie historii z próby trzeba sprawdzić, czy wpisy wnoszą nową informację i trafiają do właściwego projektu. Błędne lub powtórzone wpisy mogą utrudnić wznowienie pracy.

## Open Decisions

Właściciel ustalił zakres samodzielnych aktualizacji i sposób dodawania istniejących projektów. Dobór klienta MCP do próby lokalnej i zasady dopasowania sesji do właściwego projektu pozostają do ustalenia w specyfikacji.

## Handoff To Product / Functional Specification

Doprecyzować statusy projektu, kiedy projekt trafia na dashboard i jak właściciel wraca do kolejnego kroku. Ustalić, które informacje są potrzebne przy rejestracji pomysłu i dodawaniu już trwającego projektu. Opisać, jak agent identyfikuje projekt i co powinien zapisać po wykonaniu pracy. Uwzględnić rozpoznawanie autora wpisu, korektę błędów, powtórzenia, równoległe aktualizacje i informację o nieudanym zapisie. Na etapie architektury rozstrzygnąć dostęp z sieci lokalnej, sposób przeniesienia danych oraz kopie zapasowe i odtwarzanie.

W specyfikacji ustalić, kto ocenia wynik próby na Macu i jak ewentualne niepowodzenie wpływa na rozpoczęcie wdrożenia na Zimie. Wrócić do roli wcześniejszego panelu, jeśli te same projekty będą w nim nadal prowadzone.
