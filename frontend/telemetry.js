import { chartGrid, chartText, chartTone } from "./theme.js";
import { displaySpeed } from "./settings.js";

const plots = document.getElementById("telemetry-charts");
const retry = document.getElementById("telemetry-retry");
const status = document.getElementById("telemetry-status");
const modeNote = document.getElementById("telemetry-mode-note");
const controls = document.getElementById("telemetry-controls");
const caption = document.getElementById("telemetry-caption");
const driverSelect = document.getElementById("telemetry-driver");
const lapSelect = document.getElementById("telemetry-lap");
const previous = document.getElementById("telemetry-prev");
const next = document.getElementById("telemetry-next");
const charts = [];
const drsLabels = ["Off", "Eligible", "On"];
const speedInk = {
  "#ff5555": "#b72b39", "#55d9a1": "#22734b", "#ffbb55": "#895200",
  "#9caaff": "#4c56a4", "#d77dff": "#8541a6", "#62ccff": "#00699d",
};
const channels = [
  ["speed-chart", "speed_kmh", "Speed", "#ff5555"],
  ["throttle-chart", "throttle_pct", "Throttle (%)", "#55d9a1"],
  ["brake-chart", "brake_raw", "Brake (source value)", "#ffbb55", { stepped: true }],
  ["rpm-chart", "rpm", "Engine speed (RPM)", "#9caaff"],
  ["gear-chart", "gear", "Gear", "#d77dff", { stepped: true, integerTicks: true }],
  ["drs-chart", "drs_state", "DRS", "#62ccff", { stepped: "before", stateLabels: drsLabels }],
];
let pending;
let speedUnit = "km/h";
let speedPoints;

function traceData(points, field) {
  return points.map((point) => ({
    x: point.elapsed_seconds,
    y: field === "speed_kmh" ? displaySpeed(point[field], speedUnit) : point[field] ?? null,
  }));
}

export function setTelemetrySpeedUnit(unit) {
  speedUnit = unit;
  document.getElementById("telemetry-speed-unit").textContent = unit;
  if (!charts.length) return;
  const chart = charts[0];
  chart.data.datasets[0].data = traceData(speedPoints, "speed_kmh");
  chart.options.scales.y.title.text = "Speed (" + unit + ")";
  chart.update("none");
}

function clearCharts() {
  for (const chart of charts) chart.destroy();
  charts.length = 0;
}

function highlightSample(index) {
  for (const chart of charts) {
    const active = chart.data.datasets[0].data[index]?.y == null ? [] : [{ datasetIndex: 0, index }];
    chart.setActiveElements(active);
    chart.update("none");
  }
}

function createTrace(canvasId, points, field, label, colour, options = {}) {
  const { stepped = false, integerTicks = false, stateLabels } = options;
  const isSpeed = field === "speed_kmh";
  const stateAxis = stateLabels && {
    min: 0,
    max: stateLabels.length - 1,
    ticks: { stepSize: 1, autoSkip: false, color: chartText, callback: (value) => stateLabels[value] },
  };
  return new window.Chart(document.getElementById(canvasId), {
    type: "line",
    data: {
      datasets: [{
        label,
        data: traceData(points, field),
        borderColor: chartTone(colour, speedInk[colour]),
        borderWidth: 2,
        pointRadius: stateLabels ? 1.5 : 0,
        pointHoverRadius: 5,
        stepped,
      }],
    },
    options: {
      animation: false,
      maintainAspectRatio: false,
      color: chartText,
      plugins: {
        legend: { display: false },
        tooltip: isSpeed || stateLabels ? {
          callbacks: { label: ({ parsed }) => label + ": " + (
            isSpeed ? parsed.y.toFixed(1) + " " + speedUnit : stateLabels[parsed.y]
          ) },
        } : {},
      },
      interaction: { mode: "nearest", axis: "x", intersect: false },
      onHover: (_event, active) => highlightSample(active[0]?.index),
      scales: {
        x: {
          type: "linear",
          title: { display: true, text: "Elapsed time (s)", color: chartText },
          grid: { color: chartGrid },
        },
        y: {
          title: { display: isSpeed, text: isSpeed ? "Speed (" + speedUnit + ")" : "", color: chartText },
          grid: { color: chartGrid },
          ticks: { color: chartText, ...(integerTicks ? { precision: 0, stepSize: 1 } : {}) },
          ...stateAxis,
        },
      },
    },
  });
}

for (const [id] of channels) {
  document.getElementById(id).addEventListener("mouseleave", () => highlightSample());
}

function clearSelection() {
  pending?.abort();
  pending = undefined;
  clearCharts();
  speedPoints = undefined;
  plots.hidden = true;
  modeNote.hidden = true;
  retry.hidden = true;
  retry.onclick = null;
  status.textContent = "";
}

export function resetTelemetry() {
  clearSelection();
  controls.hidden = true;
  caption.textContent = "";
  driverSelect.onchange = lapSelect.onchange = previous.onclick = next.onclick = null;
}

export function prepareTelemetry(sessionKey, entries, fastestLap, { request, options, lapTime, linked, onSelection, onMissing }) {
  if (!entries.length) return;

  const byDriver = new Map(entries.map((entry) => [String(entry.driver_number), entry]));
  const sessionBestDriver = String(fastestLap?.driver_number);
  const driverName = (entry) => entry.driver?.name_acronym ?? "#" + entry.driver_number;
  let laps = [];
  let opened = false;
  let requestedLap = linked?.lap;
  options(driverSelect, entries.map((entry) => [
    entry.driver_number, [driverName(entry), entry.driver?.full_name].filter(Boolean).join(" · "),
  ]));
  if (byDriver.has(sessionBestDriver)) driverSelect.value = sessionBestDriver;
  if (linked?.driver) {
    if (byDriver.has(linked.driver)) driverSelect.value = linked.driver;
    else {
      requestedLap = undefined;
      onMissing("The telemetry driver from the link is unavailable.");
    }
  }
  options(lapSelect, []);
  previous.disabled = next.disabled = true;
  controls.hidden = false;

  async function loadLap() {
    const index = laps.findIndex((lap) => String(lap.lap_number) === lapSelect.value);
    if (index < 0) return;
    clearSelection();
    const lap = laps[index];
    onSelection();
    const driver = byDriver.get(driverSelect.value);
    previous.disabled = index === 0;
    next.disabled = index === laps.length - 1;
    caption.textContent = driverName(driver) + " · Lap " + lap.lap_number;
    const controller = new AbortController();
    pending = controller;
    retry.onclick = loadLap;
    status.textContent = "Loading telemetry…";

    try {
      if (!window.Chart) {
        throw new Error("Chart.js could not be loaded.");
      }

      const path = `/sessions/${sessionKey}/drivers/${driver.driver_number}/laps/${lap.lap_number}/speed`;
      const data = await request(path, controller.signal);
      if (controller.signal.aborted) return;

      const showDrs = data.drs_applicable !== false;
      modeNote.hidden = showDrs;
      if (!data.points.length) {
        status.textContent = data.timing_unavailable
          ? "The time window could not be determined for this lap."
          : "No telemetry samples are available for this lap.";
        return;
      }

      const hasDrs = showDrs && data.points.some((point) => point.drs_state != null);
      document.getElementById("drs-trace").hidden = !showDrs;
      document.getElementById("drs-plot").hidden = !hasDrs;
      document.getElementById("drs-empty").hidden = hasDrs;
      plots.hidden = false;
      speedPoints = data.points;
      for (const [id, field, label, colour, options] of channels) {
        if (field === "drs_state" && !hasDrs) continue;
        charts.push(createTrace(id, data.points, field, label, colour, options));
      }
      status.textContent = data.points.length + " samples"
        + (data.timing_estimated ? " · Lap timing estimated" : "")
        + (data.stale ? " · Cached data" : "");
    } catch (error) {
      if (!controller.signal.aborted) {
        clearCharts();
        plots.hidden = true;
        status.textContent = error.message;
        retry.hidden = false;
      }
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  async function loadLaps() {
    clearSelection();
    laps = [];
    caption.textContent = "";
    options(lapSelect, []);
    previous.disabled = next.disabled = true;
    const driver = driverSelect.value;
    const controller = new AbortController();
    pending = controller;
    retry.onclick = loadLaps;
    status.textContent = "Loading laps…";
    try {
      const data = await request(`/sessions/${sessionKey}/drivers/${driver}/laps`, controller.signal);
      if (controller.signal.aborted) return;
      laps = data.laps;
      if (!laps.length) {
        requestedLap = undefined;
        onSelection();
        status.textContent = "No laps are available for this driver.";
        return;
      }
      const sessionBest = driver === sessionBestDriver
        ? laps.find((lap) => lap.lap_number === fastestLap.lap_number)
        : undefined;
      const fastest = laps.reduce((best, lap) => (
        lap.lap_duration != null && (!best || lap.lap_duration < best.lap_duration) ? lap : best
      ), undefined);
      options(lapSelect, laps.map((lap) => [
        lap.lap_number,
        "Lap " + lap.lap_number + " · " + (lap.lap_duration == null ? "Time unavailable" : lapTime(lap.lap_duration))
          + (lap === sessionBest ? " · Session fastest" : ""),
      ]));
      const requested = laps.find((lap) => String(lap.lap_number) === requestedLap);
      if (requestedLap && !requested) onMissing("The telemetry lap from the link is unavailable. Showing an available lap.");
      requestedLap = undefined;
      lapSelect.value = String((requested ?? sessionBest ?? fastest ?? laps[0]).lap_number);
      await loadLap();
    } catch (error) {
      if (!controller.signal.aborted) {
        status.textContent = error.message;
        retry.hidden = false;
      }
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  function step(offset) {
    const index = laps.findIndex((lap) => String(lap.lap_number) === lapSelect.value);
    const lap = laps[index + offset];
    if (index < 0 || !lap) return;
    lapSelect.value = String(lap.lap_number);
    loadLap();
  }

  driverSelect.onchange = () => {
    requestedLap = undefined;
    const loading = loadLaps();
    onSelection();
    return loading;
  };
  lapSelect.onchange = loadLap;
  previous.onclick = () => step(-1);
  next.onclick = () => step(1);
  return {
    focusLap(driverNumber, lapNumber) {
      if (!byDriver.has(driverNumber)) return;
      const sameDriver = driverSelect.value === driverNumber;
      const existing = sameDriver && laps.find((lap) => lap.lap_number === lapNumber);
      if (existing && lapSelect.value === String(lapNumber)) return;
      if (existing) {
        lapSelect.value = String(lapNumber);
        return loadLap();
      }
      driverSelect.value = driverNumber;
      requestedLap = String(lapNumber);
      opened = true;
      return loadLaps();
    },
    open() {
      if (opened) return;
      opened = true;
      return loadLaps();
    },
    selection: () => ({ driver: driverSelect.value, lap: lapSelect.value || requestedLap }),
  };
}
