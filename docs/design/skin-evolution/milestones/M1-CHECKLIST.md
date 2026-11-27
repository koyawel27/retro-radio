# M1 native checklist — DECK + PLATTER (for the user)

Nothing here has been run in the real app yet. Automated tests pass in
Chromium; these steps check what only the real Tauri/WebView2 window can show.
Nothing is committed — build from the working tree.

**Build/run (yours to do — the agent is not allowed to):** close the radio,
then `npm run dev` (or `npm run build` and run the exe).

Mark each line PASS / FAIL (+ a note). Report back in one message.

## A. CLASSIC is unchanged (do this first)
1. App opens as the usual radio (CLASSIC) with your favourites, presets, theme and volume intact.
2. Window opens at your usual size; it cannot be dragged smaller than 360×520.
3. All six themes still cycle with F2 (GAME KID if unlocked) and look as before.
4. MINI → 400×250 → RESTORE returns to the same size/position; also from a maximized window.
5. Tray: Play/Pause, Toggle mini size, close-to-tray all work as before.
6. SERVICE panel: everything as before, plus one new DEVICE row at the bottom (CLASSIC · DECK · PLATTER).
7. Shift+1 … Shift+8 stores the current station into that preset slot. *(Suspected pre-existing issue: on a US keyboard Shift+1 produces "!", which the key handler may ignore.)*

## B. Switching skins
8. SERVICE → DEVICE → DECK while a station plays: **audio does not stop or stutter**; window becomes 880×420, not resizable, no maximize button.
9. DECK → PLATTER → CLASSIC while playing: audio continuous every time; CLASSIC returns to **your** previous size and position.
10. Ctrl+Shift+F2 from DECK or PLATTER (also with the search box focused) → CLASSIC.
11. Quit while in DECK, relaunch → starts in DECK.
12. Maximize CLASSIC, switch to DECK → DECK at 880×420; back to CLASSIC.
13. CLASSIC near the right screen edge → DECK (wider) → window pulled fully on-screen.

## C. DECK
14. Song title shows when the station sends one; "No song title received" otherwise while on air.
15. Reels turn only on air; VU needles and speaker cones move with the music (proxy path).
16. ⏏ SHELF opens the tape shelf below; near the bottom of the screen the window moves up instead of going off-screen. Try at 125 % and 150 % Windows scaling if you can, and on a second monitor.
17. Volume knob: mouse wheel, drag, arrow keys. Presets: click tunes, right-click stores, ◀ TAPE / TAPE ▶ step.
18. MINI → 400×110 pocket player (Windows must allow it smaller than the full minimum); FULL restores 880×420. With the shelf open → MINI → FULL: shelf closed, no empty space left.
19. Window drag by the top strip; minimise / close buttons; close still hides to tray.
20. F2 switches SILVER ↔ BLACK and is remembered after relaunch.

## D. PLATTER
21. Tonearm rests (standby), swings in (tuning), sits on the record (on air), returns with a red lamp on NO SIGNAL.
22. Record spins only on air; dragging the record does nothing; clicking it plays/pauses.
23. CRATE opens the sleeve grid below; LIST toggles dense rows; search, filters, MORE work.
24. MINI → 250×250 "45" (square, dark corners): click plays/pauses, wheel changes volume, ←/→ steps presets, FULL restores.
25. F2 cycles WALNUT → MAPLE → SMOKE.

## E. General
26. One station with a very long name, one with a non-Latin name (e.g. Japanese, Arabic), one custom station without metadata — readable in DECK and PLATTER, nothing overlaps.
27. Windows "reduce animations" setting on → reels, platter and needles stop.
28. App hidden to tray for a few minutes while playing in DECK → CPU stays low (Task Manager).
