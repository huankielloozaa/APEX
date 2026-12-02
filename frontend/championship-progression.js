import { chartGrid, chartText, chartTone, tone } from "./theme.js?v=1";
const get = (id) => document.getElementById(id);
const colours = [
  chartTone("#62ccff", "#00699d"), chartTone("#ff8087", "#b72b39"), chartTone("#88d6a8", "#22734b"),
];
const MAX_SERIES = colours.length;
const shortEvent = ({ name }) => name.replace(/ Grand Prix$/, "");

export function createChampionshipProgression({ request, options, pointsFormat, selectRound }) {
  const panel = get("championship-progression");
  const plot = get("championship-progression-plot");
  const status = get("championship-progression-status");
  const retry = get("championship-progression-retry");
  const totalMode = get("championship-total-mode");
  const gapMode = get("championship-gap-mode");
  const previous = get("championship-chart-prev");
  const next = get("championship-chart-next");
  const roundName = get("championship-chart-round");
  const titleMarker = get("championship-progression-title-marker");
  const canvas = get("championship-progression-chart");
  const controls = Array.from({ length: MAX_SERIES }, (_, index) => ({
    select: get("championship-series-" + (index + 1)),
    stats: get("championship-series-stats-" + (index + 1)),
    points: get("championship-series-points-" + (index + 1)),
    change: get("championship-series-change-" + (index + 1)),
  }));
  const cache = new Map();
  let showGap = false;
  let context;
  let activeRound;
  let pending;
  let chart;

  function showStatus(message = "", canRetry = false) {
    status.textContent = message;
    status.hidden = !message;
    retry.hidden = !canRetry;
  }

  function rowLabel(row) {
    return context.kind === "drivers"
      ? [row.code, row.name].filter(Boolean).join(" · ") || "#" + row.driver_number
      : row.team_name;
  }

  function updateOptions() {
    controls.forEach(({ select }, index) => {
      const current = context.selected[index];
      const taken = new Set(context.selected.filter((_, slot) => slot !== index));
      const choices = [...context.names].filter(([key]) => !taken.has(key));
      options(select, [["", context.kind === "drivers" ? "Select driver" : "Select constructor"], ...choices]);
      select.value = current;
    });
  }

  function updateRound() {
    const keys = [...context.rounds.keys()];
    const index = keys.indexOf(activeRound);
    roundName.textContent = context.rounds.get(activeRound)?.name ?? "";
    previous.disabled = index < 1;
    next.disabled = index < 0 || index >= keys.length - 1;
    previous.onclick = () => selectRound(keys[index - 1]);
    next.onclick = () => selectRound(keys[index + 1]);

    const titleEvent = context.rounds.get(context.titleKey);
    titleMarker.hidden = !titleEvent;
    titleMarker.textContent = titleEvent ? "Title clinched · " + shortEvent(titleEvent) : "";
    titleMarker.onclick = () => selectRound(context.titleKey);

    const totals = context.history?.get(activeRound)?.points;
    const prior = context.history?.get(keys[index - 1])?.points;
    controls.forEach(({ stats, points, change }, slot) => {
      const id = context.selected[slot];
      stats.hidden = !id;
      const total = totals?.[id] ?? (context.standingsRound === activeRound ? context.standings.get(id) : undefined);
      const before = index === 0 ? 0 : prior?.[id];
      const delta = total == null || before == null ? null : Number((total - before).toFixed(3));
      points.textContent = total == null ? "— pts" : pointsFormat.format(total) + " pts";
      change.textContent = delta == null
        ? "Round change unavailable"
        : (delta >= 0 ? "+" : "") + pointsFormat.format(delta) + " this round";
    });
  }

  function draw() {
    chart?.destroy();
    chart = undefined;
    plot.hidden = true;
    const history = context.history;
    if (!history) return;
    if (!window.Chart) {
      showStatus("The points chart library could not be loaded.");
      return;
    }

    const keys = [...context.rounds.keys()];
    const events = [...context.rounds.values()];
    const missing = keys.filter((key) => !Object.keys(history.get(key)?.points ?? {}).length).length;
    function metric(key, id) {
      const round = history.get(key);
      const total = round?.points[id];
      if (total == null) return null;
      if (!showGap) return total;
      return round.leader_points == null ? null : Number((round.leader_points - total).toFixed(3));
    }

    const datasets = context.selected.flatMap((id, index) => id ? [{
      label: context.names.get(id),
      data: keys.map((key) => metric(key, id)),
      borderColor: colours[index],
      backgroundColor: colours[index],
      borderDash: index === 1 ? [6, 4] : index === 2 ? [2, 4] : [],
      borderWidth: 2,
      pointRadius: ({ dataIndex, dataset }) => {
        if (keys[dataIndex] === activeRound) return 4;
        return dataset.data[dataIndex - 1] == null && dataset.data[dataIndex + 1] == null ? 2 : 0;
      },
      pointHoverRadius: 5,
      spanGaps: false,
    }] : []);

    const notes = [];
    if (context.stale) notes.push("Showing cached season points.");
    if (missing) notes.push(missing + (missing === 1 ? " round has" : " rounds have") + " no recorded points.");
    if (showGap && keys.some((key) => history.get(key)?.leader_points == null && Object.keys(history.get(key)?.points ?? {}).length)) {
      notes.push("Some rounds have no recorded leader.");
    }
    const hasData = datasets.some(({ data }) => data.some((value) => value != null));
    if (!datasets.length) notes.push("Select a driver or constructor to plot their points.");
    else if (!hasData && missing < keys.length) {
      notes.push("No points history is available for the selected entries.");
    }
    showStatus(notes.join(" "), context.retryable);
    if (!hasData) return;

    const titleIndex = keys.indexOf(context.titleKey);
    const markers = {
      id: "championshipRoundMarkers",
      beforeDatasetsDraw({ ctx, chartArea, scales }) {
        function marker(index, colour, dash) {
          if (index < 0) return;
          const x = scales.x.getPixelForValue(index);
          ctx.setLineDash(dash);
          ctx.strokeStyle = colour;
          ctx.beginPath();
          ctx.moveTo(x, chartArea.top);
          ctx.lineTo(x, chartArea.bottom);
          ctx.stroke();
        }
        ctx.save();
        const selectedIndex = keys.indexOf(activeRound);
        if (selectedIndex >= 0) {
          const x = scales.x.getPixelForValue(selectedIndex);
          const left = Math.max(chartArea.left, x - 8);
          const right = Math.min(chartArea.right, x + 8);
          ctx.fillStyle = tone("#a5c8f021", "#0066cc17");
          ctx.fillRect(left, chartArea.top, right - left, chartArea.bottom - chartArea.top);
          if (selectedIndex !== titleIndex) marker(selectedIndex, tone("#a9bdd5", "#56718d"), []);
        }
        marker(titleIndex, tone("#ffd18b", "#805100"), [6, 4]);
        ctx.restore();
      },
      afterDatasetsDraw({ ctx, chartArea, scales }) {
        const index = keys.length - 1;
        const x = scales.x.getPixelForValue(index);
        const labels = datasets.filter((series) => series.data[index] != null).map((series) => ({
          text: series.label.split(" · ")[0],
          color: series.borderColor(),
          y: scales.y.getPixelForValue(series.data[index]),
        })).sort((a, b) => a.y - b.y);
        const spacing = 14;
        let minY = chartArea.top + 6;
        ctx.save();
        ctx.font = "600 11px system-ui";
        ctx.textBaseline = "middle";
        labels.forEach(({ text, color, y }, slot) => {
          const maxY = chartArea.bottom - 6 - spacing * (labels.length - slot - 1);
          const labelY = Math.max(minY, Math.min(y, maxY));
          minY = labelY + spacing;
          if (labelY !== y) {
            ctx.strokeStyle = color;
            ctx.beginPath();
            ctx.moveTo(x + 2, y);
            ctx.lineTo(x + 8, labelY);
            ctx.stroke();
          }
          ctx.fillStyle = color;
          let label = text;
          while (ctx.measureText(label).width > 65) label = label.slice(0, -2) + "…";
          ctx.fillText(label, x + 11, labelY);
        });
        ctx.restore();
      },
    };
    const metricName = showGap ? "Points behind leader" : "Championship points";
    canvas.setAttribute("aria-label", metricName + " by Grand Prix. Use the round buttons to select a round.");
    plot.hidden = false;
    try {
      chart = new window.Chart(canvas, {
        type: "line",
        data: { labels: events.map(shortEvent), datasets },
        plugins: [markers],
        options: {
          animation: false,
          maintainAspectRatio: false,
          layout: { padding: { left: 8, right: 75 } },
          interaction: { mode: "index", axis: "x", intersect: false },
          onClick(event, _active, instance) {
            const key = keys[instance.scales.x.getValueForPixel(event.x)];
            if (key) selectRound(key);
          },
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: {
              title: ([item]) => events[item.dataIndex].name + (item.dataIndex === titleIndex ? " · Title clinched" : ""),
              label: (item) => {
                const value = pointsFormat.format(item.parsed.y);
                return item.dataset.label + ": " + value + (showGap ? " pts behind" : " pts");
              },
            } },
          },
          scales: {
            x: { type: "category", offset: true, ticks: { color: chartText, maxTicksLimit: 9 }, grid: { color: chartGrid } },
            y: { beginAtZero: true, reverse: showGap, ticks: { color: chartText }, grid: { color: chartGrid },
              title: { display: true, text: metricName, color: chartText } },
          },
        },
      });
    } catch {
      plot.hidden = true;
      showStatus("The points chart could not be drawn.", true);
    }
  }

  async function load() {
    if (!context || pending) return;
    const state = context;
    const controller = new AbortController();
    pending = controller;
    const { signal } = controller;
    state.attempted = true;
    showStatus("Loading points history…");
    try {
      const history = await request(`/seasons/${state.year}/championship/${state.kind}/progression`, signal);
      if (signal.aborted) return;
      state.history = new Map(history.rounds.map((row) => [String(row.session_key), row]));
      state.stale = history.stale;
      state.retryable = history.retryable;
      for (const { points } of history.rounds) {
        for (const id of Object.keys(points)) {
          if (!state.names.has(id)) state.names.set(id, state.kind === "drivers" ? "#" + id : id);
        }
      }
      updateOptions();
      updateRound();
      draw();
    } catch (error) {
      if (!signal.aborted) showStatus(error.message, true);
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  function reset() {
    if (pending) {
      pending.abort();
      if (context && !context.history) context.attempted = false;
      pending = undefined;
    }
    chart?.destroy();
    chart = undefined;
    context = undefined;
    panel.hidden = true;
    plot.hidden = true;
  }

  controls.forEach(({ select }, index) => {
    select.onchange = () => {
      context.selected[index] = select.value;
      updateOptions();
      updateRound();
      draw();
    };
  });
  retry.onclick = load;
  function setMetric(gap) {
    if (showGap === gap) return;
    showGap = gap;
    gapMode.setAttribute("aria-pressed", String(gap));
    totalMode.setAttribute("aria-pressed", String(!gap));
    draw();
  }
  totalMode.onclick = () => setMetric(false);
  gapMode.onclick = () => setMetric(true);

  return {
    configure({ year, kind, rounds, titleKey, round, rows }) {
      const key = year + "/" + kind;
      let state = cache.get(key);
      const changed = context !== state || !state;
      if (changed) {
        reset();
        if (!state) {
          state = { year, kind, names: new Map(), selected: Array(MAX_SERIES).fill(""), initialized: false };
          cache.set(key, state);
        }
      }
      context = state;
      Object.assign(context, { rounds, titleKey });
      activeRound = round;
      panel.hidden = false;
      const ids = rows.map((row) => String(kind === "drivers" ? row.driver_number : row.team_name));
      context.standings = new Map(rows.map((row, index) => [ids[index], row.points]));
      context.standingsRound = round;
      rows.forEach((row, index) => context.names.set(ids[index], rowLabel(row)));
      if (!context.initialized && ids.length) {
        context.selected = controls.map((_, index) => ids[index] ?? "");
        context.initialized = true;
      }
      updateOptions();
      updateRound();
      if (context.history) draw();
      else if (!context.attempted) load();
    },
    setRound(key) {
      activeRound = key;
      if (context) updateRound();
      chart?.update("none");
    },
    reset() {
      reset();
      cache.clear();
    },
  };
}
