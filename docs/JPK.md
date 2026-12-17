# Rozliczenie VAT i JPK

## Zakładka Rozlicz VAT

Wybierz firmę, miesiąc od lutego 2026 r. i właściwy tryb na stronie `/jpk`. Podgląd obejmuje bieżący miesiąc, pobranie jest dostępne po jego zakończeniu według czasu polskiego. Moduł przygotowuje XML do weryfikacji dla czynnego podatnika VAT. Nie ustala prawa do rozliczenia kwartalnego. Pobranie XML nie podpisuje i nie wysyła dokumentów. Osobna [bramka MF](ROZLICZENIA-JDG.md) jest domyślnie wyłączona. Potwierdzeniem złożenia jest UPO uzyskane po wysyłce.

| Wybór | Ewidencja | Deklaracja |
| --- | --- | --- |
| JPK_V7M(3) | Wybrany miesiąc | VAT-7(23) za ten miesiąc |
| JPK_V7K(3), miesiąc 1 lub 2 kwartału | Wybrany miesiąc | Bez deklaracji |
| JPK_V7K(3), miesiąc 3 kwartału | Tylko ostatni miesiąc | VAT-7K(17) za cały kwartał |

Na koniec kwartału trzeba porównać wcześniejsze miesiące z faktycznie złożoną ewidencją. W szczególności dane za marzec 2026 muszą uwzględnić styczeń w deklaracji kwartalnej. Program czyta bieżący stan dokumentów, bez odtwarzania poprzednio wysłanych plików.

1. Zweryfikuj kompletność faktur, daty obowiązku podatkowego, zakupy i wydatki. Porównaj liczbę dokumentów ze źródłami, także w pustym miesiącu. KSeF może nie obejmować wszystkich zakupów.
2. Usuń problemy w dokumentach źródłowych i odśwież. Otwórz kwotę VAT przy dokumencie, aby zobaczyć jego pola K. W podsumowaniu możesz rozwinąć pola P. Oznaczenia i ręcznie uzupełnione dane formularza służą tylko do bieżącego eksportu.
3. Jeżeli jest deklaracja, przepisz P_39 z poprzedniego rozliczenia w pełnych złotych. Brak przeniesienia oznacza zero. Wskaż BFK lub OFF zgodnie z rzeczywistym trybem każdej faktury bez numeru KSeF. Uzupełnij brakujące daty wpływu zakupów.
4. Wybierz JDG albo spółkę z o.o., uzupełnij właściwy kod urzędu i dane podatnika. Zapoznaj się z pouczeniami. Potwierdź wyłącznie warunki zgodne ze stanem faktycznym. Po pobraniu zweryfikuj XML przed podpisaniem i wysyłką w odpowiednim narzędziu.
5. Przy nietypowej transakcji, niezgodności albo potrzebie korekty złożonego JPK skorzystaj z pełnego procesu księgowego. Samo pobranie nie zamyka okresu.

### Reguły i ograniczenia

- Obsługiwane są pierwsze złożenia, zwykłe faktury krajowe w PLN z NIP, stawki 23%, 8%, 5%, 0% i zw., zapisane oznaczenia GTU i TP. Potwierdź kwalifikację transakcji i prawo do pełnego odliczenia. Program nie wyprowadza GTU z nazwy pozycji.
- Pierwszeństwo ma zapisany miesiąc `vatRegisterPeriod`. Sprzedaż bez wskazanego okresu korzysta z daty obowiązku, następnie daty sprzedaży. Dla zatwierdzonej faktury zakupu punktem wyjścia jest miesiąc wystawienia. Wydatek korzysta z daty wpływu, a przy jej braku z daty wystawienia. Jeżeli należny okres jest inny, konieczne jest uzgodnienie źródła przed pobraniem. Podanie daty wpływu w formularzu nie zmienia okresu.
- Korekta faktury wymaga numeru źródła i zapisanego okresu. Dla korekty do dokumentu z KSeF wymagany jest też własny numer KSeF. Szkice, proformy i anulowane dokumenty są pomijane. Zakup musi być zaakceptowany, a wydatek zweryfikowany lub już przekazany. Pełne odliczenie od środków trwałych jest obsługiwane przez oznaczone wydatki. Identyczną fakturę zakupu i wydatek z tego samego KSeF program liczy raz. Niezgodności blokują eksport.
- Kwoty ewidencji sumowane są w groszach. Pozycje deklaracji zaokrąglane są do złotych. P_38 obejmuje VAT należny, P_48 uwzględnia VAT naliczony i P_39. Dodatnie saldo trafia do P_51. Cała nadwyżka podlega przeniesieniu przez P_53 i P_62. Wniosek o zwrot, szczególne ulgi i korekty złożonego JPK pozostają poza zakresem.
- Moduł nie rozlicza m.in. zagranicy, importu, metody kasowej, MPP, procedur szczególnych, paragonów zbiorczych, zaliczek, faktur końcowych ani częściowych odliczeń. Brakujące w systemie oznaczenia wymagają niezależnej kontroli. Prognoza PIT, ZUS albo CIT ma własne założenia i inne kryteria dat. Nie stanowi ksiąg rachunkowych ani źródła deklaracji VAT.

### Kontrola techniczna

`POST /api/jpk/vat` sprawdza uprawnienie `canExport` i potwierdzenie tożsamości ważne przez 10 minut. Serwer odczytuje dane jednej firmy w transakcji, stosuje limit 10 000 dokumentów źródłowych i sam liczy kwoty. Zmiana danych podglądu powoduje HTTP 409. Audyt zawiera typ eksportu, okres i skróty SHA-256. Testy XML używają lokalnych kopii schematów MF. Walidacja XSD potwierdza strukturę, a poprawność klasyfikacji wymaga kontroli merytorycznej.

Po zainstalowaniu zależności, Pythona z lxml, Chromium Playwright oraz po wygenerowaniu Prisma Client można wykonać poniższe testy. Ostatni test uruchamia tymczasową replikę MongoDB, lokalny serwer i przeglądarkę.

```sh
node --test scripts/tests/vat-settlement.test.cjs
npm run build
node scripts/vat-isolated.mjs
```

[Oficjalny schemat V7M(3)](https://crd.gov.pl/wzor/2025/12/19/14090/schemat.xsd) · [Schemat V7K(3)](https://crd.gov.pl/wzor/2025/12/19/14089/schemat.xsd) · [Broszura MF od lutego 2026 r.](https://www.podatki.gov.pl/media/wgbkrejs/broszura-jpk_vat-z-deklaracj%C4%85-od-1-lutego-2026-r.pdf)

## Zakładka Pozostałe eksporty

JPK_FA(4): wystawione faktury sprzedaży wybranej firmy/waluty według daty wystawienia. Kwoty w walucie dokumentu, VAT walutowy również PLN wg zapisanego kursu; korekty ze znakami wartości zapisanych pozycji. Proformy, szkice i anulowane dokumenty pomijane. Faktury zaliczkowe są ujmowane jako `ZAL` z sekcją `Zamowienie`, a dokumenty końcowe zachowują referencje `FakturaZaliczkowa` i pozycje rozliczenia. Adres podatnika uzupełniany jawnie, bez zgadywania podziału ulicy i numeru. Brak migracji.

JPK_VAT: część ewidencyjna JPK_V7M(3), od lutego 2026, bez deklaracji VAT. Plik przeznaczony do księgowości, NIE kompletny pierwotny JPK_V7M do złożenia. Okres według daty wystawienia; księgowość musi uzgodnić go z okresem obowiązku podatkowego i odliczenia. Dokument nie jest automatycznie podpisywany ani składany do MF.

Zakres podstawowy: transakcje krajowe z NIP, stawki 23/8/5/0/zw, brak szczególnych procedur/adnotacji. Eksport wymaga jawnego potwierdzenia tego zakresu; pozostałe przypadki blokowane. Zwolnienie w FA wymaga podstawy prawnej. Ewidencja VAT wymaga potwierdzenia braku GTU/procedur oraz pełnego odliczenia zakupów niestanowiących środków trwałych. Oznaczenie BFK/OFF/DI dla dokumentów bez numeru KSeF wybiera księgowość. Eksport nie zastępuje klasyfikacji podatkowej brakującej w istniejącym modelu aplikacji.

Kontrola dostępu: bieżące canExport wybranej firmy, trwały audit. Limit 10000 dokumentów, bez cichego ucinania. Sumy kontrolne, kod urzędu, wymagane dane i daty sprawdzane. Testy generowanych plików używają oficjalnych XSD (lxml). Kopie schematów w scripts/schemas/jpk usuwają wyłącznie dokumentację XML i komentarze, zachowując definicje walidacji i lokalne odwołania do zależności.

Źródła: https://www.gov.pl/attachment/aaa27be2-3663-46cd-bf53-f8925f0170b3 (JPK_FA4); https://crd.gov.pl/wzor/2025/12/19/14090/schemat.xsd (JPK_V7M3); https://www.podatki.gov.pl/aktualnosci/nowe-wzory-struktur-jpk_vat-dostepne-na-epuap .

Ręcznie: role export/viewer, izolacja firmy, XML z polskimi znakami, EUR/USD, korekta ujemna, różne stawki, pomijanie proform/szkiców, błędny NIP/kurs/numer KSeF, osoba fizyczna/niefizyczna. Uzgodnić sumy i klasyfikację z księgowością przed użyciem podatkowym.
