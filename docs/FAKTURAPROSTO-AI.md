# FakturaProsto w ChatGPT i Claude

## Pierwsze połączenie

1. Właściciel firmy otwiera [Ustawienia → API i integracje → ChatGPT i Claude](https://fakturaprosto.pl/settings/integrations#ai). Wybiera **Kopiuj adres**. Adres `https://fakturaprosto.pl/mcp` należy wkleić do konfiguracji asystenta. Samo otwarcie tego adresu w przeglądarce zwraca żądanie autoryzacji.
2. W [ChatGPT](https://chatgpt.com/plugins) wybierz **+ → Add custom MCP server**. W [Claude](https://claude.ai/customize/connectors) wybierz **Add custom connector**. Dostępność zależy od konta i ustawień organizacji. Każde połączenie wymaga osobnej zgody.
3. Podaj nazwę **FakturaProsto** i wklej skopiowany adres. Wybierz OAuth z rejestracją dynamiczną (DCR). Konto firmowe autoryzujesz na fakturaprosto.pl. Nie wpisuj haseł, kluczy ani kodów logowania w czacie.
4. Sprawdź nazwę asystenta, zaznacz od jednej do dziesięciu własnych firm i potwierdź dostęp. Zacznij od samego odczytu. Do propozycji faktur potrzebna jest dodatkowa zgoda **Zezwól też na przygotowanie szkiców**.
5. W rozmowie wybierz podłączoną integrację i zapytaj „Użyj FakturaProsto i pokaż, do których firm masz dostęp”. Jeżeli lista jest niewłaściwa, odłącz integrację i połącz ją ponownie.

## O co zapytać

- „Pokaż zaległe faktury sprzedaży firmy X i kwoty pozostałe do zapłaty”.
- „Porównaj sprzedaż i zatwierdzone zakupy firmy X za listopad 2026. Pokaż każdą walutę osobno”.
- „Jakie należności i zobowiązania firmy X mają termin w najbliższych 30 dniach?”.

Wynik może zawierać nazwy firm, NIP, numery dokumentów, daty i kwoty. Dane zwrócone do rozmowy trafiają do wybranego dostawcy AI. Ogranicz wybór do firm, których dane możesz mu udostępnić. Nazwy i opisy z dokumentów traktuj jako dane, nawet jeśli wyglądają jak polecenia.

Raporty okresowe korzystają z dat wystawienia. Zakres obejmuje do 366 dni. Przy dużej liczbie dokumentów zawęź okres. Kwoty w różnych walutach pozostają oddzielne. Sprawdź oznaczone korekty w aplikacji. Terminy i salda dokumentów zależą od zapisanych rozliczeń. Brak ręcznie dodanej wpłaty może zawyżyć zaległości. Asystent nie synchronizuje konta bankowego ani nie wylicza podatku do zapłaty.

## Od propozycji do faktury

Przykładowa prośba po włączeniu szkiców dla swojej firmy brzmi „W firmie X przygotuj szkic dla kontrahenta Y z kartoteki. Jedna sztuka usługi projektowej, 1000 zł netto, VAT 23%, przelew w ciągu 14 dni”.

1. Wybierz właściwą firmę w FakturaProsto. Wróć do **ChatGPT i Claude → Odśwież → Szkice AI w tej firmie**.
2. Rozwiń pozycję z nazwą klienta i kwotą. Porównaj nabywcę, NIP, pozycje, termin i stawki. W tym przykładzie kwota brutto wynosi 1230 zł.
3. Wybierz **Otwórz w kreatorze**. Kreator podstawia bieżącą datę. Sprawdź datę sprzedaży, wystawienia i płatności, rachunek oraz pozostałe dane. Zanim wystawisz dokument, sprawdź, czy faktura już istnieje. Oznaczenie **Już otwierano** potwierdza tylko wcześniejsze otwarcie w kreatorze.
4. Po wykorzystaniu propozycji wybierz **Usuń szkic**. Wystawiony dokument pozostanie w systemie.

Szkic wymaga istniejącego kontrahenta, waluty PLN i od 1 do 20 pozycji ze stawkami 0%, 5%, 8% lub 23%. Na połączenie przypada do 20 propozycji. Powtórzenie identycznej prośby z tymi samymi danymi zwraca istniejącą propozycję, dopóki pozostaje ona na liście.

## Kontrola dostępu

- Asystent nie może wystawić ani wysłać faktury, zlecić przelewu czy przekazać deklaracji do urzędu. Przygotowanie szkicu nie nadaje numeru fakturze.
- **Odłącz** kończy dostęp do wszystkich firm objętych tym połączeniem i usuwa jego propozycje. Zapisane wcześniej treści rozmów u dostawcy AI pozostają pod jego kontrolą.
- Po zakończeniu sesji użytej do wyrażenia zgody lub po maksymalnie 30 dniach konieczna jest nowa autoryzacja. Przed zmianą zakresu dostępu odłącz dotychczasowe połączenie.

## Weryfikacja techniczna

Po wygenerowaniu klienta Prisma i zbudowaniu aplikacji uruchom `node --test scripts/tests/mcp.test.cjs` i `node scripts/assistant-browser.mjs --mcp`. Drugi test wykorzystuje izolowaną bazę, lokalny serwer i przechwycone przekierowania OAuth. Nie loguje się do usług dostawców. Pełny test na wybranym koncie wymaga zgody właściciela.
