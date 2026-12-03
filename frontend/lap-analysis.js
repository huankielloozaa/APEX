import { chartGrid, chartText, chartTone, tone } from "./theme.js";
const get = (id) => document.getElementById(id);
const dash = "—";

function paceLimit(durations) {
  if (durations.length < 5) return null;
  const sorted = durations.slice().sort((a, b) => a - b);
  function quartile(fraction) {
    const index = (sorted.length - 1) * fraction;
    const low = Math.floor(index);
    return sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low);
  }
  const upper = quartile(0.75);
  const limit = Math.ceil(upper + Math.max(2, 1.5 * (upper - quartile(0.25))));
  return sorted.at(-1) > limit ? limit : null;
}

export function lapTimeScale(durations, usePace) {
  const limit = usePace ? paceLimit(durations) : null;
  const longest = Math.max(...durations);
  const typicalRange = limit == null ? 0 : limit - Math.min(...durations);
  const factor = limit == null ? 1 : Math.min(1, typicalRange * 0.25 / (longest - limit));
  const compressed = factor < 1;
  const plotTime = (time) => compressed && time > limit ? limit + (time - limit) * factor : time;
  const actualTime = (value) => compressed && value > limit ? limit + (value - limit) / factor : value;
  return {
    limit: compressed ? limit : null,
    max: compressed ? plotTime(longest) + typicalRange * 0.04 : undefined,
    plotTime, actualTime,
  };
}

function showSectorDelta(element, duration, reference) {
  const ms = duration == null || reference == null ? null : Math.round((duration - reference) * 1000);
  const sign = ms < 0 ? "−" : ms > 0 ? "+" : "";
  element.textContent = ms == null ? dash : sign + (Math.abs(ms) / 1000).toFixed(3) + " s";
  element.dataset.direction = ms < 0 ? "faster" : ms > 0 ? "slower" : "neutral";
}

function eventLap(laps, time) {
  for (const lap of laps.values()) {
    let start = Date.parse(lap.date_start);
    const nextStart = Date.parse(laps.get(lap.lap_number + 1)?.date_start);
    const duration = lap.lap_duration * 1000;
    if (!Number.isFinite(start) && duration > 0) start = nextStart - duration;
    const end = nextStart > start ? nextStart : duration > 0 ? start + duration : NaN;
    if (time >= start && time < end) return lap.lap_number;
  }
}

export function createLapAnalysis({ request, options, lapTime, driverCode, canCompare, compare, openTelemetry }) {
  const driver = get("analysis-driver");
  const lapSelect = get("analysis-lap");
  const compareButton = get("analysis-compare");
  const status = get("analysis-status");
  const retry = get("analysis-retry");
  const detail = get("analysis-detail");
  const plot = get("analysis-plot");
  const pace = get("analysis-mode-pace");
  const allLaps = get("analysis-mode-all");
  const scaleNote = get("analysis-scale-note");
  const rangeLabel = get("analysis-range-label");
  const clearRange = get("analysis-clear-range");
  let session;
  let pending;
  let loaded = false;
  let chart;
  let laps = new Map();
  let best;
  let range;
  let stale;
  let replayEvent;

  function showStatus(message = "", canRetry = false) {
    status.textContent = message;
    status.hidden = !message;
    retry.hidden = !canRetry;
  }

  function resetResult() {
    pending?.abort();
    pending = undefined;
    loaded = false;
    chart?.destroy();
    chart = undefined;
    laps = new Map();
    best = undefined;
    options(lapSelect, []);
    detail.hidden = true;
    plot.hidden = true;
    showStatus();
  }

  function selectLap(number) {
    const lap = laps.get(Number(number));
    if (!lap) return;
    lapSelect.value = String(lap.lap_number);
    get("analysis-lap-title").textContent = "Lap " + lap.lap_number;
    const duration = lap.lap_duration;
    get("analysis-lap-time").textContent = duration == null ? dash : lapTime(duration);
    get("analysis-lap-gap").textContent = duration == null || !best ? dash :
      duration === best.lap_duration ? "Fastest" : "+" + (duration - best.lap_duration).toFixed(3) + " s";
    get("analysis-sector-reference").textContent = best ? "Sector differences vs Lap " + best.lap_number : "";
    get("analysis-sector-reference").hidden = !best;
    lap.sectors.forEach((value, index) => {
      get("analysis-sector-" + (index + 1)).textContent = value == null ? dash : value.toFixed(3) + " s";
      showSectorDelta(get("analysis-sector-delta-" + (index + 1)), value, best?.sectors[index]);
    });
    compareButton.disabled = !canCompare(driver.value, lap.lap_number);
    get("analysis-compare-note").hidden = !compareButton.disabled;
    chart?.update("none");
  }

  function drawLapTimes() {
    chart?.destroy();
    chart = undefined;
    const firstLap = range?.start ?? 1;
    const lastLap = range?.end ?? Math.max(...laps.keys());
    const labels = Array.from({ length: lastLap - firstLap + 1 }, (_, index) => String(firstLap + index));
    const times = labels.map((label) => laps.get(Number(label))?.lap_duration ?? null);
    const scale = lapTimeScale(times.filter((time) => time != null), pace.checked);
    scaleNote.hidden = scale.limit == null;
    scaleNote.textContent = scale.limit == null ? "" : "Scale compressed above " + lapTime(scale.limit);
    const lapIsBest = (index) => firstLap + index === best.lap_number;
    const lapIsSelected = (index) => firstLap + index === Number(lapSelect.value);
    const datasets = [{
      data: times.map((time) => time == null ? null : scale.plotTime(time)),
      borderColor: chartTone("#62ccff", "#00699d"),
      borderWidth: 2,
      pointRadius: ({ dataIndex }) => {
        if (lapIsSelected(dataIndex) || lapIsBest(dataIndex)) return 5;
        return times[dataIndex - 1] == null && times[dataIndex + 1] == null ? 3 : 0;
      },
      pointHoverRadius: 5,
      pointBackgroundColor: ({ dataIndex }) => lapIsBest(dataIndex) ? tone("#ffcc66", "#805100") : tone("#62ccff", "#00699d"),
      pointBorderColor: ({ dataIndex }) => lapIsSelected(dataIndex) ? tone("#edf0f6", "#1d1d1f") : "transparent",
      pointBorderWidth: 2,
      spanGaps: false,
    }];
    plot.hidden = false;
    chart = new window.Chart(get("analysis-chart"), {
      type: "line",
      data: { labels, datasets },
      options: {
        animation: false,
        maintainAspectRatio: false,
        interaction: { mode: "nearest", axis: "x", intersect: false },
        onClick: (_event, active) => {
          if (active.length) selectLap(firstLap + active[0].index);
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: ([item]) => "Lap " + item.label,
            label: ({ dataIndex }) => lapTime(times[dataIndex]),
          } },
        },
        scales: {
          x: {
            title: { display: true, text: "Lap", color: chartText },
            ticks: { color: chartText, maxTicksLimit: 16 },
            grid: { color: chartGrid },
          },
          y: {
            max: scale.max,
            title: { display: true, text: "Lap time", color: chartText },
            ticks: {
              color: chartText, maxTicksLimit: 9, includeBounds: scale.limit == null,
              callback: (value) => lapTime(scale.actualTime(value)),
            },
            grid: { color: chartGrid },
          },
        },
      },
    });
  }

  function setRange(nextRange) {
    range = nextRange;
    rangeLabel.hidden = clearRange.hidden = !range;
    rangeLabel.textContent = range ? "Stint · Laps " + range.start + "–" + range.end : "";
  }

  function renderResult() {
    chart?.destroy();
    chart = undefined;
    plot.hidden = true;
    const visible = [...laps.values()].filter((lap) =>
      !range || (lap.lap_number >= range.start && lap.lap_number <= range.end));
    const previous = Number(lapSelect.value);
    options(lapSelect, visible.map((lap) => [
      lap.lap_number, "Lap " + lap.lap_number + (lap.lap_duration == null ? "" : " · " + lapTime(lap.lap_duration)),
    ]));
    detail.hidden = !visible.length;
    const messages = [];
    const target = replayEvent?.lap_number ?? (replayEvent ? eventLap(laps, replayEvent.time) : undefined);
    if (replayEvent && !laps.has(target)) messages.push("No lap for this driver matches the race event.");
    replayEvent = undefined;
    if (!visible.length) {
      messages.push(range ? "No laps were recorded in this stint." : "No laps were recorded for this driver.");
    } else {
      const timed = visible.filter((lap) => lap.lap_duration != null);
      const quickest = timed.reduce((fastest, lap) =>
        !fastest || lap.lap_duration < fastest.lap_duration ? lap : fastest, null);
      const selected = laps.get(target) ?? visible.find((lap) => lap.lap_number === previous) ?? quickest ?? visible[0];
      selectLap(selected.lap_number);
      if (!quickest) messages.push("No full lap times are available. Select a lap to inspect its sectors.");
      else if (!window.Chart) messages.push("Chart.js could not be loaded. Lap details are still available.");
      else drawLapTimes();
    }
    if (stale) messages.push("Showing cached lap data.");
    showStatus(messages.join(" "));
  }

  async function open() {
    if (!session || !driver.value || loaded || pending) return;
    const controller = new AbortController();
    pending = controller;
    const { signal } = controller;
    showStatus("Loading lap times…");
    try {
      const data = await request(`/sessions/${session}/drivers/${driver.value}/laps`, signal);
      if (signal.aborted) return;
      laps = new Map(data.laps.map((lap) => [lap.lap_number, lap]));
      stale = data.stale;
      loaded = true;
      for (const lap of laps.values()) {
        if (lap.lap_duration != null && (!best || lap.lap_duration < best.lap_duration)) best = lap;
      }
      renderResult();
    } catch (error) {
      if (!signal.aborted) {
        resetResult();
        showStatus(error.message, true);
      }
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  driver.onchange = () => {
    replayEvent = undefined;
    setRange();
    resetResult();
    open();
  };
  lapSelect.onchange = () => selectLap(lapSelect.value);
  pace.onchange = allLaps.onchange = () => {
    if (chart) drawLapTimes();
  };
  retry.onclick = open;
  compareButton.onclick = () => compare(driver.value, Number(lapSelect.value));
  get("analysis-telemetry").onclick = () => openTelemetry(driver.value, Number(lapSelect.value));
  clearRange.onclick = () => {
    setRange();
    if (loaded) renderResult();
  };

  return {
    prepare(key, drivers, defaultDriver) {
      replayEvent = undefined;
      resetResult();
      setRange();
      pace.checked = true;
      allLaps.checked = false;
      session = key;
      options(driver, drivers.map((entry) => [
        entry.driver_number, [driverCode(entry), entry.driver?.full_name].filter(Boolean).join(" · "),
      ]));
      if (drivers.some((entry) => entry.driver_number === defaultDriver)) driver.value = String(defaultDriver);
    },
    focusStint(driverNumber, start, end) {
      replayEvent = undefined;
      resetResult();
      driver.value = driverNumber;
      setRange({ start, end });
    },
    hasDriver: (number) => Array.from(driver.options).some((option) => option.value === number),
    focusEvent(driverNumber, event) {
      resetResult();
      driver.value = driverNumber;
      setRange();
      replayEvent = event;
    },
    open,
  };
}
