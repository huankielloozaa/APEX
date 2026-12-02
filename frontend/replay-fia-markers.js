// Normal-grip marks from the FIA map, aligned approximately to the OpenF1 Lusail trace.
const qatar2026 = {
  source: "https://www.fia.com/system/files/decision-document/2026_qatar_grand_prix_-_competition_notes_-_circuit_map_pit_lane_drawing_emergency_exits_map_and_red_zone.pdf#page=2",
  markers: [
    { label: "SM 1 / OT A", point: [517, -3935], offset: [-20, -18], overtake: true },
    { label: "SM 2", point: [-721, 7837], offset: [-18, -14] },
    { label: "SM 3", point: [2092, 2713], offset: [-18, 19] },
    { label: "SM 4", point: [3300, -1481], offset: [-18, -17] },
    { label: "OT D", point: [735, -4301], offset: [20, 17], overtake: true },
  ],
};

export function fiaMarkers(sessionKey) {
  return String(sessionKey) === "11428" ? qatar2026 : null;
}
