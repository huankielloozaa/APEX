# Roadmapa APEX

APEX 1.0 obejmuje wszystkie główne widoki, od Telemetry po Settings. Kolejny etap ma ułatwić odtworzenie i udostępnienie konkretnej analizy wyścigu.

## 1. Wydarzenia w Race Replay

- [ ] Pobierz komunikaty Race Control o Safety Car, VSC i czerwonych flagach. Zachowaj ich czas oraz źródłową treść.
- [ ] Dodaj wizyty w boksie obserwowanego kierowcy z danych OpenF1. Pokaż je po wybraniu kierowcy w **Follow driver**.
- [ ] Umieść wydarzenia przy osi powtórki. Dodaj filtry według rodzaju zdarzenia i listę dostępną z klawiatury.
- [ ] Po kliknięciu przejdź do właściwego okrążenia i chwili, jeśli dostępne są próbki GPS. W widoku historii pozycji przejdź do odpowiadającego okrążenia.

**Gotowe, gdy** w GP Singapuru 2023 można przeskoczyć do wyjazdu Safety Cara i wizyty wybranego kierowcy w boksie, a stan mapy i tabeli odpowiada temu samemu momentowi.

## 2. Linki do konkretnej analizy

- [ ] Zapisz w adresie wybraną zakładkę, sezon, GP i sesję.
- [ ] Dodaj kierowcę i okrążenie dla Telemetry, parę okrążeń dla Driver Comparison oraz okrążenie powtórki i obserwowanego kierowcę dla Race Replay.
- [ ] Dodaj **Copy link** i przywracanie widoku po otwarciu linku lub odświeżeniu.
- [ ] Obsłuż odnośniki do sesji i okrążeń niedostępnych w źródle. Zachowaj dostępny kontekst i pokaż, czego brakuje.

**Gotowe, gdy** link otwarty w nowej karcie przywraca wskazane okrążenie lub porównanie bez ponownego ustawiania filtrów.

## 3. Przejścia między narzędziami

- [ ] Dodaj **Open in Telemetry** przy okrążeniu wybranym w Lap Analysis.
- [ ] Pozwól przejść z wydarzenia w Race Replay do okrążenia obserwowanego kierowcy w Lap Analysis lub do jego stintu w Tyre Strategy, jeśli te dane istnieją.
- [ ] Zachowaj sesję, kierowcę i okrążenie przy przejściu. Po powrocie przywróć punkt powtórki.

**Gotowe, gdy** od pit stopu w Race Replay można przejść do odpowiedniego stintu i wrócić do tej samej chwili powtórki.

## 4. Sprawdzenie działania i dokumentacja

- [ ] Przetestuj pełną ścieżkę na wyścigu z DRS i na wyścigu z 2026 roku oraz sprawdź sesję z brakującymi próbkami.
- [ ] Sprawdź najważniejsze akcje na telefonie, z klawiatury i w obu motywach.
- [ ] Zaktualizuj README, zrzuty i przykładowe linki do analiz.

**Gotowe, gdy** wydarzenie można znaleźć, otworzyć, udostępnić i ponownie odtworzyć z linku na komputerze i telefonie.

## Zależne od dostępu do danych

- [ ] Dodać wykresy rzeczywistego użycia Active Aero i Overtake, gdy źródło udostępni zweryfikowane stany konkretnego kierowcy z sygnaturami czasowymi. Wyniki dotychczasowej weryfikacji są w [dzienniku postępów](PROGRESS.md#active-aero-i-overtake-mode).
