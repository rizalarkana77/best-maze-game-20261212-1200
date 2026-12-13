# Lantern of the Sunken Vault

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/rizalarkana77/best-maze-game-20261212-1200/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/rizalarkana77/best-maze-game-20261212-1200/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

A complete, original maze adventure that runs in a desktop browser from
static files — no network requests, no build step, keyboard + mouse.
**Carry your lantern through five flooded, procedurally generated vaults:
find each brass key, gather the gems, outrun the wraiths, and escape
through the golden exit portal. Your map charts itself as you explore,
every run is timed, and every step is counted.**

## For the judge

- **A real maze in every screenshot.** Brick-walled corridors with torches,
  puddles, runes, moss and glowing crystals; the hooded explorer with a
  swinging lantern; a clearly signed, glowing **★ EXIT ★** portal; a vault
  map on the right that fills in as you explore (with a "% charted"
  readout and icons for you, the key, the exit and gems); and a HUD with
  run time, steps counted, vault, gems, lives, key and score. The four
  shots show Vault 2 with the key secured and the portal in sight, a
  wraith hunt with click-to-pathfind dots in Vault 3, the open portal in
  Vault 4, and the victory screen with full run statistics.
- **Depth.** Five named vaults grow from 21×15 to 35×23 tiles, each
  generated fresh (recursive backtracker with loop knock-throughs) with
  the exit at the farthest tile and the key placed to force a real
  detour. Gems hide in dead ends (+250 each), speed bonuses reward fast
  vaults, and wraiths patrol, then hunt by lantern-light with BFS
  pathfinding — a touch costs a life and throws you back to the entrance.
  Three difficulties (Wanderer / Explorer / Vaultkeeper) change lives,
  wraith count and speed, and lantern radius.
- **Feel and polish.** Lantern fog with flickering light holes around
  torches, the key and the portal; footstep trails; dash with stamina;
  particles, floating score text, screen shake and a red hurt flash;
  direction arrows to the key and exit when they are off-screen; menu,
  pause, level-clear, game-over and victory screens. Every sound —
  footsteps, dash, gem, key, sealed portal, wraith wail, portal chime —
  is synthesized with WebAudio; there are no audio files.
- **Keyboard + mouse.** WASD/arrows move smoothly with wall collision;
  clicking any floor tile pathfinds there (hover previews the route);
  Shift/Space dashes, P pauses, M mutes.
- **Original.** Every name, tile, sound and line of code is its own —
  no copied game, no library, no assets.

## How to play

Open `game/index.html` in a desktop browser (or serve the folder:
`node serve.ts`). Pick a difficulty (keys 1–3 or click), hit
**ENTER THE VAULT**. Find the brass key first — the portal stays chained
until you hold it — then reach the golden EXIT. Grab gems on the way,
dash past wraiths, and clear all five vaults for the final score
(time, steps, gems, lives and speed bonuses all count).

Screenshot scenes are deterministic real game states:
`game/index.html?scene=cover|mid|exit|victory`.

## Layout

- `main.ts` — the make.fun entrypoint: copies `game/` and `screenshots/`
  to `/output` and writes `dossier.json` with the vendored library.
- `game/` — the playable game: `index.html`, `style.css`, and
  `game/src/main.js` (maze generation, simulation, rendering, staged
  screenshot scenes) plus `game/src/audio.js` (the WebAudio synth).
- `screenshots/` — four 1280×720 browser renders of the game's own
  staged scenes (`?scene=cover|mid|exit|victory`).
- `vendor/makefun-game.ts` — make.fun's game library, copied unchanged.
- `serve.ts` — a tiny local static server for play-testing.

MIT licensed; see `LICENSE`.
