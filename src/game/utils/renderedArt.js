import Phaser from 'phaser';
import { collectReferenced } from './bakeGraphics';

/* Pre-rendered 3D art (made by the dev art studio, see scripts/render-art.mjs).
   public/game-art/manifest.json lists, per level scene, which static Graphics objects have
   a 3D-rendered replacement: image tiles in the Graphics' local coordinates. */

const MANIFEST_KEY = 'game-art-manifest';
const ART_ROOT = '/game-art/';

export function queueArtManifest(scene) {
    if (!scene.cache.json.exists(MANIFEST_KEY)) scene.load.json(MANIFEST_KEY, `${ART_ROOT}manifest.json`);
}

function manifest(scene) {
    return scene.cache.json.get(MANIFEST_KEY) || null;
}

export const artTextureKey = (sceneKey, index, tile) => `art-${sceneKey}-${index}-${tile}`;

/** Queue every image a level needs. Returns how many were queued. */
export function queueLevelArt(loaderScene, sceneKey) {
    const m = manifest(loaderScene);
    const level = m?.scenes?.[sceneKey];
    if (!level) return 0;
    let n = 0;
    if (sceneKey === 'Level2Scene' && m.plane && !loaderScene.textures.exists('art-plane')) {
        loaderScene.load.image('art-plane', `${ART_ROOT}${m.plane.file}`);
        n++;
    }
    for (const [index, entry] of Object.entries(level)) {
        entry.tiles.forEach((t, k) => {
            const key = artTextureKey(sceneKey, index, k);
            if (!loaderScene.textures.exists(key)) { loaderScene.load.image(key, `${ART_ROOT}${t.file}`); n++; }
        });
    }
    return n;
}

/**
 * The scene's top-level Graphics in a stable order: by depth, then creation order. (Phaser
 * sorts its display list by depth once it starts rendering; a stable sort makes the order the
 * same before and after that.) Index i in this list is the key used by the art manifest.
 */
export function artGraphics(scene) {
    return scene.children.list.filter(o => o.type === 'Graphics').sort((a, b) => a.depth - b.depth);
}

/**
 * Swap static Graphics for their pre-rendered 3D images, where every tile is loaded.
 * `entries` maps Graphics index -> { tiles: [{ key, x0, y0, w, h, res }] }.
 */
export function applyRenderedArt(scene, entries) {
    const graphics = artGraphics(scene);
    const referenced = collectReferenced(scene);
    let used = 0;
    for (const [index, entry] of entries) {
        const g = graphics[index];
        if (!g || !entry.tiles.length || !entry.tiles.every(t => scene.textures.exists(t.key))) continue;
        const at = scene.children.getIndex(g);
        const refs = referenced.get(g);
        if (refs && entry.tiles.length === 1) {
            // A prop the scene moves around: one image whose origin is the Graphics' local (0, 0).
            const t = entry.tiles[0];
            const img = new Phaser.GameObjects.Image(scene, g.x, g.y, t.key)
                .setOrigin(-t.x0 / t.w, -t.y0 / t.h).setScale(1 / t.res)
                .setScrollFactor(g.scrollFactorX, g.scrollFactorY).setDepth(g.depth).setAlpha(g.alpha);
            scene.children.addAt(img, at);
            for (const [holder, key] of refs) holder[key] = img;
        } else if (!refs) {
            entry.tiles.forEach((t, k) => {
                const img = new Phaser.GameObjects.Image(scene, g.x + t.x0, g.y + t.y0, t.key)
                    .setOrigin(0, 0).setScale(1 / t.res)
                    .setScrollFactor(g.scrollFactorX, g.scrollFactorY).setDepth(g.depth).setAlpha(g.alpha);
                img.zoneId = g.zoneId;
                scene.children.addAt(img, at + k);
            });
        } else continue;
        g.destroy();
        used++;
    }
    return used;
}

/** Entries for a scene from the loaded manifest (textures must already be loaded). */
export function manifestEntries(scene) {
    const sceneKey = scene.sys.settings.key;
    const level = manifest(scene)?.scenes?.[sceneKey];
    const entries = new Map();
    if (!level) return entries;
    for (const [index, entry] of Object.entries(level)) {
        entries.set(Number(index), {
            tiles: entry.tiles.map((t, k) => ({ ...t, key: artTextureKey(sceneKey, index, k) })),
        });
    }
    return entries;
}

/* ── 3D character sprite sheets ─────────────────────────────────────────── */

export const characterKey = (stage) => `char3d-stage${stage}`;

/** Queue the character sheets for these growth stages. */
export function queueCharacterSheets(loaderScene, stages) {
    const chars = manifest(loaderScene)?.characters || {};
    let n = 0;
    for (const stage of stages) {
        const entry = chars[stage];
        if (!entry || loaderScene.textures.exists(characterKey(stage))) continue;
        loaderScene.load.image(characterKey(stage), `${ART_ROOT}${entry.file}`);
        n++;
    }
    return n;
}

/** The loaded sheet for a stage (with its named frames registered), or null. */
export function characterSheet(scene, stage) {
    const entry = manifest(scene)?.characters?.[stage];
    const key = characterKey(stage);
    if (!entry || !scene.textures.exists(key)) return null;
    const tex = scene.textures.get(key);
    if (!tex.has('idle0')) {
        for (const [name, [x, y, w, h]] of Object.entries(entry.frames)) tex.add(name, 0, x, y, w, h);
    }
    return { ...entry, key };
}

/** Free a level's art textures (they are reloaded if the level is played again). */
export function releaseLevelArt(scene) {
    const prefix = `art-${scene.sys.settings.key}-`;
    for (const key of scene.textures.getTextureKeys()) if (key.startsWith(prefix)) scene.textures.remove(key);
}

/** Free character sheets for stages below `stage` (the character only grows up). */
export function releaseOutgrownCharacters(scene, stage) {
    for (let s = 1; s < stage; s++) if (scene.textures.exists(characterKey(s))) scene.textures.remove(characterKey(s));
}

/**
 * Warm the browser cache with a level's art and character sheets (plain fetches, no textures),
 * so the level's own loader gets them instantly later without loading anything twice.
 */
export function prefetchLevelArt(scene, sceneKey, stages = []) {
    const m = manifest(scene);
    if (!m) return;
    const files = [];
    for (const entry of Object.values(m.scenes?.[sceneKey] || {})) entry.tiles.forEach(t => files.push(t.file));
    for (const stage of stages) if (m.characters?.[stage]) files.push(m.characters[stage].file);
    for (const f of files) fetch(`${ART_ROOT}${f}`, { priority: 'low' }).catch(() => {});
}
