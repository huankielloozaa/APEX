# APEX — postępy

## Foundation

- Odtworzono projekt po wznowieniu środowiska, w którym poprzedni katalog nie był dostępny.
- Overview obsługuje selektory sezonu, Grand Prix i sesji oraz klasyfikację, statystyki okrążeń, pogodę i mapę opartą na danych OpenF1.
- FastAPI udostępnia trzy endpointy. SQLite przechowuje odpowiedzi historyczne. Dashboard zgłasza brak danych i błędy źródła.

## Następny etap

Zweryfikować próbki telemetrii z jednego okrążenia, dodać endpoint i zsynchronizować wykresy w Chart.js. Proponowany commit: `feat: build historical session overview with OpenF1`.

Dodać kolejne kanały telemetrii i zsynchronizować kursor wykresów.

## Analytics — wykres prędkości

- Dodano endpoint zwracający rzeczywiste próbki prędkości dla wybranego okrążenia.
- Dodano wykres Chart.js dla najszybszego zarejestrowanego okrążenia w sesji.
- Zweryfikowano dane dla Hamiltona w Singapurze 2023, okrążenie 47. API zwróciło 353 próbki, a pierwsza miała wartości 0,039 s i 257 km/h.

- Dodano zsynchronizowane wykresy prędkości, gazu i hamulca.
- Sprawdzono synchronizację kursora i usuwanie starych wykresów po zmianie sesji.
