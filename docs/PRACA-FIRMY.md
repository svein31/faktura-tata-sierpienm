# Codzienna praca w FakturaProsto

## Etap 1 · Faktura z polecenia i automatyzacje

W pustym formularzu nowej faktury sprzedaży w PLN wybierz **Podyktuj fakturę**. Możesz użyć mikrofonu lub wpisać polecenie. Przeglądarka może przekazać dźwięk swojemu dostawcy. Nie dyktuj danych poufnych.

> Wystaw fakturę dla firmy Studio Kosmos za Projekt strony 3500 zł netto VAT 23%, następna pozycja Montaż 2 godziny po 50 zł netto VAT 8%, termin płatności 14 dni, przelewem

Użyj cyfr, określenia „netto” i jednej ze stawek 23, 8, 5 lub 0 procent. Możesz podać do 12 pozycji. Sprawdź propozycję, dopasuj nabywcę z kartoteki i uzupełnij brakujący termin lub sposób płatności. Nowego kontrahenta dodaj najpierw do kartoteki. **Wypełnij fakturę** tylko przenosi dane do formularza. Przed wystawieniem sprawdź numer, daty, treść, kwoty i rachunek. Nadal możesz dyktować pojedyncze pozycje.

W **Asystent firmy → Automatyzacje** właściciel wybiera regułę, ogląda dopasowania, a następnie włącza ją. Przy otwarciu lub odświeżeniu asystenta aplikacja sprawdza dane z analizowanego okresu. Możesz wstrzymać, wznowić lub usunąć regułę i oznaczyć zadanie jako gotowe. Lista obejmuje maksymalnie 20 reguł i 200 ostatnich lub aktywnych zadań.

- Faktura po terminie przygotowuje treść przypomnienia. Możesz ją skopiować lub otworzyć ustawienia przypomnień.
- Koszt przekraczający próg brutto w PLN pojawia się jako alert w panelu właściciela.
- Dopasowanie pełnej nazwy dostawcy podpowiada kategorię przy przeglądaniu niezatwierdzonych zakupów.
- Wykryty brak dokumentu tworzy zadanie sprawdzenia skrzynki.

Reguły nie działają w tle przy zamkniętym asystencie. Nie wysyłają samodzielnie wiadomości i nie zatwierdzają kosztów.

## Etap 3 · Konto i szkice

W **Ustawienia → Konto → Bezpieczeństwo** zobaczysz zdarzenia logowania hasłem od wprowadzenia tej funkcji. Nowa przeglądarka lub kilka nieudanych prób w ostatniej dobie powoduje pojawienie się komunikatu na pulpicie. Usunięcie plików cookie może wywołać kolejny alert. Osoby uprawnione do zarządzania zespołem mają też dostęp do historii zmian uprawnień. Zakończenie sesji i usunięcie kopii z serwera korzystają z ponownego potwierdzenia tożsamości.

W **Historia szkicu i synchronizacja** w formularzu nowej faktury możesz porównać i przywrócić wersję, przenieść ją do kosza lub usunąć. Wspólny limit historii i kosza wynosi 20 wersji. Lokalna historia jest oddzielna dla użytkownika i firmy w profilu przeglądarki. Używa klucza urządzenia z IndexedDB. Po zapisaniu dokumentu bieżąca historia lokalna jest czyszczona. Dane mogą zniknąć po wyczyszczeniu pamięci przeglądarki. Korzystaj z własnego profilu na urządzeniu.

Do synchronizacji użyj osobnego hasła do kopii o długości co najmniej 12 znaków. Wybierz **Sprawdź kopię** i w razie potrzeby porównaj ją przed zapisem. Na użytkownika i firmę przypada jedna zaszyfrowana kopia na serwerze. Zmiana wersji na innym urządzeniu zatrzymuje nadpisanie. Kopia pozostaje do osobnego usunięcia. Wczytanie starszego szkicu nie stanowi dowodu, że dokument wciąż czeka na wystawienie. Najpierw sprawdź listę faktur. Hasła do kopii nie da się odzyskać.

W otwartym formularzu możesz pracować po utracie sieci. Po wcześniejszym sprawdzeniu kopii możesz zlecić synchronizację po powrocie połączenia. Pozostaw kartę otwartą. Jeżeli przeglądarka ma zapisaną stronę offline, przy uruchomieniu bez sieci możesz przygotować jedną pozycję sprzedaży w PLN, podając NIP firmy i osobne hasło. Po połączeniu wczytaj ją w pustym formularzu tej firmy. Wystawienie, wysyłka i dostęp do kartoteki wymagają połączenia.

## Etap 4 · Konfiguracja, marka i dłuższe listy

Na pulpicie wybierz **Konfiguracja krok po kroku** lub wróć przez **Dostosuj widok**. Postęp jest zapamiętywany osobno dla danej osoby i firmy w przeglądarce. Forma opodatkowania ustawia wariant prognozy. Status VAT jest przypomnieniem w formularzu. Nie zmienia stawek ani danych urzędowych.

W **Szablony PDF** właściciel wybiera układ, kolor, stopkę, podpis i szablon wiadomości. Logo zmienia się w danych firmy. Podgląd jest poglądowy. Nowe dokumenty otrzymują bieżący szablon, a wcześniejsze wersje wydruku pozostają zachowane. Publiczny widok oferty korzysta z bieżącej marki firmy. W oknie e-mail kliknij **Wstaw wiadomość firmy**, sprawdź pola i dopiero wtedy zatwierdź wysyłkę.

Listy kosztów i ofert pokazują najpierw 50 wierszy. Filtry korzystają z całego pobranego zestawu. Eksport kosztów obejmuje wszystkie wyniki filtrów.

## Sprawdzenie na danych testowych

- Pełną kontrolę aplikacji uruchamia `npm run verify`.
- Po kompilacji użyj `node scripts/assistant-browser.mjs --workflows` oraz `node scripts/assistant-browser.mjs`. Oba scenariusze korzystają z tymczasowej bazy i syntetycznych danych.
- `node scripts/performance/offer-search.mjs` porównuje mediany czasu filtrowania tych samych 5000 ofert w pamięci. Wynik nie mierzy czasu ładowania całej strony.
