# APEX — postępy

## Co już działa

Można wybrać sezon, Grand Prix i sesję, a potem zobaczyć klasyfikację, statystyki okrążeń, pogodę i mapę toru. Dane pochodzą z OpenF1. APEX zapisuje pobrane odpowiedzi w SQLite, żeby nie pobierać ich za każdym razem od nowa.

## Telemetria okrążenia

Overview pokazuje klasyfikację, mapę toru i pogodę. Widok Telemetry zawiera sześć wykresów z najszybszego zarejestrowanego okrążenia sesji: prędkość, gaz, hamulec, obroty silnika (RPM), bieg i stan DRS. Wykresy biegu i DRS mają linie schodkowe. Wykres DRS pokazuje stany Off, Eligible i On, a braki danych tworzą przerwy w przebiegu. Po najechaniu na jeden wykres pozostałe wskazują ten sam moment, jeśli mają próbkę. Zmiana sesji przywraca Overview.

Sprawdziłem to na 47. okrążeniu Hamiltona w Singapurze w 2023 roku. OpenF1 zwrócił 353 próbki. Pierwsza pokazała 257 km/h i 10 726 obr./min po 0,039 s od początku okrążenia.

## Porównanie kierowców

Driver Comparison pozwala wybrać dwóch kierowców z tej samej sesji i po jednym okrążeniu dla każdego. Lista pokazuje numer i czas każdego okrążenia ze znanym czasem startu. Domyślnie zaznaczone jest najszybsze okrążenie danego kierowcy z tej listy. Dystans od startu jest szacowany na podstawie próbek prędkości.

Tryb Same lap pozwala raz wybrać numer okrążenia dostępny dla obu kierowców. Karty kierowców pokazują ich osobne czasy dla tego numeru.

Nad wykresami są zapisane czasy okrążeń i ich różnica. Pod prędkością widać szacowaną różnicę czasu na wspólnym dystansie. Kursor działa na obu wykresach i można go przypiąć kliknięciem.

Przeciągnięcie po jednym z wykresów przybliża ten sam odcinek na obu. Przycisk Reset zoom przywraca pełny dystans.

## Co dalej

W planach są analiza okrążeń, strategia opon i powtórki wyścigów.
