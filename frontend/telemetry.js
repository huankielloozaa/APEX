const plots = document.getElementById("telemetry-charts");
const retry = document.getElementById("telemetry-retry");
const status = document.getElementById("telemetry-status");
const charts = [];
const channels = [
  ["speed-chart", "speed_kmh", "Speed (km/h)", "#ff5555"],
  ["throttle-chart", "throttle_pct", "Throttle (%)", "#55d9a1"],
  ["brake-chart", "brake_raw", "Brake (source value)", "#ffbb55", { stepped: true }],
  ["rpm-chart", "rpm", "Engine speed (RPM)", "#9caaff"],
  ["gear-chart", "gear", "Gear", "#d77dff", { stepped: true, integerTicks: true }],
];
let pending;

function clearCharts() {
  for (const chart of charts) chart.destroy();
  charts.length = 0;
}

function highlightSample(index) {
  for (const chart of charts) {
    const active = index === undefined ? [] : [{ datasetIndex: 0, index }];
    chart.setActiveElements(active);
    chart.update("none");
  }
}

function createTrace(canvasId, points, field, label, colour, { stepped = false, integerTicks = false } = {}) {
  return new window.Chart(document.getElementById(canvasId), {
    type: "line",
    data: {
      datasets: [{
        label,
        data: points.map((point) => ({
          x: point.elapsed_seconds,
          y: point[field] ?? null,
        })),
        borderColor: colour,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 5,
        stepped,
      }],
    },
    options: {
      animation: false,
      maintainAspectRatio: false,
      color: "#b3bfce",
      plugins: { legend: { display: false } },
      interaction: { mode: "nearest", axis: "x", intersect: false },
      onHover: (_event, active) => highlightSample(active[0]?.index),
      scales: {
        x: {
          type: "linear",
          title: { display: true, text: "Elapsed time (s)" },
          grid: { color: "#252a35" },
        },
        y: {
          grid: { color: "#252a35" },
          ticks: integerTicks ? { precision: 0, stepSize: 1 } : {},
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
  plots.hidden = true;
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

      if (!data.points.length) {
        loaded = true;
        status.textContent = "No telemetry samples are available for this lap.";
        return;
      }

      plots.hidden = false;
      for (const [id, field, label, colour, options] of channels) {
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
