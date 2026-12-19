# Kontrola PIT, ZUS DRA i JPK

## Prognoza miesiąca

Wybierz firmę, miesiąc i formę opodatkowania. Przejrzyj kwoty pod wykresem. Dodatnie saldo VAT zwiększa prognozę. Ujemnego salda program nie traktuje jako dostępnych pieniędzy. Przychód i koszty dotyczą miesiąca, a lista dokumentów obejmuje okres od stycznia.

1. W panelu **Rozliczenie krok po kroku** otwórz pozycje do weryfikacji. Jeśli wszystkie są rozstrzygnięte, skrót otwiera pełną listę. Liczba skanów dotyczy całej skrzynki firmy.
2. Sprawdź założenia, opłacone składki i zaliczki. W styczniu podaj dochód z grudnia do wyliczenia zdrowotnej na skali lub podatku liniowym. Podgląd nie pobiera go sam.
3. **Jak wyliczono kwoty?** otwiera szczegóły. **Ile zostanie na koncie?** odejmuje od wpisanego salda całą prognozę i dodatkowe wydatki. Użyj tej symulacji tylko wtedy, gdy żadna pozycja z prognozy nie została jeszcze opłacona. Nie dodawaj ponownie tych samych płatności. Kwoty symulacji pozostają w pamięci widoku. Przy brakach lub otwartych skanach program ukryje symulację.
4. **Przejdź do deklaracji** otwiera sekcję dokumentów JDG. Samo przejście niczego nie wysyła. Przed zmianą okresu dokończ pracę z ręcznie wpisanymi danymi.

## Zakres prognozy na rok 2027

Wykorzystano ogłoszone parametry z [Dz.U. 2026 poz. 1213](https://www.dziennikustaw.gov.pl/D2026000121301.pdf), [M.P. 2026 poz. 1098](https://www.dziennikustaw.gov.pl/M2026000109801.pdf) i [M.P. 2026 poz. 1163](https://eli.gov.pl/api/acts/MP/2026/1163/text.pdf). Prognoza zakłada kontynuację obsługiwanych zasad. Dla skali i podatku liniowego minimum zdrowotnej za styczeń wynosi 432,54 zł, od lutego prognoza wynosi co najmniej 445,50 zł.

Dla ryczałtu ze zdrowotną potrzebna jest zweryfikowana podstawa GUS za IV kwartał 2026. Do aktualizacji tabeli przez zespół program pokazuje dane dokumentów bez łącznej prognozy i szkicu PIT. API podsumowania zwraca wtedy 422. Nie przenosimy stawek z innych lat. Eksport XML PIT i DRA w tym module pozostaje ograniczony do obsługiwanych okresów 2026. Rozliczenie roczne za 2026 otwieraj pod grudniem 2026 także po Nowym Roku.

## Pierwsza próba bez wysyłki

1. Wybierz własną firmę i zamknięty miesiąc 2026 r., np. listopad. W zakładce PIT, ZUS i CIT sprawdź formę opodatkowania, składki, kwoty zapłacone oraz źródło stawek. Konto eZUS pozostaje po stronie płatnika.
2. Uzgodnij przychody, koszty, faktury KSeF i OCR oraz ręczne korekty z ewidencją. Wpisz faktyczny dochód za poprzedni miesiąc, jeśli wyliczenie wymaga korekty. Formularz może pokazać wartości częściowe. Otwarte skany i niewyjaśnione dokumenty zatrzymują pobieranie XML.
3. W sekcji **Dokumenty do sprawdzenia** wybierz **ZUS DRA**. Sprawdź tytuł ubezpieczenia, dane identyfikacyjne i poszczególne składki. Pobierz XML. W aktualnym programie Płatnik z obsługą KEDU 5.7 zweryfikuj import i porównaj pola ze znanym rozliczeniem w oddzielnej bazie testowej. Zakończ próbę przed podpisem i wysyłką. Nie importuj ponownie zamkniętego rozliczenia do bazy produkcyjnej.
4. Wybierz **JPK VAT**. Sprawdź miesiąc, tryb, rejestry i kwotę przeniesioną. Porównaj eksport z [instrukcją JPK](JPK.md). Skorzystaj z narzędzi MF do kontroli dokumentu.
5. Wybierz grudzień 2026 i **PIT roczny**. Sprawdź podsumowanie, odliczenia oraz zaliczki. Przed końcem roku działa podgląd. Od 1 stycznia 2027 możliwy jest eksport za 2026. Potwierdź wtedy aktualność formularza, załączników i rozliczenia w MF. Starszy szkic CSV nadal służy wyłącznie do uzgodnień.

Sam eksport nie inicjuje wysyłki. Dane osobowe wpisane w panelu eksportu pozostają w tej karcie do pobrania pliku lub zamknięcia formularza. Przed pobraniem aplikacja ponownie pobiera dane księgowe, bez dołączania danych formularza. Zmiana firmy, okresu lub założeń czyści formularz. XML zawiera dane osobowe i wymaga ochrony. Nie umieszczaj rzeczywistych dokumentów w zgłoszeniach, logach ani repozytorium.

## Granice obsługi

- DRA 01 za siebie, pełny miesiąc, standardowa podstawa i jeden tytuł 05 10 00, 05 70 00 lub 05 40 00. Ryczałt według bieżących przychodów. Poza zakresem są m.in. kwiecień z rozliczeniem rocznym, Mały ZUS Plus, wakacje składkowe, zbieg tytułów, pracownicy, zasiłki, przekroczenie limitu rocznego i korekty. Dane konta, uprawnienia, saldo i historia ZUS nie są pobierane.
- PIT-36(32) i PIT-36L(21) z PIT/B(23) albo PIT-28(28) z jedną stawką działalności od 3 do 17 procent. Pierwsze indywidualne zeznanie z jednej krajowej JDG za 2026, zwykłe miesięczne zaliczki, bez innych źródeł, dodatkowych ulg, zwolnień, odliczeń strat z ubiegłych lat, różnic remanentowych i rozliczeń zagranicznych wymagających dodatkowych pól. Przy ryczałcie koszty nie obniżają podatku. Wpłaty i kwoty należne trzeba potwierdzić oddzielnie. Program nie wykrywa zdarzeń spoza wprowadzonej ewidencji.
- JPK_V7M(3) lub JPK_V7K(3) zgodnie z ograniczeniami modułu VAT. Nie obejmuje JPK ksiąg rachunkowych ani JPK_PKPIR.
- Nie wszystkie warunki można ustalić automatycznie. Przed użyciem sprawdź podstawy, kody, klasyfikację faktur, odliczenia i ewentualne wyłączenia z księgową. Zgodność XSD nie potwierdza prawidłowości podatkowej, akceptacji przez urząd ani certyfikacji programu. Nie używaj uproszczonego eksportu przy odstępstwach.

## Bramki MF

Na produkcji FakturaProsto bramkę można włączyć dla wszystkich obecnych i przyszłych firm. Każdy właściciel korzysta z niej samodzielnie w wybranej firmie. Aktywacja nie uruchamia automatycznych wysyłek. Brak konfiguracji nie blokuje pobrań. Osobna funkcja właściciela firmy przekazuje wybrany już podpisany PIT lub plik JPK do serwera aplikacji. Wymaga niedawnego uwierzytelnienia. Samodzielnie zweryfikuj podpis kwalifikowany i umocowanie. Kontrole XML sprawdzają strukturę i powiązanie z firmą, nie weryfikują kryptograficznie podpisu ani łańcucha certyfikatów.

W Netlify ustaw chronioną zmienną `FP_MF_ALL_OWNERS_KEY` wyłącznie dla Production w zakresie Functions. Wygeneruj 32 losowe bajty i zapisz je jako 64 małe znaki szesnastkowe. Wdróż ponownie. Potrzebna jest kompilacja w kontekście production. Serwer wyprowadza osobny klucz HMAC dla każdej pary firma–właściciel. Klucz służy wyłącznie do ochrony spójności paczki JPK. Dokumenty nadal wymagają osobnego podpisania i potwierdzenia. Usunięcie sekretu i ponowne wdrożenie wyłącza dostęp domyślny. Po rotacji trzeba ponownie przygotować nierozliczone paczki.

Wpis konkretnej firmy ma pierwszeństwo, również gdy wyłącza wysyłkę. Jeśli zapisany właściciel się zmieni, zaktualizuj lub usuń stary wpis po weryfikacji. Do wyłączenia obu bramek dla jednej firmy użyj wartości `null` dla jej identyfikatora. Błędny JSON blokuje dostęp. Konto demonstracyjne z opcjonalnego skryptu seed nie ma dostępu.

Konfiguracja serwerowa `FP_EDEKLARACJE` to obiekt JSON indeksowany ID firmy. Wartość zawiera `ownerId`, `mode` oraz logiczne `submit` dla PIT i `jpkSubmit` dla JPK. Zacznij od trybu `test` z obiema flagami wyłączonymi. Dotyczy to tylko oddzielnego środowiska używającego danych fikcyjnych. Nie udostępniaj sekretów klientowi. Przed rozważeniem trybu `live` wymagane są oddzielne testy zgodności z bramką i świadoma decyzja właściciela.

- PIT z wewnętrznym lub otaczającym podpisem XAdES, do 1,5 MB. Kontrola identyfikacji, zamkniętego roku 2025 lub 2026, celu i wariantu. Wysyłka po niezależnym podpisaniu i potwierdzeniu dokładnie sprawdzonego pliku.
- JPK wymaga dodatkowo `jpkCertificate` (publiczny certyfikat szyfrujący MF dla danego środowiska, DER jako Base64), `jpkFingerprint` (niezależnie potwierdzony SHA-256 w hex) i `jpkKey` (odrębny losowy sekret HMAC, minimum 32 znaki). Sprawdź oryginalny XML do 1,5 MB. Podpisz pobrany InitUpload poza aplikacją. Wczytaj podpisane metadane do tej samej karty. Sprawdź okres, środowisko i sumę kontrolną.
- Historia zawiera metadane, bez dokumentu. Numer referencyjny nie jest potwierdzeniem przyjęcia. Pobierz UPO po statusie 200, sprawdź je niezależnie i zarchiwizuj. W razie przerwania operacji zweryfikuj stan w MF. Ponowne pierwsze zgłoszenie za ten sam okres jest blokowane również po zmianie podpisu. Korekty i ponowienia po odrzuceniu obsłuż w oficjalnym serwisie, po ustaleniu stanu poprzedniego zgłoszenia.

## Powtarzalna kontrola techniczna

Po instalacji zależności wykonaj poniższe polecenia w katalogu repozytorium. Walidator wymaga Pythona 3 z lxml, curl i Node.js. Pierwsze uruchomienie pobiera wyłącznie publiczne schematy ze źródeł podanych w `scripts/schemas/filings.json`. Po sprawdzeniu SHA-256 walidacja odbywa się lokalnie, wyłącznie na danych syntetycznych.

```sh
node --test scripts/tests/tax-xml.test.cjs scripts/tests/filing-transport.test.cjs
python3 scripts/check-filing-schemas.py --cache ../filing-xsd
python3 scripts/check-filing-schemas.py --cache ../filing-xsd --offline
npm run build
node scripts/assistant-browser.mjs --filings
```

[Specyfikacja ZUS](https://www.zus.pl/web/biuletyn-informacji-publicznej/inne/wymagania-dla-oprogramowania-interfejsowego/dokumenty-ubezpieczeniowe) · [formularze ZUS](https://www.zus.pl/pl/wzory-formularzy/firmy/dokumenty-zgloszeniowe-i-rozliczeniowe) · [PIT-28](https://www.gov.pl/web/finanse/pit-28) · [PIT-36](https://www.gov.pl/web/finanse/pit-36) · [PIT-36L](https://www.gov.pl/web/finanse/pit-36l)

W przykładzie w [poradniku DRA](https://www.zus.pl/documents/10182/167567/poradnik%2BZUS%2BDRA.pdf/8b7a1ca0-6145-ae37-d90a-a74871de6ca7#page=19) podsumowanie różni się o grosz od sumy składników. Test za maj używa 1 788,29 + 900,00 + 138,47 = 2 826,76 zł. Kwota 1 926,76 zł bez zdrowotnej odpowiada [tabeli ZUS za 2026](https://www.zus.pl/documents/10182/13364587/Skadki%2Bprzedsibiorcw%2Bw%2B2026%2Broku_DFF.pdf/c8d4e1dc-c80b-91d6-7453-02309976f713#page=5).

### Produkcyjny JPK_V7 i ochrona kwoty

Właściciel z aktywnym PIT może rozwinąć „JPK · wysyłka wyłączona”. Wzór zawiera tylko wpis aktualnej firmy, bez klucza. Administrator zachowuje pozostałe wpisy w FP_EDEKLARACJE i dodaje jpkKey z 32 losowych bajtów w formacie hex wyłącznie w chronionej konfiguracji produkcyjnej. Nie zapisuj sekretów w repozytorium. Wyłączenie jpkSubmit blokuje przygotowanie i wysyłkę JPK bez wyłączania PIT.

Profil MF-2025 używa publicznego certyfikatu szyfrującego MF dla produkcji. Jego ważność kończy się 7 lipca 2027 o 10.34 UTC. Przed tym terminem porównaj DER i PEM z [publikacji MF](https://podatki.gov.pl/podatki-firmowe/jednolity-plik-kontrolny/jpk_vat/pliki-do-pobrania-jpk-vat), zaktualizuj certyfikat, odcisk SHA-256 i konfigurację, przetestuj nowe dane. Po wygaśnięciu albo przy błędnym odcisku bramka nie udostępnia wysyłki JPK. Certyfikat szyfrujący MF jest odrębny od podpisu osoby wysyłającej.

Sprawdź NIP, okres, tryb oraz kwotę P_51 w źródłowym XML z zakończonego okresu. Przy JPK_V7K w dwóch pierwszych miesiącach kwartału kontroluj ewidencję. Podpisz wyłącznie metadane InitUpload, bez zmieniania ich treści. Po wczytaniu podpisu porównaj podsumowanie, wpisz frazę wraz z okresem i kwotą lub słowem EWIDENCJA, a następnie zatwierdź. Program wyświetla wartość z pliku i nie potwierdza jej poprawności podatkowej. W razie niezgodności przerwij operację. Sprawdź status i zachowaj UPO. Status 423 oznacza brak wymaganych atrybutów certyfikatu podpisu.

## Odbiór zakupów KSeF

W profilu firmy sprawdź NIP i zapisane środowisko. Wybierz **KSeF → Odbiór zakupów dla firmy**. Ustawieniami zarządza właściciel po ponownym potwierdzeniu tożsamości, jeżeli wymaga tego sesja.

- **Sesja odbioru z certyfikatem** pobiera wyzwanie z KSeF. Podpisz XML lokalnie w formacie XAdES z podpisem osadzonym w dokumencie i wczytaj wyłącznie podpisany XML w ciągu 9 minut. Nie wgrywaj klucza ani hasła. Po potwierdzeniu przez KSeF wybierz **Pobierz zakupy (FZ)**. To czasowa sesja odbioru tej firmy.
- **Harmonogram serwerowy** działa niezależnie od otwartej karty. Wymaga tokena firmy z prawem odczytu. Włącz go osobno dla wybranej firmy i sprawdź datę ostatniego poprawnego odbioru. Możesz go wyłączyć z tego samego panelu. Pierwsze pobranie obejmuje 30 dni. Ponowienie korzysta z ostatniego udanego zakresu i pięciominutowej zakładki. Po zmianie danych firmy sprawdź ustawienia ponownie.
- Zakupy trafiają do sprawdzenia. Porównaj nabywcę, kwoty i status dokumentu, zanim zatwierdzisz koszt. Korzystaj z oddzielnej firmy dla środowiska testowego. Połączenie z KSeF nie daje dostępu do eZUS ani do Twojego e-PIT.

Na Netlify funkcja `fakturo-ksef-receipts` sprawdza co minutę, które firmy mają termin odbioru. Wymaga zgodnego `CRON_SECRET` w funkcji i aplikacji oraz poprawnego adresu HTTPS `APP_URL` lub `URL`. Dla dużych instalacji zapewnij indeks `KsefReceiptPlan.nextRun` z modelu Prisma. `KSEF_PAUSE_RECEIPTS=true` wstrzymuje nowe pobrania. Po błędzie następuje ponowienie po 15 minutach. Sprawdź uprawnienia, token i zamknięte okresy. Wynik niepełny albo ucięta lista nie przesuwa kursora. Dostępność tokena i konfiguracji sprawdź osobno od rzeczywistej daty odbioru.

## Roczna ewidencja JDG i pliki do kontroli

1. W **PIT, ZUS i CIT** wybierz rok i formę opodatkowania. Skala i liniowy otwierają księgę przychodów i rozchodów. Ryczałt otwiera ewidencję przychodów. Arkusz obejmuje cały rok, nawet przy wybranym pojedynczym miesiącu.
2. Uzgodnij dokumenty, skany i koszty. Sprawdź w każdym wpisie datę, kontrahenta, kwotę w PLN, opis i klasyfikację lub stawkę. Uzupełnij brakujące pozycje, uzasadnij pominięcia i zatwierdź wpisy. W księdze wpisz oba remanenty. Przy zmianie dokumentu ponownie sprawdź jego propozycję.
3. **Zapisz arkusz firmy** zapisuje wspólną wersję dla firmy, roku i rodzaju ewidencji. Zapis jest dostępny dla właściciela lub księgowego z prawem eksportu. W razie konfliktu uzgodnij zmiany przed odświeżeniem. Zapis nie modyfikuje źródeł, prognozy ani zamkniętych okresów.
4. W **Środki trwałe** uzupełnij dane z własnej ewidencji. Obsługiwane są czynne środki rzeczowe z faktur VAT bez zbycia, zmian wartości i reklasyfikacji. Odpisów nie dopisujemy automatycznie do kosztów.
5. W **Przygotuj XML do sprawdzenia** uzupełnij dane podatnika i kod urzędu. Po potwierdzeniu pobierz szkic JPK_PKPIR(3), JPK_EWP(4) albo JPK_ST(1). Dane osobowe z tego formularza nie są zapisywane z arkuszem. Przy otwartym roku plik obejmuje niepełne dane. Eksport niczego nie podpisuje i nie przesyła. To oddzielny proces od JPK VAT.

Arkusz służy do sprawdzania standardowych rozliczeń jednej krajowej JDG. Przy przypadkach szczególnych, np. kasowym PIT, wielu stawkach na jednym dokumencie, zbyciu środków trwałych czy korekcie złożonego pliku, uzgodnij ewidencję z księgowym. Walidacja przykładowych XML względem [struktur MF](https://www.gov.pl/web/kas/struktury-jpk-w-podatkach-dochodowych) sprawdza strukturę pliku. Zasady rozliczenia i kompletność danych wymagają osobnej weryfikacji. Testy korzystają z lokalnych kopii schematów z podmienionymi ścieżkami importów.

W **ZUS DRA → Porównaj z kwotami z ePłatnika** wpisz trzy kwoty za ten sam miesiąc. Dodatnia różnica oznacza wyższą kwotę w ePłatniku. Niekompletne lub rozbieżne porównanie blokuje pobranie DRA. Sprawdź podstawy, okres i założenia przed kontynuowaniem. Zakres eksportu DRA pozostaje ograniczony do obsługiwanych przypadków z 2026 roku.

## Asystent i pulpit

W **Asystent firmy → Decyzje finansowe** wpisz saldo początkowe i sprawdź założenia miesięczne w PLN. Symulacja obejmuje 12 miesięcy. Brak dokumentów w miesiącu obniża średnią z trzech pełnych miesięcy. Porównaj scenariusz z wariantem bez zmiany. Sprawdzenie płynności przez 90 dni korzysta osobno z terminów płatności. Symulacja nie tworzy operacji ani przelewów.

Rentowność dotyczy maksymalnie 30 ostatnio aktualizowanych projektów. Zestawienie obejmuje projekty w PLN, które można przypisać do jednego klienta. Sprawdź pominięcia, koszty pracy i oznaczenia niepełnych danych. Informacja o opóźnieniu wymaga dostępu do wpłat i opiera się na jednoznacznie opłaconych fakturach.

Przed importem CSV sprawdź proponowane kolumny, sumy walut i powtórzenia. W OCR sugestia kategorii wymaga akceptacji. Wyszukiwarka menu rozpoznaje m.in. KPiR, leasing i certyfikat. Na pulpicie ukrywanie kwot obejmuje też podsumowanie netto i wykres.
