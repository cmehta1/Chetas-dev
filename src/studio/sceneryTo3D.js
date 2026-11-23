import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/* ─────────────────────────────────────────────────────────────────────────────
   Art studio: turns the game's 2D scenery (Phaser Graphics command lists) into lit 3D
   models and renders them back to images, offline (see scripts/render-art.mjs).

   Every filled shape becomes a solid: rectangles and outlines are extruded with
   rounded edges, circles become (leafy) spheres, strokes become thin bars. Shapes are
   stacked front-to-back in their drawing order, the way a diorama is built up: a
   window sits on its wall, a balcony in front of the window. Everything is anchored so
   its front face lines up with the original 2D layout, and the camera uses an oblique
   projection so depth shows as visible tops and right-hand sides without distorting
   positions. A sun with soft shadows and image-based light do the rest.
   ──────────────────────────────────────────────────────────────────────────── */

// Graphics command ids (Phaser 3.90)
const ARC = 0, BEGIN_PATH = 1, CLOSE_PATH = 2, FILL_RECT = 3, LINE_TO = 4, MOVE_TO = 5,
    LINE_STYLE = 6, FILL_STYLE = 7, FILL_PATH = 8, STROKE_PATH = 9, FILL_TRIANGLE = 10,
    STROKE_TRIANGLE = 11;
const ARGS = { [ARC]: 7, [BEGIN_PATH]: 0, [CLOSE_PATH]: 0, [FILL_RECT]: 4, [LINE_TO]: 2, [MOVE_TO]: 2,
    [LINE_STYLE]: 3, [FILL_STYLE]: 2, [FILL_PATH]: 0, [STROKE_PATH]: 0, [FILL_TRIANGLE]: 6, [STROKE_TRIANGLE]: 6 };

export const OBLIQUE = { a: 0.34, b: 0.26 };   // screen shift per unit of depth (right, up)

/** Parse a command buffer into simple shapes, in drawing order. Coordinates stay in 2D (y down). */
export function parseShapes(buf) {
    const shapes = [];
    let fill = { color: 0xffffff, alpha: 1 };
    let line = { width: 1, color: 0, alpha: 1 };
    let subpaths = [];
    let cur = null;
    let circle = null;          // set while the current path is exactly one full arc
    let pathOps = 0;
    const begin = () => { subpaths = []; cur = null; circle = null; pathOps = 0; };
    const ensure = (x, y) => { if (!cur) { cur = { pts: [[x, y]], closed: false }; subpaths.push(cur); } };
    for (let i = 0; i < buf.length;) {
        const c = buf[i];
        const n = ARGS[c];
        if (n === undefined) return null;
        switch (c) {
            case BEGIN_PATH: begin(); break;
            case MOVE_TO: cur = { pts: [[buf[i + 1], buf[i + 2]]], closed: false }; subpaths.push(cur); pathOps++; break;
            case LINE_TO: ensure(buf[i + 1], buf[i + 2]); cur.pts.push([buf[i + 1], buf[i + 2]]); pathOps++; break;
            case CLOSE_PATH: if (cur) cur.closed = true; break;
            case ARC: {
                const [x, y, r, a0, a1, acw] = [buf[i + 1], buf[i + 2], buf[i + 3], buf[i + 4], buf[i + 5], buf[i + 6]];
                let span = a1 - a0;
                if (acw && span > 0) span -= Math.PI * 2;
                if (!acw && span < 0) span += Math.PI * 2;
                if (pathOps === 0 && Math.abs(span) >= Math.PI * 2 - 0.01) circle = { x, y, r };
                else circle = null;
                const steps = Math.max(4, Math.ceil(Math.abs(span) * Math.max(3, r) / 3));
                for (let s = 0; s <= steps; s++) {
                    const a = a0 + (span * s) / steps;
                    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
                    ensure(px, py);
                    cur.pts.push([px, py]);
                }
                pathOps++;
                break;
            }
            case LINE_STYLE: line = { width: buf[i + 1], color: buf[i + 2], alpha: buf[i + 3] }; break;
            case FILL_STYLE: fill = { color: buf[i + 1], alpha: buf[i + 2] }; break;
            case FILL_PATH:
                if (circle) shapes.push({ kind: 'circle', ...circle, ...fill });
                else for (const sp of subpaths) if (sp.pts.length >= 3) shapes.push({ kind: 'poly', pts: sp.pts.slice(), ...fill });
                break;
            case STROKE_PATH:
                for (const sp of subpaths) {
                    const pts = sp.closed ? [...sp.pts, sp.pts[0]] : sp.pts;
                    for (let k = 1; k < pts.length; k++) shapes.push({ kind: 'line', p0: pts[k - 1], p1: pts[k], width: line.width, color: line.color, alpha: line.alpha });
                }
                break;
            case FILL_RECT: {
                const [x, y, w, h] = [buf[i + 1], buf[i + 2], buf[i + 3], buf[i + 4]];
                shapes.push({ kind: 'rect', x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h), ...fill });
                break;
            }
            case FILL_TRIANGLE:
                shapes.push({ kind: 'poly', pts: [[buf[i + 1], buf[i + 2]], [buf[i + 3], buf[i + 4]], [buf[i + 5], buf[i + 6]]], ...fill, roof: true });
                break;
            case STROKE_TRIANGLE: {
                const p = [[buf[i + 1], buf[i + 2]], [buf[i + 3], buf[i + 4]], [buf[i + 5], buf[i + 6]]];
                for (let k = 0; k < 3; k++) shapes.push({ kind: 'line', p0: p[k], p1: p[(k + 1) % 3], width: line.width, color: line.color, alpha: line.alpha });
                break;
            }
        }
        i += n + 1;
    }
    for (const s of shapes) {
        if (s.kind === 'rect') s.box = [s.x, s.y, s.x + s.w, s.y + s.h];
        else if (s.kind === 'circle') s.box = [s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r];
        else if (s.kind === 'poly') {
            const xs = s.pts.map(p => p[0]), ys = s.pts.map(p => p[1]);
            s.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        } else {
            const hw = s.width / 2;
            s.box = [Math.min(s.p0[0], s.p1[0]) - hw, Math.min(s.p0[1], s.p1[1]) - hw, Math.max(s.p0[0], s.p1[0]) + hw, Math.max(s.p0[1], s.p1[1]) + hw];
        }
    }
    return shapes;
}

const rgbOf = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const isFoliage = (hex) => {
    const [r, g, b] = rgbOf(hex);
    return g > r * 1.05 && g > b * 1.15;
};
const isGlass = (hex) => {
    const [r, g, b] = rgbOf(hex);
    return (b > 180 && b > r + 25 && g > 150) || (r > 235 && g > 225 && b > 150 && b < 215);   // sky-blue panes, lit cream panes
};
const isLitWindow = (hex) => {
    const [r, g, b] = rgbOf(hex);
    return r > 235 && g > 215 && b < 215;
};
const isBrick = (hex) => {
    const [r, g, b] = rgbOf(hex);
    return r > 110 && r > g * 1.3 && r > b * 1.3 && g < 140;
};

/* ── Procedural surface textures (light, so they keep the shape's colour when multiplied) ── */

const texCache = {};
function canvasTexture(name, size, draw, repeat) {
    if (texCache[name]) return texCache[name];
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / repeat, 1 / repeat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    texCache[name] = t;
    return t;
}
function speckle(ctx, size, n, lo, hi, alpha) {
    for (let i = 0; i < n; i++) {
        const v = Math.round(lo + Math.random() * (hi - lo));
        ctx.fillStyle = `rgba(${v},${v},${v},${alpha})`;
        ctx.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
}
const PLASTER = () => canvasTexture('plaster', 256, (ctx, n) => {
    ctx.fillStyle = '#f3f3f3';
    ctx.fillRect(0, 0, n, n);
    for (let i = 0; i < 26; i++) {           // soft weathering blotches
        const g = ctx.createRadialGradient(Math.random() * n, Math.random() * n, 0, Math.random() * n, Math.random() * n, 20 + Math.random() * 60);
        g.addColorStop(0, `rgba(205,205,205,${0.12 + Math.random() * 0.12})`);
        g.addColorStop(1, 'rgba(205,205,205,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, n, n);
    }
    speckle(ctx, n, 2600, 200, 255, 0.5);
}, 60);
const BRICK = () => canvasTexture('brick', 256, (ctx, n) => {
    ctx.fillStyle = '#d9d2cc';                // mortar
    ctx.fillRect(0, 0, n, n);
    const bw = 32, bh = 14;
    for (let row = 0; row * bh < n; row++) {
        for (let col = -1; col * bw < n; col++) {
            const x = col * bw + (row % 2 ? bw / 2 : 0), y = row * bh;
            const v = 225 + Math.round(Math.random() * 30);
            ctx.fillStyle = `rgb(${v},${v - 6},${v - 10})`;
            ctx.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
        }
    }
    speckle(ctx, n, 1800, 170, 255, 0.35);
}, 26);
const ROOF = () => canvasTexture('roof', 128, (ctx, n) => {
    ctx.fillStyle = '#efefef';
    ctx.fillRect(0, 0, n, n);
    for (let y = 0; y < n; y += 10) {
        ctx.fillStyle = 'rgba(120,120,120,0.35)';
        ctx.fillRect(0, y, n, 2);
        for (let x = (y / 10) % 2 ? 0 : 8; x < n; x += 16) ctx.fillRect(x, y, 1.5, 10);
    }
    speckle(ctx, n, 500, 190, 255, 0.4);
}, 22);

/** A gradient sky (or night sky) as an environment, so glass and metal reflect the outdoors. */
const envCache = {};
export function skyEnvironment(renderer, night) {
    const key = night ? 'night' : 'day';
    if (envCache[key]) return envCache[key];
    const scene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(100, 32, 16);
    const top = new THREE.Color(night ? 0x0b1640 : 0x4f9be8), horizon = new THREE.Color(night ? 0x34406e : 0xdcecff), ground = new THREE.Color(night ? 0x0b0c12 : 0x6d6253);
    const colors = [];
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const t = p.getY(i) / 100;
        const c = t > 0 ? horizon.clone().lerp(top, Math.pow(t, 0.6)) : horizon.clone().lerp(ground, Math.min(1, -t * 4));
        colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const sun = new THREE.Mesh(new THREE.SphereGeometry(night ? 3 : 6, 16, 8), new THREE.MeshBasicMaterial({ color: night ? 0x8899cc : 0xfff2d0 }));
    sun.position.set(-50, 60, 50);
    scene.add(sun);
    const pmrem = new THREE.PMREMGenerator(renderer);
    envCache[key] = pmrem.fromScene(scene, 0.02).texture;
    pmrem.dispose();
    return envCache[key];
}

/**
 * Build 3D geometry for a list of 2D shapes. Returns a Group plus the extents of the relief.
 * opts.flatAlpha: treat every shape as opaque (distant layers are faded as a whole later).
 * opts.night: lit windows glow.
 */
export function buildRelief(shapes, opts = {}) {
    const { flatAlpha = false, minAlpha = 0.3, depthScale = 1, maxDepth = 24, night = false, textured = true } = opts;
    const CELL = 4;
    // Details stack forward from the facade, but only a little: the oblique camera shifts
    // anything in front of the 2D plane, so deep stacks would drift off their spot.
    const STEP = 0.45, FRONT_MAX = 3.2;
    const height = new Map();       // relief height-map: cell -> how far forward things already reach
    const cellKey = (cx, cy) => cx * 100003 + cy;
    const bucket = new Map();       // material key -> geometries
    let deepest = 0;

    // -1 = nothing drawn there yet; otherwise how far forward (toward the camera) things reach.
    const reach = (box) => {
        let h = -1;
        for (let cx = Math.floor(box[0] / CELL); cx <= Math.floor(box[2] / CELL); cx++)
            for (let cy = Math.floor(box[1] / CELL); cy <= Math.floor(box[3] / CELL); cy++)
                h = Math.max(h, height.get(cellKey(cx, cy)) ?? -1);
        return h;
    };
    const raise = (box, h) => {
        for (let cx = Math.floor(box[0] / CELL); cx <= Math.floor(box[2] / CELL); cx++)
            for (let cy = Math.floor(box[1] / CELL); cy <= Math.floor(box[3] / CELL); cy++) {
                const k = cellKey(cx, cy);
                if ((height.get(k) ?? -1) < h) height.set(k, h);
            }
    };
    const stackFront = (under) => (under >= 0 ? Math.min(under + STEP, FRONT_MAX) : 0);

    const add = (geo, s, surface, shadeBottom = 0) => {
        const alpha = flatAlpha ? 1 : s.alpha;
        const key = `${s.color}|${alpha >= 0.95 ? 1 : alpha.toFixed(2)}|${surface}`;
        if (!bucket.has(key)) bucket.set(key, { geos: [], color: s.color, alpha, surface });
        const g = geo.index ? geo.toNonIndexed() : geo;
        g.clearGroups();
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
        // Soft occlusion: surfaces darken toward their own base (where they meet the ground or a ledge).
        const p = g.attributes.position;
        const col = new Float32Array(p.count * 3).fill(1);
        if (shadeBottom > 0) {
            const yBottom = -s.box[3], h = s.box[3] - s.box[1];
            for (let k = 0; k < p.count; k++) {
                const t = Math.min(1, Math.max(0, (p.getY(k) - yBottom) / Math.max(1, h * 0.55)));
                const v = 1 - shadeBottom * (1 - t * t * (3 - 2 * t));
                col[k * 3] = col[k * 3 + 1] = col[k * 3 + 2] = v;
            }
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        bucket.get(key).geos.push(g);
    };

    for (const s of shapes) {
        if (!flatAlpha && s.alpha < (s.kind === 'line' ? 0.45 : minAlpha)) continue;   // 2D fake shading; real light replaces it
        if (s.kind === 'line' && s.width < 0.9) continue;
        const w = s.box[2] - s.box[0], h = s.box[3] - s.box[1];
        const minDim = Math.min(w, h);
        const under = reach(s.box);
        let front, depth;

        if (s.kind === 'circle') {
            const leafy = isFoliage(s.color);
            front = stackFront(under);
            if (leafy || s.r < 4) {
                // Leafy clumps and small knobs: (lumpy) spheres, flattened so they stay in place.
                const rz = s.r * (leafy ? 0.55 : 0.6);
                depth = rz * 2;
                const geo = leafy ? new THREE.IcosahedronGeometry(s.r, s.r > 6 ? 3 : 2) : new THREE.SphereGeometry(s.r, 20, 12);
                if (leafy) {
                    const p = geo.attributes.position;
                    const v = new THREE.Vector3();
                    for (let k = 0; k < p.count; k++) {
                        v.fromBufferAttribute(p, k);
                        const n = Math.sin(v.x * 1.7 + s.x) * Math.sin(v.y * 1.9 + s.y) * Math.sin(v.z * 2.1);
                        v.multiplyScalar(1 + 0.12 * n);
                        p.setXYZ(k, v.x, v.y, v.z);
                    }
                    geo.computeVertexNormals();
                }
                geo.scale(1, 1, rz / s.r);
                geo.translate(s.x, -s.y, front - rz);
                add(geo, s, leafy ? 'leaf' : 'plain');
            } else {
                // Discs (clock faces, emblems, signs): a rounded coin whose face sits on the facade.
                depth = Math.min(6, Math.max(0.8, s.r * 0.35));
                const bevel = Math.min(0.8, depth * 0.3);
                const shape = new THREE.Shape().absarc(0, 0, s.r, 0, Math.PI * 2, false);
                const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.05, depth - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 32 });
                geo.translate(s.x, -s.y, front - depth + bevel);
                add(geo, s, isGlass(s.color) ? 'glass' : 'plain');
            }
        } else if (s.kind === 'line') {
            const dx = s.p1[0] - s.p0[0], dy = s.p1[1] - s.p0[1];
            const len = Math.hypot(dx, dy);
            if (len < 0.01) continue;
            const t = s.width;
            front = stackFront(under);
            depth = Math.max(t, 0.8);
            const geo = new THREE.BoxGeometry(len + t, t, depth);
            geo.rotateZ(-Math.atan2(dy, dx));
            geo.translate((s.p0[0] + s.p1[0]) / 2, -(s.p0[1] + s.p1[1]) / 2, front - depth / 2);
            add(geo, s, 'plain');
        } else {
            depth = Math.min(maxDepth, Math.max(0.8, minDim * 0.42 * depthScale));
            if (s.roof) depth = Math.min(maxDepth, Math.max(depth, w * 0.28));
            front = stackFront(under);
            const pts = s.kind === 'rect'
                ? [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]]
                : s.pts;
            const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, -y)));
            const bevel = Math.min(0.9, depth * 0.14, minDim * 0.16);
            const geo = new THREE.ExtrudeGeometry(shape, {
                depth: Math.max(0.05, depth - bevel * 2), bevelEnabled: bevel > 0.12, bevelThickness: bevel,
                bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 3,
            });
            geo.translate(0, 0, front - depth + bevel);
            const glass = isGlass(s.color) && w < 80;
            const wall = !glass && w * h >= 1500 && minDim >= 25;
            const surface = glass ? 'glass' : s.roof ? 'roof' : wall ? (isBrick(s.color) ? 'brick' : 'plaster') : 'plain';
            add(geo, s, surface, wall ? 0.28 : surface === 'plain' && h > 20 ? 0.15 : 0);
        }
        raise(s.box, front);
        deepest = Math.max(deepest, depth - front);
    }

    const group = new THREE.Group();
    for (const { geos, color, alpha, surface } of bucket.values()) {
        const merged = mergeGeometries(geos, false);
        geos.forEach(g => g.dispose());
        if (!merged) continue;
        const glass = surface === 'glass';
        const mat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(color),
            vertexColors: true,
            roughness: glass ? 0.06 : surface === 'leaf' ? 0.85 : surface === 'roof' ? 0.65 : 0.78,
            metalness: glass ? 0.55 : 0,
            transparent: alpha < 0.95,
            opacity: alpha,
            envMapIntensity: glass ? 1.6 : 0.7,
        });
        if (textured) {
            if (surface === 'plaster') { mat.map = PLASTER(); mat.bumpMap = PLASTER(); mat.bumpScale = 0.6; }
            if (surface === 'brick') { mat.map = BRICK(); mat.bumpMap = BRICK(); mat.bumpScale = 1.4; }
            if (surface === 'roof') { mat.map = ROOF(); mat.bumpMap = ROOF(); mat.bumpScale = 1; }
        }
        if (glass && isLitWindow(color)) { mat.emissive = new THREE.Color(color); mat.emissiveIntensity = night ? 0.9 : 0.08; }
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = !mat.transparent;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        group.add(mesh);
    }
    return { group, deepest };
}

/** Distant mountain range from a 2D silhouette polygon: a lit, ridged terrain. */
export function buildMountains(poly, { color, depth = 160, seed = 1, rough = 1 }) {
    // Ridge height along x, taken from the top edge of the polygon.
    const pts = poly.pts;
    const xs = pts.map(p => p[0]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const baseY = Math.max(...pts.map(p => p[1]));
    const top = [];
    for (let k = 1; k < pts.length; k++) if (pts[k][1] < baseY - 0.5) top.push(pts[k]);
    top.sort((p, q) => p[0] - q[0]);
    const ridgeAt = (x) => {
        if (!top.length) return baseY;
        if (x <= top[0][0]) return top[0][1];
        for (let k = 1; k < top.length; k++) if (x <= top[k][0]) {
            const t = (x - top[k - 1][0]) / (top[k][0] - top[k - 1][0]);
            const s = t * t * (3 - 2 * t);      // rounded peaks
            return top[k - 1][1] + (top[k][1] - top[k - 1][1]) * s;
        }
        return top[top.length - 1][1];
    };
    // 2D value noise, layered into fractal (fbm) and ridged variants for natural relief.
    const hash = (i, j) => {
        const h = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453;
        return h - Math.floor(h);
    };
    const vnoise = (x, y) => {
        const i = Math.floor(x), j = Math.floor(y);
        const fx = x - i, fy = y - j;
        const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
        const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
        return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
    };
    const fbm = (x, y, oct = 5) => {
        let sum = 0, amp = 0.5, f = 1;
        for (let o = 0; o < oct; o++) { sum += amp * vnoise(x * f, y * f); f *= 2.03; amp *= 0.5; }
        return sum;
    };
    const ridged = (x, y) => {
        let sum = 0, amp = 0.5, f = 1;
        for (let o = 0; o < 4; o++) { sum += amp * (1 - Math.abs(vnoise(x * f, y * f))); f *= 2.1; amp *= 0.5; }
        return sum;
    };
    const nx = Math.ceil((x1 - x0) / 4), nz = 48;
    const geo = new THREE.PlaneGeometry(x1 - x0, depth, nx, nz);
    geo.rotateX(-Math.PI / 2);   // lies in x/z, y up
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) {
        const x = p.getX(k) + (x0 + x1) / 2;
        const zt = (p.getZ(k) + depth / 2) / depth;      // 0 at the back, 1 at the front
        const z = zt * depth;
        const ridge = (baseY - ridgeAt(x + fbm(x / 90, z / 90) * 40)) * 0.8;   // peak height above the base
        // The main ridge sits a third of the way back; foothills fall away toward the front.
        const prof = Math.exp(-Math.pow((zt - 0.36) / 0.36, 2));
        const massif = 0.72 + 0.45 * fbm(x / 140, z / 110);
        const crags = rough * 0.22 * ridge * (ridged(x / 45, z / 38) - 0.55) * prof;
        const h = Math.max(0, ridge * prof * massif + crags);
        p.setXYZ(k, x, -baseY + h, -(1 - zt) * depth);
    }
    geo.computeVertexNormals();
    const base = new THREE.Color(color);
    const low = base.clone().multiplyScalar(0.62), high = base.clone().lerp(new THREE.Color(0xf2f4f8), 0.35);
    const maxH = Math.max(1, ...top.map(t => baseY - t[1]));
    const cols = new Float32Array(p.count * 3);
    const tmp = new THREE.Color();
    for (let k = 0; k < p.count; k++) {
        const t = Math.min(1, Math.max(0, (p.getY(k) + baseY) / maxH));
        tmp.copy(low).lerp(high, Math.pow(t, 1.4));
        cols.set([tmp.r, tmp.g, tmp.b], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    return mesh;
}

/* ── Rendering ───────────────────────────────────────────────────────────── */

let renderer = null;
export function getRenderer() {
    if (!renderer) {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        renderer.setPixelRatio(1);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.setClearColor(0x000000, 0);
    }
    return renderer;
}

/** A lighting rig: warm sun from the upper left with soft shadows, sky fill, environment. */
export function makeLights(scene, { night = false, dusk = false, env = null } = {}) {
    const hemi = dusk
        ? new THREE.HemisphereLight(0xb7c2ea, 0x6b4f3a, 0.95)
        : new THREE.HemisphereLight(night ? 0x8aa0ff : 0xdfefff, night ? 0x1a1830 : 0x8a7a66, night ? 0.55 : 0.9);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(dusk ? 0xffc08a : night ? 0xbcd0ff : 0xfff0dc, dusk ? 2.5 : night ? 1.1 : 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.35;
    sun.shadow.radius = 4;
    scene.add(sun, sun.target);
    if (env) { scene.environment = env; scene.environmentIntensity = night ? 0.25 : 0.45; }
    return { sun, hemi };
}

/** Orthographic camera with an oblique shear: depth recedes up and to the right. */
export function obliqueCamera(left, right, top, bottom) {
    const cam = new THREE.OrthographicCamera(left, right, top, bottom, 0.1, 2000);
    cam.position.set(0, 0, 600);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    // Shear in view space. The camera looks down -z, so a point `d` units behind the 2D plane
    // (view z = -600 - d) moves right by a·d and up by b·d; the plane itself stays put.
    const shear = new THREE.Matrix4().set(
        1, 0, -OBLIQUE.a, 0,
        0, 1, -OBLIQUE.b, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    );
    const fix = new THREE.Matrix4().makeTranslation(-600 * OBLIQUE.a, -600 * OBLIQUE.b, 0);
    cam.projectionMatrix.multiply(fix).multiply(shear);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    return cam;
}

/**
 * Render a region of a 3D relief to a canvas. Region is in 2D game units (y down).
 * `res` is pixels per unit; the image is supersampled `ss` times and scaled down.
 */
export function renderRegion(scene, lights, region, res, ss = 2) {
    const r = getRenderer();
    const w = Math.round((region.x1 - region.x0) * res), h = Math.round((region.y1 - region.y0) * res);
    r.setSize(w * ss, h * ss, false);
    const cam = obliqueCamera(region.x0, region.x1, -region.y0, -region.y1);
    // Sun shadow frustum around this region.
    const cx = (region.x0 + region.x1) / 2, cy = -(region.y0 + region.y1) / 2;
    const { sun } = lights;
    sun.target.position.set(cx, cy, -40);
    sun.position.set(cx - 420, cy + 520, 420);
    const half = Math.max(region.x1 - region.x0, region.y1 - region.y0) * 0.75 + 120;
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 2400 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.target.updateMatrixWorld();
    r.render(scene, cam);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(r.domElement, 0, 0, w, h);
    return out;
}

/**
 * Cumulus clouds: each 2D cloud blob becomes a heap of lumpy puffs in three tiers (a broad base,
 * a middle, a few towering tops) with a flat underside, lit by the sun so they self-shadow.
 */
export function buildClouds(shapes, { night = false } = {}) {
    const group = new THREE.Group();
    const mat = night
        ? new THREE.MeshStandardMaterial({ color: 0xa7adbd, roughness: 1, emissive: 0x262b3a, emissiveIntensity: 0.6 })
        : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xd9e2f0, emissiveIntensity: 0.16 });
    const geos = [];
    let seed = 1;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const puff = (x, y, z, r, baseY) => {
        const g = new THREE.IcosahedronGeometry(r, 4);
        const p = g.attributes.position;
        const v = new THREE.Vector3();
        const ph = rand() * 10;
        for (let k = 0; k < p.count; k++) {
            v.fromBufferAttribute(p, k);
            // Gentle billows, scaled to the puff so small puffs don't crumple.
            const f = 2.2 / r;
            const n = Math.sin(v.x * f + ph) * Math.sin(v.y * f * 1.1 + ph * 1.3) * Math.sin(v.z * f * 0.9 + ph * 0.7);
            v.multiplyScalar(1 + 0.05 * n);
            v.x += x; v.y += y; v.z += z;
            if (v.y < baseY) v.y = baseY + (v.y - baseY) * 0.08;      // flat underside
            p.setXYZ(k, v.x, v.y, v.z);
        }
        g.computeVertexNormals();
        geos.push(g.toNonIndexed());
        g.dispose();
    };
    for (const s of shapes) {
        const [x0, y0, x1, y1] = s.box;
        seed = Math.abs(Math.round(x0 * 31 + y0 * 17)) % 2147483646 + 1;
        const w = x1 - x0, h = y1 - y0, cy = (y0 + y1) / 2;
        const baseY = -(cy + h * 0.32);                      // 3D y is up
        const H = Math.max(h, w * 0.32);
        // Base tier: a row of broad puffs.
        const nb = Math.max(4, Math.round(w / (H * 0.55)));
        for (let k = 0; k < nb; k++) {
            const t = nb === 1 ? 0.5 : k / (nb - 1);
            const r = H * (0.34 + 0.12 * Math.sin(t * Math.PI)) * (0.85 + rand() * 0.3);
            puff(x0 + w * (0.1 + 0.8 * t), baseY + r * 0.55, -H * 0.4 + (rand() - 0.5) * H * 0.3, r, baseY);
        }
        // Middle tier and towering tops, concentrated toward the middle.
        const nm = Math.max(2, Math.round(nb * 0.6));
        for (let k = 0; k < nm; k++) {
            const t = 0.2 + 0.6 * (nm === 1 ? 0.5 : k / (nm - 1));
            const r = H * (0.3 + 0.12 * Math.sin(t * Math.PI)) * (0.85 + rand() * 0.3);
            puff(x0 + w * t + (rand() - 0.5) * H * 0.3, baseY + H * 0.48 + r * 0.3, -H * 0.45, r, baseY);
        }
        const nt = 1 + Math.round(rand() * 2);
        for (let k = 0; k < nt; k++) {
            const r = H * (0.22 + rand() * 0.1);
            puff(x0 + w * (0.35 + rand() * 0.3), baseY + H * 0.85 + r * 0.2, -H * 0.5, r, baseY);
        }
    }
    if (!geos.length) return group;
    geos.forEach(g => { g.clearGroups(); for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a); });
    const merged = mergeGeometries(geos, false);
    geos.forEach(g => g.dispose());
    const mesh = new THREE.Mesh(merged, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return group;
}

export { PLASTER, BRICK, ROOF, canvasTexture };
