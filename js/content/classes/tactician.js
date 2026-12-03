// Tactician: a Tier 2 class (Divination), promoted from the Warlord.
//
// File format: js/content/README.md.

export const key = 'tactician';

export const job = {
    maxHp: 50, maxMp: 34,
    spd: 9, atk: 11, def: 8, mat: 6, mdf: 9,
    move: 4, eva: 14,
    skillsetName: 'Battle Plans',
    tier: 2,
    learnable: {
        exploit_opening: { sp: 1 },
        delay: { sp: 1, requires: 'exploit_opening' },
        seize_the_moment: { sp: 2, requires: 'exploit_opening' },
        read_the_battle: { sp: 1, requires: 'exploit_opening' },
        initiative: { sp: 2, requires: 'exploit_opening' },
    },
    builds: [
        {
            key: 'speed', name: 'Ally Speed',
            desc: 'Strike first and keep the party moving: Exploit Opening hits hard and brings your next turn sooner, Initiative gives the whole party a big head start each battle, and Seize the Moment speeds up a whole group of allies at once.',
            steps: ['initiative', 'exploit_opening+', 'seize_the_moment', 'exploit_opening+', 'seize_the_moment+', 'rally'],
        },
        {
            key: 'disrupt', name: 'Disruption',
            desc: 'Pin the enemy down, then punish them: Pinning Strike hits from range, slows the target and pushes its next turn back, Read the Battle breaks up spells and slows the caster, and Exploit Opening hits slowed enemies 50% harder.',
            steps: ['delay', 'read_the_battle', 'delay+', 'exploit_opening+', 'read_the_battle+', 'delay+', 'exploit_opening+'],
        },
    ],
    spriteKey: 'royal_mage',
    char: 'T', color: '#aa88ff',
    schools: ['divination'],
    desc: 'A warlord who fights the clock. The Tactician pins enemies down and strikes while they\'re slowed, hurries the party along, and disrupts spells before they land. Every battle starts already a step ahead.',
    ai: { melee: true },
};

export const abilities = {
    // A group order: the ally and everyone beside them (the Warlord's Rally is the single one).
    seize_the_moment: {
        extends: 'rally', name: 'Seize the Moment', range: 3, aoe: 1, mpCost: 12, ctGain: 35,
        desc: 'You spot the perfect moment for a whole group. The ally and every ally next to them get a jump on their speed gauges.',
    },

    // Kept as `delay` so saved runs keep it. A strike now, not a turn spent only on the gauge.
    delay: {
        name: 'Pinning Strike', type: 'physical', range: 4, aoe: 0, mpCost: 10, actionCost: 45,
        targetType: 'enemy', basePower: 0.7, animType: 'shot', projectileColor: '#aa88ff', chargeTime: 0,
        ctGain: -45, applyStatus: 'slow', statusDuration: 1,
        desc: 'A shot that pins the enemy in place. Deals damage, slows it for {turns} and pushes its next turn back.',
    },

    exploit_opening: {
        extends: 'attack', name: 'Exploit Opening', basePower: 1.2, mpCost: 6, actionCost: 38, selfCtGain: 35,
        bonusVsStatus: { slow: 1.5 },
        desc: 'A strike into a gap in the enemy\'s guard. Your own next turn comes sooner, and it hits slowed enemies 50% harder.',
    },

    read_the_battle: {
        extends: 'brace', name: 'Read the Battle', trigger: 'enemyCharge', chance: 0.6, selfStatus: null,
        delayCharge: 30, chargeRange: 5, attackerStatus: { status: 'slow', duration: 1 },
        desc: 'When an enemy within 5 tiles starts charging a spell, may disrupt it: the charge is set back and the caster is slowed for 1 turn.',
    },

    initiative: {
        extends: 'support', name: 'Initiative', passiveMpCost: 0, dmgDealt: null, partyStartCt: 30,
        desc: 'Every battle is planned in advance. The whole party opens with a big head start on its speed gauges.',
    },
};
