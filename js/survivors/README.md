# Rift Horde

A survivors-style side game: pick a Riftbreak hero, hold off a realm's horde for 15 minutes,
then beat its boss. Weapons fire on their own; you only move. Every level-up offers three cards
(a new weapon, a level for one you own, or a passive). Open it from Settings > General > Side
Games. Its saves (`riftbreakers_survivors_*`) never touch the main game's.

## Where things live

| Folder | What |
|---|---|
| `data/` | All content and tuning, plain data: heroes, weapons (and evolutions), passives, shop, stages, economy |
| `sim/` | The game itself, pure and seeded: `world.js` (create/step), enemies, weapons, progression. Runs headless |
| `render/` | The 2D canvas view: sprites, ground, effects, numbers, bars |
| `ui/` | DOM: HUD, level-up cards, boss/evolution card, tooltips, styles |
| `scene.js`, `launch.js` | The stage scene and the start menu (heroes, realms, shop, evolutions) |

Shared 2D helpers other views can use are in `js/systems/`: `sprite-motion.js` (attack, hit,
death, walk and breathing motion), `canvas-sprite.js` (outlines, flashes), `particles-2d.js`
(BattleFx-style bursts), `canvas-bars.js` (Riftbreak's bar look on a canvas).

## Adding content

- **A weapon**: an entry in `data/weapons.js` `WEAPONS` with a `behaviour` (projectile, orbit,
  aura, chain, zone, tether, nova, arc, boomerang), an `element` (picks its colours and sprites
  from the main game's presets), an `icon`, `base` stats and exactly 7 `levels` (levels 2 to 8).
  Give it an evolution in `EVOLUTIONS` too (the tests expect one per weapon).
- **An evolution**: `EVOLUTIONS` in `data/weapons.js`: `from` (the weapon), `passive` (held at any
  level), a name, a description and a `boost` (`mul` / `add` on the weapon's top-level stats).
  It happens when an elite's chest is opened with the weapon at level 8 and the passive held.
- **A hero**: `data/heroes.js`, keyed by a Tier 1 class. Stats come from the class; the look is
  the class's starting gear on the body you pick. `free: true` or a gold `cost`.
- **A passive or shop upgrade**: `data/passives.js` / `data/meta.js`, raising one `stat` that
  `sim/hero.js` `heroMods` reads.
- **A stage**: `data/realms.js` `SURVIVOR_REALMS` lists realm chains in unlock order. A stage's
  creatures, elites and boss are built from the chain's Riftbreak encounters (`data/waves.js`),
  so new realm content shows up here on its own. `BOSS_ART` gives bosses phase sprites.

Icons are effects sprites by key, or `'category:key'` for any other skin sprite.

## Tuning and testing

- `npm test` runs `tests/survivors/` (data checks, the sim, saves, shared systems).
- `npm run balance:horde` has a bot play whole stages and prints clear rate, survival, levels,
  evolutions and damage by weapon. Options: `--class a,b`, `--realm <stage>`, `--runs N`,
  `--seed N`, `--meta max` (every shop upgrade), `--json`. The bot only runs away, so its numbers
  are a floor: compare heroes and changes against each other.
- `tests/harness/survivors.html` starts a stage straight away: `?class=&realm=&seed=&at=` (start
  time, e.g. 895 for the boss), `&god=1`, `&stress=500`, `&weapons=a,b&level=8`,
  `&passives=a,b`, `&chest=1`, `&revive=1`, `&autopick=1`.

## Art rules

Sprites always face the way they're drawn (never mirrored). Only colonist composites get an
outline; other art has its own (elites and bosses get a coloured ring as a marker). Bars use
Riftbreak's bar look. Use skin sprites rather than placeholders.
