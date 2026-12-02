const formatTime = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", timeZone: "UTC" });

function stateName(enabled) {
  return enabled == null ? "Unknown" : enabled ? "Enabled" : "Disabled";
}

export function createAvailabilityTimeline() {
  const panel = document.getElementById("replay-availability");
  const badge = document.getElementById("replay-availability-state");
  const caption = document.getElementById("replay-availability-caption");
  const bar = document.getElementById("replay-availability-bar");
  const cursor = document.getElementById("replay-availability-cursor");
  const heading = document.getElementById("replay-availability-title");
  const zones = document.getElementById("replay-availability-zones");
  const zoneList = document.getElementById("replay-availability-zone-list");
  let events = [];
  let start;
  let end;
  let current;

  function show(date) {
    if (panel.hidden) return;
    const time = +new Date(date);
    if (!Number.isFinite(time)) return;
    const state = events.findLast((event) => event.time <= time);
    if (state !== current) {
      current = state;
      badge.textContent = stateName(state?.enabled);
      badge.dataset.state = badge.textContent.toLowerCase();
    }
    if (!cursor.hidden) {
      cursor.style.left = Math.max(0, Math.min(100, (time - start) / (end - start) * 100)) + "%";
    }
  }

  return {
    prepare(data, lastDate, name) {
      panel.hidden = !data;
      events = [];
      current = undefined;
      badge.textContent = "Unknown";
      badge.dataset.state = "unknown";
      if (!data) return;
      heading.textContent = name + " availability";
      zones.open = false;
      zones.hidden = !data.zones?.length;
      zoneList.replaceChildren(...(data.zones ?? []).map(({ date, enabled, zone }) => {
        const item = document.createElement("li");
        item.textContent = formatTime.format(new Date(date)) + " UTC · Zone " + zone + " · " + stateName(enabled);
        return item;
      }));

      end = Date.parse(lastDate);
      events = data.events.map(({ date, enabled }) => ({ time: Date.parse(date), enabled }))
        .filter(({ time }) => Number.isFinite(time) && time <= end);
      start = Math.min(Date.parse(data.start), events[0]?.time ?? Infinity);
      const duration = end - start;
      cursor.hidden = !events.length || !(duration > 0);
      const segments = [];
      let after = start;
      let enabled;
      for (const event of [...events, { time: end }]) {
        if (event.time > after) {
          const segment = document.createElement("span");
          segment.className = "replay-availability-segment";
          segment.dataset.state = stateName(enabled).toLowerCase();
          segment.style.width = (event.time - after) / duration * 100 + "%";
          segment.title = stateName(enabled) + " · " + formatTime.format(after) + "–" + formatTime.format(event.time) + " UTC";
          segment.setAttribute("role", "img");
          segment.setAttribute("aria-label", segment.title);
          segments.push(segment);
        }
        after = event.time;
        enabled = event.enabled;
      }
      bar.replaceChildren(...segments);
      caption.textContent = data.unavailable ? "Race Control data could not be loaded."
        : !events.length ? "No session-wide " + name + " messages were recorded."
        : data.stale ? "Cached Race Control messages for the whole session."
        : "Race Control messages for the whole session.";
    },
    show,
  };
}
