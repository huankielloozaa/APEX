import { createChampionshipProgression } from "./championship-progression.js";

const get = (id) => document.getElementById(id);
const pointsFormat = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 });
const roundDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

function node(tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

export function createChampionship({ request, options, years, onSelection }) {
  const season = get("championship-season");
  const round = get("championship-round");
  const driverMode = get("championship-drivers");
  const constructorMode = get("championship-constructors");
  const status = get("championship-status");
  const retry = get("championship-retry");
  const card = get("championship-table");
  const hero = get("championship-leader");
  const rail = get("championship-rail");
  const roundTrack = get("championship-round-track");
  const titleJump = get("championship-title-jump");
  let rounds = new Map();
  let roundButtons = new Map();
  let titles = {};
  let pending;
  let opened = false;
  let data;
  let catalogueStale = false;
  const progression = createChampionshipProgression({ request, options, pointsFormat, selectRound });

  function showStatus(message = "", retryAction = null) {
    status.textContent = message;
    status.hidden = !message;
    retry.hidden = !retryAction;
    retry.onclick = retryAction;
  }

  function begin() {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    data = undefined;
    card.hidden = true;
    hero.hidden = true;
    return controller;
  }

  function titleRound() {
    const award = titles[driverMode.checked ? "drivers" : "constructors"];
    if (!award) return null;
    const match = [...rounds].find(([, event]) => event.meetingKey === award.meeting_key);
    return match ? { key: match[0], event: match[1], award } : null;
  }

  function selectRound(key) {
    if (round.value === key) return;
    round.value = key;
    return loadStandings();
  }

  function revealActiveRound() {
    const active = roundButtons.get(round.value);
    if (active && roundTrack.clientWidth) {
      const start = active.offsetLeft;
      const end = start + active.offsetWidth;
      if (start < roundTrack.scrollLeft) roundTrack.scrollLeft = start;
      else if (end > roundTrack.scrollLeft + roundTrack.clientWidth) roundTrack.scrollLeft = end - roundTrack.clientWidth;
    }
  }

  new ResizeObserver(revealActiveRound).observe(roundTrack);

  function updateRoundRail() {
    for (const [key, button] of roundButtons) {
      button.tabIndex = key === round.value ? 0 : -1;
      if (key === round.value) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
    const event = rounds.get(round.value);
    get("championship-rail-current").textContent = event
      ? "R" + event.number + " · " + event.name + " · " + roundDate.format(new Date(event.session.date_start))
      : "";
    revealActiveRound();
    const title = titleRound();
    titleJump.hidden = !title;
    if (title) {
      const current = title.key === round.value;
      titleJump.disabled = current;
      get("championship-title-jump-label").textContent = current ? "Title clinched here" : "Title round · " + title.event.name;
      titleJump.onclick = () => selectRound(title.key);
    }
  }

  function renderRoundControls(selected) {
    const title = titleRound();
    options(round, [...rounds].map(([key, event]) => [
      key, "R" + event.number + " · " + event.name + (key === title?.key ? " · Title clinched" : ""),
    ]));
    if (rounds.has(selected)) round.value = selected;
    rail.hidden = !rounds.size;
    roundButtons = new Map([...rounds].map(([key, event]) => {
      const button = node("button", "");
      button.type = "button";
      button.className = "championship-round-marker";
      if (key === title?.key) button.classList.add("championship-title-marker");
      button.title = "Round " + Number(event.number) + " · " + event.name + (key === title?.key ? " · Title clinched" : "");
      button.setAttribute("aria-label", button.title);
      const number = node("small", "R" + event.number);
      if (key === title?.key) {
        const crown = node("span", "");
        crown.className = "championship-crown";
        crown.setAttribute("aria-hidden", "true");
        number.append(crown);
      }
      button.append(number, node("span", event.name.replace(/ Grand Prix$/, "")));
      button.onclick = () => selectRound(key);
      return [key, button];
    }));
    roundTrack.replaceChildren(...roundButtons.values());
    updateRoundRail();
  }

  function renderLeader(leader, runnerUp, drivers, event, title) {
    const identity = drivers ? leader?.driver_number : leader?.team_name;
    const isChampion = !!title && identity === title.award.winner &&
      Date.parse(event.session.date_start) >= Date.parse(title.event.session.date_start);
    hero.hidden = !leader;
    hero.classList.toggle("championship-clinched", isChampion);
    get("championship-crown").hidden = !isChampion;
    get("championship-title-source").hidden = !isChampion;
    if (!leader) return false;
    get("championship-leader-status").textContent = isChampion
      ? drivers ? "WORLD DRIVERS’ CHAMPION" : "WORLD CONSTRUCTORS’ CHAMPION"
      : "CHAMPIONSHIP LEADER";
    get("championship-leader-name").textContent = drivers ? leader.name ?? "#" + leader.driver_number : leader.team_name;
    get("championship-leader-points").textContent = pointsFormat.format(leader.points);
    get("championship-leader-advantage").textContent = runnerUp?.gap_to_leader == null ? "—" :
      pointsFormat.format(runnerUp.gap_to_leader);
    get("championship-leader-context").textContent = isChampion
      ? "Title clinched at the " + title.event.name + (title.award.session_name === "Sprint" ? " · Sprint" : "")
      : "After the " + event.name;
    if (isChampion) get("championship-title-source").href = title.award.source_url;
    return isChampion;
  }

  function render() {
    if (!data) return;
    const drivers = driverMode.checked;
    const rows = drivers ? data.drivers : data.constructors;
    const leader = rows.find((row) => row.position === 1);
    const event = rounds.get(round.value);
    get("championship-table-title").textContent = drivers ? "Driver standings" : "Constructor standings";
    get("championship-table-context").textContent = "After the " + event.name + " · " +
      roundDate.format(new Date(event.session.date_start));
    get("championship-name-heading").textContent = drivers ? "DRIVER" : "CONSTRUCTOR";
    get("championship-team-heading").hidden = !drivers;
    const isChampion = renderLeader(leader, rows.find((row) => row.position === 2), drivers, event, titleRound());
    get("championship-rows").replaceChildren(...rows.map((entry) => {
      const row = node("tr", "");
      if (isChampion && entry === leader) row.className = "championship-winner-row";
      const name = node("th", "");
      name.scope = "row";
      const label = node("span", drivers ? entry.code ?? "#" + entry.driver_number : entry.team_name);
      label.className = "driver-code";
      if (/^[0-9a-f]{6}$/i.test(entry.colour ?? "")) label.style.setProperty("--team", "#" + entry.colour);
      name.append(label);
      if (drivers && entry.name) name.append(document.createTextNode(entry.name));
      const points = node("td", pointsFormat.format(entry.points));
      points.className = "championship-points";
      const gap = node("td", entry.gap_to_leader == null || entry.position === 1 ? "—" : pointsFormat.format(entry.gap_to_leader));
      gap.className = "championship-gap";
      row.append(node("td", entry.position), name);
      if (drivers) row.append(node("td", entry.team ?? "—"));
      row.append(points, gap);
      return row;
    }));
    get("championship-empty").textContent = drivers ? "No driver standings were returned for this round." :
      "No constructor standings were returned for this round.";
    get("championship-empty").hidden = !!rows.length;
    card.hidden = false;
    progression.configure({
      year: season.value,
      kind: drivers ? "drivers" : "constructors",
      rounds,
      titleKey: titleRound()?.key,
      round: round.value,
      rows,
    });
  }

  async function loadStandings() {
    if (!round.value) return;
    onSelection();
    updateRoundRail();
    progression.setRound(round.value);
    const controller = begin();
    const { signal } = controller;
    showStatus("Loading championship standings…");
    try {
      const response = await request(`/sessions/${round.value}/championship`, signal);
      if (signal.aborted) return;
      data = response;
      render();
      const notices = [...data.warnings];
      if (data.stale || catalogueStale) notices.unshift("Showing cached championship data.");
      showStatus(notices.join(" "), data.retryable ? loadStandings : null);
    } catch (error) {
      if (!signal.aborted) showStatus(error.message, loadStandings);
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  async function loadRounds(preferredRound) {
    const controller = begin();
    progression.reset();
    const { signal } = controller;
    rounds = new Map();
    roundButtons = new Map();
    titles = {};
    rail.hidden = true;
    options(round, []);
    showStatus("Loading Grand Prix rounds…");
    try {
      const catalogue = await request("/seasons/" + season.value, signal);
      if (signal.aborted) return;
      catalogueStale = catalogue.stale;
      titles = catalogue.championship_titles ?? {};
      for (const event of catalogue.events) {
        const race = event.sessions.find((session) => session.session_name === "Race");
        if (race) rounds.set(String(race.session_key), {
          name: event.meeting_name,
          session: race,
          meetingKey: event.meeting_key,
          number: String(rounds.size + 1).padStart(2, "0"),
        });
      }
      renderRoundControls(rounds.has(preferredRound) ? preferredRound : [...rounds.keys()].at(-1));
      if (!rounds.size) {
        showStatus("No completed Grand Prix races are available for this season.", loadRounds);
        return;
      }
      await loadStandings();
    } catch (error) {
      if (!signal.aborted) showStatus(error.message, loadRounds);
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  options(season, years.map((year) => [year, year]));
  season.onchange = () => loadRounds();
  round.onchange = loadStandings;
  driverMode.onchange = constructorMode.onchange = () => {
    renderRoundControls(round.value);
    render();
    onSelection();
  };
  roundTrack.onkeydown = (event) => {
    const keys = [...roundButtons.keys()];
    const index = keys.indexOf(round.value);
    const move = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: keys.length - 1 };
    if (!Object.hasOwn(move, event.key)) return;
    event.preventDefault();
    const key = keys[Math.max(0, Math.min(keys.length - 1, move[event.key]))];
    if (key) {
      selectRound(key);
      roundButtons.get(key).focus();
    }
  };
  return {
    open(defaultSeason, linked) {
      if (opened) return;
      opened = true;
      if (years.includes(Number(defaultSeason))) season.value = String(defaultSeason);
      if (linked?.mode === "constructors") constructorMode.checked = true;
      return loadRounds(linked?.session);
    },
    selection: () => ({
      season: season.value,
      meeting: rounds.get(round.value)?.meetingKey,
      session: round.value,
      mode: driverMode.checked ? "drivers" : "constructors",
    }),
  };
}
