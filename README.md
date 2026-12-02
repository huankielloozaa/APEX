# APEX 1.0 — Formula 1 Telemetry & Race Analytics

**[▶ Watch the 45-second demo](https://www.youtube.com/watch?v=_7nokboRp-Q)**

<img src="frontend/apex-logo.png" alt="APEX logo" width="230">

APEX is an independent educational project for exploring historical Formula 1 sessions using real OpenF1 data. It is not affiliated with Formula 1, the FIA, or Formula One Management.

**1.0 is the first official release of APEX.** It brings together lap telemetry, driver comparison, tyre strategy, GPS race replay, and championship history in a single dashboard. Race Replay includes DRS and Overtake availability reported by Race Control, plus FIA circuit markers for Qatar 2026.

## Features

- Select a season from 2023 onward, a Grand Prix, and a completed session.
- View the session classification, lap statistics, and weather near the scheduled start.
- Explore the circuit through a trace based on recorded car positions.
- Open **Race Replay** in a completed race or sprint to watch car locations animate on a map that adapts to narrow and high-density screens. While playing, APEX fetches the next lap's GPS samples in the background. Switch to **Position history** for lap-by-lap playback. The timing tower follows the active view and the lap boundaries are approximate. Change the playback speed to 6×, 12×, or 24× from the replay controls.
- Race Replay shows the availability reported by Race Control for **DRS** through 2025 and **Overtake** from 2026. Individual DRS zone messages appear below the timeline. The 2026 Qatar map also offers approximate FIA markers for normal-grip Straight Mode and the Overtake detection and activation lines.
- Use **Race events** beside the track map to jump to Safety Car, VSC, and red flag messages. The timeline marks the current lap, and each event shows its UTC time and replay lap. Select a driver in **Follow driver** to add their pit visits. Track map seeks to the event time when available, and Position history opens the corresponding lap. On narrow screens the map appears first.
- Use **Copy link** to share the current session and tab. Links remember the selected Telemetry lap, both Driver Comparison laps, or the Race Replay lap and followed driver.
- Open **Championship** to view the standings after a selected Grand Prix. Use the numbered round cards or select a Grand Prix on the chart to update the standings. The crown marks the officially confirmed title round and the champion from that round onward.
- In **Championship**, compare total points or the gap to each round's leader for up to three drivers or constructors. Each comparison card shows the points total and the change since the previous Grand Prix. Drivers already in the standings who missed the selected race can still be identified using earlier race or sprint records from the same season.
- Open **Driver Comparison** to overlay the speed of two drivers on timed laps with a recorded start. Pick laps separately or select a lap number available for both drivers. Inspect the estimated time delta with a shared cursor, or drag across either chart to zoom both. Distance from the start is estimated from speed samples.
- Open **Lap Analysis** to see a driver's recorded lap times. **Pace** compresses the upper end of the time scale when unusually slow laps would obscure typical pace. **All laps** uses a linear scale. Select a lap to see sector durations and differences relative to that driver's best recorded lap, or open it in Driver Comparison when eligible.
- Open **Tyre Strategy** to compare tyre compounds, stint lengths, recorded pit visits, and lap pace for up to two drivers on the same lap axis. Hover or pin a lap to see both drivers' times and compounds, or select a stint to inspect it in Lap Analysis.
- Open **Telemetry** to view speed, throttle, brake, engine RPM, and gear for any recorded driver and lap with available samples. The fastest recorded lap opens by default. Choose another driver or lap, or use the arrow buttons to step through laps. Sessions through 2025 also have a DRS chart. Hover over one chart to highlight the same sample on the others.
- Switch between dark and light mode from the header or **Settings**. Settings also lets you choose km/h or mph for Telemetry and Driver Comparison, along with the default replay view and speed. Preferences are stored in the browser. **Reset to defaults** restores dark mode, km/h, the track map, and 12× replay.

## Screenshots

### Dark mode · Session Overview

![Dark mode Overview with the classification and circuit map for the 2023 Singapore Grand Prix](docs/overview.png)

### Light mode · Lap Telemetry

![Light mode Telemetry with driver and lap selectors and the speed chart for the 2023 Singapore Grand Prix](docs/telemetry-light.png)

### Race Replay · Qatar 2026

![Race Replay at the 2026 Qatar Grand Prix with FIA circuit markers, VSC events, and the timing tower beside the map](docs/race-replay-qatar.png)

## Quick start

You need Python 3.12 or later and an internet connection to fetch uncached session data and load Chart.js.

Clone the repository and enter the project folder:

```bash
git clone https://github.com/huankielloozaa/APEX.git
cd APEX
```

### Windows PowerShell

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --port 3000 --reload
```

### macOS and Linux

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn backend.main:app --port 3000 --reload
```

Open [the dashboard](http://127.0.0.1:3000) or [the interactive API docs](http://127.0.0.1:3000/docs). The dashboard opens the latest completed Grand Prix of the current season, or the latest completed race from an earlier season if the current one has none. Load **2023 → Singapore Grand Prix → Race** for the Overview and Telemetry examples or **2026 → Qatar Grand Prix → Race** for the Race Replay example. Loading another session keeps the active tab open and refreshes its data.

## API

| Method | Route | Response |
| --- | --- | --- |
| GET | `/api/v1/seasons/{year}` | Events and completed sessions |
| GET | `/api/v1/sessions/{key}/overview` | Classification, lap statistics, comparison lap choices, and weather |
| GET | `/api/v1/sessions/{key}/circuit` | Ordered XY samples for the circuit trace |
| GET | `/api/v1/sessions/{key}/drivers/{driver_number}/laps` | Recorded lap and sector durations, including missing timing values |
| GET | `/api/v1/sessions/{key}/tyres` | Recorded tyre stints and laps with pit visits |
| GET | `/api/v1/sessions/{key}/replay` | Recorded positions at approximate lap boundaries, race events, and DRS or Overtake availability |
| GET | `/api/v1/sessions/{key}/replay/laps/{lap_number}/locations` | Recorded car coordinates and position changes for one replay lap window |
| GET | `/api/v1/sessions/{key}/replay/drivers/{driver_number}/pit` | Timestamped pit visits for the selected driver |
| GET | `/api/v1/sessions/{key}/championship` | Post-race standings and points gaps for drivers and constructors |
| GET | `/api/v1/seasons/{year}/championship/{kind}/progression` | Cumulative points and the leader's total after each completed Grand Prix |
| GET | `/api/v1/sessions/{key}/drivers/{driver_number}/laps/{lap_number}/speed` | Elapsed time, speed, throttle, raw brake values, RPM, gear, and DRS state for one lap |

For championship progression, use `drivers` or `constructors` as `kind`. A round without recorded standings has an empty `points` object and `leader_points: null`.

The telemetry endpoint keeps its original `/speed` path. Each point uses seconds from the start of the lap. When a timing boundary can be inferred from the next lap, the API reports `timing_estimated`. If a time window cannot be determined, it returns an empty `points` array with `timing_unavailable: true`.
The `drs_state` field uses `0` for off, `1` for eligible once in the activation zone, and `2` for on. Missing or unknown OpenF1 codes produce `null`. From 2026 onward, `drs_applicable` is false and `drs_state` is always `null`.

## Architecture and tests

FastAPI serves the dashboard and exposes the REST API. The backend uses HTTPX to fetch data from OpenF1 and caches responses in SQLite. The frontend uses HTML, CSS, JavaScript, and Chart.js.

The dashboard loads classification and lap timing before fetching weather and the circuit trace. FastAPI compresses eligible responses when the client accepts GZip. Set `APEX_WARM_CACHE=1` to prefetch the latest completed Grand Prix overview in the background when the server starts. Keep this setting off if you prefer to wait for the first visit before using the OpenF1 quota.

The local cache is stored at `data/openf1.sqlite3`. Set `APEX_CACHE_PATH` to use a different file. For known sessions, APEX refreshes responses after 20 minutes during the first two days after the session ends. The first request after those two days refreshes any response saved before that point. The refreshed response then has a seven-day lifetime. The 30 most recently used responses also stay in memory. APEX waits for an OpenF1 rate-limit slot if it falls within the eight-second wait budget. It can serve an expired cached response with a stale indication if refresh fails.

Run the tests from the project folder:

```bash
python -m pytest -q
```

On Windows, if you followed the instructions above, run `.\.venv\Scripts\python.exe -m pytest -q`.

See the [architecture plan](docs/architecture.md) and [development log](PROGRESS.md).

## Roadmap

1. Connect replay events with Telemetry, Lap Analysis, and Tyre Strategy.
2. Verify the complete workflow on desktop and mobile, then refresh the documentation and screenshots.

See the [step-by-step roadmap](ROADMAP.md) for milestones and completion criteria. Per-driver Active Aero and Overtake charts depend on a [verified telemetry source](PROGRESS.md#active-aero-and-overtake-mode).

## Data and licence

Historical data comes from [OpenF1](https://openf1.org/docs/). See the [OpenF1 usage terms and licence notice](https://openf1.org/) for data use. APEX source code is available under the [MIT licence](LICENSE).
