Recommendations from Robby I want to look into:

1. What are the 3 most important systems in this game that make it fun?
2. What other systems could be simplified without impacting the systems in #1 (e.g. weapon enchantments)?
3. What systems could be fleshed out further without much added complexity for players (e.g. map tile heights for chasms and cliffs)?
4. Are there ways we can streamline any systems to lower complexity for players while making it clear that player choices matter?

## Answers (Nov 30 2026)

Battles are automatic, and most players will use the pre-made tactics rules. So the fun lives in
what the player decides before a fight.

**1. The three core systems**
- **Party building:** classes, skills and gear.
- **Battle prep:** scouting, deploy and stances.
- **The roguelike run:** path, pick 1 of 3, permadeath.

The rule editor stays as an advanced mode.

**2. Simplified (done)**
- **Facing:** visual only. Dodge works from every side, and the "turn to face" action is gone.
- **Randomness:** no damage spread, and no base crit (crit comes only from gear and skills).
- **Survive at 1 HP:** one effect, Undying. Providence and the Undying affix now give the status.
- **Statuses, 19 → 15:**
  - Shell → Protect (−20% all damage).
  - Hidden → Veiled (the next attack of any kind misses).
  - Frog → Weaken (ATK and MAT −25%).
  - Berserk removed.
- **Enchant → Transmute** at rest sites: pick an item, then choose 1 of 3 for its slot at the same rarity or better.
- **Relics:** 10 flat-stat relics retired. They still work in old runs.
  - New: Mirror Shard, Smelling Salts, Bounty Ledger and Forge Hammer.
- **Skill plans:** removed from the UI. Players use build focus or manual. Old plan-mode runs keep working.

**3. Fleshed out (done)**
- **Shoves and pulls:**
  - Into a pit, chasm, lava or void water, the unit is out of the battle. Bosses only teeter.
  - Off a 2+ level ledge, the unit takes fall damage. Into a wall, it takes a slam.
  - Users: Stone Fist, Bulwark Bash, Boar Charge, and Gravity Well (a pull).
- **New maps:** Rift Bridges (plank bridges over the void) and Cliff Terraces (tiers at 0, 3 and 6).
- **Sunken Isles:** void water is now a ring-out hazard. Spawns moved inland.
- **AI:** both AIs value shove kills and avoid edges near shovers.
- **Tactics:** new "near the edge" conditions and target choice.

**4. Choices that clearly matter (done)**
- **Stances:** Balanced / Aggressive / Guardian / Support / Skirmisher, set in the Party menu or at deploy.
- **Scouting:** threat tags on map nodes, plus briefing advice that points to stances.
- **Deploy:** raised tiles glow yellow. Risky tiles (enemy reach, or near an edge) glow orange.
- **"Will now: …"** under each unlearned skill and each promotion shows the tactics it adds.
- **Key moments** on the victory screen, and "Fired N× / Never fired" on tactics rules.

**Still open**
- Marshal, Tactician and Worldsinger sit just outside the ±10 band, as they did before this work.
- Mountain Pass could get a chasm and bridge too.
- Party synergy (class pairings) is deferred.
- Elements per realm (weak or resistant) is a possible next step.
- The skill-plan engine (skill-plans.js, skill-plan-panel.js) could be deleted once no saves use plan mode.
