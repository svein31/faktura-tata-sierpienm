# Integracje i finanse firmy

W **Ustawieniach → Integracje** właściciel widzi dostępność usług. Widoczna konfiguracja nie potwierdza ważności tokenu ani połączenia z operatorem. Każde połączenie zewnętrzne wymaga osobnego dostępu u dostawcy. Po instalacji bez konfiguracji można od razu używać symulatora i analizy klientów.

## Jak zacząć bez wysyłania danych

1. W **Asystencie firmy** rozwiń **Symulator decyzji · 12 miesięcy**. Wpisz saldo początkowe, stałe wpływy i wydatki w PLN, łącznie z przewidywanymi podatkami. Wybierz miesiąc wdrożenia i kwoty dotyczące zmiany. Porównaj saldo z planem bazowym na wykresie i w tabeli. Sześć wariantów obejmuje zatrudnienie, zakup, leasing, podwyżkę cen, utratę klienta i wzrost kosztów. Założenia wprowadza użytkownik. Model nie wylicza podatków ani sezonowości.
2. W **Rentowności klientów** wybierz **Oblicz ranking**. Przychody pochodzą ze sprzedaży netto. Przypisz do projektu faktury jednego kontrahenta, koszty, materiały i czas z kosztem godziny. Sposób liczenia materiałów pochodzi z ustawień projektu. Koszty niejednoznacznych projektów są pomijane z ostrzeżeniem. Raport nie rozdziela kosztów ogólnych. Braki mogą zawyżać wynik.
3. Porównuj kwoty w tej samej walucie. Marża to wynik podzielony przez dodatni przychód. Próg ostrzeżenia to 30% dodatnich przychodów przypisanych w danej walucie. Średnia obejmuje opłacone faktury bez korekt z dostępną datą ostatniej wpłaty i terminem. Wpłaty w terminie liczą się jako zero dni opóźnienia. Raport obejmuje całą dostępną historię do 5000 dokumentów sprzedaży i 10 000 wpisów projektowych. Powyżej limitu obliczenia są wstrzymane.

## Konfiguracja serwerowa

Każda zmienna z tabeli zawiera mapę JSON, w której kluczem jest ID firmy z aplikacji, a wartością jest obiekt opisany w tabeli. Pole `ownerId` to ID użytkownika będącego właścicielem firmy. Pole `origin` to dokładny adres HTTPS aplikacji bez końcowego ukośnika. Do `APP_URL` wpisz publiczny adres HTTPS odpowiedniego środowiska. W Netlify używaj zmiennych serwerowych z osobnym zakresem dla produkcji. Nie kopiuj wartości produkcyjnych do podglądów PR, testów, repozytorium lub zmiennych `NEXT_PUBLIC_*`. Do testu lokalnego poniżej nie ustawiaj żadnych danych operatorów.

| Zmienna | Pola we wpisie firmy | Zastosowanie |
| --- | --- | --- |
| `BANK_STATEMENT_FEEDS` | `provider` = `gocardless`, `ownerId`, `origin`, `institutionId`, `refresh`, opcjonalne `days` od 1 do 31 (domyślnie 7) | Zgoda na odczyt jednego rachunku. Pomiń `accountId`. |
| `BANK_STATEMENT_FEEDS` | `provider` = `gocardless`, `accountId`, `refresh`, opcjonalne `days` | Alternatywa dla już powiązanego rachunku z ważną zgodą u operatora. |
| `BANK_STATEMENT_FEEDS` | `url` HTTPS i `token` | Dotychczasowy serwer wyciągów camt.053. Wybierz jedno źródło na firmę. |
| `FP_BLIK` | `ownerId`, `account` ze Stripe, `origin`, `key`, `webhook`, `live` jako wartość logiczna | Osobny klucz sprzedawcy i sekret podpisu webhooka. Dla testów używaj wyłącznie klucza testowego i `live=false`. |
| `FP_SMS` | `token`, zatwierdzona nazwa `from`, opcjonalnie losowy sekret `reportKey` o długości co najmniej 32 znaków | Raporty dostarczenia wymagają `reportKey`. Bez niego pozostaje dotychczasowe potwierdzenie przyjęcia przez operatora. |
| `FP_SHOPS` | Obiekty `Allegro` lub `BaseLinker` z polem `token`, `WooCommerce` z `site` HTTPS, `key` i `token`, `Shopify` z `site` w formacie `sklep.myshopify.com` i `token` | Uprawnienia do odczytu zamówień. Pilnuj ważności tokenów. |
| `FP_EDEKLARACJE` | `ownerId`, `mode` równe `test` lub `live`, opcjonalne logiczne `submit` (PIT) i `jpkSubmit` (JPK) oraz pola JPK opisane niżej | Na początek użyj `test` oraz `submit=false` i `jpkSubmit=false`. Pozwala to odpytywać o status bez wysyłania deklaracji. |

## Zasady obsługi i ograniczenia

- **Bank.** Wpisz IBAN w danych firmy. Właściciel potwierdza tożsamość w ustawieniach bezpieczeństwa i otwiera zgodę w Integracjach. Po powrocie wybiera **Potwierdź połączenie**. Aktywacja wymaga zgodności rachunku. Odłączenie w aplikacji dotyczy trybu zgody. Rachunek skonfigurowany przez `accountId` odłącza się u operatora i w konfiguracji. Odnów wygasłą zgodę i token po stronie operatora. Pobierane są operacje zaksięgowane, do 1000 na odpowiedź. Operacje GoCardless wymagają sprawdzenia przed rozliczeniem. Unikaj równoległego importu tych samych operacji z różnych źródeł. Opcjonalny harmonogram wymaga `CRON_SECRET` oraz `syncOwnerId` właściciela we wpisie firmy. Uruchamia maksymalnie cztery importy na przebieg, z rotacją firm. GoCardless ma okna co osiem godzin UTC. Wyłącz harmonogram przed rozłączeniem.
- **BLIK.** Na koncie Stripe sprzedawcy skonfiguruj odbiór zdarzeń `checkout.session.completed` oraz `checkout.session.async_payment_succeeded` pod `/api/webhooks/blik?companyId=<ID_FIRMY>`. Klucze abonamentów aplikacji są oddzielne. Przycisk pojawia się w portalu dla kwalifikującej się udostępnionej faktury sprzedaży właściciela z metodą BLIK w PLN i co najmniej 2 zł salda. Dotychczasowe ręczne sesje mają pierwszeństwo. Wynik przekierowania klienta nie księguje płatności. Zdarzenie testowe nie dopisuje wpłaty. Przy zmianie faktury podczas płatności, konflikcie wpłat, zwrocie lub sporze uzgodnij saldo ręcznie z operatorem. Nie ponawiaj pobranej płatności. Automatycznej obsługi zwrotów nie ma.
- **SMS.** Ustaw osobno przypomnienia i zgodę odbiorcy. Adres raportów `/api/due-reminders/report` jest przekazywany przy wysyłce. Identyfikator wiadomości musi zgadzać się z zapisanym, a znacznik korelacji HMAC wiąże go z konkretnym powiadomieniem. To mechanizm aplikacji, bez podpisu operatora nad całym raportem. Chroń parametry adresu przed logowaniem, gdyż mogą zawierać dane odbiorcy. Aktywacja rzeczywistej wysyłki może generować opłaty.
- **Zamówienia.** Wybierz źródło, przeglądaj strony wyników i sprawdź status, kontrahenta, numer, walutę oraz kwoty. Potwierdź wartość netto przed zapisaniem. Powtórzenie numeru w firmie jest blokowane. Zmiany po stronie sklepu wymagają uzgodnienia z zapisanym zamówieniem. Import nie wystawia automatycznie faktur i nie synchronizuje stanów magazynowych, anulowań ani zwrotów.
- **Deklaracje.** Po potwierdzeniu tożsamości właściciela (ważne 10 minut) można sprawdzić status PIT lub JPK po numerze referencyjnym. Pobranie UPO wymaga kodu 200 oraz rozpoznanego potwierdzenia z pasującym NIP i numerem. Numer referencyjny sam nie oznacza przyjęcia. Przy nierozpoznanym formacie sprawdź wynik u źródła. Wysyłka po włączeniu `submit` dotyczy wyłącznie uprzednio podpisanego XML PIT-28, PIT-36 lub PIT-36L do 1,5 MB. Kontrola rozpoznaje strukturę, oznaki podpisu XAdES, rok i NIP. Nie sprawdza kryptograficznie podpisu, pełnego XSD ani wyliczeń. Aplikacja nie podpisuje dokumentów. Użytkownik potwierdza sprawdzony plik. W bazie pozostają skrót, metadane operacji i wynik wysyłki bez treści XML. Po niepewnej odpowiedzi blokada powtórki pozostaje. Zweryfikuj wynik bezpośrednio u operatora. Dokumenty ZUS wysyła się w eZUS.

## Opcjonalna wysyłka JPK_V7M i JPK_V7K w wersji 3

1. We wpisie firmy w `FP_EDEKLARACJE` uzupełnij `jpkCertificate` (Base64 certyfikatu publicznego MF w formacie DER, do szyfrowania klucza, dla właściwego środowiska), `jpkFingerprint` (osobno zweryfikowany odcisk SHA-256 tego certyfikatu, 64 znaki hex bez separatorów) i `jpkKey` (niezależny losowy sekret serwerowy HMAC, minimum 32 znaki). Sprawdź aktualność i przeznaczenie certyfikatu na stronie MF. Certyfikat TLS serwisu pełni inną funkcję. Nie podawaj klucza prywatnego podpisującego. Tylko jawne `jpkSubmit=true` włącza ten proces. Zacznij w trybie `test`.
2. W Asystencie otwórz **Deklaracje i potwierdzenia → Otwórz bramkę MF**. Wybierz wcześniej zweryfikowany, kompletny XML do 1,5 MB. Zweryfikuj deklarację i ewidencję właściwe dla Twojej sytuacji. Aplikacja kontroluje podstawowe dane oraz okres. Nie uzupełnia brakujących części deklaracji. Serwer generuje pojedynczy zaszyfrowany plik i dokument InitUpload. Paczka trafia do pamięci bieżącej karty na godzinę.
3. Pobierz InitUpload i podpisz same metadane poza aplikacją w formacie XAdES-BES z podpisem wewnętrznym albo otaczającym. Wczytaj XML z podpisem do 100 kB do tej samej karty. Zweryfikuj okres, środowisko i sumę oryginalnego JPK przed wpisaniem potwierdzenia. Paczka jest powiązana z firmą, podatnikiem, trybem i certyfikatem. Ponowne przygotowanie wymaga nowego podpisu. Podpis ocenia bramka MF.
4. Transmisja obejmuje inicjalizację, zapis numeru referencyjnego, przekazanie zaszyfrowanego pliku do magazynu wskazanego przez MF i zakończenie sesji. Po zakończeniu pobierz status. Po przerwaniu transmisji odśwież historię i sprawdź nadany numer. Nie wysyłaj kolejnej kopii w ciemno. Nieobsługiwane formaty, większe pliki i nietypowe podpisy obsłuż przez Klienta JPK WEB.

## Testy bez połączeń z usługami finansowymi

Po zainstalowaniu zależności, lokalnego MongoDB dla testów, OpenSSL i Chromium Playwright wykonaj w środowisku testowym bez sekretów usług zewnętrznych następujące polecenia.

```sh
npm run build
npm run typecheck
npm run lint
npm test
node --test scripts/performance/*.test.mjs
node scripts/assistant-browser.mjs --providers
node scripts/assistant-browser.mjs --workflows
node scripts/assistant-browser.mjs
npm run test:integration
```

Testy operatorów używają podstawionych odpowiedzi i tymczasowej bazy. Przed dopuszczeniem rzeczywistych operacji przeprowadź odrębny odbiór w środowiskach testowych dostawców i sprawdź konfigurację webhooków. Nie używaj danych rzeczywistych klientów w testach.

## Dokumentacja dostawców

[GoCardless](https://docs.gocardless.com/docs/bank-account-data/quickstart-guide) · [Stripe BLIK](https://docs.stripe.com/payments/blik/accept-a-payment?payment-ui=checkout) · [SMSAPI](https://www.smsapi.pl/docs) · [Allegro](https://developer.allegro.pl/documentation) · [BaseLinker](https://api.baselinker.com/index.php?method=getOrders) · [WooCommerce](https://woocommerce.github.io/woocommerce-rest-api-docs/) · [Shopify](https://shopify.dev/docs/api/admin-graphql/latest/queries/orders) · [e-Deklaracje](https://podatki.gov.pl/e-deklaracje-zloz-deklaracje-podatkowa-online/bramka-ubd-i-dokumentacja-it) · [JPK](https://podatki.gov.pl/podatki-firmowe/jednolity-plik-kontrolny/jpk_vat/pliki-do-pobrania-jpk-vat)
