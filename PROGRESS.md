# APEX — postępy

## Co już działa

Można wybrać sezon, Grand Prix i sesję, a potem zobaczyć klasyfikację, statystyki okrążeń, pogodę i mapę toru. Dane pochodzą z OpenF1. APEX zapisuje pobrane odpowiedzi w SQLite, żeby nie pobierać ich za każdym razem od nowa.

## Telemetria okrążenia

Overview pokazuje klasyfikację, mapę toru i pogodę. Widok Telemetry zawiera pięć wykresów z najszybszego zarejestrowanego okrążenia sesji: prędkość, gaz, hamulec, obroty silnika (RPM) i bieg. Wykres biegu ma linię schodkową i całkowite wartości na osi. Po najechaniu na jeden wykres pozostałe wskazują ten sam moment. Zmiana sesji przywraca Overview.

Sprawdziłem to na 47. okrążeniu Hamiltona w Singapurze w 2023 roku. OpenF1 zwrócił 353 próbki. Pierwsza pokazała 257 km/h i 10 726 obr./min po 0,039 s od początku okrążenia.

## Co dalej

Następny będzie wykres stanu DRS.
