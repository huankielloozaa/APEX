# APEX architecture

The browser requests a season catalogue and a completed session. FastAPI validates the route parameters. The Overview service joins drivers and results by driver number and derives lap and weather summaries. The OpenF1 client validates response shape, spaces requests and persists successful responses by query in SQLite. An expired cached response can be used if refresh fails.

The circuit trace loads independently and uses the documented OpenF1 location endpoint, filtered by driver, session and lap timestamps. It represents the driven path and has no official circuit geometry.

Next, request car telemetry by lap time window, use Chart.js for coordinated views, and compare the selected laps by estimated cumulative distance. Replay will use timestamped location, position and race control data in bounded windows.

Sources are the [OpenF1 API reference](https://openf1.org/docs/) and [FastF1 core reference](https://github.com/theOehrly/Fast-F1/blob/main/fastf1/core.py).
