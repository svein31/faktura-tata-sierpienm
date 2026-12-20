import { PillarPage } from "@/components/seo/public-pages";
import { publicMetadata } from "@/lib/seo/metadata";
export const metadata = publicMetadata("/porownania", "Porównania programów do faktur — FakturaProsto", "Porównaj zakres pracy, KSeF i koszt brutto. FakturaProsto, Faktura.pl, Fakturowo, Fakturownia, iFirma, wFirma i aplikacja MF.");
export default function Page() { return <PillarPage title="Jak wybrać program do faktur?" description="Porównaj wystawienie faktury, odbiór zakupów z KSeF, kontrolę kosztów i przekazanie dokumentów księgowej. W FakturaProsto transakcje wpisujesz ręcznie lub wczytujesz z pliku. Zobacz, które czynności obejmuje wybrany plan i sprawdź ceny w źródłach producentów." prefix="/porownania" />; }
