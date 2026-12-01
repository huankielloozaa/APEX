# APEX — Formula 1 Telemetry & Race Analytics

APEX is an independent educational project for exploring historical Formula 1 sessions. It has no official affiliation with Formula 1, the FIA or Formula One Management.

## Session Overview

![APEX showing the 2023 Singapore Grand Prix](docs/overview.png)

Select a season from 2023 onward, a Grand Prix and a completed session. Overview shows classification, team colours, recorded lap counts, the fastest recorded lap, weather closest to the scheduled start and an approximate circuit trace for one car.

## Quick start

Use Python 3.12 or later and an internet connection for uncached OpenF1 data.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m pytest -q
python -m uvicorn backend.main:app --port 3000 --reload
```

On Windows PowerShell, activate with `.\.venv\Scripts\Activate.ps1` from the project directory. The dashboard is at `http://127.0.0.1:3000` and interactive API documentation at `/docs`.

## API and architecture

| Method | Route | Response |
| --- | --- | --- |
| GET | `/api/v1/seasons/{year}` | Events and completed sessions |
| GET | `/api/v1/sessions/{key}/overview` | Classification, lap and weather summaries |
| GET | `/api/v1/sessions/{key}/circuit` | Time-ordered XY samples for the fastest recorded lap |

FastAPI serves the HTML, CSS and JavaScript frontend and the API. HTTPX retrieves upstream JSON. SQLite caches responses in `data/openf1.sqlite3`, configurable with `APEX_CACHE_PATH`. See the [architecture plan](docs/architecture.md) and [development log](PROGRESS.md).

## Roadmap

1. Chart.js telemetry for a single lap and distance-aligned driver comparison.
2. Lap analysis, tyre stints and timestamp-driven replay.
3. Championship analysis, release testing and portfolio documentation.

## Data and licences

- [OpenF1](https://openf1.org/docs/) provides historical data at runtime. See its [usage terms and CC BY-NC-SA 4.0 notice](https://openf1.org/). Formula 1 marks and third-party data remain subject to their respective rights.
- [FastF1](https://github.com/theOehrly/Fast-F1) is an optional future data adapter. Its library is MIT licensed.
- APEX source uses the [MIT licence](LICENSE). The SQLite cache is excluded from Git.
