export function tone(dark, light) {
  return document.documentElement.dataset.theme === "light" ? light : dark;
}

export function chartTone(dark, light) {
  return () => tone(dark, light);
}

export const chartText = chartTone("#b6b6bd", "#505059");
export const chartGrid = chartTone("#323235", "#dedee4");
