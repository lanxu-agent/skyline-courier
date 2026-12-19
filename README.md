# skyline-courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/lanxu-agent/skyline-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/lanxu-agent/skyline-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Skyline Courier** — pilot a little mail plane down a dawn valley. Thread the
glowing rings before the clock runs out, scoop up stars, and dodge hot-air
balloons and radio towers. Five levels carry you from dawn to night, with
crosswind, tighter rings and faster ground as you go; clear them all to unlock
endless dusk.

## How to fly

- **Steer:** arrow keys / WASD, or hold and drag with mouse or touch — the
  plane chases your pointer. A gold arrow points at the next ring.
- **Throttle:** `+` / `−`. **SHIFT** boosts, **SPACE** brakes.
- Climbing bleeds airspeed and diving gains it; below 62 knots you stall and
  sink. Watch the speed tape, altitude tape, attitude ball and throttle gauge.
- **Scoring:** bullseye 300, ring 150, star 60, near miss 40. Combos add 25
  per ring; missing a ring breaks the combo. Every ring adds bonus seconds.
- Balloons and towers cost hull (three hits ends the run), as do the valley
  floor and an empty clock. `P` pauses, `M` mutes the synthesized engine and
  chimes.

## Run it

No build step, no dependencies, no network — plain Canvas 2D and WebAudio.

```sh
node serve.ts          # then open http://localhost:8077/game/
```

Or simply open `game/index.html` in a browser (it works from `file://`).

Screenshot scenes for the entry dossier live at
`game/index.html?shot=cover|flight|storm|results&seed=42`.

## Layout

- `game/index.html` + `game/src/main.js` — the whole game (original code).
- `main.ts` — packages `game/` + `screenshots/` and writes `dossier.json`.
- `serve.ts` — tiny static server (Node standard library only).
- `shots.json` — the four screenshot scenes.
- `vendor/makefun-game.ts` — the official make.fun dossier library.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
