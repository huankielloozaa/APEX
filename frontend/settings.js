const storageKey = "apex.preferences";
const defaults = { theme: "dark", speedUnit: "km/h", replaySpeed: 12, replayView: "map" };
const replaySpeeds = [6, 12, 24];

export function displaySpeed(kmh, unit) {
  return kmh == null ? null : unit === "mph" ? kmh / 1.609344 : kmh;
}

function validate(values) {
  return {
    theme: values?.theme === "light" ? "light" : defaults.theme,
    speedUnit: values?.speedUnit === "mph" ? "mph" : defaults.speedUnit,
    replaySpeed: replaySpeeds.includes(values?.replaySpeed) ? values.replaySpeed : defaults.replaySpeed,
    replayView: values?.replayView === "history" ? "history" : defaults.replayView,
  };
}

export function createSettings(onChange) {
  const theme = document.getElementById("settings-theme");
  const themeToggle = document.getElementById("theme-toggle");
  const unit = document.getElementById("settings-speed-unit");
  const speed = document.getElementById("settings-replay-speed");
  const view = document.getElementById("settings-replay-view");
  const status = document.getElementById("settings-status");
  let values = { ...defaults };
  try {
    values = validate(JSON.parse(window.localStorage.getItem(storageKey)));
  } catch {
    // Defaults also work when local storage is unavailable or malformed.
  }

  function render() {
    document.documentElement.dataset.theme = values.theme;
    theme.value = values.theme;
    themeToggle.textContent = values.theme === "light" ? "Dark mode" : "Light mode";
    unit.value = values.speedUnit;
    speed.value = String(values.replaySpeed);
    view.value = values.replayView;
  }

  function save(changes, message = "Preferences saved.") {
    const previous = values;
    values = validate({ ...values, ...changes });
    render();
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(values));
      status.textContent = message;
    } catch {
      status.textContent = "Preferences applied for this visit.";
    }
    onChange(values, previous);
  }

  theme.onchange = () => save({ theme: theme.value });
  themeToggle.onclick = () => save({ theme: values.theme === "dark" ? "light" : "dark" });
  themeToggle.hidden = false;
  unit.onchange = () => save({ speedUnit: unit.value });
  speed.onchange = () => save({ replaySpeed: Number(speed.value) });
  view.onchange = () => save({ replayView: view.value });
  document.getElementById("settings-reset").onclick = () => save(defaults, "Defaults restored.");
  render();
  return {
    get values() { return values; },
    setReplaySpeed: (replaySpeed) => save({ replaySpeed }),
  };
}
