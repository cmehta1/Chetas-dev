import { ZONES } from './constants';

// Level definitions — each level groups zones and defines gameplay
export const LEVELS = [
    {
        id: 1,
        name: 'Early Days',
        subtitle: 'Gujarat, India',
        zoneIds: [0, 1],
        startX: 0,
        endX: 3000,
        playerStageStart: 1,
        playerStageEnd: 2,
        nextScene: 'LevelTransition',
    },
    {
        id: 2,
        name: 'Engineering',
        subtitle: 'B.E. Computer Science',
        zoneIds: [2, 3],
        startX: 3000,
        endX: 6200,
        playerStageStart: 3,
        playerStageEnd: 3,
        nextScene: 'LevelTransition',
    },
    {
        id: 3,
        name: 'Masters',
        subtitle: 'SUNY Binghamton',
        zoneIds: [4],
        startX: 6200,
        endX: 8200,
        playerStageStart: 4,
        playerStageEnd: 4,
        nextScene: 'LevelTransition',
    },
    {
        id: 4,
        name: 'Career',
        subtitle: 'Software Engineer',
        zoneIds: [5, 6, 7],
        startX: 8200,
        endX: 14000,
        playerStageStart: 5,
        playerStageEnd: 6,
        nextScene: 'LevelTransition',
    },
    {
        id: 5,
        bonus: true,              // shown as the "Bonus level", not "Level 5": hobbies aren't a career stage
        name: 'Hobbies & Interests',
        subtitle: 'Things I Love',
        zoneIds: [8],
        startX: 14000,
        endX: 16500,
        playerStageStart: 6,
        playerStageEnd: 6,
        nextScene: null,
    },
];

// Auto-jump triggers (spring pads that launched the player at terrain changes). None: the
// character only jumps when the player presses jump; slopes are walked up and down.
export const AUTO_JUMP_TRIGGERS = [];

/** Get level config for a given level id */
export function getLevelConfig(levelId) {
    return LEVELS.find(l => l.id === levelId);
}

/** Get zones for a given level */
export function getLevelZones(levelId) {
    const level = getLevelConfig(levelId);
    if (!level) return [];
    return level.zoneIds.map(id => ZONES[id]);
}
