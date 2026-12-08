// The stages a Rift Horde hero fights through, in unlock order: clearing one (beating its boss)
// opens the next. Each stage is one of Riftbreak's realm chains (run/data/realms.js CHAINS):
// it looks and sounds like the chain's first realm, fields creatures from every realm of the
// chain (the deeper ones arriving later), and ends with the chain's deepest boss.
// Later stages hit harder (realmMult).
//
// Stage ids are chain ids. The first chain (The Wild Frontiers) has the same id as its one realm.
export const SURVIVOR_REALMS = [
    'wild_frontiers', 'verdant_wilds', 'crystal_caverns', 'the_kingdom', 'university_ruins',
    'the_abyss', 'the_void_pact', 'the_unraveling', 'the_rift_throne',
];

/** Enemy toughness for the stage at `index` in SURVIVOR_REALMS. */
export function realmMult(index) {
    return 1 + 0.2 * Math.max(0, index);
}

export function realmIndex(stageId) {
    return SURVIVOR_REALMS.indexOf(stageId);
}
