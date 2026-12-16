# Plan dnia i asystent firmy

## Codzienna praca

1. Na pulpicie rozwiń **Plan na dziś** w sprawach do załatwienia. Otwórz pierwszą sprawę i odśwież pulpit po jej zakończeniu. Mniej pilne zadania można odłożyć do końca dnia w bieżącej karcie. Lista jest osobna dla każdej firmy i osoby. Odłożenie nie zmienia statusu dokumentu.
2. W **Dostosuj widok** wybierz **Skróty branżowe**. Możesz wrócić do widoku uniwersalnego. Skróty korzystają z uprawnień użytkownika.
3. W **Asystent firmy → Zapytaj o firmę** wybierz pytanie albo wpisz własne. „Porównaj miesiące” pokazuje sprzedaż i zakupy brutto w PLN z porównywalnych części dwóch miesięcy. „Najwięksi klienci” sortuje sprzedaż z bieżącego miesiąca wśród maksymalnie 500 ostatnich klientów. „Co jeśli wydam 500 zł?” odejmuje wydatek od podanych wolnych środków. Kalkulacja pomija skutki podatkowe.
4. Pytanie „Przygotuj fakturę jak w poprzednim miesiącu” pozwala wybrać dokument wzorcowy. Otwórz kopię, sprawdź odbiorcę, kwoty i daty. Wystawienie pozostaje osobną czynnością.
5. Przy dodawaniu wydatku wpisz dostawcę i sprawdź propozycję kategorii. Właściciel może zapamiętać lub usunąć regułę. Dopasowanie korzysta z NIP lub przy jego braku z nazwy. Sprawdź propozycję szczególnie przy zbieżnych nazwach. Zapisanie reguły nie zatwierdza kosztu.
6. W kontroli sprawdź różne wersje tego samego numeru zakupu u dostawcy w danym roku. Przy dostępie do płatności asystent oznacza też zmianę rachunku w zaimportowanym przelewie, jeśli trzy poprzednie rozliczone przelewy dla tej samej nazwy odbiorcy i waluty wskazywały jeden rachunek. To sygnał do weryfikacji. System nie blokuje przelewu.
7. W polu **Opóźnienie wpływów** wybierz **Według historii klientów**. Do symulacji w PLN asystent wykorzystuje medianę opóźnień z 3–12 w pełni rozliczonych faktur klienta z datą płatności. Wcześniejsza zapłata liczy się jako zero dni opóźnienia. Przy braku historii obowiązuje termin faktury. Scenariusz zmienia prognozowane saldo dzienne. Terminy dokumentów i podstawowe zestawienie pozostają bez zmian.

## Przenoszenie danych

W **Próba z CSV** wybierz sprzedaż albo zakupy i kodowanie UTF-8 lub Windows-1250. Limit pliku to 256 KB, 200 faktur i 30 kolumn. Przygotuj po jednym wierszu na zwykłą fakturę, bez korekt i proform. Otwórz **Dopasuj kolumny** i sprawdź próbkę pierwszego wiersza. Profile Fakturownia, inFakt, IFIRMA, wFirma i FakturaXL pomagają rozpoznać nazwy nagłówków. Układ eksportu może wymagać ręcznej korekty. Po zmianie mapowania przelicz podgląd i sprawdź komunikaty o pominiętych wierszach.

Zapis do archiwum i dodanie wybranych kontrahentów do kartoteki wymagają oddzielnych potwierdzeń. Cofnięcie partii archiwalnej nie usuwa dodanych kontrahentów. Import nie wystawia faktur ani nie zmienia rozliczeń. Brak połączenia z kontem w innym programie.

## Opcjonalna analiza zewnętrzna

Podstawowe pytania działają lokalnie. Aby włączyć dodatkowe odpowiedzi dla właściciela, ustaw po stronie serwera sekret `FP_ASSISTANT_AI`. Wartością jest obiekt JSON, którego klucz to identyfikator firmy. Wartość dla każdej firmy zawiera `ownerId`, `model` zgodny z OpenAI Responses API oraz `key`. Nie umieszczaj kluczy w repozytorium ani w zmiennych publicznych. Usunięcie wpisu danej firmy wyłącza funkcję po ponownym załadowaniu konfiguracji.

Po potwierdzeniu przez właściciela aplikacja wysyła pytanie, datę, informację o kompletności, sumy okresów, planowane przepływy w PLN oraz liczniki spraw. Nie wpisuj danych osobowych, numerów faktur ani danych logowania w pytaniu. Żądanie używa `store: false`. Przed uruchomieniem zweryfikuj warunki przetwarzania danych i rozliczenia dostawcy. Limit wynosi 12 pytań na godzinę na właściciela i firmę. Model nie ma narzędzi do zapisywania lub wysyłania dokumentów. Test automatyczny korzysta z symulacji odpowiedzi.

## Telefon i kontrola wydania

Zainstaluj zależności poleceniem `npm ci` w katalogu głównym. Następnie w `mobile-app` wykonaj `npm ci` i `npm run native`. Generator przygotuje projekty i ikony. Otwórz Android Studio przez `npm run android` lub Xcode na macOS przez `npm run ios`. Wycena offline pozostaje w pamięci widoku. Skopiuj pozycję i wklej do pola „Podyktuj” w formularzu faktury. Połączenie z serwisem i przesyłanie dokumentów wymagają internetu.

GitHub Actions → **Mobile build** udostępnia przez 7 dni testowy APK, niepodpisany pakiet AAB oraz aplikację do symulatora iOS. Wydanie sklepowe wymaga testów na urządzeniach, podpisów wydawcy, konfiguracji identyfikatora `pl.fakturaprosto.mobile` i zgłoszeń przez odpowiednie konta wydawcy. Kompilacja w CI nie publikuje aplikacji.

Kontrola aplikacji internetowej obejmuje `npm run verify`. Po kompilacji można powtórzyć scenariusz na tymczasowej bazie poleceniem `node scripts/assistant-browser.mjs`.
