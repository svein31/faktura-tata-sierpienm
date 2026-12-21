# JDG i umowa o pracę

W [prognozie PIT, ZUS i CIT](https://fakturaprosto.pl/tax-estimate?section=etat) wybierz firmę, miesiąc i formę opodatkowania JDG. Rozliczenie dotyczy działalności prowadzonej przez cały miesiąc. Dla tej funkcji zakładamy jeden etat w danym dniu i zwykłe obowiązkowe ubezpieczenia społeczne, bez dobrowolnego pozostania w społecznych z JDG podczas zbiegu.

## Pierwsze ustawienie

1. W sekcji **JDG i umowa o pracę** wybierz **Dodaj etat**. Ustaw datę początku. Dzień końca również liczy się do okresu zatrudnienia. Przy trwającym zatrudnieniu pole końca zostaw puste.
2. Wpisz miesięczne wynagrodzenie gwarantowane w umowie i podstawę składek społecznych z etatu w przeliczeniu na pełny miesiąc. Dla umowy bez gwarancji wpisz 0 w pierwszym polu. Gdy obie kwoty są jednakowe, użyj **Podstawa równa brutto**. Przy wątpliwościach poproś kadry o podstawę w przeliczeniu na miesiąc.
3. Po zmianie warunków zatrudnienia zakończ poprzedni okres i dodaj kolejny. Przerwy bez ubezpieczenia z etatu pozostaw poza okresami.
4. Wybierz **Zapisz historię**. W **Założeniach prognozy** ustaw faktyczny wariant działalności, składkę wypadkową, chorobowe i fundusze. Nie wybieraj ulgi na start z powodu zatrudnienia. Przy zmianie miesiąca sprawdzaj pozostałe założenia i wpłaty. Zapisywana jest historia etatu, pozostałe pola prognozy są robocze.
5. Porównaj dzień objęcia ubezpieczeniem i podstawy z eZUS. Zweryfikuj, czy wymagana jest zmiana zgłoszeń ZWUA, ZZA lub ZUA. Program ich nie składa.

Kwoty wynagrodzeń i daty edytuje właściciel firmy. Pozostałe osoby z uprawnieniami do prognozy widzą wynik, liczbę dni i informacje o spełnieniu progów. Zmiana historii aktualizuje prognozy za objęte nią miesiące. Wcześniej pobrane dokumenty pozostają bez zmian.

## Przykład kontroli dla listopada 2026

Przy pełnym ZUS i etacie od 16 listopada z gwarantowanym wynagrodzeniem 6000 zł miesięcznie na JDG przypada 15 z 30 dni społecznych. Najniższa podstawa wynosi 5652 × 15 / 30 = 2826 zł. Zdrowotnej nie dzieli się na dni. Przy całym grudniu na tych warunkach obowiązkowe społeczne z JDG wyniosą 0 zł. Po ustaniu etatu potwierdź, czy nastąpiło ponowne zgłoszenie do chorobowego.

## Ryczałt

Przy małym przychodzie otwórz **Historia etatu** i potwierdź za wskazane miesiące rzeczywistą podstawę z listy płac oraz miesięczny przychód z działalności. Dla 2026 r. progi wynoszą odpowiednio 4806 zł i 2403 zł włącznie. W niepełnym miesiącu, gdy oba progi są spełnione, wpisz rozstrzygnięcie po weryfikacji z ZUS. Zwolnienie dotyczy opłacania składki. Nadal trzeba rozliczyć miesiąc. W narastającym przychodzie do zdrowotnej pomijane są przychody i wpłaty społeczne z miesięcy objętych zwolnieniem. Zmiana warunków w historii może wymagać ponownego potwierdzenia.

## Deklaracje i ograniczenia

- Dla obsługiwanych pełnych miesięcy 2026 r. otwórz **Dokumenty do sprawdzenia → ZUS DRA**. Porównaj podstawy, kwoty i kod z aktualnym zgłoszeniem. Pobranie XML nie podpisuje ani nie wysyła dokumentu.
- Przy zmianie okresu ubezpieczeń w trakcie miesiąca, kilku okresach, zwolnieniu ze zdrowotnej, Małym ZUS Plus, wakacjach składkowych i rozliczeniu kwietnia przygotuj DRA w ePłatniku. Dotyczy to również korekt, zasiłków i rozliczeń pracowników.
- Dla wielu jednoczesnych etatów, zmiennej podstawy, niepełnego ubezpieczenia chorobowego, indywidualnie podwyższonej podstawy lub limitu rocznego skonsultuj wyliczenie z kadrami albo ZUS.
- PIT w prognozie obejmuje tylko JDG. Gdy w roku rozliczanym według skali występował etat, eksport niepełnego PIT-36 jest zablokowany. Uwzględnij PIT-11 w pełnym zeznaniu. Również przy liniowym i ryczałcie rozlicz dochody z pracy osobno od działalności.

## Weryfikacja zmian

Testy obliczeń uruchamia polecenie `node --test scripts/tests/employment.test.cjs`. Po zbudowaniu aplikacji użyj `node scripts/assistant-browser.mjs --employment` na odizolowanej bazie testowej. Skrypt `scripts/check-filing-schemas.py` sprawdza składnię próbnych deklaracji lokalnie. Sprawdzenie struktury pliku nie potwierdza indywidualnego prawa do zwolnienia.

## Materiały ZUS

- [Zbieg tytułów do ubezpieczeń społecznych](https://www.zus.pl/pl/pracujacy/system-ubezpieczen-spolecznych-w-polsce/zbieg-tytulow-do-ubezpieczen-spolecznych)
- [Minimalne i przeciętne wynagrodzenie](https://www.zus.pl/pl/baza-wiedzy/skladki-wskazniki-odsetki/wskazniki/minimalne-i-przecietne-wynagrodzenie)
- [Niepełny miesiąc i zaokrąglanie](https://www.zus.pl/en/-/zasada-zaokraglania-podstawy-wymiaru-skladek-na-ubezpieczenia-spoleczne-za-niepelny-miesiac)
- [Poradnik dla prowadzących działalność](https://www.zus.pl/documents/10182/167567/Poradnik_pozarolnicza_dzialnosc/253af031-8550-40d2-b261-29e5fe81769c)
