const get = (id) => document.getElementById(id);
const dash = "—";
const muted = "#b3bfce";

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

function showSectorDelta(element, duration, reference) {
  const ms = duration == null || reference == null ? null : Math.round((duration - reference) * 1000);
  const sign = ms < 0 ? "−" : ms > 0 ? "+" : "";
  element.textContent = ms == null ? dash : sign + (Math.abs(ms) / 1000).toFixed(3) + " s";
  element.dataset.direction = ms < 0 ? "faster" : ms > 0 ? "slower" : "neutral";
}

export function createLapAnalysis({ request, options, lapTime, driverCode, canCompare, compare }) {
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
  let session;
  let pending;
  let loaded = false;
  let chart;
  let laps = new Map();
  let best;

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
    const lastLap = Math.max(...laps.keys());
    const labels = Array.from({ length: lastLap }, (_, index) => String(index + 1));
    const times = labels.map((label) => laps.get(Number(label))?.lap_duration ?? null);
    const recordedTimes = times.filter((time) => time != null);
    const longest = Math.max(...recordedTimes);
    const limit = pace.checked ? paceLimit(recordedTimes) : null;
    // Keep the typical band linear and compress only the slower range above it.
    const typicalRange = limit == null ? 0 : limit - best.lap_duration;
    const factor = limit == null ? 1 : Math.min(1, typicalRange * 0.25 / (longest - limit));
    const compress = factor < 1;
    const plotTime = (time) => compress && time > limit ? limit + (time - limit) * factor : time;
    const actualTime = (value) => compress && value > limit ? limit + (value - limit) / factor : value;
    scaleNote.hidden = !compress;
    scaleNote.textContent = compress ? "Scale compressed above " + lapTime(limit) : "";
    const lapIsBest = (index) => index + 1 === best.lap_number;
    const lapIsSelected = (index) => index + 1 === Number(lapSelect.value);
    const datasets = [{
      data: times.map((time) => time == null ? null : plotTime(time)),
      borderColor: "#62ccff",
      borderWidth: 2,
      pointRadius: ({ dataIndex }) => {
        if (lapIsSelected(dataIndex) || lapIsBest(dataIndex)) return 5;
        return times[dataIndex - 1] == null && times[dataIndex + 1] == null ? 3 : 0;
      },
      pointHoverRadius: 5,
      pointBackgroundColor: ({ dataIndex }) => lapIsBest(dataIndex) ? "#ffcc66" : "#62ccff",
      pointBorderColor: ({ dataIndex }) => lapIsSelected(dataIndex) ? "#edf0f6" : "transparent",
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
          if (active.length) selectLap(active[0].index + 1);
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
            title: { display: true, text: "Lap", color: muted },
            ticks: { color: muted, maxTicksLimit: 16 },
            grid: { color: "#252a35" },
          },
          y: {
            max: compress ? plotTime(longest) + typicalRange * 0.04 : undefined,
            title: { display: true, text: "Lap time", color: muted },
            ticks: {
              color: muted, maxTicksLimit: 9, includeBounds: !compress,
              callback: (value) => lapTime(actualTime(value)),
            },
            grid: { color: "#252a35" },
          },
        },
      },
    });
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
      loaded = true;
      if (!laps.size) {
        showStatus("No laps were recorded for this driver.");
        return;
      }

      for (const lap of laps.values()) {
        if (lap.lap_duration != null && (!best || lap.lap_duration < best.lap_duration)) best = lap;
      }
      options(lapSelect, data.laps.map((lap) => [
        lap.lap_number, "Lap " + lap.lap_number + (lap.lap_duration == null ? "" : " · " + lapTime(lap.lap_duration)),
      ]));
      detail.hidden = false;
      selectLap(best?.lap_number ?? data.laps[0].lap_number);
      if (best && window.Chart) drawLapTimes();
      const messages = [];
      if (!best) messages.push("No full lap times are available. Select a lap to inspect its sectors.");
      else if (!window.Chart) messages.push("Chart.js could not be loaded. Lap details are still available.");
      if (data.stale) messages.push("Showing cached lap data.");
      showStatus(messages.join(" "));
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
    resetResult();
    open();
  };
  lapSelect.onchange = () => selectLap(lapSelect.value);
  pace.onchange = allLaps.onchange = () => {
    if (chart) drawLapTimes();
  };
  retry.onclick = open;
  compareButton.onclick = () => compare(driver.value, Number(lapSelect.value));

  return {
    prepare(key, drivers, defaultDriver) {
      resetResult();
      pace.checked = true;
      allLaps.checked = false;
      session = key;
      options(driver, drivers.map((entry) => [
        entry.driver_number, [driverCode(entry), entry.driver?.full_name].filter(Boolean).join(" · "),
      ]));
      if (drivers.some((entry) => entry.driver_number === defaultDriver)) driver.value = String(defaultDriver);
    },
    open,
  };
}
