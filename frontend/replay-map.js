import { tone } from "./theme.js?v=1";
import { fiaMarkers } from "./replay-fia-markers.js?v=1";
const get = (id) => document.getElementById(id);

function locationAt(track, time) {
  let low = 0;
  let high = track.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (track[middle][0] < time) low = middle + 1;
    else high = middle;
  }
  const after = track[low];
  if (after?.[0] === time) return after.slice(1);
  const before = track[low - 1];
  if (!before || !after || after[0] - before[0] > 1600) return null;
  const fraction = (time - before[0]) / (after[0] - before[0]);
  return [before[1] + (after[1] - before[1]) * fraction, before[2] + (after[2] - before[2]) * fraction];
}

function projection(canvas, points) {
  if (!points.length) return null;
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const [x, y] of points) {
    xMin = Math.min(xMin, x);
    xMax = Math.max(xMax, x);
    yMin = Math.min(yMin, y);
    yMax = Math.max(yMax, y);
  }
  const scale = Math.min(
    (canvas.width - 132) / Math.max(xMax - xMin, 1),
    (canvas.height - 98) / Math.max(yMax - yMin, 1),
  );
  return ([x, y]) => [
    canvas.width / 2 + (x - (xMin + xMax) / 2) * scale,
    canvas.height / 2 - (y - (yMin + yMax) / 2) * scale,
  ];
}

function timeText(ms) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function createReplayMap({ request, driverLabel, followedNumber, onSnapshot, onState, onEnd, pauseReplay, playbackSpeed }) {
  const canvas = get("replay-map-canvas");
  const context = canvas.getContext("2d");
  const seek = get("replay-map-seek");
  const status = get("replay-map-status");
  const retry = get("replay-map-retry");
  const fiaPanel = get("replay-fia");
  const fiaToggle = get("replay-fia-toggle");
  const fiaSource = get("replay-fia-source");
  const cache = new Map();
  let circuit = [];
  let fia;
  let project;
  let pending;
  let data;
  let time = 0;
  let animation;
  let state = "idle";
  let eventIndex = 0;
  let clockSecond = -1;
  let positions = new Map();

  function setState(next, message = "") {
    state = next;
    status.textContent = message;
    status.hidden = !message;
    retry.hidden = state !== "error";
    seek.disabled = state !== "ready";
    onState(state);
  }

  function updateProjection() {
    const points = circuit.length ? circuit :
      (data?.tracks ?? []).flatMap(([, track]) => track.map(([, x, y]) => [x, y]));
    project = projection(canvas, points);
  }

  function draw() {
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!project) return;

    if (circuit.length) {
      context.lineCap = context.lineJoin = "round";
      context.beginPath();
      circuit.forEach((point, index) => {
        const [x, y] = project(point);
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      for (const [width, colour] of [[15, tone("#181f2c", "#e0e3e9")], [9, tone("#425471", "#b1b8c5")], [2, tone("#8193ad", "#697785")]]) {
        context.lineWidth = width;
        context.strokeStyle = colour;
        context.stroke();
      }
      if (fia && fiaToggle.checked) drawFiaMarkers();
    }

    const follow = followedNumber();
    const leader = [...positions].find(([, position]) => position === 1)?.[0];
    const highlighted = [];
    for (const [number, samples] of data?.tracks ?? []) {
      const location = locationAt(samples, time);
      if (!location) continue;
      const [x, y] = project(location);
      if (x < 7 || x > canvas.width - 7 || y < 7 || y > canvas.height - 7) continue;
      if (number === follow || number === leader) highlighted.push([number, x, y]);
      else dot(x, y, 4, tone("#a2afc2", "#666e7b"));
    }
    for (const [number, x, y] of highlighted) {
      const colour = number === follow ? tone("#70cbff", "#00699d") : tone("#ffd18b", "#805100");
      dot(x, y, 7, colour);
      if (number === leader && number === follow) {
        context.beginPath();
        context.arc(x, y, 10, 0, Math.PI * 2);
        context.lineWidth = 2;
        context.strokeStyle = tone("#ffd18b", "#805100");
        context.stroke();
      }
      const label = driverLabel(number);
      context.font = "700 14px monospace";
      const width = context.measureText(label).width + 12;
      const labelX = x + 12 + width <= canvas.width ? x + 12 : x - width - 12;
      const labelY = Math.max(2, y + (number === leader ? -23 : 8));
      context.fillStyle = tone("#0e1420", "#fff");
      context.fillRect(labelX, labelY, width, 20);
      context.fillStyle = colour;
      context.fillText(label, labelX + 6, labelY + 15);
    }
  }

  function drawFiaMarkers() {
    context.save();
    context.font = "700 14px system-ui";
    context.textBaseline = "middle";
    context.lineWidth = 1.5;
    for (const { label, point, offset: [dx, dy], overtake } of fia.markers) {
      const [x, y] = project(point);
      const colour = overtake ? tone("#ffce78", "#805100") : tone("#68ceff", "#00699d");
      const width = context.measureText(label).width + 12;
      const left = x + dx - (dx < 0 ? width : 0);
      const top = y + dy - 10;
      context.strokeStyle = colour;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x + dx, y + dy);
      context.stroke();
      context.fillStyle = colour;
      context.beginPath();
      context.arc(x, y, 3.5, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = tone("#141416", "#fff");
      context.fillRect(left, top, width, 20);
      context.strokeRect(left, top, width, 20);
      context.fillStyle = colour;
      context.fillText(label, left + 6, y + dy);
    }
    context.restore();
  }

  function dot(x, y, radius, colour) {
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = colour;
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = tone("#0c111a", "#fff");
    context.stroke();
  }

  function paint(nextTime) {
    if (nextTime < time) {
      positions = new Map();
      eventIndex = 0;
      clockSecond = -1;
    }
    time = nextTime;
    const previousIndex = eventIndex;
    while (eventIndex < data.position_events.length && data.position_events[eventIndex][0] <= time) {
      const [, number, position] = data.position_events[eventIndex++];
      positions.set(number, position);
    }
    const second = Math.floor(time / 1000);
    if (clockSecond !== second || eventIndex !== previousIndex) {
      clockSecond = second;
      const ranking = [...positions].sort((a, b) => a[1] - b[1] || a[0] - b[0])
        .map(([driver_number, position]) => ({ driver_number, position }));
      onSnapshot(ranking, new Date(data.startMs + time));
      get("replay-map-time").textContent = timeText(time) + " / " + timeText(data.duration_ms);
      seek.setAttribute("aria-valuetext", timeText(time));
    }
    seek.value = String(Math.round(time));
    draw();
  }

  function pause() {
    if (animation !== undefined) cancelAnimationFrame(animation);
    animation = undefined;
  }

  function clearLap() {
    pause();
    pending?.abort();
    pending = undefined;
    data = undefined;
    positions = new Map();
    eventIndex = 0;
    clockSecond = -1;
    time = 0;
    seek.value = "0";
    get("replay-map-time").textContent = "—";
    updateProjection();
    draw();
  }

  async function open(session, lap) {
    clearLap();
    if (!context) {
      setState("empty", "The map canvas is unavailable. Switch to Position history.");
      return;
    }
    const key = session + "/" + lap;
    const controller = new AbortController();
    pending = controller;
    const { signal } = controller;
    setState("loading", "Loading recorded car locations…");
    retry.onclick = () => open(session, lap);
    try {
      let payload = cache.get(key);
      if (!payload) {
        payload = await request(`/sessions/${session}/replay/laps/${lap}/locations`, signal);
        if (signal.aborted) return;
        if (Object.keys(payload.tracks).length) {
          cache.set(key, payload);
          if (cache.size > 8) cache.delete(cache.keys().next().value);
        }
      }
      const tracks = Object.entries(payload.tracks).map(([number, samples]) => [Number(number), samples]);
      if (!tracks.length) {
        setState("empty", "No GPS samples for this lap. Position history is still available.");
        return;
      }
      data = { ...payload, tracks, startMs: Date.parse(payload.start) };
      seek.max = String(payload.duration_ms);
      updateProjection();
      paint(0);
      const notes = [];
      if (payload.partial) notes.push("Only the final 3 minutes of this lap are shown.");
      if (payload.stale) notes.push("Showing cached GPS data.");
      setState("ready", notes.join(" "));
    } catch (error) {
      if (!signal.aborted) setState("error", error.message);
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  seek.oninput = () => {
    if (!data) return;
    const next = Number(seek.value);
    pauseReplay();
    paint(next);
  };
  fiaToggle.onchange = draw;

  function close() {
    clearLap();
    setState("idle");
  }

  return {
    open,
    draw,
    pause,
    ready: () => state === "ready",
    finished: () => data && time >= data.duration_ms,
    setCircuit(points, sessionKey) {
      circuit = points;
      fia = points.length ? fiaMarkers(sessionKey) : null;
      fiaPanel.hidden = !fia;
      if (fia) fiaSource.href = fia.source;
      updateProjection();
      draw();
    },
    play() {
      if (state !== "ready" || animation !== undefined) return;
      let previous = performance.now();
      function tick(now) {
        const elapsed = Math.min(120, Math.max(0, now - previous));
        previous = now;
        paint(Math.min(data.duration_ms, time + elapsed * playbackSpeed()));
        if (time >= data.duration_ms) {
          animation = undefined;
          onEnd();
        } else {
          animation = requestAnimationFrame(tick);
        }
      }
      animation = requestAnimationFrame(tick);
    },
    close,
    reset() {
      circuit = [];
      fia = null;
      fiaPanel.hidden = true;
      fiaToggle.checked = true;
      cache.clear();
      close();
    },
  };
}
