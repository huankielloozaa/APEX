# APEX Development Log

**APEX 1.0 is the first official release.** It includes all major views, including GPS-based race replay, DRS and Overtake availability, lap telemetry, and championship standings.

The [APEX roadmap](ROADMAP.md) lists the next steps and their completion criteria.

## Session overview

APEX opens the latest completed race of the current season. Before the first Grand Prix of a season, it opens the latest completed race from an earlier season. You can choose any available season, Grand Prix, and session. Loading a session keeps the active tab open. APEX retrieves data from OpenF1 and caches it locally in SQLite.

## Lap telemetry

Overview shows the classification, circuit map, and weather. Telemetry shows speed, throttle, brake, engine RPM, and gear for the selected driver and lap. It opens the fastest recorded lap by default. Use the arrows to step through the driver's laps. The gear and DRS charts use stepped lines. For sessions through 2025, the DRS chart shows Off, Eligible, and On, with gaps where samples are missing. Hovering over one chart highlights the corresponding sample on the others when available.

The telemetry check for Lewis Hamilton's lap 47 at the 2023 Singapore Grand Prix returned 353 samples from OpenF1. The first sample showed 257 km/h and 10,726 RPM at 0.039 seconds into the lap.

## Driver Comparison

Driver Comparison lets you select two drivers from the same session and one lap for each. The selector shows the number and duration of each timed lap with a recorded start. Each driver's fastest eligible lap is selected by default. APEX estimates the distance from the start using speed samples.

**Same lap** lets you select one lap number available for both drivers. The driver cards show their individual lap times.

Above the charts, APEX shows the recorded lap times and their difference. Below the speed chart, it shows the estimated time delta over the shared distance. A linked cursor moves across both charts and can be pinned with a click.

Dragging across either chart zooms both to the same section. **Reset zoom** restores the full distance.

## Lap Analysis

Lap Analysis shows a driver's lap times in order, highlights the fastest lap, and leaves gaps where timing is missing. Selecting a lap shows its sector times and its delta to the driver's fastest recorded lap. Laps with a recorded start can be opened in Driver Comparison.

**Pace** keeps the data on one line and compresses the upper end of the scale when slow laps would obscure typical pace. **All laps** restores a linear scale. Sector deltas are relative to the corresponding sectors on the driver's fastest lap.

## Tyre Strategy

Tyre Strategy shows compounds, lap ranges, and stint lengths for one or two drivers on a shared lap axis. Pit-visit markers come from OpenF1. Selecting a stint opens Lap Analysis for that lap range. **Show Full Session** restores all recorded laps for the driver.

The pace chart below the stint timeline shares the same lap range. Its linked cursor shows each driver's lap time, tyre compound, and lap within the stint. A lap can be pinned from the chart or the selector.

## Race Replay

Race Replay shows the last recorded positions near the end of each lap in races and sprints. The lap slider and playback controls let you move through the session and follow a driver.

The position-history chart and timing tower update with playback. The summary shows the leader and the followed driver's position.

When recorded positions are available, the map animates them at 6×, 12×, or 24×. APEX interpolates between nearby samples and leaves longer gaps empty. You can seek within a lap or switch to **Position history**. Playback speed can be changed while the replay is running.

For seasons through 2025, Race Replay shows the session-wide DRS availability reported by Race Control. Messages for individual zones appear in an expandable list. [Race Control messages from Singapore 2023](https://api.openf1.org/v1/race_control?session_key=9165)

The event timeline and list show Safety Car, VSC, red flags, and pit visits for the followed driver. Each event shows its UTC timestamp and replay lap. Selecting an event seeks within the lap when GPS samples are available, or jumps to the lap in **Position history**. On desktop, Race events and the timing tower sit beside the map. On narrow screens, the map comes first.

The Singapore 2023 replay was checked by jumping to the Safety Car deployment on lap 20 in Position history and opening Zhou's pit visit at 12:07:52 UTC on the map. The map and timing tower showed the same moment.

## Shareable analysis links

**Copy link** saves the active tab and session. Telemetry links include the selected driver and lap. Driver Comparison links keep both drivers and laps and the comparison mode. Race Replay links keep the lap, followed driver, and display mode. When a linked selection is unavailable, APEX restores the available context and shows a notice.

## Championship

Championship shows the driver and constructor standings after a selected Grand Prix. The round tracker shows each Grand Prix's number and name. Points and standings order come from OpenF1. APEX uses those totals to calculate the gap to the leader. When a classified driver is absent from the selected race roster, APEX can use their details from the most recent earlier race or sprint in the same season.

The gold crown and title-round highlight come from Formula 1 confirmations. The card shows the champion from the round when the title was clinched and the championship leader in earlier rounds.

The chart compares total points or the gap to the leader for up to three drivers or constructors. The cards show each entry's total and points change since the previous Grand Prix. Select a round on the chart or use the round buttons. The gold button jumps to the title round. Missing data leaves a gap in the chart.

## Settings

Settings stores the theme, speed unit for Telemetry and Driver Comparison, and the default Race Replay view and playback speed in the browser. The theme can also be changed from the header. **Reset to defaults** restores dark mode, km/h, 12× playback, and the track map.

## Active Aero and Overtake Mode

On 2 December 2026, the raw OpenF1 samples checked were from the Australian Grand Prix (session `11234`, driver `#3`, lap 43, 313 samples) and the Qatar Grand Prix (session `11428`, driver `#12`, lap 37, 316 samples). The `drs` field was `null` in every sample in both sets. Neither set contained fields for Active Aero or Overtake Mode. [OpenF1 Car Data documentation](https://openf1.org/docs/#car-data)

In both sessions, Race Control published `OVERTAKE ENABLED` and `OVERTAKE DISABLED` as system availability messages. Individual driver use is unknown. The OpenF1 and FastF1 maintainers have documented this gap in the public data. [OpenF1](https://github.com/br-g/openf1/discussions/317) · [FastF1](https://github.com/theOehrly/Fast-F1/discussions/861) · [FIA](https://www.fia.com/news/f1s-new-era-everything-you-need-to-know-about-how-fia-making-formula-1-more-competitive-more)

Race Replay shows Overtake availability on the session timeline. On the Qatar 2026 map, you can toggle approximate markers for the normal-grip Straight Mode points and the Overtake detection and activation lines. [FIA circuit map](https://www.fia.com/system/files/decision-document/2026_qatar_grand_prix_-_competition_notes_-_circuit_map_pit_lane_drawing_emergency_exits_map_and_red_zone.pdf#page=2)

Per-driver charts remain on the roadmap until a data source publishes timestamped states for individual drivers.
