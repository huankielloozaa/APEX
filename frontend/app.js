import { tone } from "./theme.js";
import { prepareTelemetry, resetTelemetry, setTelemetrySpeedUnit } from "./telemetry.js";
import { renderComparison, speedByDistance } from "./comparison.js";
import { createLapAnalysis, lapTimeScale } from "./lap-analysis.js";
import { createTyreStrategy } from "./tyre-strategy.js";
import { createRaceReplay } from "./replay.js";
import { createChampionship } from "./championship.js";
import { createSettings } from "./settings.js";
const get = (id) => document.getElementById(id);
const season = get("season");
const meeting = get("meeting");
const session = get("session");
const button = get("load");
const overviewView = get("overview-view");
const telemetryView = get("telemetry-view");
const comparisonView = get("comparison-view");
const analysisView = get("analysis-view");
const tyreView = get("tyre-view");
const replayView = get("replay-view");
const championshipView = get("championship-view");
const settingsView = get("settings-view");
const workspaceMenu = get("workspace-menu");
const dash = "—";
let events = [];
let pending;
let catalogueStale = false;
let telemetry;
let activeView = overviewView;
let overviewCircuit;
let sessionLoaded = false;

const views = [
  [overviewView, "session-overview", "Session Overview",
    "Explore timing, classification and conditions from historical Formula 1 sessions."],
  [telemetryView, "telemetry-panel", "Lap Telemetry",
    "Choose a driver and lap. Hover over a chart to highlight the same sample across all channels."],
  [replayView, "replay-panel", "Race Replay",
    "Follow recorded race positions lap by lap."],
  [comparisonView, "comparison-panel", "Driver Comparison",
    "Choose a timed lap for each driver. Distance is estimated from speed samples."],
  [analysisView, "analysis-panel", "Lap Analysis",
    "Follow a driver’s pace through the session and inspect individual laps."],
  [tyreView, "tyre-panel", "Tyre Strategy",
    "Compare tyre stints, pit visits and pace on the same lap axis."],
  [championshipView, "championship-panel", "Championship",
    "See the drivers’ and constructors’ standings after any completed Grand Prix."],
  [settingsView, "settings-panel", "Settings",
    "Customize appearance, speed units and replay. Preferences are stored in this browser."],
];
const viewKeys = new Map(views.map(([control]) => [control.id.replace(/-view$/, ""), control]));
const shareKeys = ["view", "season", "meeting", "session", "driver", "lap", "driver2", "lap2", "mode"];

function readLink() {
  const params = new URLSearchParams(location.search);
  if (!shareKeys.some((key) => params.has(key))) return;
  return Object.fromEntries(shareKeys.map((key) => [key, params.get(key) || undefined]));
}

function shareUrl() {
  const url = new URL(location.href);
  const view = activeView.id.replace(/-view$/, "");
  const selection = { view, season: season.value, meeting: meeting.value, session: session.value };
  if (activeView === telemetryView) Object.assign(selection, telemetry?.selection());
  if (activeView === replayView) Object.assign(selection, raceReplay.selection());
  if (activeView === championshipView) {
    const standings = championship.selection();
    selection.mode = standings.mode;
    if (standings.session) Object.assign(selection, standings);
  }
  if (activeView === comparisonView) {
    const [first, second] = comparisonSelectors;
    Object.assign(selection, {
      driver: first.driver.value,
      driver2: second.driver.value,
      lap: comparisonSharedMode.checked ? comparisonSharedLap.value : first.lap.value,
      lap2: comparisonSharedMode.checked ? comparisonSharedLap.value : second.lap.value,
      mode: comparisonSharedMode.checked ? "shared" : "separate",
    });
  }
  for (const key of shareKeys) {
    if (selection[key]) url.searchParams.set(key, selection[key]);
    else url.searchParams.delete(key);
  }
  return url.href;
}

function syncLink() {
  if (!sessionLoaded) return;
  const url = shareUrl();
  if (url !== location.href) history.replaceState(history.state, "", url);
}

function linkNotice(message = "") {
  const note = get("linked-selection-notice");
  if (!message) note.textContent = "";
  else note.append((note.textContent ? " " : "") + message);
  note.hidden = !note.textContent;
}

function showView(selected = overviewView, linked) {
  activeView = selected;
  get("session-controls").hidden = selected === championshipView || selected === settingsView;
  get("metrics").hidden = selected !== overviewView && selected !== telemetryView;
  const menuWasOpen = workspaceMenu.getAttribute("aria-expanded") === "true";
  workspaceMenu.setAttribute("aria-expanded", "false");
  workspaceMenu.textContent = selected.textContent;
  if (menuWasOpen) workspaceMenu.focus();
  for (const [control, panel, title, intro] of views) {
    const active = control === selected;
    get(panel).hidden = !active;
    if (active) {
      control.setAttribute("aria-current", "page");
      write("view-title", title);
      write("view-intro", intro);
    } else {
      control.removeAttribute("aria-current");
    }
  }
  if (selected !== replayView) raceReplay.pause();
  if (selected === championshipView) championship.open(season.value, linked);
  openSessionView();
  syncLink();
}

function openSessionView() {
  const note = get("session-view-note");
  const unavailable = sessionLoaded && activeView.disabled;
  note.hidden = !unavailable;
  if (unavailable) {
    note.textContent = activeView === replayView
      ? "Race Replay is available for races and sprints."
      : activeView.textContent + " is unavailable for this session.";
  }
  if (!sessionLoaded || unavailable) return;
  if (activeView === telemetryView) telemetry?.open();
  if (activeView === analysisView) lapAnalysis.open();
  if (activeView === tyreView) tyreStrategy.open();
  if (activeView === replayView) raceReplay.open();
}

function openFromAnalysis(control) {
  linkNotice();
  showView(control);
  get("view-title").focus();
}

function write(id, value) {
  get(id).textContent = value ?? dash;
}

function status(message, retry) {
  const box = get("status");
  box.hidden = !message;
  box.textContent = message;
  if (retry) {
    const control = document.createElement("button");
    control.type = "button";
    control.textContent = "Retry";
    control.onclick = retry;
    box.append(control);
  }
}

function start() {
  pending?.abort();
  pending = new AbortController();
  return pending.signal;
}

async function request(path, signal) {
  const result = await fetch("/api/v1" + path, { signal });
  if (!result.ok) {
    const error = await result.json().catch(() => ({}));
    throw new Error(typeof error.detail === "string" ? error.detail : "Request failed. Please try again.");
  }
  return result.json();
}

function options(select, choices) {
  select.replaceChildren(...choices.map(([value, name]) => new Option(name, value)));
  select.disabled = !choices.length;
}

function sessions() {
  const rows = events.find((event) => String(event.meeting_key) === meeting.value)?.sessions ?? [];
  options(session, rows.map((row) => [row.session_key, row.session_name]));
  const race = rows.find((row) => row.session_name === "Race");
  if (race) session.value = race.session_key;
  button.disabled = !session.value;
}

function element(tag, value) {
  const node = document.createElement(tag);
  node.textContent = value ?? dash;
  return node;
}

const utc = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const units = (value, unit) => value == null ? dash : String(value) + unit;

function lapTime(seconds) {
  const ms = Math.round(seconds * 1000);
  return Math.floor(ms / 60000) + ":" + (ms % 60000 / 1000).toFixed(3).padStart(6, "0");
}

const comparisonSelectors = [
  { driver: get("comparison-first"), lap: get("comparison-first-lap-select"), side: "first" },
  { driver: get("comparison-second"), lap: get("comparison-second-lap-select"), side: "second" },
];
const comparisonSharedMode = get("comparison-mode-shared");
const comparisonSharedLap = get("comparison-shared-lap");
const comparisonLoad = get("comparison-load");
let comparisonLaps = new Map();
let comparisonRequest;
let comparisonCharts;
const lapAnalysis = createLapAnalysis({
  request, options, lapTime, driverCode, canCompare: canCompareLap, compare: compareAnalyzedLap,
  openTelemetry(driverNumber, lapNumber) {
    if (!telemetry) return;
    telemetry.focusLap(driverNumber, lapNumber);
    openFromAnalysis(telemetryView);
  },
});
const tyreStrategy = createTyreStrategy({
  request, options, driverCode, lapTime, lapTimeScale,
  inspect(driverNumber, start, end) {
    lapAnalysis.focusStint(driverNumber, start, end);
    showView(analysisView);
    get("analysis-driver").focus();
  },
});
const settings = createSettings((values, previous) => {
  if (values.theme !== previous.theme) {
    for (const chart of Object.values(window.Chart?.instances ?? {})) chart.update("none");
    if (overviewCircuit) draw(overviewCircuit);
    raceReplay.redrawMap();
  }
  if (values.speedUnit !== previous.speedUnit) {
    setTelemetrySpeedUnit(values.speedUnit);
    comparisonCharts?.setSpeedUnit(values.speedUnit);
  }
  if (values.replaySpeed !== previous.replaySpeed) raceReplay.updateSpeed();
});
setTelemetrySpeedUnit(settings.values.speedUnit);
const raceReplay = createRaceReplay({
  request, options, driverCode, settings, onSelection: syncLink,
  canAnalyze: (driverNumber) => lapAnalysis.hasDriver(driverNumber),
  openLap(driverNumber, event) {
    lapAnalysis.focusEvent(driverNumber, event);
    openFromAnalysis(analysisView);
  },
  openStint(driverNumber, lapNumber) {
    tyreStrategy.focusPit(driverNumber, lapNumber);
    openFromAnalysis(tyreView);
  },
});

function comparisonStatus(message = "") {
  write("comparison-status", message);
  get("comparison-status").hidden = !message;
}

function clearComparison() {
  comparisonRequest?.abort();
  comparisonRequest = undefined;
  comparisonCharts?.destroy();
  comparisonCharts = undefined;
  get("comparison-result").hidden = true;
  comparisonStatus();
}

function comparisonSelectionChanged() {
  clearComparison();
  const [first, second] = comparisonSelectors;
  const sameDriver = first.driver.value === second.driver.value;
  const selected = selectedComparisonLaps();
  comparisonSelectors.forEach(({ side }, index) => {
    const lap = selected[index];
    write("comparison-" + side + "-shared-time", lap ? formatLapChoice(lap) : dash);
  });
  comparisonLoad.disabled = sameDriver || selected.some((lap) => !lap);
  if (sameDriver && comparisonLaps.size) comparisonStatus("Select two different drivers.");
  else if (comparisonSharedMode.checked && comparisonSharedLap.disabled && comparisonLaps.size >= 2) {
    comparisonStatus("These drivers have no timed laps with the same lap number.");
  }
  syncLink();
}

function driverCode(lap) {
  return lap.driver?.name_acronym ?? "#" + lap.driver_number;
}

function driverLaps(driver) {
  return driver?.laps ?? (driver ? [driver] : []);
}

function formatLapChoice(lap, fastestNumber) {
  return "Lap " + lap.lap_number + " · " + lapTime(lap.lap_duration)
    + (lap.lap_number === fastestNumber ? " · Fastest" : "");
}

function selectedComparisonLaps() {
  return comparisonSelectors.map(({ driver, lap }) => {
    const entry = comparisonLaps.get(driver.value);
    const number = comparisonSharedMode.checked ? comparisonSharedLap.value : lap.value;
    const choice = driverLaps(entry).find((row) => String(row.lap_number) === number);
    return choice ? {
      ...choice, driver_number: entry.driver_number, driver: entry.driver,
    } : null;
  });
}

function updateLapOptions(selectors) {
  const driver = comparisonLaps.get(selectors.driver.value);
  options(selectors.lap, driverLaps(driver).map((lap) => [
    lap.lap_number,
    formatLapChoice(lap, driver.lap_number),
  ]));
  if (driver) selectors.lap.value = String(driver.lap_number);
}

function canCompareLap(driverNumber, lapNumber) {
  return comparisonLaps.size >= 2 &&
    driverLaps(comparisonLaps.get(driverNumber)).some((lap) => lap.lap_number === lapNumber);
}

function compareAnalyzedLap(driverNumber, lapNumber) {
  if (!canCompareLap(driverNumber, lapNumber)) return;
  const [first, second] = comparisonSelectors;
  first.driver.value = driverNumber;
  updateLapOptions(first);
  first.lap.value = String(lapNumber);
  if (second.driver.value === driverNumber) {
    second.driver.value = [...comparisonLaps.keys()].find((number) => number !== driverNumber);
    updateLapOptions(second);
  }
  get("comparison-mode-separate").checked = true;
  comparisonSharedMode.checked = false;
  comparisonModeChanged();
  showView(comparisonView);
  comparisonLoad.focus();
}

function updateSharedLaps() {
  const [first, second] = comparisonSelectors;
  const firstLaps = driverLaps(comparisonLaps.get(first.driver.value));
  const secondNumbers = new Set(driverLaps(comparisonLaps.get(second.driver.value)).map((lap) => lap.lap_number));
  const common = first.driver.value === second.driver.value ? [] :
    firstLaps.filter((lap) => secondNumbers.has(lap.lap_number));
  const previous = comparisonSharedLap.value || first.lap.value;
  options(comparisonSharedLap, common.map((lap) => [lap.lap_number, "Lap " + lap.lap_number]));
  if (common.some((lap) => String(lap.lap_number) === previous)) comparisonSharedLap.value = previous;
}

function comparisonModeChanged() {
  const shared = comparisonSharedMode.checked;
  get("comparison-shared-field").hidden = !shared;
  for (const { side } of comparisonSelectors) {
    get("comparison-" + side + "-lap-field").hidden = shared;
    get("comparison-" + side + "-shared-preview").hidden = !shared;
  }
  if (shared) updateSharedLaps();
  comparisonSelectionChanged();
}

function prepareComparison(key, laps) {
  comparisonLaps = new Map(laps.map((lap) => [String(lap.driver_number), lap]));
  const choices = laps.map((lap) => [lap.driver_number,
    [driverCode(lap), lap.driver?.full_name].filter(Boolean).join(" · ")]);
  comparisonSelectors.forEach(({ driver }, index) => {
    options(driver, choices);
    if (laps[index]) driver.value = String(laps[index].driver_number);
  });
  comparisonSelectors.forEach(updateLapOptions);
  get("comparison-mode-separate").checked = true;
  comparisonSharedMode.checked = false;
  options(comparisonSharedLap, []);
  get("comparison-lap-notice").hidden = !laps.some((driver) => !Array.isArray(driver.laps));
  comparisonView.disabled = laps.length < 2;
  comparisonModeChanged();
  get("comparison-form").onsubmit = (event) => {
    event.preventDefault();
    if (!comparisonLoad.disabled) loadComparison(key);
  };
}

function restoreComparison(linked) {
  const [first, second] = comparisonSelectors;
  const choices = [[first, linked.driver, linked.lap], [second, linked.driver2, linked.lap2]];
  let exact = true;
  const drivers = choices.map(([selector, driver]) => {
    if (driver && !comparisonLaps.has(driver)) exact = false;
    return comparisonLaps.has(driver) ? driver : selector.driver.value;
  });
  if (drivers[0] === drivers[1]) {
    exact = false;
    const fallback = linked.driver2 === drivers[1] && linked.driver !== drivers[0] ? 0 : 1;
    drivers[fallback] = [...comparisonLaps.keys()].find((driver) => driver !== drivers[1 - fallback]);
  }
  choices.forEach(([selector, , lap], index) => {
    if (drivers[index]) selector.driver.value = drivers[index];
    updateLapOptions(selector);
    if (lap && driverLaps(comparisonLaps.get(selector.driver.value)).some((row) => String(row.lap_number) === lap)) {
      selector.lap.value = lap;
    } else if (lap) exact = false;
  });
  if (linked.mode === "shared") {
    updateSharedLaps();
    if (linked.lap && Array.from(comparisonSharedLap.options).some((option) => option.value === linked.lap)) {
      get("comparison-mode-separate").checked = false;
      comparisonSharedMode.checked = true;
      comparisonSharedLap.value = linked.lap;
    } else exact = false;
  }
  comparisonModeChanged();
  if (!exact) linkNotice("Some comparison selections from the link are unavailable. Showing available laps.");
}

async function loadComparison(key) {
  clearComparison();
  const controller = new AbortController();
  comparisonRequest = controller;
  const { signal } = controller;
  comparisonLoad.disabled = true;
  comparisonStatus("Loading lap telemetry…");
  try {
    if (!window.Chart) throw new Error("Chart.js could not be loaded.");
    const selected = selectedComparisonLaps();
    const responses = await Promise.all(selected.map((lap) => request(
      `/sessions/${key}/drivers/${lap.driver_number}/laps/${lap.lap_number}/speed`, signal,
    )));
    if (signal.aborted) return;
    const traces = responses.map((response, index) => {
      const data = speedByDistance(response.points);
      if (data.length < 2 || data.at(-1).x <= data[0].x) {
        throw new Error("Speed telemetry is unavailable for " + driverCode(selected[index]) + ".");
      }
      return data;
    });
    get("comparison-result").hidden = false;
    comparisonCharts = renderComparison(traces, selected.map((lap) => ({
      code: driverCode(lap),
      duration: lap.lap_duration,
    })), settings.values.speedUnit);
    comparisonStatus(responses.some((response) => response.stale) ? "Showing cached telemetry." : "");
  } catch (error) {
    if (signal.aborted) return;
    controller.abort();
    get("comparison-result").hidden = true;
    comparisonStatus(error.message);
  } finally {
    if (comparisonRequest === controller) {
      comparisonRequest = undefined;
      comparisonLoad.disabled = false;
    }
  }
}

function metrics(selected, best, drivers, laps) {
  const entries = [
    ["SESSION", selected?.session_name, selected ? utc.format(new Date(selected.date_start)) + " UTC" : dash],
    ["DRIVERS", drivers, "Drivers in source records"],
    ["RECORDED LAPS", laps?.toLocaleString("en-GB"), "Across all drivers"],
    ["FASTEST RECORDED LAP", best ? lapTime(best.lap_duration) : null,
      best ? (best.driver?.name_acronym ?? "#" + best.driver_number) + " · Lap " + best.lap_number : "Lap timing unavailable"],
  ];
  get("metrics").replaceChildren(...entries.map(([label, value, note]) => {
    const card = element("article", "");
    card.className = "card metric";
    card.append(element("small", label), element("strong", value), element("span", note));
    return card;
  }));
}

function gap(row) {
  if (row.dsq) return "DSQ";
  if (row.dns) return "DNS";
  if (row.dnf) return "DNF";
  const values = row.gap_to_leader;
  const value = Array.isArray(values) ? values.findLast((entry) => entry != null) : values;
  if (typeof value !== "number") return value;
  return value === 0 && row.position === 1 ? "Leader" : "+" + value.toFixed(3) + " s";
}

function classification(data) {
  get("results").replaceChildren(...data.map((row) => {
    const tr = document.createElement("tr");
    const driver = row.driver;
    const name = element("td", "");
    const code = element("span", driver?.name_acronym ?? "#" + row.driver_number);
    code.className = "driver-code";
    if (/^[0-9a-f]{6}$/i.test(driver?.team_colour ?? "")) code.style.setProperty("--team", "#" + driver.team_colour);
    name.append(code, document.createTextNode(driver?.full_name ?? "Name unavailable"));
    tr.append(element("td", row.position), name, element("td", driver?.team_name),
      element("td", row.number_of_laps), element("td", gap(row)));
    return tr;
  }));
  get("empty").hidden = data.length > 0;
}

function weather(row) {
  const conditions = [
    ["AIR TEMP", units(row?.air_temperature, " °C")],
    ["TRACK TEMP", units(row?.track_temperature, " °C")],
    ["HUMIDITY", units(row?.humidity, "%")],
    ["WIND SPEED", units(row?.wind_speed, " m/s")],
  ];
  get("weather").replaceChildren(...conditions.map(([label, value]) => {
    const metric = element("div", "");
    metric.append(element("dt", label), element("dd", value));
    return metric;
  }));
  write("weather-time", row ? utc.format(new Date(row.date)) + " UTC" : "Weather data unavailable");
  write("rain", row?.rainfall == null ? "Rainfall unavailable" : row.rainfall ? "Rain detected" : "No rain recorded");
}

function reset(message) {
  sessionLoaded = false;
  get("share-analysis").disabled = true;
  get("share-link").hidden = true;
  write("share-status", "");
  get("session-view-note").hidden = true;
  overviewCircuit = undefined;
  resetTelemetry();
  telemetry = undefined;
  prepareComparison(null, []);
  lapAnalysis.prepare(null, []);
  tyreStrategy.prepare(null, []);
  raceReplay.prepare(null);
  analysisView.disabled = true;
  tyreView.disabled = true;
  replayView.disabled = true;
  telemetryView.disabled = true;
  metrics();
  weather();
  classification([]);
  write("context", "Final session results");
  write("empty", message);
  write("location");
  write("circuit-caption", "OpenF1 location");
  write("map-state", message);
  get("map-state").hidden = false;
  get("canvas").hidden = true;
}

function draw(points) {
  const canvas = get("canvas");
  const ctx = canvas.getContext("2d");
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const scale = Math.min((canvas.width - 92) / (xMax - xMin), (canvas.height - 65) / (yMax - yMin));
  if (!Number.isFinite(scale)) return false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    const px = canvas.width / 2 + (x - (xMin + xMax) / 2) * scale;
    const py = canvas.height / 2 - (y - (yMin + yMax) / 2) * scale;
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.lineWidth = 5;
  ctx.lineJoin = "round";
  ctx.strokeStyle = tone("#f5f5f7", "#292933");
  ctx.stroke();
  canvas.hidden = false;
  get("map-state").hidden = true;
  return true;
}

async function loadCircuit(key, signal, event) {
  write("map-state", "Loading location samples…");
  try {
    const trace = await request("/sessions/" + key + "/circuit", signal);
    if (signal.aborted) return;
    overviewCircuit = trace.points.length ? trace.points : undefined;
    raceReplay.setCircuit(key, trace.points);
    if (trace.points.length && draw(trace.points)) {
      const description = [event?.circuit_type, "#" + trace.driver_number, "Lap " + trace.lap_number];
      if (trace.stale) description.push("Cached");
      write("circuit-caption", description.filter(Boolean).join(" · "));
    } else write("map-state", "Circuit trace unavailable for this session.");
  } catch {
    if (!signal.aborted) write("map-state", "Circuit trace could not be loaded.");
  }
}

async function loadWeather(key, signal) {
  write("weather-time", "Loading track conditions…");
  try {
    const data = await request("/sessions/" + key + "/weather", signal);
    if (signal.aborted) return;
    weather(data.weather);
    if (data.weather && data.stale) {
      get("weather-time").append(" · Cached");
    }
  } catch {
    if (!signal.aborted) write("weather-time", "Track conditions could not be loaded.");
  }
}

async function loadSession(linked) {
  const key = session.value;
  if (!key) return;
  const signal = start();
  button.disabled = true;
  reset("Loading session…");
  status("Loading classification and timing…");
  try {
    const data = await request("/sessions/" + key + "/overview?include_weather=false", signal);
    if (signal.aborted) return;
    const event = data.meeting ?? events.find((item) => String(item.meeting_key) === meeting.value);
    metrics(data.session, data.fastest_lap, data.driver_count, data.recorded_laps);
    classification(data.classification);
    write("empty", "Final classification is unavailable for this session.");
    write("context", [event?.meeting_name, data.session.session_name].filter(Boolean).join(" · "));
    write("location", event ? event.circuit_short_name + " · " + event.country_name : "Circuit unavailable");
    const analysisDrivers = data.lap_analysis_drivers ?? [];
    const preserveSelections = !linked?.session || linked.session === key;
    telemetry = prepareTelemetry(data.session.session_key, analysisDrivers, data.fastest_lap, {
      request, options, lapTime, onSelection: syncLink, onMissing: linkNotice,
      linked: preserveSelections && linked?.view === "telemetry" ? linked : undefined,
    });
    telemetryView.disabled = !telemetry;
    prepareComparison(data.session.session_key, data.comparison_laps ?? []);
    lapAnalysis.prepare(data.session.session_key, analysisDrivers, data.fastest_lap?.driver_number);
    analysisView.disabled = !analysisDrivers.length;
    tyreStrategy.prepare(data.session.session_key, analysisDrivers, data.fastest_lap?.driver_number);
    tyreView.disabled = false;
    const canReplay = ["Race", "Sprint"].includes(data.session.session_name);
    raceReplay.prepare(canReplay ? data.session.session_key : null, [
      ...analysisDrivers, ...data.classification.filter((entry) => entry.driver),
    ], preserveSelections && linked?.view === "replay" ? linked : undefined);
    replayView.disabled = !canReplay;
    const messages = [...data.warnings];
    if (data.stale || catalogueStale) messages.unshift("Showing cached data. OpenF1 could not be refreshed.");
    status(messages.join(" "), messages.length ? () => loadSession(linked) : null);
    if (preserveSelections && linked?.view === "comparison" && !comparisonView.disabled) restoreComparison(linked);
    sessionLoaded = true;
    get("share-analysis").disabled = false;
    if (linked) showView(viewKeys.get(linked.view) ?? overviewView, { ...linked, session: key });
    else openSessionView();
    syncLink();
    if (preserveSelections && linked?.view === "comparison" && !comparisonLoad.disabled) void loadComparison(key);
    void loadWeather(key, signal);
    void loadCircuit(key, signal, event);
  } catch (error) {
    if (!signal.aborted) {
      reset("Session data unavailable.");
      status(error.message, () => loadSession(linked));
    }
  } finally {
    if (!signal.aborted) button.disabled = false;
  }
}

function latestRace(events) {
  let latest;
  let latestEnd = -Infinity;
  for (const event of events) {
    for (const race of event.sessions) {
      if (race.session_name !== "Race") continue;
      const end = Date.parse(race.date_end);
      if (end > latestEnd) {
        latestEnd = end;
        latest = { event, race };
      }
    }
  }
  return latest;
}

async function loadCatalogue(initial = false, linked) {
  const signal = start();
  events = [];
  options(meeting, []);
  sessions();
  reset("Loading historical session catalogue…");
  status("Loading historical session catalogue…");
  linkNotice();
  try {
    const linkedYear = seasons.find((year) => String(year) === linked?.season);
    if (linked?.season && !linkedYear) linkNotice("The season from the link is unavailable.");
    const years = !initial ? [season.value] : linkedYear ? [linkedYear, ...seasons.filter((year) => year !== linkedYear)] : seasons;
    for (const year of years) {
      const data = await request("/seasons/" + year, signal);
      if (signal.aborted) return;
      const latest = initial ? latestRace(data.events) : null;
      const desiredEvent = data.events.find((event) => event.sessions.some((row) => String(row.session_key) === linked?.session))
        ?? data.events.find((event) => String(event.meeting_key) === linked?.meeting);
      if (initial && !latest && !desiredEvent) continue;

      events = data.events;
      catalogueStale = data.stale;
      season.value = String(year);
      options(meeting, events.map((row) => [row.meeting_key, row.meeting_name]));
      if (desiredEvent || latest) meeting.value = String((desiredEvent ?? latest.event).meeting_key);
      sessions();
      if (desiredEvent?.sessions.some((row) => String(row.session_key) === linked?.session)) session.value = linked.session;
      else if (!desiredEvent && latest) session.value = String(latest.race.session_key);
      if (session.value) {
        if (linkedYear && year !== linkedYear) linkNotice("No matching sessions are available for the linked season.");
        if (linked?.session && session.value !== linked.session) linkNotice("The session from the link is unavailable. Showing an available session.");
        else if (linked?.meeting && !desiredEvent) linkNotice("The Grand Prix from the link is unavailable.");
        await loadSession(linked);
        return;
      }
    }
    const message = initial ? "No completed Grand Prix races are available." : "No completed sessions are available for this season.";
    reset(message);
    status(message, () => loadCatalogue(initial, linked));
  } catch (error) {
    if (signal.aborted) return;
    reset("Session catalogue unavailable.");
    status(error.message, () => loadCatalogue(initial, linked));
  }
}

function selectionChanged() {
  start();
  linkNotice();
  status("");
  reset("Load the selected session to see its data.");
  button.disabled = !session.value;
}

const current = new Date().getUTCFullYear();
const seasons = Array.from({ length: current - 2022 }, (_, index) => current - index);
const championship = createChampionship({ request, options, years: seasons, onSelection: syncLink });
options(season, seasons.map((year) => [year, year]));
season.onchange = () => loadCatalogue();
meeting.onchange = () => { sessions(); selectionChanged(); };
session.onchange = selectionChanged;
get("filters").onsubmit = (event) => { event.preventDefault(); linkNotice(); loadSession(); };
get("share-analysis").onclick = async () => {
  const url = shareUrl();
  const field = get("share-link");
  try {
    await navigator.clipboard.writeText(url);
    field.hidden = true;
    write("share-status", "Link copied.");
  } catch {
    field.value = url;
    field.hidden = false;
    field.focus();
    field.select();
    write("share-status", "Copy the selected link.");
  }
};
overviewView.onclick = () => showView();
telemetryView.onclick = () => showView(telemetryView);
comparisonView.onclick = () => showView(comparisonView);
analysisView.onclick = () => showView(analysisView);
tyreView.onclick = () => showView(tyreView);
replayView.onclick = () => showView(replayView);
championshipView.onclick = () => showView(championshipView);
settingsView.onclick = () => showView(settingsView);
workspaceMenu.onclick = () => workspaceMenu.setAttribute(
  "aria-expanded", String(workspaceMenu.getAttribute("aria-expanded") !== "true"),
);
workspaceMenu.closest(".app-header").onkeydown = (event) => {
  if (event.key !== "Escape" || workspaceMenu.getAttribute("aria-expanded") !== "true") return;
  workspaceMenu.setAttribute("aria-expanded", "false");
  workspaceMenu.focus();
};
for (const selectors of comparisonSelectors) {
  selectors.driver.onchange = () => {
    updateLapOptions(selectors);
    if (comparisonSharedMode.checked) updateSharedLaps();
    comparisonSelectionChanged();
  };
  selectors.lap.onchange = comparisonSelectionChanged;
}
get("comparison-mode-separate").onchange = comparisonModeChanged;
comparisonSharedMode.onchange = comparisonModeChanged;
comparisonSharedLap.onchange = comparisonSelectionChanged;
loadCatalogue(true, readLink());
