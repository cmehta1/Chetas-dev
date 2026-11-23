import Phaser from 'phaser';

/* ─────────────────────────────────────────────────────────────────────────────
   Static-graphics baking.

   Phaser redraws every Graphics object from its command list on every frame: each
   circle, rounded rect and path is re-triangulated 60 times a second, even when it
   never changes and is far off screen. The level backgrounds are thousands of such
   shapes, which made the game run at 10–15 fps on ordinary laptops and phones.

   After a level is built, bakeStaticGraphics() paints each static Graphics object
   once into canvas textures (sharp, with true curves and proper anti-aliasing) and
   swaps it for plain images in the same draw-order slot. Images cost one quad each.

   Only the part of a layer the camera can ever show is baked (parallax layers are
   wide but scroll slowly), and content is split into tiles trimmed to what is
   actually drawn, which keeps texture memory and overdraw low.
   ──────────────────────────────────────────────────────────────────────────── */

const ARC = 0, BEGIN_PATH = 1, CLOSE_PATH = 2, FILL_RECT = 3, LINE_TO = 4, MOVE_TO = 5,
    LINE_STYLE = 6, FILL_STYLE = 7, FILL_PATH = 8, STROKE_PATH = 9, FILL_TRIANGLE = 10,
    STROKE_TRIANGLE = 11;

/** Number of arguments after each command id. Anything else is not baked. */
const ARGS = { [ARC]: 7, [BEGIN_PATH]: 0, [CLOSE_PATH]: 0, [FILL_RECT]: 4, [LINE_TO]: 2, [MOVE_TO]: 2,
    [LINE_STYLE]: 3, [FILL_STYLE]: 2, [FILL_PATH]: 0, [STROKE_PATH]: 0, [FILL_TRIANGLE]: 6, [STROKE_TRIANGLE]: 6 };

const TILE_PX = 1024;          // max tile width in texture pixels
const VIEW_PAD = 160;          // world units of slack around what the camera can reach
let uid = 0;

/**
 * Register a canvas as a texture.
 * - Unlike Phaser's addCanvas(), no CPU copy of every pixel is kept (CanvasTexture reads the
 *   whole canvas back with getImageData), which was most of the time spent preparing a level.
 * - Edges are clamped: Phaser makes power-of-two textures repeat, and bilinear filtering then
 *   bleeds the opposite edge into a visible line along the image's border.
 */
export function addCanvasTexture(scene, key, canvas) {
    const renderer = scene.sys.game.renderer;
    if (renderer.gl) {
        return scene.textures.addGLTexture(key, renderer.canvasToTexture(canvas, null, true));
    }
    const texture = scene.textures.create(key, canvas, canvas.width, canvas.height);
    texture.add('__BASE', 0, 0, 0, canvas.width, canvas.height);
    return texture;
}

const rgba = (color, alpha) => `rgba(${(color >>> 16) & 255},${(color >>> 8) & 255},${color & 255},${alpha})`;

/**
 * Walk a command buffer once and work out, for every drawing command, the local-space
 * box it paints. Returns null if the buffer uses something we don't reproduce.
 */
function analyse(buf) {
    const draws = [];          // { at, x0, y0, x1, y1 }
    let lineWidth = 1;
    let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
    const addPt = (x, y, r = 0) => {
        if (x - r < px0) px0 = x - r;
        if (y - r < py0) py0 = y - r;
        if (x + r > px1) px1 = x + r;
        if (y + r > py1) py1 = y + r;
    };
    for (let i = 0; i < buf.length;) {
        const cmd = buf[i];
        const n = ARGS[cmd];
        if (n === undefined) return null;
        switch (cmd) {
            case BEGIN_PATH: px0 = py0 = Infinity; px1 = py1 = -Infinity; break;
            case MOVE_TO: case LINE_TO: addPt(buf[i + 1], buf[i + 2]); break;
            case ARC: addPt(buf[i + 1], buf[i + 2], buf[i + 3]); break;
            case LINE_STYLE: lineWidth = buf[i + 1]; break;
            case FILL_PATH:
                if (px1 >= px0) draws.push({ at: i, x0: px0, y0: py0, x1: px1, y1: py1 });
                break;
            case STROKE_PATH:
                if (px1 >= px0) {
                    const m = lineWidth * 2 + 1;
                    draws.push({ at: i, x0: px0 - m, y0: py0 - m, x1: px1 + m, y1: py1 + m });
                }
                break;
            case FILL_RECT: {
                const x = buf[i + 1], y = buf[i + 2], w = buf[i + 3], h = buf[i + 4];
                draws.push({ at: i, x0: Math.min(x, x + w), y0: Math.min(y, y + h), x1: Math.max(x, x + w), y1: Math.max(y, y + h) });
                break;
            }
            case FILL_TRIANGLE: case STROKE_TRIANGLE: {
                const xs = [buf[i + 1], buf[i + 3], buf[i + 5]], ys = [buf[i + 2], buf[i + 4], buf[i + 6]];
                const m = cmd === STROKE_TRIANGLE ? lineWidth * 2 + 1 : 0;
                draws.push({ at: i, x0: Math.min(...xs) - m, y0: Math.min(...ys) - m, x1: Math.max(...xs) + m, y1: Math.max(...ys) + m });
                break;
            }
        }
        i += n + 1;
    }
    return draws;
}

/**
 * Replay a command buffer into a 2D context, the way Phaser's WebGL renderer draws it.
 * Drawing commands whose box misses `clip` are skipped.
 */
function replay(ctx, buf, drawBoxes, clip) {
    ctx.beginPath();
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    let d = 0;
    const visible = at => {
        while (d < drawBoxes.length && drawBoxes[d].at < at) d++;
        const b = drawBoxes[d];
        return b && b.at === at && b.x1 >= clip.x0 && b.x0 <= clip.x1 && b.y1 >= clip.y0 && b.y0 <= clip.y1;
    };
    for (let i = 0; i < buf.length;) {
        const cmd = buf[i];
        switch (cmd) {
            case ARC: ctx.arc(buf[i + 1], buf[i + 2], buf[i + 3], buf[i + 4], buf[i + 5], buf[i + 6]); break;
            case BEGIN_PATH: ctx.beginPath(); break;
            case CLOSE_PATH: ctx.closePath(); break;
            case MOVE_TO: ctx.moveTo(buf[i + 1], buf[i + 2]); break;
            case LINE_TO: ctx.lineTo(buf[i + 1], buf[i + 2]); break;
            case LINE_STYLE: ctx.lineWidth = buf[i + 1]; ctx.strokeStyle = rgba(buf[i + 2], buf[i + 3]); break;
            case FILL_STYLE: ctx.fillStyle = rgba(buf[i + 1], buf[i + 2]); break;
            case FILL_PATH: if (visible(i)) ctx.fill(); break;
            case STROKE_PATH: if (visible(i)) ctx.stroke(); break;
            case FILL_RECT: if (visible(i)) ctx.fillRect(buf[i + 1], buf[i + 2], buf[i + 3], buf[i + 4]); break;
            case FILL_TRIANGLE: case STROKE_TRIANGLE:
                if (visible(i)) {
                    // A separate path, so an open path being built around it is left alone (as in WebGL).
                    const p = new Path2D();
                    p.moveTo(buf[i + 1], buf[i + 2]);
                    p.lineTo(buf[i + 3], buf[i + 4]);
                    p.lineTo(buf[i + 5], buf[i + 6]);
                    p.closePath();
                    if (cmd === FILL_TRIANGLE) ctx.fill(p); else ctx.stroke(p);
                }
                break;
        }
        i += ARGS[cmd] + 1;
    }
}

/**
 * World-x range that an object with scroll factor `sf` can appear in, for a camera that is
 * `W` canvas pixels wide. Mirrors Phaser's Camera#preRender / #clampX maths.
 */
function reachableX(cam, sf, W) {
    if (!cam.useBounds) return [-Infinity, Infinity];
    const b = cam.getBounds();
    const dw = W / cam.zoom;
    const sMin = b.x + (dw - W) / 2;
    const sMax = Math.max(sMin, sMin + b.width - dw);
    return [sf * sMin + W / 2 - dw / 2 - VIEW_PAD, sf * sMax + W / 2 + dw / 2 + VIEW_PAD];
}

/**
 * Local-x range of a scroll-factor object that can ever be on screen. On phones in portrait
 * the camera is narrowed to the visible strip and parallax layers are shifted to match
 * (see cameraViewport.js); rotating to landscape undoes that, so cover both cases.
 */
function reachableLocal(scene, g) {
    const cam = scene.cameras.main;
    const sf = g.scrollFactorX;
    const full = scene.scale.width;
    const [a0, a1] = reachableX(cam, sf, cam.width);
    const [b0, b1] = reachableX(cam, sf, full);
    const shiftBack = (1 - sf) * (full - cam.width) / 2;
    return [Math.min(a0 - g.x, b0 - g.x - shiftBack), Math.max(a1 - g.x, b1 - g.x - shiftBack)];
}

/**
 * Game objects the scene keeps a handle on (in its own fields, or in arrays / plain records
 * stored there), with every place that holds them. Those may be moved or changed later.
 */
function collectReferenced(scene) {
    const seen = new Set();
    const refs = new Map();       // object -> [[holder, key], ...]
    const visit = (holder, key, depth) => {
        const v = holder[key];
        if (!v || typeof v !== 'object') return;
        if (v instanceof Phaser.GameObjects.GameObject) {
            if (!refs.has(v)) refs.set(v, []);
            refs.get(v).push([holder, key]);
            return;
        }
        if (seen.has(v) || depth > 3) return;
        seen.add(v);
        if (Array.isArray(v)) { v.forEach((_, i) => visit(v, i, depth + 1)); return; }
        const proto = Object.getPrototypeOf(v);
        if (proto !== Object.prototype && proto !== null) return;   // only plain records
        Object.keys(v).forEach(k => visit(v, k, depth + 1));
    };
    for (const k of Object.keys(scene)) {
        if (k === 'sys' || k === 'game' || k === 'children' || k === 'add' || k === 'make') continue;
        visit(scene, k, 0);
    }
    return refs;
}

/**
 * Paint one Graphics object into a single texture and return an Image that draws exactly like
 * it: same position, rotation pivot (its local 0,0), scale, alpha and visibility.
 * Returns null if it can't be reproduced or would need an oversized texture.
 */
function graphicsToImage(scene, g, resolution, keys) {
    const buf = g.commandBuffer;
    const draws = analyse(buf);
    if (!draws || !draws.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of draws) {
        x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0);
        x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1);
    }
    x0 = Math.floor(x0 * resolution - 1) / resolution;
    y0 = Math.floor(y0 * resolution - 1) / resolution;
    x1 = Math.ceil(x1 * resolution + 1) / resolution;
    y1 = Math.ceil(y1 * resolution + 1) / resolution;
    const w = Math.round((x1 - x0) * resolution), h = Math.round((y1 - y0) * resolution);
    if (w < 1 || h < 1 || w > 2048 || h > 2048) return null;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(resolution, 0, 0, resolution, -x0 * resolution, -y0 * resolution);
    replay(ctx, buf, draws, { x0, y0, x1, y1 });
    const key = `baked-part-${++uid}`;
    addCanvasTexture(scene, key, canvas);
    keys.push(key);

    return new Phaser.GameObjects.Image(scene, g.x, g.y, key)
        .setOrigin(-x0 / (x1 - x0), -y0 / (y1 - y0))
        .setScale(g.scaleX / resolution, g.scaleY / resolution)
        .setRotation(g.rotation)
        .setScrollFactor(g.scrollFactorX, g.scrollFactorY)
        .setDepth(g.depth)
        .setAlpha(g.alpha)
        .setVisible(g.visible)
        .setBlendMode(g.blendMode);
}

/**
 * Replace static Graphics in a scene with baked image tiles.
 * @param {Phaser.Scene} scene
 * @param {{ resolution?: number }} [options] texture pixels per world unit (defaults to the camera zoom)
 */
export function bakeStaticGraphics(scene, options = {}) {
    const started = performance.now();
    const cam = scene.cameras.main;
    const baseRes = options.resolution || cam.zoom;
    const referenced = collectReferenced(scene);
    const keys = [];
    let pixels = 0, baked = 0, kept = 0;

    const list = scene.children.list.slice();
    for (const g of list) {
        if (g.type !== 'Graphics') continue;
        const tweening = scene.tweens.getTweensOf(g).length > 0;
        if (tweening || g.noBake) { kept++; continue; }
        if (referenced.has(g) || !g.visible || g.rotation !== 0 || g.scaleX !== 1 || g.scaleY !== 1) {
            // The scene keeps a handle on this one and may move it (e.g. bobbing props), so it
            // becomes one image in its place and the scene's handles are pointed at that image.
            // Anything the scene redraws later must be marked `noBake`.
            const img = graphicsToImage(scene, g, baseRes * 1.25, keys);
            if (!img) { kept++; continue; }
            scene.children.addAt(img, scene.children.getIndex(g));
            for (const [holder, key] of referenced.get(g) || []) holder[key] = img;
            g.destroy();
            baked++;
            continue;
        }
        const buf = g.commandBuffer;
        const draws = analyse(buf);
        if (!draws) { kept++; continue; }

        // Distant parallax layers (low scroll factor) are soft, low-contrast shapes: bake them at a
        // lower resolution with a touch of blur, which reads as atmospheric depth and saves memory.
        const sf = g.scrollFactorX;
        const res = baseRes * (g.bakeResolution ?? (sf >= 0.9 ? 1 : Math.max(0.5, 0.5 + sf * 0.6)));
        const blur = g.bakeBlur ?? (sf < 0.5 ? (0.5 - sf) * 2.4 : 0);
        const tileW = TILE_PX / res;   // a whole number of texture pixels per column
        const [lx0, lx1] = reachableLocal(scene, g);
        const pad = blur * 2;

        // Group the painted boxes into fixed-width columns and trim each column to its content.
        const cols = new Map();
        for (const b of draws) {
            const x0 = Math.max(b.x0 - pad, lx0), x1 = Math.min(b.x1 + pad, lx1);
            if (x1 <= x0) continue;
            for (let k = Math.floor(x0 / tileW); k * tileW < x1; k++) {
                const c = cols.get(k) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
                c.x0 = Math.min(c.x0, Math.max(x0, k * tileW));
                c.x1 = Math.max(c.x1, Math.min(x1, (k + 1) * tileW));
                c.y0 = Math.min(c.y0, b.y0 - pad);
                c.y1 = Math.max(c.y1, b.y1 + pad);
                cols.set(k, c);
            }
        }

        const images = [];
        for (const [k, c] of [...cols.entries()].sort((a, b) => a[0] - b[0])) {
            // Snap the tile to whole texture pixels; tile edges on the column grid stay shared.
            const x0 = c.x0 === k * tileW ? c.x0 : Math.floor(c.x0 * res) / res;
            const x1 = c.x1 === (k + 1) * tileW ? c.x1 : Math.ceil(c.x1 * res) / res;
            const y0 = Math.floor(c.y0 * res) / res;
            const y1 = Math.ceil(c.y1 * res) / res;
            const w = Math.round((x1 - x0) * res), h = Math.round((y1 - y0) * res);
            if (w < 1 || h < 1) continue;

            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            const clip = { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
            if (blur) {
                // Blur on a larger canvas, then keep the middle, so tile edges don't fade out.
                const m = Math.ceil(pad * res);
                const big = document.createElement('canvas');
                big.width = w + m * 2;
                big.height = h + m * 2;
                const bctx = big.getContext('2d');
                bctx.setTransform(res, 0, 0, res, m - x0 * res, m - y0 * res);
                replay(bctx, buf, draws, clip);
                ctx.filter = `blur(${blur * res}px)`;      // one blur pass for the whole tile
                ctx.drawImage(big, -m, -m);
                ctx.filter = 'none';
                big.width = big.height = 0;
            } else {
                ctx.setTransform(res, 0, 0, res, -x0 * res, -y0 * res);
                replay(ctx, buf, draws, clip);
            }

            const key = `baked-${scene.sys.settings.key}-${++uid}`;
            addCanvasTexture(scene, key, canvas);
            keys.push(key);
            pixels += w * h;

            const img = new Phaser.GameObjects.Image(scene, g.x + x0, g.y + y0, key)
                .setOrigin(0, 0)
                .setScale(1 / res)
                .setScrollFactor(g.scrollFactorX, g.scrollFactorY)
                .setDepth(g.depth)
                .setAlpha(g.alpha)
                .setBlendMode(g.blendMode);
            images.push(img);
        }

        // Keep the original draw order: the tiles take the Graphics' place in the display list.
        const idx = scene.children.getIndex(g);
        images.forEach((img, j) => scene.children.addAt(img, idx + j));
        g.destroy();
        baked++;
    }

    scene.events.once('shutdown', () => keys.forEach(k => scene.textures.exists(k) && scene.textures.remove(k)));
    scene.bakeStats = { ms: Math.round(performance.now() - started), baked, kept, textures: keys.length, megapixels: +(pixels / 1e6).toFixed(2) };
    return scene.bakeStats;
}

/**
 * Bake the Graphics parts of a container hierarchy (e.g. the animated character) into images,
 * keeping each part's position, rotation pivot and draw order. Properties on the containers
 * that pointed at a part (like `character.headGfx`) are re-pointed at its image.
 */
export function bakeContainerGraphics(scene, root, resolution) {
    const keys = [];
    const swapped = new Map();
    const containers = [];
    const walk = parent => {
        containers.push(parent);
        for (const child of parent.list.slice()) {
            if (child.type === 'Container') { walk(child); continue; }
            if (child.type !== 'Graphics' || child.noBake) continue;
            const img = graphicsToImage(scene, child, resolution, keys);
            if (!img) continue;
            parent.addAt(img, parent.getIndex(child));
            parent.remove(child, true);
            swapped.set(child, img);
        }
    };
    walk(root);
    for (const c of containers) {
        for (const k of Object.keys(c)) if (swapped.has(c[k])) c[k] = swapped.get(c[k]);
    }
    root.once('destroy', () => keys.forEach(k => scene.textures.exists(k) && scene.textures.remove(k)));
    return root;
}
