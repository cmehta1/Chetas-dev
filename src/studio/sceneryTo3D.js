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

const isFoliage = (hex) => {
    const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
    return g > r * 1.05 && g > b * 1.15;
};
const isGlass = (hex) => {
    const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
    return (b > 180 && b > r + 25 && g > 150) || (r > 235 && g > 225 && b > 150 && b < 215);   // sky-blue panes, lit cream panes
};
const isLitWindow = (hex) => {
    const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
    return r > 235 && g > 215 && b < 215;
};

/**
 * Build 3D geometry for a list of 2D shapes. Returns a Group plus the extents of the relief.
 * opts.flatAlpha: treat every shape as opaque (distant layers are faded as a whole later).
 */
export function buildRelief(shapes, opts = {}) {
    const { flatAlpha = false, minAlpha = 0.3, depthScale = 1, maxDepth = 24 } = opts;
    const CELL = 4;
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
    const add = (geo, s, kind) => {
        const alpha = flatAlpha ? 1 : s.alpha;
        const glass = kind !== 'line' && isGlass(s.color) && (s.box[2] - s.box[0]) < 60;
        const leafy = kind === 'circle' && isFoliage(s.color);
        const key = `${s.color}|${alpha >= 0.95 ? 1 : alpha.toFixed(2)}|${glass ? 'g' : leafy ? 'l' : 's'}`;
        if (!bucket.has(key)) bucket.set(key, { geos: [], color: s.color, alpha, glass, leafy });
        const g = geo.index ? geo.toNonIndexed() : geo;
        g.clearGroups();
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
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
            const rz = s.r * 0.8;
            front = under >= 0 ? under + s.r * 0.35 : 0;
            depth = rz * 2;
            const leafy = isFoliage(s.color);
            const geo = leafy ? new THREE.IcosahedronGeometry(s.r, s.r > 6 ? 3 : 2) : new THREE.SphereGeometry(s.r, 24, 16);
            if (leafy) {
                // Lumpy foliage: push vertices in and out a little.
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
            geo.scale(1, 1, 0.8);
            geo.translate(s.x, -s.y, front - rz);
            add(geo, s, 'circle');
        } else if (s.kind === 'line') {
            const dx = s.p1[0] - s.p0[0], dy = s.p1[1] - s.p0[1];
            const len = Math.hypot(dx, dy);
            if (len < 0.01) continue;
            const t = s.width;
            front = under >= 0 ? under + 0.6 : 0;
            depth = Math.max(t, 0.8);
            const geo = new THREE.BoxGeometry(len + t, t, depth);
            geo.rotateZ(-Math.atan2(dy, dx));
            geo.translate((s.p0[0] + s.p1[0]) / 2, -(s.p0[1] + s.p1[1]) / 2, front - depth / 2);
            add(geo, s, 'line');
        } else {
            depth = Math.min(maxDepth, Math.max(0.8, minDim * 0.42 * depthScale));
            if (s.roof) depth = Math.min(maxDepth, Math.max(depth, w * 0.28));
            front = under >= 0 ? under + Math.min(depth, 1.3) : 0;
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
            add(geo, s, 'solid');
        }
        raise(s.box, front);
        deepest = Math.max(deepest, depth - front);
    }

    const group = new THREE.Group();
    for (const { geos, color, alpha, glass, leafy } of bucket.values()) {
        const merged = mergeGeometries(geos, false);
        geos.forEach(g => g.dispose());
        if (!merged) continue;
        const mat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(color),
            roughness: glass ? 0.18 : leafy ? 0.85 : 0.72,
            metalness: glass ? 0.25 : 0,
            transparent: alpha < 0.95,
            opacity: alpha,
            envMapIntensity: glass ? 1.4 : 0.8,
        });
        if (glass && isLitWindow(color)) { mat.emissive = new THREE.Color(color); mat.emissiveIntensity = 0.12; }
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
export function makeLights(scene, { night = false, env = null } = {}) {
    const hemi = new THREE.HemisphereLight(night ? 0x8aa0ff : 0xdfefff, night ? 0x1a1830 : 0x8a7a66, night ? 0.55 : 0.9);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(night ? 0xbcd0ff : 0xfff0dc, night ? 1.1 : 2.6);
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

/** Soft cumulus clouds: each 2D cloud blob becomes a cluster of puffs, flat underneath. */
export function buildClouds(shapes, { night = false } = {}) {
    const group = new THREE.Group();
    const mat = night
        ? new THREE.MeshStandardMaterial({ color: 0x6a7aa8, roughness: 1, emissive: 0x1c2848, emissiveIntensity: 0.4 })
        : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xdfe8f5, emissiveIntensity: 0.18 });
    const geos = [];
    for (const s of shapes) {
        const [x0, y0, x1, y1] = s.box;
        const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        const n = Math.max(4, Math.round(w / Math.max(6, h * 0.6)));
        for (let k = 0; k < n; k++) {
            const t = n === 1 ? 0.5 : k / (n - 1);
            const bulge = Math.sin(t * Math.PI);                    // bigger puffs in the middle
            const r = h * (0.38 + 0.32 * bulge) * (0.85 + 0.3 * Math.abs(Math.sin(k * 12.9898 + cx)));
            const px = x0 + w * (0.12 + 0.76 * t);
            const py = cy + h * 0.25 - r * 0.55 * bulge;
            const g = new THREE.IcosahedronGeometry(r, 3);
            g.scale(1, 0.8, 0.7);
            g.translate(px, -py, -r * 0.7);
            geos.push(g.toNonIndexed());
            g.dispose();
        }
        // A flat base so the cloud sits on a level underside.
        const base = new THREE.CapsuleGeometry(h * 0.32, w * 0.62, 6, 16);
        base.rotateZ(Math.PI / 2);
        base.scale(1, 0.55, 0.6);
        base.translate(cx, -(cy + h * 0.18), -h * 0.3);
        geos.push(base.toNonIndexed());
        base.dispose();
    }
    if (!geos.length) return group;
    geos.forEach(g => { g.clearGroups(); for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a); });
    const merged = mergeGeometries(geos, false);
    geos.forEach(g => g.dispose());
    const mesh = new THREE.Mesh(merged, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    return group;
}
