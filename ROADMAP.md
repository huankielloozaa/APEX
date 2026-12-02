# APEX Roadmap

APEX 1.0 includes all major views, from Telemetry to Settings. The next milestones make it easier to revisit and share a specific race analysis.

## 1. Race Replay events

- [x] Fetch Race Control messages for Safety Car, VSC, and red flags. Keep the original timestamps and message text.
- [x] Load pit visits from OpenF1 for the driver selected in **Follow driver**.
- [x] Add events to the replay timeline, with filters by event type and a keyboard-accessible event list.
- [x] Jump to the matching lap and time when GPS samples are available. In **Position history**, jump to the matching lap.
- [x] Place the event list and timing tower beside the map on desktop. Put the map first on narrow screens and label the timeline with the current lap.

**Done when** you can jump to a Safety Car deployment and a selected driver's pit visit in the 2023 Singapore Grand Prix, with the map and timing tower showing the same moment.

## 2. Shareable analysis links

- [x] Store the selected tab, season, Grand Prix, and session in the URL.
- [x] Include the driver and lap for Telemetry, both laps for Driver Comparison, and the replay lap and followed driver for Race Replay.
- [x] Add **Copy link** and restore the view when a link is opened or the page is refreshed.
- [x] Handle links to sessions or laps that are unavailable from the source. Keep the context that can be restored and explain what is missing.

**Done when** a link opened in a new tab restores the selected lap or comparison with the filters already in place.

## 3. Navigation between views

- [ ] Add **Open in Telemetry** for the selected lap in Lap Analysis.
- [ ] Link Race Replay events to the followed driver's lap in Lap Analysis or stint in Tyre Strategy when those data are available.
- [ ] Carry the session, driver, and lap between views. Restore the replay position when returning.

**Done when** you can jump from a pit visit in Race Replay to the corresponding stint and return to the same replay moment.

## 4. Verification and documentation

- [ ] Test the complete workflow on a race with DRS, a 2026 race, and a session with missing samples.
- [ ] Check the main actions on mobile, with the keyboard, and in both themes.
- [ ] Refresh the README, screenshots, and example analysis links.

**Done when** you can find an event, open it, share it, and replay it from the link on desktop and mobile.

## Work that depends on data availability

- [ ] Add charts for actual Active Aero and Overtake use when a verified source publishes timestamped states for individual drivers. See the [development log](PROGRESS.md#active-aero-and-overtake-mode) for the findings so far.
