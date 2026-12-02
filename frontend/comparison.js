import { chartGrid, chartText, chartTone, tone } from "./theme.js?v=1";
import { displaySpeed } from "./settings.js?v=2";

const get = (id) => document.getElementById(id);
const colours = [chartTone("#ff6868", "#b72b39"), chartTone("#62ccff", "#00699d")];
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

function bindRangeSelection(chart, signal, { preview, zoom, pin }) {
  const { canvas } = chart;
  const dragThreshold = 6;
  let pointer;

  function position(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * chart.width / rect.width,
      y: (event.clientY - rect.top) * chart.height / rect.height,
    };
  }

  function inside({ x, y }) {
    const { left, right, top, bottom } = chart.chartArea;
    return x >= left && x <= right && y >= top && y <= bottom;
  }

  function distance(x) {
    const { left, right } = chart.chartArea;
    return chart.scales.x.getValueForPixel(Math.max(left, Math.min(right, x)));
  }

  function selection(x) {
    if (Math.abs(x - pointer.x) < dragThreshold) return null;
    const end = distance(x);
    return [Math.min(pointer.distance, end), Math.max(pointer.distance, end)];
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (pointer || !event.isPrimary || event.button !== 0) return;
    const point = position(event);
    if (!inside(point)) return;
    pointer = { ...point, id: event.pointerId, distance: distance(point.x), moved: false };
    canvas.setPointerCapture(event.pointerId);
  }, { signal });

  canvas.addEventListener("pointermove", (event) => {
    if (pointer?.id !== event.pointerId) return;
    const point = position(event);
    pointer.moved ||= Math.hypot(point.x - pointer.x, point.y - pointer.y) >= dragThreshold;
    preview(selection(point.x));
  }, { signal });

  canvas.addEventListener("pointerup", (event) => {
    if (pointer?.id !== event.pointerId) return;
    const point = position(event);
    const range = selection(point.x);
    const click = !pointer.moved && Math.hypot(point.x - pointer.x, point.y - pointer.y) < dragThreshold;
    pointer = undefined;
    preview(null);
    if (range && range[1] > range[0]) zoom(range);
    else if (click && inside(point)) pin(distance(point.x));
  }, { signal });

  function cancel(event) {
    if (pointer?.id !== event.pointerId) return;
    pointer = undefined;
    preview(null);
  }
  canvas.addEventListener("pointercancel", cancel, { signal });
  canvas.addEventListener("lostpointercapture", cancel, { signal });
}

export function renderComparison(traces, laps, speedUnit) {
  const charts = [];
  const drivers = laps.map(({ code }) => code);
  const delta = deltaTrace(traces);
  const maxDistance = Math.max(...traces.map((trace) => trace.at(-1).x));
  const [first, second] = laps;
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
  const fullRange = [0, maxDistance];
  let visibleRange = fullRange;
  let previewRange = null;
  const listeners = new AbortController();
  const clear = get("comparison-clear-cursor");
  const resetZoom = get("comparison-reset-zoom");
  const zoomStatus = get("comparison-zoom-status");
  const speedTitle = () => "Speed (" + speedUnit + ")";
  const speedTrace = (trace) => trace.map(({ x, y }) => ({ x, y: displaySpeed(y, speedUnit) }));
  get("comparison-speed-unit").textContent = speedUnit;
  function updateReadout() {
    const speeds = traces.map((trace) => cursor == null ? null : valueAt(trace, cursor, "y"));
    const estimatedDelta = cursor == null ? null : timeDelta(traces, cursor);
    const speedText = (speed) => speed == null ? "—" : displaySpeed(speed, speedUnit).toFixed(1) + " " + speedUnit;
    get("comparison-distance").textContent = cursor == null ? "—" : distanceFormat.format(cursor) + " m";
    get("comparison-first-speed").textContent = speedText(speeds[0]);
    get("comparison-second-speed").textContent = speedText(speeds[1]);
    get("comparison-speed-gap").textContent = speeds.some((speed) => speed == null)
      ? "—" : speedDifference.format(displaySpeed(speeds[0] - speeds[1], speedUnit)) + " " + speedUnit;
    get("comparison-time-gap").textContent = estimatedDelta == null
      ? "—" : leadText(estimatedDelta, drivers, "ahead by", "Level");
    clear.disabled = !pinned;
  }

  function redraw() {
    updateReadout();
    for (const chart of charts) chart.draw();
  }

  function zoom(range) {
    visibleRange = range;
    const [min, max] = range;
    if (!pinned || cursor < min || cursor > max) {
      cursor = null;
      pinned = false;
    }
    resetZoom.disabled = range === fullRange;
    zoomStatus.textContent = range === fullRange ? "" :
      distanceFormat.format(min) + "–" + distanceFormat.format(max) + " m";
    updateReadout();
    for (const plot of charts) {
      plot.options.scales.x.min = min;
      plot.options.scales.x.max = max;
      plot.update("none");
    }
  }

  const crosshair = {
    id: "comparisonCrosshair",
    afterEvent(chart, { event, inChartArea, replay }) {
      if (replay || previewRange || pinned || event.type === "click") return;
      if (!inChartArea || event.type === "mouseout") {
        if (cursor == null) return;
        cursor = null;
      } else {
        const [min, max] = visibleRange;
        cursor = Math.max(min, Math.min(max, chart.scales.x.getValueForPixel(event.x)));
      }
      redraw();
    },
    afterDatasetsDraw(chart) {
      const { ctx, chartArea } = chart;
      if (previewRange) {
        const [left, right] = previewRange.map((distance) => chart.scales.x.getPixelForValue(distance));
        ctx.save();
        ctx.fillStyle = tone("#62ccff30", "#00699d26");
        ctx.fillRect(left, chartArea.top, right - left, chartArea.bottom - chartArea.top);
        ctx.restore();
        return;
      }
      if (cursor == null) return;
      const x = chart.scales.x.getPixelForValue(cursor);
      ctx.save();
      ctx.strokeStyle = pinned ? tone("#edf0f6", "#1d1d1f") : chartText();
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
            title: { display: showDistance, text: "Estimated lap distance (m)", color: chartText },
            ticks: { display: showDistance, align: "inner", color: chartText },
            grid: { color: chartGrid },
          },
          y: {
            afterFit: (scale) => { scale.width = 64; },
            title: { display: true, text: yTitle, color: chartText },
            ticks: { color: chartText },
            grid: { color: ({ tick }) => showZero && tick?.value === 0 ? tone("#8996ab", "#8b8b95") : chartGrid() },
            beginAtZero: showZero,
          },
        },
      },
    });
  }

  updateReadout();
  resetZoom.disabled = true;
  zoomStatus.textContent = "";
  try {
    charts.push(chart("comparison-chart", traces.map((trace, index) => ({
      data: speedTrace(trace), borderColor: colours[index], borderDash: index === 0 ? [] : [7, 4],
      borderWidth: 2, pointRadius: 0,
    })), speedTitle(), delta.length < 2));
    if (delta.length >= 2) {
      charts.push(chart("comparison-delta-chart", [{
        data: delta, borderColor: chartTone("#c5a6ff", "#714bb2"), borderWidth: 2, pointRadius: 0, fill: "origin",
        backgroundColor: chartTone("#c5a6ff20", "#714bb220"),
      }], "First − second (s)", true, true));
    }
    for (const plot of charts) {
      bindRangeSelection(plot, listeners.signal, {
        preview(range) {
          if (!range && !previewRange) return;
          previewRange = range;
          for (const chart of charts) chart.draw();
        },
        zoom,
        pin(distance) {
          cursor = distance;
          pinned = !pinned;
          redraw();
        },
      });
    }
  } catch (error) {
    listeners.abort();
    for (const plot of charts) plot.destroy();
    throw error;
  }
  clear.onclick = () => {
    pinned = false;
    cursor = null;
    redraw();
  };
  resetZoom.onclick = () => zoom(fullRange);
  return {
    setSpeedUnit(unit) {
      speedUnit = unit;
      const speedChart = charts[0];
      speedChart.data.datasets.forEach((dataset, index) => { dataset.data = speedTrace(traces[index]); });
      speedChart.options.scales.y.title.text = speedTitle();
      get("comparison-speed-unit").textContent = unit;
      updateReadout();
      speedChart.update("none");
    },
    destroy() {
      listeners.abort();
      clear.onclick = null;
      resetZoom.onclick = null;
      for (const plot of charts) plot.destroy();
    },
  };
}
