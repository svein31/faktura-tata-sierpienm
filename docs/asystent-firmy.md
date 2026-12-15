# Asystent firmy

Na pulpicie wybierz **Asystent firmy** albo wyszukaj go przez Ctrl+K. Dostęp wymaga uprawnienia do eksportu. Dane bankowe wymagają dodatkowo uprawnienia do rozliczania wpłat.

## Jak odczytać prognozę

Analiza obejmuje ostatnie 365 dni do dzisiaj według czasu warszawskiego. Dla każdej waluty pokazuje nierozliczone kwoty brutto z terminami od dziś do 30, 60 i 90 dni włącznie. Okresy się nakładają. Zaległości są osobnymi sprawami. Program pomija dokumenty bez terminu w prognozie, a także szkice, proformy, korekty i koszty przed akceptacją. Wpływ korekt na dokument źródłowy trzeba sprawdzić osobno. Wynik może być niepełny także po osiągnięciu limitu danych. Wskazówki nie zmieniają zapisów księgowych, statusów płatności ani deklaracji.

Dwa podobne przelewy w ciągu trzech dni, brak pasującej kwoty zakupu lub powtarzalność kosztu są wskazówkami do sprawdzenia. Porównanie pomija częściowe rozliczenia przelewów i zwroty. Suma różnic za rok zakłada stałą częstotliwość i cenę. Program nie zna treści umów ani faktycznego wykorzystania subskrypcji.

## Import próbny

W zakładce **Próba z CSV** wybierz sprzedaż albo zakupy. Wczytaj plik UTF-8 o rozmiarze do 256 KB i maksymalnie 200 wierszach. Przykład znajduje się w public/proba-faktur.csv. Dane próbne są przechowywane wyłącznie w pamięci przeglądarki do wyczyszczenia lub opuszczenia widoku. Trwały import kartotek działa w modułach kontrahentów i produktów. Próbna analiza nie wystawia historycznych faktur.

## Telefon i kategorie

W skrzynce dokumentów wybierz **Skanuj telefonem**. Kod daje możliwość przesłania jednego dokumentu w ciągu trzech minut. Zamknij okno, aby odwołać niewykorzystany kod. Ważność sprawdza serwer. Samo odebranie zdjęcia nie uruchamia zewnętrznego OCR. Odczyt wymaga konfiguracji dotychczasowego dostawcy i wybrania **Odczytaj tekst OCR**. Po wypełnieniu sprzedawcy można poprosić o kategorię. Lokalny klasyfikator wykorzystuje do pięciu podobnych przykładów spośród 500 zatwierdzonych kosztów firmy i pomija niejednoznaczne wyniki.

## Ustawienia połączenia bankowego

Administrator serwera może ustawić sekret środowiskowy BANK_STATEMENT_FEEDS. Wartość jest obiektem JSON, którego klucz stanowi identyfikator firmy, a wartość zawiera pola url i token. Dozwolony jest skonfigurowany przez administratora adres HTTPS z uwierzytelnieniem Bearer i odpowiedzią XML ISO 20022 camt.053 w UTF-8. Serwer odrzuca przekierowania, nieznane rachunki oraz dane ponad 2 MB. Nie umieszczaj sekretu w repozytorium ani po stronie klienta.

Po udostępnieniu źródła w oknie importu pojawi się **Pobierz wyciąg z banku**. Przejdź do podglądu, sprawdź dopasowania i potwierdź wybrane wpłaty. Integracja wymaga własnego źródła z aktywnym dostępem do wyciągów. Nie inicjuje połączeń z bankiem bez konfiguracji.

## Współpraca i wycofywanie zmian

W portalu księgowym wybierz miesiąc i rozwiń sekcję potwierdzeń firm. Właściciel i księgowość mogą potwierdzić kompletność dokumentów oraz wycofać swoje potwierdzenie w otwartym okresie. Zmiana wersji dokumentu, zadania albo okresu unieważnia widoczne potwierdzenia. Operacje trafiają do dziennika zmian. Dotychczasowe zasady zamykania okresu pozostają w mocy.

Przycisk dostosowania widoku przechowuje do dziesięciu stanów menu lokalnie dla użytkownika i firmy. Tryb prywatności ukrywa kwoty na pulpicie i w asystencie do odświeżenia. Podczas udostępniania ekranu pamiętaj, że inne moduły nadal wyświetlają dokumenty.

## Testy

Po kompilacji uruchom npm test oraz node scripts/assistant-browser.mjs. Test przeglądarkowy korzysta z osobnej bazy MongoDB i fikcyjnych danych. Do kontroli całej aplikacji służy npm run verify.

## Przenoszenie kontrahentów z pliku faktur

Po zakończeniu próby możesz osobno porównać dane z kartoteką. Użyj pól Kontrahent i NIP kontrahenta, opcjonalnie Ulica kontrahenta, Kod pocztowy kontrahenta oraz Miasto kontrahenta. Wybierz poprawny rodzaj faktur. Przycisk sprawdzania przekazuje tylko dane kontrahentów do porównania z kartoteką. Zaznacz konkretne pozycje i potwierdź zapis. Istniejące wpisy pozostają bez zmian. Ten krok nie przenosi kwot do ksiąg.
