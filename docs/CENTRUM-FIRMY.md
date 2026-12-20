# Centrum firmy

## Gdzie zacząć

1. Na pulpicie otwórz **Dostosuj widok**. Wybierz profil Prosty, Biznes albo Księgowy. W **Układzie pulpitu** możesz przeciągać karty, przesuwać je strzałkami, zmieniać szerokość i widoczność. Zadania pozostają widoczne. Historia układu obejmuje 10 stanów w tej przeglądarce dla danej osoby i firmy. Ctrl+K umożliwia cofnięcie zmiany widoku, przełączenie profilu i ukrycie kwot pulpitu.
2. Otwórz **Asystent firmy**. Pytanie jest klasyfikowane w przeglądarce i filtrowane po wykrytych sprawach. Zestawienie ma limit 300 spraw z pierwszeństwem dla zaległości. Dodatkowa [analiza zewnętrzna](AUTOPILOT.md) wymaga konfiguracji firmy i potwierdzenia przez właściciela. Po zmianie dokumentów odśwież analizę.
3. Wpisz saldo PLN i niezapłacone rezerwy poza dokumentami. Nie wpisuj drugi raz zobowiązań już ujętych w saldzie albo fakturach. Prognoza odejmuje zaległe koszty, pomija zaległe wpływy, rozdziela waluty i pozwala przesunąć przyszłe wpływy o 7, 14 albo 30 dni. Nie zakłada nowych zamówień ani kosztów. Braki terminów, częściowe dane i korekty mogą zmienić wynik. Przed podjęciem decyzji uzgodnij saldo z wyciągiem.
4. Raport miesięczny pokazuje kwoty brutto z bieżącego i poprzedniego miesiąca. Kwota roczna stałych opłat to ostatnia cena razy 12. Częstotliwość zakupów nie pozwala potwierdzić, czy ktoś nadal używa usługi.
5. W sekcji **Sprawdź dane z innego programu** obejrzyj dane i oddzielnie zdecyduj o zapisie do archiwum lub przeniesieniu kontrahentów. Właściciel może zapisać maksymalnie 50 partii po 200 pozycji i wycofać każdą partię. Odczyt wymaga prawa eksportu. Archiwum nie księguje sprzedaży, nie wpływa na podatki, numery faktur ani wysyłkę do KSeF. Wycofanie partii nie usuwa osobno zaimportowanych kontrahentów.
6. W **PIT, ZUS i CIT** porównaj trzy warianty JDG na tej samej księdze. Porównanie oddziela PIT narastająco od składek za miesiąc. Dla ryczałtu dotyczy jednej wybranej stawki. Sprawdź kwalifikację działalności i dane z księgowością. Zamknięcie miesiąca prowadzi do narzędzi urzędowych. Podpis, wysłanie JPK, PIT lub ZUS DRA oraz uzyskanie potwierdzenia odbywają się poza aplikacją. Skrót SHA-256 pliku służy wyłącznie do porównania kopii.
7. Szkic ręcznie tworzonego zlecenia zostaje w pamięci sesji karty dla bieżącego użytkownika i firmy. Po otwarciu nowego zlecenia można go przywrócić lub usunąć. W portalu klienta zapisywanie linku jest dobrowolne. Jedna lokalna lista na profil przeglądarki mieści 20 własnych linków. Lista używa AES-GCM i PBKDF2, blokuje się po 5 minutach, bez odzyskania hasła. Usunięcie linku z listy nie unieważnia udziału u wystawcy. Na współdzielonym urządzeniu korzystaj z osobnego profilu.

## Konfiguracja integracji

Wszystkie poniższe mapy JSON są zmiennymi serwera z identyfikatorem firmy jako kluczem. Wpisuj je wyłącznie w magazynie sekretów właściwego środowiska. Nie umieszczaj kluczy w repozytorium lub zmiennych publicznych. Zacznij od testowej firmy i danych syntetycznych. Nie aktywuj opcjonalnej usługi, jeśli nie masz odpowiedniego dostępu i zgody firmy.

| Zmienna | Wartość dla jednej firmy | Działanie |
| --- | --- | --- |
| `FP_INBOXES` | `ownerId`, `address`, losowy `token` co najmniej 32 znaki, opcjonalne `ocr` | Skonfiguruj osobny odbiornik poczty, który rozpoznaje adres docelowy i filtruje załączniki. Dla każdego pliku wywołuje `POST /api/documents` jako multipart w polu `file`, z nagłówkami `x-fp-inbox: ID_FIRMY` i `Authorization: Bearer TOKEN`, bez cookies. Ponowienie takiego samego pliku zwraca informację o duplikacie. Odczyt OCR wymaga aktywnej konfiguracji skanera, klucza OCR i procesu obsługi kolejki. Koszt wymaga kontroli człowieka. |
| Bank | Wpis ręczny lub plik | Bez dostępu do banku. |
| `FP_SMS` | `token` SMSAPI i zatwierdzone `from` | Ustaw pocztę i przypomnienia. Dodatkowy SMS dla polskiego numeru włącza się na konkretnej fakturze. Zmiana numeru wymaga ponownego ustawienia. Przed ponowieniem sprawdź stan u operatora, który może naliczyć opłatę. |
| `FP_MERCHANT_SESSIONS` | `ownerId`, `readKey`, `sessions` jako mapa ID faktury na ID sesji Stripe Checkout | Sprzedawca tworzy sesję dla salda w PLN na swoim koncie. Metadane sesji muszą zawierać `invoiceId`, `companyId` i `version`. Po zmianie lub zapłaceniu faktury unieważnij starą sesję u dostawcy. Po stronie Stripe trzeba skonfigurować metody płatności. Aplikacja odczytuje link, nie tworzy sesji i nie rejestruje automatycznie wpłaty z webhooka. |
| `FP_SHOPS` | Wybrane wpisy `Allegro` lub `BaseLinker` z polem `token`, `WooCommerce` z `site` HTTPS, `key` i `token`, `Shopify` z `site` w postaci `sklep.myshopify.com` i `token` | Dostęp wymaga praw do integracji i wystawiania faktur. Zlecenia pobierają do 30 zamówień na żądanie. Obsługiwane waluty to PLN, EUR i USD. Zweryfikuj dane, przypisz klienta i zatwierdź. Odnowienie tokenów, pełna synchronizacja stanów i zwrotów pozostają po stronie operatora. |

## Kontrola przed publikacją

- Testy lokalne aplikacji uruchamia `npm run verify`. Dodatkowa ścieżka `node scripts/assistant-browser.mjs` po kompilacji używa tymczasowej repliki MongoDB i Chromium, bez produkcyjnej bazy i płatności.
- W osobnym środowisku testowym sprawdź wygaśnięcie kluczy, błędną firmę, powtórzenie importu, zamknięty okres, kwotę częściową i pełną, odrzucony plik, niedostępną bramkę, zmianę numeru telefonu i cofnięcie dostępu. Wycofanie konfiguracji zatrzymuje kolejne operacje po ponownym wdrożeniu. Sprawdź osobno czynności w toku i już zarejestrowane wpłaty.
- W katalogu `mobile-app` uruchom `npm ci`, potem `npm run native`. Generator przygotuje Androida i iOS z kodu źródłowego i zablokowanych wersji zależności. `npm run android` oraz `npm run ios` otwierają projekty. Skaner akceptuje produkcyjne linki QR ze skrzynki FakturaProsto. Skróty otwierają aplikację internetową w przeglądarce systemowej. Do weryfikacji na urządzeniach i podpisania pakietów potrzebne są Android SDK oraz macOS z Xcode. Nie ma dystrybucji sklepowej.

## Transakcje bez połączenia z bankiem

1. Wybierz właściwą firmę, a potem **Finanse → Transakcje i rozliczenia → Dodaj transakcję**.
2. Ustaw wpływ lub wydatek. Wpisz dodatnią kwotę, walutę, datę i tytuł. Jeżeli bank nadał identyfikator operacji, przepisz go. Pomoże rozróżnić dwa podobne przelewy.
3. Wybierz **Sprawdź operację**. Aby tylko odnotować transakcję, zostaw dopasowanie odznaczone i wybierz **Zapisz bez rozliczania**. Rozliczenie możesz dodać później z listy transakcji.
4. Jeśli przypisujesz wpłatę do dokumentu, sprawdź firmę, numer, kwotę i walutę. Zatwierdzenie rozliczenia zmieni dane płatności w aplikacji.
5. Możesz też samodzielnie wczytać wyciąg CSV, MT940 lub camt.053. Przejrzyj zaznaczone dopasowania przed zatwierdzeniem. Nie wprowadzaj tej samej operacji drugi raz inną metodą. Brak identyfikatora lub inny opis w pliku może uniemożliwić rozpoznanie kopii.

Aplikacja nie loguje się do banku. Pobranie pliku przelewów nie wykonuje przelewu. Przed użyciem pliku sprawdź odbiorców, rachunki i kwoty. Powtórne pobranie nie mówi, czy zlecenie wykonano w banku.

## Kontrola przed zamknięciem

- W **Podatki i ZUS → PIT, ZUS i CIT · prognoza** wybierz okres i formę rozliczenia. Sprawdź źródła, koszty do akceptacji i możliwe duplikaty. Wynik na pulpicie powstaje z dokumentów w PLN i nie odzwierciedla stanu konta.
- Jeśli masz zapisaną KPiR lub EWP, sprawdź różnice w datach, kwotach i źródłach. Wyjaśnij wpisy ręczne z księgowością. Po poprawieniu danych zapisz ewidencję i odśwież prognozę. Nie usuwaj prawidłowych wpisów, żeby odblokować eksport.
- Prognoza ryczałtu obsługuje jedną stawkę. Przy wielu stawkach sprawdź zestawienie EWP i rozlicz je osobno z księgowością. Symulacje kosztów i transakcji zagranicznych nie tworzą zapisów ani deklaracji.
- **Porównaj z KSeF** obejmuje do 31 dni w UTC. Jeśli wynik jest niepełny, skróć zakres. Zanim dodasz dokument, upewnij się, że nie istnieje już w firmie pod innym numerem. Importuj pojedynczo obsługiwane zwykłe faktury krajowe w PLN. Dokumenty wymagające osobnej weryfikacji otwórz w KSeF. Import sprzedaży wpływa na obliczenia. Zakupy sprawdź w akceptacji kosztów.
- Plik XML do sprawdzenia nie jest potwierdzeniem złożenia deklaracji. Przed podpisaniem sprawdź dane źródłowe i kwoty.
