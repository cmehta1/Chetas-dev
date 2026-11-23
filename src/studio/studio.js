import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { ZONES } from '../game/config/constants';
import { applyRenderedArt, artGraphics } from '../game/utils/renderedArt';
import { bakeStaticGraphics } from '../game/utils/bakeGraphics';
import { renderCharacterSheet } from './characterSheets';
import { buildTree } from './trees3D';
import { buildInstitution } from './institutions';
import { renderAirliner } from './airliner';
import { parseShapes, buildRelief, buildMountains, buildClouds, skyEnvironment, makeLights, renderRegion, getRenderer, OBLIQUE } from './sceneryTo3D';

/* Dev-only art studio, loaded by the game page with ?studio. scripts/render-art.mjs drives it:
   it starts each level, then asks for every static Graphics object to be rendered in 3D and
   saves the images to public/game-art/. */

const TILE_UNITS = 512;
let envPromise = null;

function environment() {
    if (!envPromise) {
        envPromise = new Promise((resolve) => {
            new RGBELoader().setPath('/models/').load('char_enviorment.hdr', (tex) => {
                const pmrem = new THREE.PMREMGenerator(getRenderer());
                const env = pmrem.fromEquirectangular(tex).texture;
                tex.dispose();
                pmrem.dispose();
                resolve(env);
            }, undefined, () => resolve(null));
        });
    }
    return envPromise;
}

const sceneGraphics = artGraphics;

/** A cloud layer: only pale, light-filled blobs (ellipses). */
function isCloud(shapes, meta) {
    if (meta.art === 'clouds') return true;
    return shapes.length > 0 && shapes.every((s) => {
        const r = (s.color >> 16) & 255, gr = (s.color >> 8) & 255, b = s.color & 255;
        return s.kind === 'poly' && r > 170 && gr > 170 && b > 170 && s.pts.length > 8;
    });
}

function zoneAt(x) {
    return ZONES.find(z => x >= z.startX && x < z.endX) || ZONES[0];
}

function describe(g, i) {
    return {
        i, depth: g.depth, sf: g.scrollFactorX, x: g.x, y: g.y, alpha: g.alpha,
        art: g.art || (g.flatLook ? 'flat' : ''), noBake: !!g.noBake, cmds: g.commandBuffer.length,
    };
}

async function renderGraphics(game, sceneKey, index) {
    const scene = game.scene.getScene(sceneKey);
    const g = sceneGraphics(scene)[index];
    const meta = describe(g, index);
    if (meta.noBake || meta.art === 'flat' || !meta.cmds) return { meta, tiles: [] };
    const shapes = parseShapes(g.commandBuffer);
    if (!shapes || !shapes.length) return { meta, tiles: [] };

    const parallax = meta.sf < 0.9;
    const three = new THREE.Scene();
    let content, deepest = 0, layerAlpha = 1, res = 2, blur = 0, extraBoxes = null;
    // Pick lighting for where this layer sits in the world. Parallax layers are drawn in world
    // coordinates around their zone and then offset (g.x), so use the drawing's own coordinates.
    const xs = shapes.map(s => (s.box[0] + s.box[2]) / 2 + (parallax ? 0 : g.x)).sort((a, b) => a - b);
    const zone = g.zoneId !== undefined ? ZONES[g.zoneId] : zoneAt(xs[Math.floor(xs.length / 2)]);
    const night = zone.theme === 'flight';
    const dusk = false;   // (kept for a dusk rig; every zone except the flight is daytime now)

    if (meta.art === 'mountains') {
        content = new THREE.Group();
        shapes.filter(s => s.kind === 'poly').forEach((s, k) => {
            // Natural rock/vegetation tones, nudged toward the layer's own (sky-derived) colour.
            const far = meta.depth <= -17;
            const tone = new THREE.Color(zone.theme === 'hobby-park' ? 0x5f7f4f : far ? 0x64708a : 0x667a5c).lerp(new THREE.Color(s.color), 0.3);
            if (night) tone.multiplyScalar(0.42);
            if (dusk) tone.lerp(new THREE.Color(0x7d6a86), 0.35);
            const m = buildMountains(s, { color: tone.getHex(), depth: far ? 220 : 140, seed: index + k, rough: far ? 1.2 : 0.8 });
            content.add(m);
        });
        layerAlpha = meta.depth <= -17 ? 0.62 : 0.72;
        deepest = 220;
        res = 1.1;
        blur = 0.6;
    } else if (g.institution) {
        // Institutions: dedicated 3D models of the real buildings (src/studio/institutions.js).
        const model = buildInstitution({ ...g.institution, lighting: dusk ? 'dusk' : night ? 'night' : 'day' });
        content = model.group;
        extraBoxes = [model.box];
        deepest = model.depth;
    } else if (g.treeSpecs) {
        // Trees: grown in 3D from their specs rather than converted shape by shape.
        content = new THREE.Group();
        extraBoxes = [];
        for (const spec of g.treeSpecs) {
            const t = buildTree(spec, parallax ? 0.45 : 1);
            content.add(t.group);
            extraBoxes.push(t.box);
            deepest = Math.max(deepest, t.depth);
        }
        if (parallax) {
            const alphas = shapes.map(s => s.alpha).sort((a, b) => a - b);
            layerAlpha = Math.min(1, alphas[Math.floor(alphas.length / 2)] * 1.4);
            res = Math.max(0.9, 0.9 + meta.sf * 1.4);
            blur = meta.sf < 0.5 ? (0.5 - meta.sf) * 1.6 : 0;
        }
    } else if (isCloud(shapes, meta)) {
        content = buildClouds(shapes, { night });
        const alphas = shapes.map(s => s.alpha).sort((a, b) => a - b);
        layerAlpha = Math.min(1, alphas[Math.floor(alphas.length / 2)] * 1.6 + 0.15);
        deepest = 70;
        res = 1.2;
        blur = parallax ? 1.1 : 0.7;      // clouds are soft-edged
    } else {
        const relief = buildRelief(shapes, { flatAlpha: parallax, depthScale: parallax ? 0.7 : 1, night: night || dusk });
        content = relief.group;
        deepest = relief.deepest;
        if (parallax) {
            const alphas = shapes.map(s => s.alpha).sort((a, b) => a - b);
            layerAlpha = alphas[Math.floor(alphas.length / 2)];
            res = Math.max(0.9, 0.9 + meta.sf * 1.4);
            blur = meta.sf < 0.5 ? (0.5 - meta.sf) * 2 : 0;
        }
    }
    three.add(content);
    // Outdoor light: a sky environment for reflections, plus sun and sky fill.
    const lights = makeLights(three, { night, dusk, env: skyEnvironment(getRenderer(), night) });

    // Bounds of the 2D content, grown up and to the right by the visible depth.
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const b of extraBoxes || shapes.map(sh => sh.box)) {
        bx0 = Math.min(bx0, b[0]); by0 = Math.min(by0, b[1]);
        bx1 = Math.max(bx1, b[2]); by1 = Math.max(by1, b[3]);
    }
    const pad = 3;
    bx0 -= pad; by1 += pad;
    bx1 += deepest * OBLIQUE.a + pad;
    by0 -= deepest * OBLIQUE.b + pad;
    if (meta.art === 'mountains') by0 -= 40;

    const tiles = [];
    const cols = Math.max(1, Math.ceil((bx1 - bx0) / TILE_UNITS));
    for (let c = 0; c < cols; c++) {
        const x0 = bx0 + c * TILE_UNITS, x1 = Math.min(bx1, x0 + TILE_UNITS);
        const region = {
            x0: Math.floor(x0 * res) / res, x1: Math.ceil(x1 * res) / res,
            y0: Math.floor(by0 * res) / res, y1: Math.ceil(by1 * res) / res,
        };
        let canvas = renderRegion(three, lights, region, res, 2);
        if (blur || layerAlpha < 1) {
            const out = document.createElement('canvas');
            out.width = canvas.width;
            out.height = canvas.height;
            const ctx = out.getContext('2d');
            if (blur) ctx.filter = `blur(${(blur * res).toFixed(2)}px)`;
            ctx.globalAlpha = layerAlpha;
            ctx.drawImage(canvas, 0, 0);
            canvas = out;
        }
        // Crop to the pixels actually painted (skip the tile if there are none): most tiles are
        // largely empty, and every texture pixel costs memory on the player's device.
        const W = canvas.width, H = canvas.height;
        const px = canvas.getContext('2d').getImageData(0, 0, W, H).data;
        let mx0 = W, my0 = H, mx1 = -1, my1 = -1;
        for (let yy = 0; yy < H; yy++) {
            for (let xx = 0; xx < W; xx++) {
                if (px[(yy * W + xx) * 4 + 3] > 3) {
                    if (xx < mx0) mx0 = xx;
                    if (xx > mx1) mx1 = xx;
                    if (yy < my0) my0 = yy;
                    my1 = yy;
                }
            }
        }
        if (mx1 < 0) continue;
        mx0 = Math.max(0, mx0 - 1); my0 = Math.max(0, my0 - 1);
        mx1 = Math.min(W - 1, mx1 + 1); my1 = Math.min(H - 1, my1 + 1);
        const cw = mx1 - mx0 + 1, ch = my1 - my0 + 1;
        const crop = document.createElement('canvas');
        crop.width = cw;
        crop.height = ch;
        crop.getContext('2d').drawImage(canvas, mx0, my0, cw, ch, 0, 0, cw, ch);
        tiles.push({ x0: region.x0 + mx0 / res, y0: region.y0 + my0 / res, w: cw / res, h: ch / res, res, data: crop.toDataURL('image/webp', 0.86) });
    }
    three.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    return { meta, tiles };
}

/** Render every eligible Graphics of a running level and swap the results in, to preview. */
async function preview(game, sceneKey, only) {
    const scene = game.scene.getScene(sceneKey);
    const list = sceneGraphics(scene).map(describe);
    const entries = new Map();
    const report = [];
    for (const m of list) {
        if (only && !only.includes(m.i)) continue;
        const t0 = performance.now();
        const { tiles } = await renderGraphics(game, sceneKey, m.i);
        report.push({ i: m.i, depth: m.depth, art: m.art, tiles: tiles.length, ms: Math.round(performance.now() - t0) });
        if (!tiles.length) continue;
        const keyed = [];
        for (let k = 0; k < tiles.length; k++) {
            const key = `studio-${sceneKey}-${m.i}-${k}-${Date.now()}`;
            await new Promise((resolve) => {
                scene.textures.once('addtexture-' + key, resolve);
                scene.textures.addBase64(key, tiles[k].data);
            });
            keyed.push({ ...tiles[k], key });
        }
        entries.set(m.i, { tiles: keyed });
    }
    applyRenderedArt(scene, entries);
    bakeStaticGraphics(scene);
    return report;
}

export function installStudio() {
    window.__studioMode = true;
    // Always use the live game: React's dev mode mounts (and discards) the game twice.
    const live = () => window.__game;
    window.__studio = {
        list: (sceneKey) => sceneGraphics(live().scene.getScene(sceneKey)).map(describe),
        render: (sceneKey, index) => renderGraphics(live(), sceneKey, index),
        preview: (sceneKey, only) => preview(live(), sceneKey, only),
        airplane: () => {
            const c = renderAirliner();
            return { data: c.toDataURL('image/webp', 0.9), w: c.width, h: c.height };
        },
        character: async (stage) => {
            const sheet = await renderCharacterSheet(stage, await environment());
            return { ...sheet, canvas: undefined, data: sheet.canvas.toDataURL('image/webp', 0.9) };
        },
    };
}
