import { chartGrid, chartText, chartTone, tone } from "./theme.js";
const get = (id) => document.getElementById(id);
const paceColours = [chartTone("#ff6868", "#b72b39"), chartTone("#62ccff", "#00699d")];
const axisGutter = 72;
const compounds = new Map([
  ["SOFT", ["S", "soft", "Soft"]],
  ["MEDIUM", ["M", "medium", "Medium"]],
  ["HARD", ["H", "hard", "Hard"]],
  ["INTERMEDIATE", ["I", "intermediate", "Intermediate"]],
  ["WET", ["W", "wet", "Wet"]],
]);

function node(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

function lapTrack(className, lastLap) {
  const track = node("div", "tyre-track " + className);
  track.style.setProperty("--lap-count", lastLap);
  return track;
}

function lapTicks(lastLap) {
  const step = lastLap > 40 ? 10 : lastLap > 15 ? 5 : lastLap > 8 ? 2 : 1;
  const ticks = new Set([1, lastLap]);
  for (let lap = step; lap <= lastLap - Math.ceil(step / 2); lap += step) ticks.add(lap);
  return [...ticks].sort((a, b) => a - b);
}

function lapAxis(lastLap, ticks) {
  const axis = lapTrack("tyre-axis", lastLap);
  axis.setAttribute("aria-hidden", "true");
  for (const lap of ticks) {
    const tick = node("span", "", String(lap));
    tick.style.gridColumn = lap;
    axis.append(tick);
  }
  return axis;
}

function stintRow(entry, lastLap, ticks, index, inspect, hover) {
  const row = node("div", "tyre-row");
  const content = node("div", "tyre-row-content");
  const track = lapTrack("tyre-stints", lastLap);
  track.onpointermove = (event) => {
    const rect = track.getBoundingClientRect();
    hover(Math.max(1, Math.min(lastLap, Math.floor((event.clientX - rect.left) / rect.width * lastLap) + 1)));
  };
  track.onpointerleave = () => hover(null);
  const summary = node("div", "tyre-stint-summary");
  const laneEnds = [];
  for (const { lap_start: start, lap_end: end, compound } of entry.stints) {
    const [code, style, name] = compounds.get(compound) ?? ["?", "unknown", compound === "UNKNOWN" ? "Unknown" : compound];
    const range = start === end ? "Lap " + start : "Laps " + start + "–" + end;
    const count = end - start + 1;
    const label = name + " · " + range + " · " + count + (count === 1 ? " lap" : " laps");
    const bar = node("button", "tyre-stint tyre-" + style);
    bar.type = "button";
    bar.title = label;
    bar.setAttribute("aria-label", entry.code + " · " + label);
    bar.style.gridColumn = start + " / " + (end + 1);
    bar.append(
      node("span", "tyre-stint-label", name.toUpperCase() + " · " + count + (count === 1 ? " lap" : " laps")),
      node("span", "tyre-stint-short", code),
    );
    const freeLane = laneEnds.findIndex((previousEnd) => previousEnd < start);
    const lane = freeLane === -1 ? laneEnds.length : freeLane;
    laneEnds[lane] = end;
    bar.style.gridRow = lane + 1;
    bar.disabled = !entry.canInspect;
    bar.onclick = () => inspect(entry.number, start, end);
    track.append(bar);
    summary.append(node("span", "tyre-chip tyre-" + style, label));
  }
  for (const lap of ticks) {
    const line = node("span", "tyre-gridline");
    line.style.left = (lap - 0.5) / lastLap * 100 + "%";
    line.setAttribute("aria-hidden", "true");
    track.append(line);
  }
  const cursor = node("span", "tyre-track-cursor");
  cursor.setAttribute("aria-hidden", "true");
  track.append(cursor);
  content.append(track);
  if (entry.pits.length) {
    const pits = lapTrack("tyre-pit-track", lastLap);
    pits.setAttribute("aria-hidden", "true");
    const pitLanes = [];
    for (const lap of entry.pits) {
      const marker = node("span", "tyre-pit-marker");
      marker.title = "Pit visit on lap " + lap;
      marker.style.gridColumn = lap;
      const freeLane = pitLanes.findIndex((previous) => lap - previous >= 5);
      const lane = freeLane === -1 ? pitLanes.length : freeLane;
      pitLanes[lane] = lap;
      marker.style.gridRow = lane + 1;
      marker.append(node("span", "", "PIT " + lap));
      pits.append(marker);
    }
    content.append(pits);
    summary.append(node("span", "tyre-pit-summary", "Pit visits · Laps " + entry.pits.join(", ")));
  }
  content.append(summary);
  const driver = node("strong", "tyre-driver-code", entry.code);
  driver.dataset.paceSeries = String(index);
  row.append(driver, content);
  return row;
}

export function createTyreStrategy({ request, options, driverCode, lapTime, lapTimeScale, inspect }) {
  const first = get("tyre-first-driver");
  const second = get("tyre-second-driver");
  const controls = get("tyre-controls");
  const axes = get("tyre-timeline");
  const result = get("tyre-result");
  const status = get("tyre-status");
  const pitNote = get("tyre-pit-note");
  const retry = get("tyre-retry");
  const lapPicker = get("tyre-lap-picker");
  const pacePlot = get("tyre-pace-plot");
  const paceStatus = get("tyre-pace-status");
  const scaleNote = get("tyre-pace-scale");
  let session;
  let drivers;
  let defaultDriver;
  let pending;
  let loaded = false;
  let entries = new Map();
  let lastLap = 0;
  let chart;
  let pacePending;
  let paceByDriver = new Map();
  let hoverLap = null;
  let pinnedLap = null;
  let pitSelection;

  function showStatus(message = "", canRetry = false) {
    status.textContent = message;
    status.hidden = !message;
    retry.hidden = !canRetry;
  }

  function visibleDrivers() {
    return [entries.get(first.value), entries.get(second.value)].filter(Boolean);
  }

  function setHover(lap) {
    if (hoverLap === lap) return;
    hoverLap = lap;
    updateReadout();
  }

  function pinLap(lap) {
    pinnedLap = lap;
    hoverLap = null;
    lapPicker.value = lap == null ? "" : String(lap);
    updateReadout();
  }

  function activeLap() {
    return pinnedLap ?? hoverLap;
  }

  function updateReadout() {
    const lap = activeLap();
    axes.classList.toggle("tyre-has-cursor", lap != null);
    if (lap != null) axes.style.setProperty("--cursor-position", (lap - 0.5) / lastLap * 100 + "%");
    get("tyre-active-lap").textContent = lap == null ? "Choose a lap" : "Lap " + lap;
    get("tyre-active-lap").classList.toggle("tyre-pinned", pinnedLap != null);
    const cards = visibleDrivers().map((entry, index) => {
      const card = node("div", "tyre-readout-driver");
      const label = node("strong", "", entry.code);
      label.dataset.paceSeries = String(index);
      const duration = paceByDriver.get(entry.number)?.laps.get(lap);
      const stint = entry.stints.find((part) => part.lap_start <= lap && lap <= part.lap_end);
      let context = "—";
      if (lap != null) {
        context = stint ? (compounds.get(stint.compound)?.[2] ?? stint.compound) +
          " · Stint lap " + (lap - stint.lap_start + 1) : "No recorded stint";
      }
      if (entry.pits.includes(lap)) context += " · Pit visit";
      card.append(label, node("span", "tyre-readout-time", duration == null ? "—" : lapTime(duration)), node("small", "", context));
      return card;
    });
    get("tyre-readout").replaceChildren(...cards);
    chart?.draw();
  }

  function renderTimeline() {
    const ticks = lapTicks(lastLap);
    const scale = node("div", "tyre-row");
    scale.append(node("span", "tyre-axis-label", "LAP"), lapAxis(lastLap, ticks));
    const visible = visibleDrivers();
    axes.replaceChildren(scale, ...visible.map((entry, index) => stintRow(entry, lastLap, ticks, index, inspect, setHover)));
    options(lapPicker, [["", "Follow cursor"], ...Array.from({ length: lastLap }, (_, index) => [index + 1, "Lap " + (index + 1)])]);
    lapPicker.value = pinnedLap == null ? "" : String(pinnedLap);
    get("tyre-pit-legend").hidden = !visible.some((entry) => entry.pits.length);
    updateReadout();
  }

  function drawPace(visible) {
    const labels = Array.from({ length: lastLap }, (_, index) => String(index + 1));
    const series = visible.map((entry) => labels.map((lap) => paceByDriver.get(entry.number)?.laps.get(Number(lap)) ?? null));
    const durations = series.flat().filter((duration) => duration != null);
    if (!durations.length || !window.Chart) return;
    const scale = lapTimeScale(durations, true);
    scaleNote.hidden = scale.limit == null;
    scaleNote.textContent = scale.limit == null ? "" : "Scale compressed above " + lapTime(scale.limit);
    const ticks = lapTicks(lastLap);
    const crosshair = {
      id: "tyreSharedCursor",
      afterEvent(plot, { event, inChartArea, replay }) {
        if (replay) return;
        if (!inChartArea || event.type === "mouseout") {
          setHover(null);
          return;
        }
        const lap = plot.scales.x.getValueForPixel(event.x) + 1;
        if (event.type === "click") pinLap(pinnedLap === lap ? null : lap);
        else setHover(lap);
      },
      beforeDatasetsDraw(plot) {
        const { ctx, chartArea, scales } = plot;
        ctx.save();
        ctx.strokeStyle = chartGrid();
        ctx.beginPath();
        for (const lap of ticks) {
          const x = scales.x.getPixelForValue(lap - 1);
          ctx.moveTo(x, chartArea.top);
          ctx.lineTo(x, chartArea.bottom);
        }
        ctx.stroke();
        ctx.restore();
      },
      afterDatasetsDraw(plot) {
        const lap = activeLap();
        if (lap == null) return;
        const { ctx, chartArea, scales } = plot;
        const x = scales.x.getPixelForValue(lap - 1);
        ctx.save();
        ctx.strokeStyle = tone("#d4dde9", "#51515a");
        ctx.beginPath();
        ctx.moveTo(x, chartArea.top);
        ctx.lineTo(x, chartArea.bottom);
        ctx.stroke();
        ctx.restore();
      },
    };
    pacePlot.hidden = false;
    chart = new window.Chart(get("tyre-pace-chart"), {
      type: "line",
      plugins: [crosshair],
      data: { labels, datasets: series.map((times, index) => ({
        data: times.map((value) => value == null ? null : scale.plotTime(value)),
        borderColor: paceColours[index],
        pointBackgroundColor: paceColours[index],
        borderDash: index === 1 ? [6, 4] : [],
        borderWidth: 2,
        pointRadius: ({ dataIndex }) => times[dataIndex - 1] == null && times[dataIndex + 1] == null ? 3 : 0,
        spanGaps: false,
      })) },
      options: {
        animation: false, maintainAspectRatio: false,
        layout: { autoPadding: false, padding: { top: 8, bottom: 8 } },
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: {
          x: { type: "category", offset: true, display: false },
          y: {
            afterFit: (axis) => { axis.width = axisGutter; },
            max: scale.max,
            ticks: { color: chartText, maxTicksLimit: 7, includeBounds: scale.limit == null,
              callback: (value) => lapTime(scale.actualTime(value)) },
            grid: { color: chartGrid },
          },
        },
      },
    });
  }

  async function loadPace() {
    pacePending?.abort();
    chart?.destroy();
    chart = undefined;
    pacePlot.hidden = true;
    scaleNote.hidden = true;
    paceStatus.textContent = "Loading lap times…";
    paceStatus.hidden = false;
    const controller = new AbortController();
    pacePending = controller;
    const { signal } = controller;
    const visible = visibleDrivers();
    const results = await Promise.allSettled(visible.map(async (entry) => {
      if (paceByDriver.has(entry.number)) return paceByDriver.get(entry.number);
      const data = await request(`/sessions/${session}/drivers/${entry.number}/laps`, signal);
      return { laps: new Map(data.laps.map((lap) => [lap.lap_number, lap.lap_duration])), stale: data.stale };
    }));
    if (signal.aborted) return;
    pacePending = undefined;
    results.forEach((result, index) => {
      if (result.status !== "fulfilled") return;
      paceByDriver.set(visible[index].number, result.value);
      for (const lap of result.value.laps.keys()) lastLap = Math.max(lastLap, lap);
    });
    renderTimeline();
    const messages = [];
    if (!window.Chart) messages.push("Chart.js could not be loaded.");
    else {
      try {
        drawPace(visible);
      } catch {
        pacePlot.hidden = true;
        messages.push("The lap pace chart could not be drawn.");
      }
    }
    const missing = visible.filter((entry) => ![...(paceByDriver.get(entry.number)?.laps.values() ?? [])].some((time) => time != null));
    if (missing.length) messages.push("Lap times unavailable for " + missing.map((entry) => entry.code).join(", ") + ".");
    if (visible.some((entry) => paceByDriver.get(entry.number)?.stale)) messages.push("Showing cached lap data.");
    paceStatus.textContent = messages.join(" ");
    paceStatus.hidden = !messages.length;
  }

  function render() {
    hoverLap = null;
    renderTimeline();
    return loadPace();
  }

  function updateSecondDriver() {
    const previous = second.value;
    const otherDrivers = [...entries.values()].filter((entry) => entry.number !== first.value);
    options(second, [["", "None"], ...otherDrivers.map((entry) => [entry.number, entry.label])]);
    if (otherDrivers.some((entry) => entry.number === previous)) second.value = previous;
    second.disabled = !otherDrivers.length;
  }

  function applyPitSelection() {
    if (!pitSelection) return;
    const { driver, lap } = pitSelection;
    pitSelection = undefined;
    const entry = entries.get(driver);
    const stint = entry?.stints.find((part) => part.lap_start === lap + 1)
      ?? entry?.stints.find((part) => part.lap_start <= lap && lap <= part.lap_end);
    if (entry) {
      first.value = driver;
      updateSecondDriver();
    }
    pinnedLap = stint ? Math.max(lap, stint.lap_start) : null;
    pitNote.textContent = stint
      ? "Pit visit on lap " + lap + " · Showing stint laps " + stint.lap_start + "–" + stint.lap_end + "."
      : "No recorded stint matches this pit visit on lap " + lap + ".";
    pitNote.hidden = false;
    return true;
  }

  async function open() {
    if (!session || pending) return;
    if (loaded) {
      if (applyPitSelection() && entries.size) render();
      return;
    }
    const controller = new AbortController();
    pending = controller;
    const { signal } = controller;
    showStatus("Loading tyre stints…");
    try {
      const data = await request(`/sessions/${session}/tyres`, signal);
      if (signal.aborted) return;
      loaded = true;
      if (!data.stints.length) {
        applyPitSelection();
        showStatus("No tyre stints were recorded for this session.");
        return;
      }

      for (const stint of data.stints) {
        const number = String(stint.driver_number);
        const driver = drivers.get(number);
        if (!entries.has(number)) {
          const code = driverCode(driver ?? stint);
          const label = [code, driver?.driver?.full_name].filter(Boolean).join(" · ");
          entries.set(number, { number, code, label, stints: [], pits: [], canInspect: drivers.has(number) });
        }
        entries.get(number).stints.push(stint);
        lastLap = Math.max(lastLap, stint.lap_end);
      }
      for (const stop of data.pit_stops) {
        const entry = entries.get(String(stop.driver_number));
        if (!entry) continue;
        entry.pits.push(stop.lap_number);
        lastLap = Math.max(lastLap, stop.lap_number);
      }
      options(first, [...entries.values()].map(({ number, label }) => [number, label]));
      if (entries.has(defaultDriver)) first.value = defaultDriver;
      updateSecondDriver();
      applyPitSelection();
      controls.hidden = false;
      result.hidden = false;
      render();
      const messages = [];
      if (!data.pit_data_available) messages.push("Pit visit data could not be loaded.");
      if (data.stale) messages.push("Showing cached strategy data.");
      showStatus(messages.join(" "));
    } catch (error) {
      if (!signal.aborted) {
        entries = new Map();
        lastLap = 0;
        loaded = false;
        showStatus(error.message, true);
      }
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  first.onchange = () => {
    pitNote.hidden = true;
    updateSecondDriver();
    render();
  };
  second.onchange = render;
  lapPicker.onchange = () => pinLap(lapPicker.value ? Number(lapPicker.value) : null);
  retry.onclick = open;

  return {
    prepare(key, analysisDrivers, preferredDriver) {
      pitSelection = undefined;
      pitNote.hidden = true;
      pending?.abort();
      pending = undefined;
      pacePending?.abort();
      pacePending = undefined;
      chart?.destroy();
      chart = undefined;
      paceByDriver = new Map();
      hoverLap = pinnedLap = null;
      loaded = false;
      session = key;
      drivers = new Map(analysisDrivers.map((driver) => [String(driver.driver_number), driver]));
      defaultDriver = String(preferredDriver);
      entries = new Map();
      lastLap = 0;
      options(first, []);
      options(second, []);
      axes.replaceChildren();
      controls.hidden = true;
      result.hidden = true;
      showStatus();
    },
    focusPit(driver, lap) {
      pitNote.hidden = true;
      pitSelection = { driver, lap };
    },
    open,
  };
}
