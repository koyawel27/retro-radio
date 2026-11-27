# M2 native checklist — all five skins + CLASSIC (for the user)

This is the final acceptance pass. It includes everything in
[M1-CHECKLIST.md](M1-CHECKLIST.md) (do that first if you have not) plus the
three later skins. Automated tests pass in Chromium; these steps check what
only the real Tauri/WebView2 window can show. Nothing is committed — build
from the working tree.

**Build/run (yours to do — the agent is not allowed to):** close the radio,
then `npm run dev` (or `npm run build` and run the exe).

Mark each line PASS / FAIL (+ a note) and send it back in one message.
Acceptance happens only when you say so.

## A. M1 items
1. All of M1-CHECKLIST.md sections A–E (CLASSIC unchanged, switching, DECK, PLATTER, general).

## B. Switching among all six
2. While one station plays, switch CLASSIC → DECK → PLATTER → RACK → FLIP → TIMBER → CLASSIC from SERVICE → DEVICE. Audio never stops or stutters; CLASSIC comes back at your size and position.
3. Relaunch while in each device skin once (or at least RACK and TIMBER): it starts in that skin.
4. Ctrl+Shift+F2 returns to CLASSIC from every skin.

## C. RACK (Winamp-inspired, 440 wide)
5. Window width is fixed at 440; dragging the bottom edge changes the height (minimum 420); the station list grows with it. Maximize works and stays 440 wide (centred).
6. "ON AIR FOR" digits count time on air; `--:--:--` when stopped. The preset rail tunes P1–P8 (never seeks).
7. A long station name scrolls smoothly in the ticker, also while the sleep timer runs.
8. MINI → 440×28 shade strip (Windows must allow it that small); ▾ restores, list scroll position kept.
9. On a smaller screen (e.g. 1366×768 laptop at 125 %), RACK is still selectable and opens at a height that fits.

## D. FLIP (desk clock, 560×210)
10. Flip cards show your local time; one card flips when the minute changes; no alarm anywhere.
11. Preset drum: click tunes, wheel steps, right-click stores.
12. LIST opens the station drawer below; MINI keeps the same size (FLIP is its own mini).
13. Sleep timer shows "SLEEP mm" under the clock.

## E. TIMBER (wooden receiver, 900×400)
14. Turning TUNING (drag, wheel, ←/→) moves the needle station by station with a short static sound and flicker, and the station only changes once you stop for a moment — never a burst of stations.
15. Turn, then press OFF straight away: the radio stays off. Turn, then press the playing preset straight away: it stays on that station.
16. PRESETS / FAVES / WORLD band keys change the scale; the plaque names the station under the needle; no MHz/kHz numbers anywhere.
17. Magic eye: dark (standby), flickering (tuning), closed ring (on air), thin sliver (no signal).
18. LOG CARD opens below for search; results become the WORLD band.
19. MINI → 400×120 dial strip; FULL restores.

## F. Display and content
20. At your normal Windows scale and, if possible, 125 % and 150 %: every skin readable, nothing clipped, drawers stay on screen.
21. A very long station name, a non-Latin name (Japanese, Arabic), a mixed Arabic+English name, and a station without metadata: readable in every skin.
22. Windows "reduce animations" on: reels, platter, needles, flip cards, magic eye stop.
23. Hidden to tray for a few minutes while playing in each animated skin (DECK, PLATTER, RACK, TIMBER): CPU stays low.

## G. Window edge cases (from the final review)
24. CLASSIC maximized → any device skin → CLASSIC: comes back maximized; un-maximizing restores your remembered normal size (430×660 centred if nothing remembered).
25. Minimize the window, switch skin while minimized (e.g. via tray mini toggle / Ctrl+Shift+F2 just before minimizing), then restore: the window takes the right size and position; nothing ends up at 0×0 or off-screen.
26. Quit in a device skin, relaunch, switch to CLASSIC: CLASSIC returns at its previously remembered size and position.
27. Task Manager: CPU with a device skin on air is lower than before (CLASSIC's hidden bars no longer draw).

## H. Report
28. Anything that felt wrong, slow or confusing — even if it "works".
