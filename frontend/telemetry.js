const panel = document.getElementById("speed-panel");
const button = document.getElementById("show-speed");
const status = document.getElementById("speed-status");
const charts = [];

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
        stepped: stepped || field === "brake_raw",
      }],
    },
    options: {
      animation: false,
      maintainAspectRatio: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      onHover: (_event, active) => highlightSample(active[0]?.index),
      scales: {
        x: {
          type: "linear",
          title: { display: true, text: "Elapsed time (s)" },
        },
        y: {
          title: { display: true, text: label },
          ticks: integerTicks ? { precision: 0, stepSize: 1 } : {},
        },
      },
    },
  });
}

for (const id of ["speed-chart", "throttle-chart", "brake-chart", "rpm-chart", "gear-chart"]) {
  document.getElementById(id).addEventListener("mouseleave", () => highlightSample());
}
let pending;

export function resetSpeedTrace() {
  pending?.abort();
  clearCharts();
  button.onclick = null;
  button.disabled = false;
  status.textContent = "";
  panel.hidden = true;
}

export function prepareSpeedTrace(sessionKey, lap) {
  if (!lap?.date_start) return;

  const driver = lap.driver?.name_acronym ?? "#" + lap.driver_number;
  document.getElementById("speed-caption").textContent =
    driver + " · Lap " + lap.lap_number;
  panel.hidden = false;

  button.onclick = async () => {
    const controller = new AbortController();
    pending = controller;
    button.disabled = true;
    status.textContent = "Loading speed samples…";

    try {
      if (!window.Chart) {
        throw new Error("Chart.js could not be loaded.");
      }

      const path = `/api/v1/sessions/${sessionKey}/drivers/${lap.driver_number}/laps/${lap.lap_number}/speed`;
      const response = await fetch(path, { signal: controller.signal });
      if (!response.ok) throw new Error("Speed samples could not be loaded.");

      const data = await response.json();
      if (controller.signal.aborted) return;

      clearCharts();
      if (!data.points.length) {
        status.textContent = "No speed samples are available for this lap.";
        return;
      }

      charts.push(
        createTrace("speed-chart", data.points, "speed_kmh", "Speed (km/h)", "#ff5555"),
        createTrace("throttle-chart", data.points, "throttle_pct", "Throttle (%)", "#55d9a1"),
        createTrace("brake-chart", data.points, "brake_raw", "Brake (source value)", "#ffbb55"),
        createTrace("rpm-chart", data.points, "rpm", "Engine speed (RPM)", "#9caaff"),
        createTrace("gear-chart", data.points, "gear", "Gear", "#d77dff", {
          stepped: true,
          integerTicks: true,
        }),
      );
      status.textContent = data.points.length + " samples"
        + (data.stale ? " · Cached data" : "");
    } catch (error) {
      if (!controller.signal.aborted) status.textContent = error.message;
    } finally {
      if (!controller.signal.aborted) button.disabled = false;
    }
  };
}
