import { tone } from "./theme.js";
import { fiaMarkers } from "./replay-fia-markers.js";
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

function projection(width, height, points) {
  if (!points.length) return null;
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const [x, y] of points) {
    xMin = Math.min(xMin, x);
    xMax = Math.max(xMax, x);
    yMin = Math.min(yMin, y);
    yMax = Math.max(yMax, y);
  }
  const horizontalPadding = Math.min(66, width * .09);
  const verticalPadding = Math.min(49, height * .12);
  const scale = Math.min(
    (width - 2 * horizontalPadding) / Math.max(xMax - xMin, 1),
    (height - 2 * verticalPadding) / Math.max(yMax - yMin, 1),
  );
  return ([x, y]) => [
    width / 2 + (x - (xMin + xMax) / 2) * scale,
    height / 2 - (y - (yMin + yMax) / 2) * scale,
  ];
}

function timeText(ms) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function createReplayMap({ request, driverLabel, followedNumber, onSnapshot, onState, onEnd, pauseReplay, playbackSpeed }) {
  const canvas = get("replay-map-canvas");
  const context = canvas.getContext("2d");
  const background = document.createElement("canvas");
  const trackContext = background.getContext("2d");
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
  let prefetch;
  let nextLocation;
  let data;
  let time = 0;
  let animation;
  let state = "idle";
  let eventIndex = 0;
  let clockSecond = -1;
  let positions = new Map();
  let leader;
  let width = 0;
  let height = 0;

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
    project = width && height ? projection(width, height, points) : null;
    drawBackground();
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!context || !trackContext || !w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    const pixelsWide = Math.round(w * dpr);
    const pixelsHigh = Math.round(h * dpr);
    if (w === width && h === height && canvas.width === pixelsWide && canvas.height === pixelsHigh) return;
    width = w;
    height = h;
    canvas.width = background.width = pixelsWide;
    canvas.height = background.height = pixelsHigh;
    for (const ctx of [context, trackContext]) {
      ctx.setTransform(pixelsWide / w, 0, 0, pixelsHigh / h, 0, 0);
    }
    updateProjection();
    draw();
  }

  function drawBackground() {
    if (!trackContext || !width) return;
    trackContext.clearRect(0, 0, width, height);
    if (!project || !circuit.length) return;
    trackContext.lineCap = trackContext.lineJoin = "round";
    trackContext.beginPath();
    for (const [index, point] of circuit.entries()) {
      const [x, y] = project(point);
      if (index === 0) trackContext.moveTo(x, y);
      else trackContext.lineTo(x, y);
    }
    const compact = width < 500;
    for (const [lineWidth, colour] of [[compact ? 11 : 15, tone("#181f2c", "#e0e3e9")], [compact ? 6 : 9, tone("#425471", "#b1b8c5")], [2, tone("#8193ad", "#697785")]]) {
      trackContext.lineWidth = lineWidth;
      trackContext.strokeStyle = colour;
      trackContext.stroke();
    }
    if (fia && fiaToggle.checked) drawFiaMarkers(trackContext);
  }

  function draw() {
    if (!context || !width) return;
    context.clearRect(0, 0, width, height);
    if (!project) return;
    if (circuit.length) context.drawImage(background, 0, 0, width, height);
    const follow = followedNumber();
    const compact = width < 500;
    const highlighted = [];
    for (const [number, samples] of data?.tracks ?? []) {
      const location = locationAt(samples, time);
      if (!location) continue;
      const [x, y] = project(location);
      if (x < 4 || x > width - 4 || y < 4 || y > height - 4) continue;
      if (number === follow || number === leader) highlighted.push([number, x, y]);
      else dot(x, y, compact ? 3.5 : 4, tone("#a2afc2", "#666e7b"));
    }
    for (const [number, x, y] of highlighted) {
      const colour = number === follow ? tone("#70cbff", "#00699d") : tone("#ffd18b", "#805100");
      dot(x, y, compact ? 6 : 7, colour);
      if (number === leader && number === follow) {
        context.beginPath();
        context.arc(x, y, 10, 0, Math.PI * 2);
        context.lineWidth = 2;
        context.strokeStyle = tone("#ffd18b", "#805100");
        context.stroke();
      }
      const label = driverLabel(number);
      context.font = compact ? "700 12px monospace" : "700 14px monospace";
      const labelWidth = context.measureText(label).width + 12;
      const preferredX = x + 12 + labelWidth <= width ? x + 12 : x - labelWidth - 12;
      const labelX = Math.max(2, Math.min(preferredX, width - labelWidth - 2));
      const labelY = Math.max(2, Math.min(y + (number === leader ? -23 : 8), height - 22));
      context.fillStyle = tone("#0e1420", "#fff");
      context.fillRect(labelX, labelY, labelWidth, 20);
      context.fillStyle = colour;
      context.fillText(label, labelX + 6, labelY + 15);
    }
  }

  function drawFiaMarkers(context) {
    context.save();
    context.font = width < 500 ? "700 11px system-ui" : "700 14px system-ui";
    context.textBaseline = "middle";
    context.lineWidth = 1.5;
    for (const { label, point, offset: [dx, dy], overtake } of fia.markers) {
      const [x, y] = project(point);
      const colour = overtake ? tone("#ffce78", "#805100") : tone("#68ceff", "#00699d");
      const labelWidth = context.measureText(label).width + 12;
      const left = Math.max(2, Math.min(x + dx - (dx < 0 ? labelWidth : 0), width - labelWidth - 2));
      const top = Math.max(2, Math.min(y + dy - 10, height - 22));
      context.strokeStyle = colour;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(dx < 0 ? left + labelWidth : left, top + 10);
      context.stroke();
      context.fillStyle = colour;
      context.beginPath();
      context.arc(x, y, 3.5, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = tone("#141416", "#fff");
      context.fillRect(left, top, labelWidth, 20);
      context.strokeRect(left, top, labelWidth, 20);
      context.fillStyle = colour;
      context.fillText(label, left + 6, top + 10);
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
      leader = ranking[0]?.position === 1 ? ranking[0].driver_number : undefined;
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
    leader = undefined;
    eventIndex = 0;
    clockSecond = -1;
    time = 0;
    seek.value = "0";
    get("replay-map-time").textContent = "—";
    if (!circuit.length) updateProjection();
    draw();
  }

  function fetchLocation(session, lap, key) {
    const controller = new AbortController();
    const { signal } = controller;
    const promise = request(`/sessions/${session}/replay/laps/${lap}/locations`, signal).then((payload) => {
      if (!signal.aborted && Object.keys(payload.tracks).length) {
        cache.set(key, payload);
        if (cache.size > 8) cache.delete(cache.keys().next().value);
      }
      return payload;
    });
    return { key, controller, promise };
  }

  function prefetchNext() {
    if (!nextLocation || prefetch) return;
    const [session, lap] = nextLocation;
    const key = session + "/" + lap;
    if (cache.has(key)) return;
    const next = fetchLocation(session, lap, key);
    prefetch = next;
    next.promise.catch(() => {
      if (prefetch === next) prefetch = undefined;
    });
  }

  async function open(session, lap, nextLap, targetTime) {
    clearLap();
    if (!context) {
      setState("empty", "The map canvas is unavailable. Switch to Position history.");
      return;
    }
    const key = session + "/" + lap;
    const prefetched = prefetch?.key === key ? prefetch : null;
    if (!prefetched) prefetch?.controller.abort();
    prefetch = undefined;
    nextLocation = nextLap == null ? null : [session, nextLap];
    retry.onclick = () => open(session, lap, nextLap, targetTime);
    let controller;
    try {
      let payload = cache.get(key);
      if (!payload) {
        const flight = prefetched ?? fetchLocation(session, lap, key);
        pending = controller = flight.controller;
        setState("loading", "Loading recorded car locations…");
        payload = await flight.promise;
        if (controller.signal.aborted) return;
      }
      const tracks = Object.entries(payload.tracks).map(([number, samples]) => [Number(number), samples]);
      if (!tracks.length) {
        setState("empty", "No GPS samples for this lap. Position history is still available.");
        return;
      }
      data = { ...payload, tracks, startMs: Date.parse(payload.start) };
      seek.max = String(payload.duration_ms);
      if (!circuit.length) updateProjection();
      const notes = [];
      const offset = targetTime == null ? 0 : targetTime - data.startMs;
      const inWindow = offset >= 0 && offset <= data.duration_ms;
      paint(inWindow ? offset : 0);
      if (targetTime != null && (!inWindow || !tracks.some(([, samples]) => locationAt(samples, offset)))) {
        notes.push("GPS samples are unavailable at the event time.");
      }
      if (payload.partial) notes.push("Only the final 3 minutes of this lap are shown.");
      if (payload.stale) notes.push("Showing cached GPS data.");
      setState("ready", notes.join(" "));
    } catch (error) {
      if (!controller?.signal.aborted) setState("error", error.message);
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
  function redraw() {
    drawBackground();
    draw();
  }

  fiaToggle.onchange = redraw;
  new ResizeObserver(resize).observe(canvas);
  window.addEventListener("resize", resize);

  function close() {
    prefetch?.controller.abort();
    prefetch = undefined;
    nextLocation = null;
    clearLap();
    setState("idle");
  }

  return {
    open,
    draw,
    redraw,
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
      prefetchNext();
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
