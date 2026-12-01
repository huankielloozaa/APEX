const panel = document.getElementById("speed-panel");
const button = document.getElementById("show-speed");
const status = document.getElementById("speed-status");
const canvas = document.getElementById("speed-chart");

let chart;
let pending;

export function resetSpeedTrace() {
  pending?.abort();
  chart?.destroy();
  chart = undefined;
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

      chart?.destroy();
      chart = undefined;
      if (!data.points.length) {
        status.textContent = "No speed samples are available for this lap.";
        return;
      }

      chart = new window.Chart(canvas, {
        type: "line",
        data: {
          datasets: [{
            label: "Speed",
            data: data.points.map((point) => ({
              x: point.elapsed_seconds,
              y: point.speed_kmh,
            })),
            borderColor: "#ff5555",
            borderWidth: 2,
            pointRadius: 0,
          }],
        },
        options: {
          maintainAspectRatio: false,
          interaction: { mode: "nearest", axis: "x", intersect: false },
          scales: {
            x: {
              type: "linear",
              title: { display: true, text: "Elapsed time (s)" },
            },
            y: {
              title: { display: true, text: "Speed (km/h)" },
            },
          },
        },
      });

      status.textContent = data.points.length + " samples"
        + (data.stale ? " · Cached data" : "");
    } catch (error) {
      if (!controller.signal.aborted) status.textContent = error.message;
    } finally {
      if (!controller.signal.aborted) button.disabled = false;
    }
  };
}