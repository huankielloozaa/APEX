# APEX — postępy

**APEX 1.0 to pierwsza oficjalna wersja projektu.** Obejmuje wszystkie główne widoki, w tym powtórki GPS, dostępność DRS i Overtake w Race Replay, telemetrię wybranego okrążenia i klasyfikację mistrzostw.

Kolejność prac i kryteria ukończenia są w [roadmapie APEX](ROADMAP.md).

## Co już działa

APEX otwiera ostatni ukończony wyścig bieżącego sezonu, a przed pierwszym GP wybiera ostatni wyścig z wcześniejszego sezonu. Można wybrać dowolny dostępny sezon, Grand Prix i sesję. Załadowanie sesji zachowuje otwartą zakładkę. Dane pochodzą z OpenF1 i są zapisywane w lokalnej pamięci podręcznej SQLite.

## Telemetria okrążenia

Overview pokazuje klasyfikację, mapę toru i pogodę. Widok Telemetry pokazuje prędkość, gaz, hamulec, obroty silnika (RPM) i bieg dla wybranego kierowcy i okrążenia. Domyślnie otwiera najszybsze okrążenie sesji. Strzałki przechodzą między okrążeniami kierowcy. DRS jest dostępny dla sesji do 2025 roku włącznie. Wykresy biegu i DRS mają linie schodkowe. Wykres DRS pokazuje stany Off, Eligible i On, a braki danych tworzą przerwy w przebiegu. Po najechaniu na jeden wykres pozostałe wskazują ten sam moment, jeśli mają próbkę.

Sprawdziłem to na 47. okrążeniu Hamiltona w Singapurze w 2023 roku. OpenF1 zwrócił 353 próbki. Pierwsza pokazała 257 km/h i 10 726 obr./min po 0,039 s od początku okrążenia.

## Porównanie kierowców

Driver Comparison pozwala wybrać dwóch kierowców z tej samej sesji i po jednym okrążeniu dla każdego. Lista pokazuje numer i czas każdego okrążenia ze znanym czasem startu. Domyślnie zaznaczone jest najszybsze okrążenie danego kierowcy z tej listy. Dystans od startu jest szacowany na podstawie próbek prędkości.

Tryb Same lap pozwala raz wybrać numer okrążenia dostępny dla obu kierowców. Karty kierowców pokazują ich osobne czasy dla tego numeru.

Nad wykresami są zapisane czasy okrążeń i ich różnica. Pod prędkością widać szacowaną różnicę czasu na wspólnym dystansie. Kursor działa na obu wykresach i można go przypiąć kliknięciem.

Przeciągnięcie po jednym z wykresów przybliża ten sam odcinek na obu. Przycisk Reset zoom przywraca pełny dystans.

## Analiza okrążeń

Lap Analysis pokazuje czasy okrążeń wybranego kierowcy w kolejności przejazdu, wyróżnia jego najlepszy czas i zostawia przerwy tam, gdzie brakuje pomiarów. Po wybraniu okrążenia widać czasy sektorów i różnicę do najlepszego okrążenia kierowcy. Okrążenie z dostępnym czasem startu można przekazać do Driver Comparison.

Tryb Pace zachowuje jedną linię i w razie potrzeby ściska skalę dla najwolniejszych czasów. All laps przywraca skalę liniową. Różnice sektorowe odnoszą się do odpowiednich sektorów w najlepszym okrążeniu kierowcy.

## Strategia opon

Tyre Strategy pokazuje mieszanki, zakresy i długości stintów dla jednego lub dwóch kierowców na wspólnej osi okrążeń. Znaczniki wizyt w boksie pochodzą z danych OpenF1. Kliknięcie stintu ogranicza Lap Analysis do jego zakresu. Show Full Session przywraca wszystkie okrążenia kierowcy.

Pod osią stintów jest wykres tempa z tym samym zakresem okrążeń. Wspólny kursor pokazuje czasy, mieszanki i numer okrążenia w stincie obu kierowców. Okrążenie można przypiąć z wykresu lub listy.

## Powtórki wyścigów

Race Replay pokazuje ostatnie zapisane pozycje w pobliżu końca każdego okrążenia w wyścigu i sprincie. Suwak i sterowanie odtwarzaniem pozwalają przechodzić między okrążeniami i wyróżnić kierowcę.

Wykres historii pozycji i tabela przesuwają się razem z odtwarzaniem. Podsumowanie stale pokazuje lidera i pozycję obserwowanego kierowcy.

Mapa odtwarza rzeczywiste próbki pozycji samochodów, gdy są dostępne, z prędkością 6×, 12× lub 24×. Pozycje między bliskimi próbkami są interpolowane. Długie przerwy nie tworzą wymyślonych trajektorii. Można przewijać czas wewnątrz okrążenia lub wrócić do widoku Position history. Prędkość można zmienić podczas odtwarzania.

Do sezonu 2025 Race Replay pokazuje zgłoszoną dostępność DRS dla całej sesji. Komunikaty dla pojedynczych stref są dostępne w rozwijanej liście. [Przykładowe komunikaty Race Control z Singapuru 2023](https://api.openf1.org/v1/race_control?session_key=9165)

## Klasyfikacja mistrzostw

Championship pokazuje klasyfikację kierowców i konstruktorów po wybranym Grand Prix. Pasek rund pokazuje numer i nazwę każdego GP. Punkty i kolejność pochodzą z gotowej klasyfikacji OpenF1. Różnica do lidera jest liczona z tych sum. Gdy w składzie wybranego wyścigu brakuje kierowcy z klasyfikacji, jego dane mogą pochodzić z ostatniego wcześniejszego wyścigu lub sprintu tego sezonu.

Złota korona i wyróżnienie rundy opierają się na potwierdzeniach Formula 1. Karta pokazuje status mistrza od rundy zdobycia tytułu, a we wcześniejszych rundach wyróżnia lidera.

Wykres porównuje sumę punktów lub stratę do lidera dla maksymalnie trzech kierowców lub konstruktorów. Karty pokazują dorobek i zmianę punktów od poprzedniego Grand Prix. Rundę można wybrać na wykresie lub przyciskami, a złoty przycisk przenosi do rundy zdobycia tytułu. Brak danych zostawia przerwę w przebiegu.

## Ustawienia

Settings zapisuje w przeglądarce motyw, jednostkę prędkości dla Telemetry i Driver Comparison oraz prędkość i domyślny widok Race Replay. Motyw można zmienić również w górnym pasku. Reset to defaults przywraca ciemny motyw, km/h, 12× i mapę toru.

## Active Aero i Overtake Mode

2 grudnia 2026 sprawdziłem surowe próbki OpenF1 z GP Australii (sesja `11234`, kierowca `#3`, okrążenie 43, 313 próbek) i GP Kataru (sesja `11428`, kierowca `#12`, okrążenie 37, 316 próbek). W obu zestawach pole `drs` miało wartość `null` we wszystkich próbkach. Nie było pól ze stanem Active Aero ani Overtake Mode. [Dokumentacja OpenF1 Car Data](https://openf1.org/docs/#car-data)

W obu sesjach Race Control publikowało `OVERTAKE ENABLED` i `OVERTAKE DISABLED` jako komunikaty o dostępności systemu. Użycie trybu przez konkretnego kierowcę pozostaje nieznane. Opiekunowie OpenF1 i FastF1 opisali tę lukę w publicznych danych. [OpenF1](https://github.com/br-g/openf1/discussions/317) · [FastF1](https://github.com/theOehrly/Fast-F1/discussions/861) · [FIA](https://www.fia.com/news/f1s-new-era-everything-you-need-know-about-how-fia-making-formula-1-more-competitive-more)

Race Replay pokazuje oś dostępności Overtake we wspólnej skali czasu sesji. Na mapie Kataru 2026 można przełączać przybliżone oznaczenia punktów Straight Mode dla normalnej przyczepności oraz linii detekcji i aktywacji Overtake. [Mapa FIA](https://www.fia.com/system/files/decision-document/2026_qatar_grand_prix_-_competition_notes_-_circuit_map_pit_lane_drawing_emergency_exits_map_and_red_zone.pdf#page=2)

Wykresy pozostają w planie do czasu publikacji stanów konkretnego kierowcy z sygnaturami czasowymi.
