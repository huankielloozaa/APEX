import { chartGrid, chartText, chartTone } from "./theme.js?v=1";
import { displaySpeed } from "./settings.js?v=2";

const plots = document.getElementById("telemetry-charts");
const retry = document.getElementById("telemetry-retry");
const status = document.getElementById("telemetry-status");
const modeNote = document.getElementById("telemetry-mode-note");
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

export function resetTelemetry() {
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

export function prepareTelemetry(sessionKey, lap) {
  if (!lap?.date_start) return;

  const driver = lap.driver?.name_acronym ?? "#" + lap.driver_number;
  document.getElementById("telemetry-caption").textContent =
    driver + " · Lap " + lap.lap_number;

  let loaded = false;
  async function load() {
    if (loaded || pending) return;
    const controller = new AbortController();
    pending = controller;
    retry.hidden = true;
    status.textContent = "Loading telemetry…";

    try {
      if (!window.Chart) {
        throw new Error("Chart.js could not be loaded.");
      }

      const path = `/api/v1/sessions/${sessionKey}/drivers/${lap.driver_number}/laps/${lap.lap_number}/speed`;
      const response = await fetch(path, { signal: controller.signal });
      if (!response.ok) throw new Error("Telemetry could not be loaded.");

      const data = await response.json();
      if (controller.signal.aborted) return;

      const showDrs = data.drs_applicable !== false;
      modeNote.hidden = showDrs;
      if (!data.points.length) {
        loaded = true;
        status.textContent = "No telemetry samples are available for this lap.";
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
      loaded = true;
      status.textContent = data.points.length + " samples"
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

  retry.onclick = load;
  return load;
}
