# eZUS i EWD • wersja robocza

## Lokalny odczyt dla płatnika

Ekran aplikacji `/tax-estimate?ezus=podglad` pokazuje wybraną firmę. Brak formularzy,
wysyłki i płatności w tym widoku. W zwykłej prognozie otwiera go link „Saldo eZUS · tylko odczyt”.
Polecenie `npm run build` tworzy ZIP z zamkniętej listy plików. Dodatek 0.2.0
obsługuje tylko ekran odczytu. Od 1 mln zł dla kwoty lub sumy strony odmawia
wyświetlenia wartości. Ten próg nie dotyczy innych modułów ani urzędowego portalu.

Instrukcja w [INSTRUKCJA.txt](ezus/INSTRUKCJA.txt). Rozszerzenie MV3 w katalogu
`ezus` działa oddzielnie od wdrożenia Next.js. Brak trwałych uprawnień do hostów.
Wzorzec widoku pochodzi z [pomocy ZUS](https://www.zus.pl/portal/pomoc/kpl0009.html).
Należy zweryfikować adres, strukturę strony i rozdzielenie kart po zalogowaniu
w normalnej przeglądarce. Nie przekazuj zespołowi cookies, numerów rachunków ani danych logowania.

Podgląd obejmuje saldo bieżące bez odsetek i aktualną stronę wpłat.
Nie scala stron. Dwa identyczne przelewy mogą być różnymi operacjami.
Zamknięcie sesji usuwa podgląd. Nie księguj automatycznie kwot z bieżącej
strony. Podział na fundusze wymaga osobnego źródła.

- `node --test scripts/tests/ezus.test.cjs` sprawdza parser, zgodność firmy i czas upoważnienia.
- Po zbudowaniu aplikacji `node scripts/assistant-browser.mjs --ezus` używa izolowanej bazy,
  ekranu podglądu aplikacji, imitacji interfejsów rozszerzenia i przykładowego portalu.
- Test ręczny powinien objąć pusty okres, widoczne wpłaty, paginację, zmianę firmy,
  wylogowanie i rozłączenie. Porównaj dzień salda oraz każdą kwotę z portalem.
  W razie niezgodności przerwij odczyt. Nie wykonuj wpłat ani wysyłek.

## ZUS DRA • wyłącznie badanie offline

`python3 -B scripts/check-zus-pt2.py` wymaga Node z zależnościami projektu i OpenSSL 3.
Opcjonalny argument to ścieżka do publicznego certyfikatu szyfrującego PT2 w DER
z [BIP ZUS](https://www.zus.pl/web/biuletyn-informacji-publicznej/inne/wymagania-dla-oprogramowania-interfejsowego/dokumenty-ubezpieczeniowe).
Odcisk SHA-256 jest przypięty w kodzie. Przy zmianie certyfikatu sprawdź źródło i ważność.

Test wytwarza przykładowy dokument KEDU, jednorazowy lokalny klucz i podpis testowy.
Weryfikuje powiązanie podpisu z danymi, szyfrowanie CMS, kopertę SOAP 1.2/MTOM
i zgodność skrótu w symulowanej odpowiedzi. Wzorzec EWD 2.27, rozdział 5.2.1
i załącznik 2. Metoda 0 jest polem scenariusza. Podpis testowy nie ma mocy podpisu
kwalifikowanego. Test nie rozstrzyga zgodności z pełnym profilem CAdES-B.
Skrypt nie łączy się z ZUS i nie jest częścią rozszerzenia.

Przed uruchomieniem wymiany producent zgłasza do pt2@zus.pl nazwę firmy, nazwę
oprogramowania i wersję. Proponowana treść zgłoszenia po potwierdzeniu danych producenta

> Dzień dobry, w imieniu [pełna nazwa producenta] zgłaszam chęć skorzystania
> z platformy testowej PT2 dla oprogramowania FakturaProsto w wersji 0.1.0.
> Proszę o informację o dalszych krokach uruchomienia dostępu.

Na PT2 trzeba potwierdzić aktualny WSDL (w załączniku adres .svc, w opisie występuje
również .asmx), obsługiwany profil podpisu, szyfrowanie i przypadki testowe.
Do wykonania pozostaje integracja z uprawnionym podpisującym, transport, obsługa błędów
i powtórzeń, pobranie oraz weryfikacja właściwego potwierdzenia. Identyfikator
przesyłki sam nie potwierdza przyjęcia DRA. Przed udostępnieniem interfejsu
przeprowadź i udokumentuj wymagane badanie oraz złóż wymagane oświadczenie w ZUS.
