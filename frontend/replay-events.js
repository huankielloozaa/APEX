const labels = {
  "safety-car": "Safety Car",
  vsc: "Virtual Safety Car",
  "red-flag": "Red flag",
  pit: "Pit visit",
};
const utc = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", timeZone: "UTC" });

export function createReplayEvents({ request, driverLabel, onJump }) {
  const filter = document.getElementById("replay-event-filter");
  const list = document.getElementById("replay-event-list");
  const timeline = document.getElementById("replay-event-timeline");
  const status = document.getElementById("replay-event-status");
  const retry = document.getElementById("replay-pit-retry");
  let session;
  let frames = [];
  let boundaries = [];
  let start;
  let race = {};
  let pit = {};
  let followed;
  let pending;
  let selected;
  let activeIndex;

  function updateCursor(index) {
    activeIndex = index;
    if (selected && selected.index !== index) {
      selected = undefined;
      list.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
    }
    if (index != null) {
      timeline.style.setProperty("--event-cursor", markerPosition(index));
    } else {
      timeline.style.removeProperty("--event-cursor");
    }
    for (const marker of timeline.querySelectorAll("button")) {
      marker.classList.toggle("current-lap", Number(marker.dataset.index) === index);
    }
  }

  function markerPosition(index) {
    return (frames.length > 1 ? 3 + 94 * index / (frames.length - 1) : 50) + "%";
  }

  function render() {
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.event : undefined;
    const kind = filter.value;
    const events = [...(race.events ?? []), ...(pit.events ?? [])]
      .filter((event) => kind === "all" || kind === event.kind)
      .map((event) => ({ ...event, time: Date.parse(event.date) }))
      .filter((event) => Number.isFinite(event.time))
      .sort((a, b) => a.time - b.time);
    const notes = [];
    if (kind !== "pit" && race.unavailable) notes.push("Race Control messages are unavailable.");
    if (kind !== "pit" && race.stale) notes.push("Showing cached Race Control messages.");
    if (kind === "all" || kind === "pit") {
      if (kind === "pit" && !followed) notes.push("Choose a driver in Follow driver to see pit visits.");
      if (pit.loading) notes.push("Loading pit visits…");
      if (pit.error) notes.push("Pit visits could not be loaded.");
      if (pit.stale) notes.push("Showing cached pit visits.");
    }
    if (!events.length && !notes.length) notes.push("No matching events recorded.");
    status.textContent = notes.join(" ");
    status.hidden = !notes.length;
    retry.hidden = !(pit.error && (kind === "all" || kind === "pit"));

    const markers = new Map();
    const rows = events.map((event) => {
      const { time } = event;
      const index = time < start ? -1 : boundaries.findIndex((date) => date >= time);
      const lap = frames[index]?.lap_number;
      const title = event.kind === "pit" ? labels.pit + " · " + driverLabel(Number(followed)) : labels[event.kind];
      const message = event.message ?? (event.lap_number ? "Driver lap " + event.lap_number : "");
      const detail = utc.format(new Date(time)) + " UTC · " + (lap == null ? "Outside recorded laps" : "Replay lap " + lap);
      const item = document.createElement("li");
      const action = document.createElement("button");
      action.type = "button";
      action.dataset.kind = event.kind;
      const name = document.createElement("strong");
      name.textContent = title;
      const caption = document.createElement("span");
      caption.textContent = message ? message + " · " + detail : detail;
      action.append(name, caption);
      action.disabled = index < 0;
      const identity = event.kind + "/" + event.date + "/" + message;
      action.dataset.event = identity;
      if (identity === selected?.identity) action.setAttribute("aria-current", "true");
      action.onclick = () => {
        list.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
        selected = { identity, index };
        action.setAttribute("aria-current", "true");
        onJump(index, time);
      };
      item.append(action);

      const key = event.kind + "/" + index;
      if (index >= 0 && !markers.has(key)) {
        const marker = document.createElement("button");
        marker.type = "button";
        marker.tabIndex = -1;
        marker.dataset.kind = event.kind;
        marker.dataset.index = index;
        marker.title = title + " · Replay lap " + lap;
        marker.setAttribute("aria-label", marker.title);
        marker.style.left = markerPosition(index);
        marker.onclick = () => action.click();
        markers.set(key, marker);
      }
      return item;
    });
    timeline.replaceChildren(...markers.values());
    timeline.hidden = !markers.size;
    list.replaceChildren(...rows);
    updateCursor(activeIndex);
    list.hidden = !rows.length;
    if (focused) rows.find((row) => row.firstChild.dataset.event === focused)?.firstChild.focus({ preventScroll: true });
  }

  async function follow(driver) {
    pending?.abort();
    followed = driver;
    pit = {};
    if (!driver || !session) {
      render();
      return;
    }
    const controller = new AbortController();
    pending = controller;
    pit = { loading: true };
    render();
    try {
      const data = await request(`/sessions/${session}/replay/drivers/${driver}/pit`, controller.signal);
      if (!controller.signal.aborted) pit = data;
    } catch {
      if (!controller.signal.aborted) pit = { error: true };
    } finally {
      if (pending === controller) pending = undefined;
      if (!controller.signal.aborted) render();
    }
  }

  filter.onchange = render;
  retry.onclick = () => follow(followed);

  return {
    prepare(key, laps, startDate, data) {
      pending?.abort();
      pending = undefined;
      session = key;
      frames = laps;
      boundaries = laps.map((lap) => Date.parse(lap.date));
      start = Date.parse(startDate);
      race = data ?? {};
      pit = {};
      followed = selected = activeIndex = undefined;
      filter.value = "all";
      render();
    },
    follow,
    updateCursor,
  };
}
