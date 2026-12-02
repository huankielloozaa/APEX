const get = (id) => document.getElementById(id);
const muted = "#b3bfce";
const grid = "#252a35";
const colours = ["#ff6868", "#62ccff"];
const distanceFormat = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
const speedDifference = new Intl.NumberFormat("en-GB", {
  minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero",
});

export function speedByDistance(points) {
  let distance = 0;
  let previousTime = 0;
  let previousSpeed;
  const trace = [];
  for (const { elapsed_seconds: time, speed_kmh: speed } of points) {
    if (!Number.isFinite(time) || time < previousTime || !Number.isFinite(speed) || speed < 0) continue;
    // Trapezoidal integration, using the first speed from the lap start to the first sample.
    distance += ((previousSpeed ?? speed) + speed) / 2 / 3.6 * (time - previousTime);
    trace.push({ x: distance, y: speed, time });
    previousTime = time;
    previousSpeed = speed;
  }
  return trace;
}

function valueAt(trace, distance, field) {
  const index = trace.findIndex((point) => point.x >= distance);
  if (index === -1) return null;
  const next = trace[index];
  if (next.x === distance) return next[field];
  if (index === 0) return null;
  const previous = trace[index - 1];
  const fraction = (distance - previous.x) / (next.x - previous.x);
  return previous[field] + (next[field] - previous[field]) * fraction;
}

function timeDelta([first, second], distance) {
  const firstTime = valueAt(first, distance, "time");
  const secondTime = valueAt(second, distance, "time");
  return firstTime == null || secondTime == null ? null : firstTime - secondTime;
}

function deltaTrace(traces) {
  const distances = [...new Set(traces.flatMap((trace) => trace.map(({ x }) => x)))].sort((a, b) => a - b);
  return distances.map((x) => ({ x, y: timeDelta(traces, x) })).filter(({ y }) => y != null);
}

function leadText(delta, drivers, verb, equalText) {
  const milliseconds = Math.round(Math.abs(delta) * 1000);
  if (milliseconds === 0) return equalText;
  return drivers[delta < 0 ? 0 : 1] + " " + verb + " " + (milliseconds / 1000).toFixed(3) + " s";
}

export function renderComparison(traces, laps) {
  const charts = [];
  const drivers = laps.map(({ code }) => code);
  const delta = deltaTrace(traces);
  const maxDistance = Math.max(...traces.map((trace) => trace.at(-1).x));
  const [first, second] = laps;
  get("comparison-first-time").textContent = first.code + " · " + first.timeLabel;
  get("comparison-second-time").textContent = second.code + " · " + second.timeLabel;
  get("comparison-first-lap").textContent = "Lap " + first.number;
  get("comparison-second-lap").textContent = "Lap " + second.number;
  get("comparison-official-gap").textContent = leadText(
    first.duration - second.duration, drivers, "faster by", "Equal recorded times",
  );
  get("comparison-first-speed-label").textContent = first.code + " speed";
  get("comparison-second-speed-label").textContent = second.code + " speed";
  get("comparison-speed-gap-label").textContent = first.code + " − " + second.code;
  get("comparison-delta-plot").hidden = delta.length < 2;
  get("comparison-delta-empty").hidden = delta.length >= 2;

  let cursor = null;
  let pinned = false;
  const clear = get("comparison-clear-cursor");
  function updateReadout() {
    const speeds = traces.map((trace) => cursor == null ? null : valueAt(trace, cursor, "y"));
    const estimatedDelta = cursor == null ? null : timeDelta(traces, cursor);
    const speedText = (speed) => speed == null ? "—" : speed.toFixed(1) + " km/h";
    get("comparison-distance").textContent = cursor == null ? "—" : distanceFormat.format(cursor) + " m";
    get("comparison-first-speed").textContent = speedText(speeds[0]);
    get("comparison-second-speed").textContent = speedText(speeds[1]);
    get("comparison-speed-gap").textContent = speeds.some((speed) => speed == null)
      ? "—" : speedDifference.format(speeds[0] - speeds[1]) + " km/h";
    get("comparison-time-gap").textContent = estimatedDelta == null
      ? "—" : leadText(estimatedDelta, drivers, "ahead by", "Level");
    clear.disabled = !pinned;
  }

  function redraw() {
    updateReadout();
    for (const chart of charts) chart.draw();
  }

  const crosshair = {
    id: "comparisonCrosshair",
    afterEvent(chart, { event, inChartArea, replay }) {
      if (replay) return;
      if (!inChartArea || event.type === "mouseout") {
        if (pinned || cursor == null) return;
        cursor = null;
      } else {
        if (pinned && event.type !== "click") return;
        if (event.type === "click") pinned = !pinned;
        cursor = Math.max(0, Math.min(maxDistance, chart.scales.x.getValueForPixel(event.x)));
      }
      redraw();
    },
    afterDatasetsDraw(chart) {
      if (cursor == null) return;
      const { ctx, chartArea } = chart;
      const x = chart.scales.x.getPixelForValue(cursor);
      ctx.save();
      ctx.strokeStyle = pinned ? "#edf0f6" : "#b3bfce";
      ctx.setLineDash(pinned ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top);
      ctx.lineTo(x, chartArea.bottom);
      ctx.stroke();
      ctx.restore();
    },
  };

  function chart(id, datasets, yTitle, showDistance, showZero = false) {
    return new window.Chart(get(id), {
      type: "line",
      data: { datasets },
      plugins: [crosshair],
      options: {
        animation: false,
        maintainAspectRatio: false,
        layout: { padding: { right: 12 } },
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: {
          x: {
            type: "linear", min: 0, max: maxDistance,
            title: { display: showDistance, text: "Estimated lap distance (m)", color: muted },
            ticks: { display: showDistance, align: "inner", color: muted },
            grid: { color: grid },
          },
          y: {
            afterFit: (scale) => { scale.width = 64; },
            title: { display: true, text: yTitle, color: muted },
            ticks: { color: muted },
            grid: { color: ({ tick }) => showZero && tick?.value === 0 ? "#8996ab" : grid },
            beginAtZero: showZero,
          },
        },
      },
    });
  }

  updateReadout();
  try {
    charts.push(chart("comparison-chart", traces.map((data, index) => ({
      data, borderColor: colours[index], borderDash: index === 0 ? [] : [7, 4],
      borderWidth: 2, pointRadius: 0,
    })), "Speed (km/h)", delta.length < 2));
    if (delta.length >= 2) {
      charts.push(chart("comparison-delta-chart", [{
        data: delta, borderColor: "#c5a6ff", borderWidth: 2, pointRadius: 0, fill: "origin",
        backgroundColor: "#c5a6ff20",
      }], "First − second (s)", true, true));
    }
  } catch (error) {
    for (const plot of charts) plot.destroy();
    throw error;
  }
  clear.onclick = () => {
    pinned = false;
    cursor = null;
    redraw();
  };
  return () => {
    clear.onclick = null;
    for (const plot of charts) plot.destroy();
  };
}
