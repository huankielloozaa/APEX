import { chartGrid, chartText, chartTone, tone } from "./theme.js";
import { createReplayMap } from "./replay-map.js";
import { createReplayEvents } from "./replay-events.js";
import { createAvailabilityTimeline } from "./availability-timeline.js";

const get = (id) => document.getElementById(id);
const clock = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", timeZone: "UTC" });
const stepDelay = 850;
const traceColours = [
  chartTone("#ff777c", "#b72b39"), chartTone("#ffd18b", "#805100"),
  chartTone("#72d3ba", "#22734b"), chartTone("#a6cdff", "#00699d"),
];

export function createRaceReplay({ request, options, driverCode, settings, onSelection, canAnalyze, openLap, openStint }) {
  const slider = get("replay-slider");
  const follow = get("replay-driver");
  const play = get("replay-play");
  const previous = get("replay-prev");
  const next = get("replay-next");
  const result = get("replay-result");
  const status = get("replay-status");
  const retry = get("replay-retry");
  const plot = get("replay-plot");
  const chartNote = get("replay-chart-note");
  const mapMode = get("replay-mode-map");
  const historyMode = get("replay-mode-history");
  const speed = get("replay-speed");
  const availability = createAvailabilityTimeline();
  let session;
  let pending;
  let loaded = false;
  let drivers;
  let frames = [];
  let frameIndex = 0;
  let timer;
  let seekTimer;
  let chart;
  let playing = false;
  let defaultMode = settings.values.replayView;
  let mode = defaultMode;
  let snapshot;
  let tower;
  let linkedSelection;
  const driverLabel = (number) => driverCode(drivers.get(number) ?? { driver_number: number });
  const raceEvents = createReplayEvents({
    request, driverLabel, canAnalyze, openLap, openStint,
    onJump(index, time) {
      pause();
      showFrame(index, true, time);
    },
  });
  const replayMap = createReplayMap({
    request,
    playbackSpeed: () => settings.values.replaySpeed,
    driverLabel,
    followedNumber: () => follow.value ? Number(follow.value) : null,
    onSnapshot: (positions, date) => renderSnapshot({ positions, date }),
    onState(state) {
      if (mode !== "map") return;
      if (state === "empty" || state === "error") pause();
      play.disabled = state !== "ready" && !playing;
      get("replay-tower-caption").textContent = state === "ready"
        ? "Last reported positions at the replay clock."
        : "Last reported positions near the end of the lap.";
      if (state === "ready" && playing) replayMap.play();
    },
    onEnd() {
      if (frameIndex < frames.length - 1) showFrame(frameIndex + 1);
      else pause();
    },
    pauseReplay: pause,
  });

  function showStatus(message = "", canRetry = false) {
    status.textContent = message;
    status.hidden = !message;
    retry.hidden = !canRetry;
  }

  function pause() {
    playing = false;
    clearInterval(timer);
    timer = undefined;
    replayMap.pause();
    play.textContent = "Play";
    play.disabled = mode === "map" ? !replayMap.ready() : frames.length < 2;
  }

  function cell(text) {
    const element = document.createElement("td");
    element.textContent = text;
    return element;
  }

  function changeFrom(previousPositions, entry) {
    const previousPosition = previousPositions.get(entry.driver_number);
    return previousPosition == null ? null : previousPosition - entry.position;
  }

  function updateSummary(frame, previousPositions) {
    const leader = frame.positions.find((entry) => entry.position === 1);
    const leadingDriver = leader ? drivers.get(leader.driver_number) ?? leader : null;
    get("replay-leader").textContent = leadingDriver ? driverCode(leadingDriver) : "—";
    get("replay-leader-name").textContent = leadingDriver?.driver?.full_name ?? "Position 1";
    get("replay-follow-stat").hidden = !follow.value;
    if (!follow.value) return;
    const number = Number(follow.value);
    const entry = frame.positions.find((row) => row.driver_number === number);
    get("replay-follow-label").textContent = "FOLLOWING " + driverCode(drivers.get(number) ?? { driver_number: number });
    get("replay-follow-position").textContent = entry ? "P" + entry.position : "—";
    const change = entry ? changeFrom(previousPositions, entry) : null;
    get("replay-follow-change").textContent = !entry ? "No recorded position" : change == null ? "No prior comparison" :
      change === 0 ? "Position unchanged" : Math.abs(change) + (Math.abs(change) === 1 ? " position " : " positions ") + (change > 0 ? "gained" : "lost");
  }

  function showFrame(index, loadMap = true, targetTime) {
    clearTimeout(seekTimer);
    frameIndex = index;
    const frame = frames[index];
    const previousFrame = frames[index - 1];
    slider.value = String(index);
    slider.style.setProperty("--replay-progress", (frames.length > 1 ? index * 100 / (frames.length - 1) : 0) + "%");
    slider.setAttribute("aria-valuetext", "Lap " + frame.lap_number);
    previous.disabled = index === 0;
    next.disabled = index === frames.length - 1;
    get("replay-lap").textContent = frame.lap_number;
    get("replay-change-heading").textContent = previousFrame ? "Δ VS L" + previousFrame.lap_number : "CHANGE";
    renderSnapshot(frame);
    raceEvents.updateCursor(index);
    if (mode === "map" && loadMap) replayMap.open(session, frame.lap_number, frames[index + 1]?.lap_number, targetTime);
    else chart?.draw();
    onSelection();
  }

  function renderSnapshot(frame) {
    snapshot = frame;
    availability.show(frame.date);
    const previousFrame = frames[frameIndex - 1];
    get("replay-clock").textContent = "≈ " + clock.format(new Date(frame.date)) + " UTC";
    if (tower && tower.previousFrame === previousFrame && tower.follow === follow.value &&
        tower.positions.length === frame.positions.length && frame.positions.every((entry, index) => {
          const previous = tower.positions[index];
          return entry.driver_number === previous.driver_number && entry.position === previous.position;
        })) return;
    tower = { previousFrame, follow: follow.value, positions: frame.positions };
    const previousPositions = new Map(previousFrame?.positions.map((entry) => [entry.driver_number, entry.position]));
    updateSummary(frame, previousPositions);
    get("replay-order").replaceChildren(...frame.positions.map((entry) => {
      const row = document.createElement("tr");
      const driver = drivers.get(entry.driver_number) ?? entry;
      const name = cell("");
      const code = document.createElement("span");
      code.className = "driver-code";
      code.textContent = driverCode(driver);
      if (/^[0-9a-f]{6}$/i.test(driver.driver?.team_colour ?? "")) {
        code.style.setProperty("--team", "#" + driver.driver.team_colour);
      }
      const team = document.createElement("span");
      team.className = "replay-driver-team";
      team.textContent = driver.driver?.team_name ?? "—";
      name.title = driver.driver?.full_name ?? "";
      if (name.title) name.setAttribute("aria-label", name.title + " · " + team.textContent);
      name.append(code, team);
      if (String(entry.driver_number) === follow.value) row.className = "replay-followed";
      const change = changeFrom(previousPositions, entry);
      const movement = cell(!change ? "—" : change > 0 ? "+" + change : String(change));
      movement.className = !change ? "replay-neutral" : change > 0 ? "replay-gain" : "replay-loss";
      const position = cell(entry.position);
      if (entry.position === 1) position.className = "replay-pos-first";
      row.append(position, name, movement);
      return row;
    }));
  }

  function drawHistory() {
    chart?.destroy();
    chart = undefined;
    plot.hidden = true;
    chartNote.hidden = true;
    const legend = get("replay-legend");
    legend.replaceChildren();
    if (!window.Chart) {
      chartNote.hidden = false;
      return;
    }

    const tracked = new Set(frames[0].positions.slice(0, 3).map((entry) => entry.driver_number));
    if (follow.value) tracked.add(Number(follow.value));
    const maximumLap = frames.at(-1).lap_number;
    const byLap = new Map(frames.map((frame) => [frame.lap_number, frame.positions]));
    const datasets = [...tracked].map((number, index) => {
      const entry = drivers.get(number) ?? { driver_number: number };
      const label = driverCode(entry);
      const colour = traceColours[index];
      const dashed = index % 2 === 1;
      const item = document.createElement("li");
      item.dataset.series = String(index);
      if (dashed) item.dataset.dashed = "";
      item.append(document.createElement("i"), document.createTextNode(label));
      legend.append(item);
      return {
        label,
        data: Array.from({ length: maximumLap }, (_, index) => ({
          x: index + 1,
          y: byLap.get(index + 1)?.find((position) => position.driver_number === number)?.position ?? null,
        })),
        borderColor: colour, borderWidth: 2, borderDash: dashed ? [6, 4] : [],
        pointRadius: 0, spanGaps: false, stepped: "before",
      };
    });
    const cursor = {
      id: "replayPositionCursor",
      afterDatasetsDraw({ ctx, chartArea, scales }) {
        const lap = frames[frameIndex].lap_number;
        const x = scales.x.getPixelForValue(lap);
        ctx.save();
        ctx.strokeStyle = tone("#edf0f6", "#51515a");
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x, chartArea.top);
        ctx.lineTo(x, chartArea.bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const dataset of datasets) {
          const position = dataset.data[lap - 1]?.y;
          if (position == null) continue;
          ctx.fillStyle = dataset.borderColor();
          ctx.beginPath();
          ctx.arc(x, scales.y.getPixelForValue(position), 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      },
    };

    try {
      plot.hidden = false;
      chart = new window.Chart(get("replay-chart"), {
        type: "line",
        data: { datasets },
        plugins: [cursor],
        options: {
          animation: false, maintainAspectRatio: false,
          layout: { padding: { left: 3, right: 12, top: 8 } },
          plugins: { legend: { display: false }, tooltip: { enabled: false } },
          onClick(event, _active, plotChart) {
            const lap = plotChart.scales.x.getValueForPixel(event.x);
            const closest = frames.reduce((best, frame, index) =>
              Math.abs(frame.lap_number - lap) < Math.abs(frames[best].lap_number - lap) ? index : best, 0);
            jump(closest);
          },
          scales: {
            x: {
              type: "linear", min: 1, max: Math.max(2, maximumLap),
              title: { display: true, text: "Lap", color: chartText },
              ticks: { color: chartText, precision: 0, maxTicksLimit: 10, align: "inner" },
              grid: { color: chartGrid },
            },
            y: {
              type: "linear", min: 1, suggestedMax: 3, reverse: true,
              ticks: { color: chartText, precision: 0, maxTicksLimit: 11, callback: (value) => "P" + value },
              grid: { color: chartGrid },
            },
          },
        },
      });
    } catch {
      plot.hidden = true;
      chartNote.hidden = false;
      legend.replaceChildren();
    }
  }

  async function open() {
    if (defaultMode !== settings.values.replayView) {
      defaultMode = settings.values.replayView;
      if (frames.length) chooseMode(defaultMode);
      else updateModeControls(defaultMode);
    }
    if (!session || loaded || pending) return;
    const controller = new AbortController();
    pending = controller;
    const { signal } = controller;
    showStatus("Loading race positions…");
    try {
      const data = await request(`/sessions/${session}/replay`, signal);
      if (signal.aborted) return;
      frames = data.frames;
      loaded = true;
      if (!frames.length) {
        showStatus("No lap-by-lap positions are available for this session.");
        return;
      }
      const numbers = [...new Set(frames.flatMap((frame) => frame.positions.map((entry) => entry.driver_number)))];
      numbers.sort((a, b) => a - b);
      options(follow, [["", "None"], ...numbers.map((number) => {
        const driver = drivers.get(number) ?? { driver_number: number };
        return [number, [driverCode(driver), driver.driver?.full_name].filter(Boolean).join(" · ")];
      })]);
      const messages = [];
      if (linkedSelection?.driver) {
        if (numbers.includes(Number(linkedSelection.driver))) follow.value = linkedSelection.driver;
        else messages.push("The followed driver from the link is unavailable.");
      }
      const linkedLap = linkedSelection?.lap;
      const index = linkedLap ? frames.findIndex((frame) => String(frame.lap_number) === linkedLap) : 0;
      if (index < 0) messages.push("The replay lap from the link is unavailable. Showing the first recorded lap.");
      if (linkedSelection?.mode === "history") updateModeControls("history");
      if (linkedSelection?.mode === "map") updateModeControls("map");
      linkedSelection = undefined;
      slider.max = String(frames.length - 1);
      slider.disabled = frames.length < 2;
      get("replay-lap-total").textContent = "/ " + frames.at(-1).lap_number;
      get("replay-first-lap").textContent = "LAP " + frames[0].lap_number;
      get("replay-last-lap").textContent = "LAP " + frames.at(-1).lap_number;
      result.hidden = false;
      availability.prepare(data.overtake ?? data.drs, frames.at(-1).date, data.overtake ? "Overtake" : "DRS");
      raceEvents.prepare(session, frames, (data.overtake ?? data.drs)?.start, data.race_events);
      if (follow.value) void raceEvents.follow(follow.value);
      pause();
      showFrame(index < 0 ? 0 : index);
      if (mode === "history") drawHistory();
      if (frames.length < frames.at(-1).lap_number) messages.push("Some lap snapshots are unavailable.");
      if (data.stale) messages.push("Showing cached replay data.");
      showStatus(messages.join(" "));
    } catch (error) {
      if (!signal.aborted) {
        loaded = false;
        result.hidden = true;
        showStatus(error.message, true);
      }
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  function jump(index) {
    pause();
    showFrame(index);
  }

  function updateModeControls(nextMode) {
    mode = nextMode;
    mapMode.setAttribute("aria-pressed", String(mode === "map"));
    historyMode.setAttribute("aria-pressed", String(mode === "history"));
    get("replay-map").hidden = mode !== "map";
    get("replay-history").hidden = mode !== "history";
    get("replay-tower-caption").textContent = "Last reported positions near the end of the lap.";
  }

  function chooseMode(nextMode) {
    if (mode === nextMode || !frames.length) return;
    pause();
    updateModeControls(nextMode);
    if (mode === "map") {
      chart?.destroy();
      chart = undefined;
    } else {
      replayMap.close();
      play.disabled = frames.length < 2;
    }
    showFrame(frameIndex);
    if (mode === "history") drawHistory();
  }

  slider.oninput = () => {
    const index = Number(slider.value);
    if (mode !== "map") {
      jump(index);
      return;
    }
    pause();
    replayMap.close();
    showFrame(index, false);
    // Load only the settled selection while the lap slider is being dragged.
    seekTimer = setTimeout(() => showFrame(index), 200);
  };
  previous.onclick = () => jump(frameIndex - 1);
  next.onclick = () => jump(frameIndex + 1);
  follow.onchange = () => {
    renderSnapshot(snapshot);
    void raceEvents.follow(follow.value);
    if (mode === "map") replayMap.draw();
    else drawHistory();
    onSelection();
  };
  mapMode.onclick = () => chooseMode("map");
  historyMode.onclick = () => chooseMode("history");
  speed.onchange = () => settings.setReplaySpeed(Number(speed.value));
  speed.value = String(settings.values.replaySpeed);
  retry.onclick = open;
  function startHistoryTimer() {
    clearInterval(timer);
    timer = setInterval(() => {
      showFrame(frameIndex + 1);
      if (frameIndex === frames.length - 1) pause();
    }, stepDelay * 12 / settings.values.replaySpeed);
  }

  play.onclick = () => {
    if (playing) {
      pause();
      return;
    }
    playing = true;
    play.textContent = "Pause";
    if (mode === "map") {
      if (frameIndex === frames.length - 1 && replayMap.finished()) showFrame(0);
      else replayMap.play();
      return;
    }
    if (frameIndex === frames.length - 1) showFrame(0);
    startHistoryTimer();
  };

  return {
    prepare(key, entries = [], selection) {
      pause();
      clearTimeout(seekTimer);
      pending?.abort();
      pending = undefined;
      chart?.destroy();
      chart = undefined;
      replayMap.reset();
      availability.prepare(null);
      raceEvents.prepare(null, []);
      loaded = false;
      linkedSelection = selection;
      session = key;
      drivers = new Map(entries.map((entry) => [entry.driver_number, entry]));
      frames = [];
      frameIndex = 0;
      snapshot = undefined;
      tower = undefined;
      defaultMode = settings.values.replayView;
      updateModeControls(defaultMode);
      result.hidden = true;
      showStatus();
    },
    setCircuit(key, points) {
      if (String(session) === String(key)) replayMap.setCircuit(points, key);
    },
    updateSpeed() {
      speed.value = String(settings.values.replaySpeed);
      if (playing && mode === "history") startHistoryTimer();
    },
    redrawMap: replayMap.redraw,
    selection: () => frames.length ? { lap: frames[frameIndex].lap_number, driver: follow.value, mode } : {
      lap: linkedSelection?.lap, driver: linkedSelection?.driver, mode: linkedSelection?.mode,
    },
    open,
    pause,
  };
}
