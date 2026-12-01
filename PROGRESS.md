# APEX — postępy

## Co już działa

Można wybrać sezon, Grand Prix i sesję, a potem zobaczyć wyniki, czasy okrążeń, pogodę i mapę toru. Dane pochodzą z OpenF1. APEX zapisuje pobrane odpowiedzi w SQLite, żeby nie pobierać ich za każdym razem od nowa.

## Telemetria okrążenia

W Overview można wyświetlić prędkość, gaz i hamulec z najszybszego zarejestrowanego okrążenia sesji. Po najechaniu na jeden wykres pozostałe wskazują ten sam moment. Po zmianie sesji poprzednie wykresy znikają.

Do sprawdzenia użyłem 47. okrążenia Hamiltona w Singapurze w 2023 roku. OpenF1 zwrócił 353 próbki. Pierwsza pokazała 257 km/h po 0,039 s od początku okrążenia.

## Co dalej

Dodam wykresy obrotów silnika, biegu i stanu DRS.