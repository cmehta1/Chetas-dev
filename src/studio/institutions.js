import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PLASTER, BRICK, canvasTexture } from './sceneryTo3D';

/* ─────────────────────────────────────────────────────────────────────────────
   Hand-built 3D models of the journey's institutions, modelled on the real places:
   - school: a Gujarat school with open verandas, railings and a bell tower
   - gtu: a contemporary academic block (exposed concrete frame, stone-coloured panels,
     shading fins), after GTU's campus design
   - binghamton: the University Union in brick with its landmark green-framed Clock Tower
   - midway: a suburban Michigan office in tan brick with ribbon windows
   - cerner: Cerner's metal-clad North Kansas City headquarters and its signature spire
   - oracle: Oracle Health's Innovations Campus, two glass towers joined by a glass lobby
   Coordinates follow the game: x right, y down (gy); the facade's front is the plane z = 0
   and buildings extend back to negative z, so they line up with the 2D layout. Each builder
   fits the box its 2D drawing used, so the in-game signs and doors stay where they were.
   ──────────────────────────────────────────────────────────────────────────── */

const C = (hex) => new THREE.Color(hex);

function makeMaterials(lighting) {
    const lit = lighting === 'dusk' ? 0.85 : lighting === 'night' ? 1.1 : 0.12;
    const m = {
        plaster: new THREE.MeshStandardMaterial({ color: C(0xf2e3bf), map: PLASTER(), bumpMap: PLASTER(), bumpScale: 0.5, roughness: 0.85 }),
        cream: new THREE.MeshStandardMaterial({ color: C(0xfbf3df), map: PLASTER(), roughness: 0.8 }),
        terracotta: new THREE.MeshStandardMaterial({ color: C(0xb5532f), roughness: 0.7 }),
        brick: new THREE.MeshStandardMaterial({ color: C(0x9a4a35), map: BRICK(), bumpMap: BRICK(), bumpScale: 1.2, roughness: 0.85 }),
        tanBrick: new THREE.MeshStandardMaterial({ color: C(0xc9a77c), map: BRICK(), bumpMap: BRICK(), bumpScale: 1, roughness: 0.85 }),
        stonePanel: new THREE.MeshStandardMaterial({ color: C(0xb8714a), map: PLASTER(), bumpMap: PLASTER(), bumpScale: 0.8, roughness: 0.8 }),
        concrete: new THREE.MeshStandardMaterial({ color: C(0xd3cfc7), map: PLASTER(), roughness: 0.9 }),
        darkConcrete: new THREE.MeshStandardMaterial({ color: C(0x8f8a82), roughness: 0.9 }),
        metal: new THREE.MeshStandardMaterial({ color: C(0xc3c9d1), roughness: 0.35, metalness: 0.6 }),
        darkMetal: new THREE.MeshStandardMaterial({ color: C(0x3a434f), roughness: 0.4, metalness: 0.6 }),
        steelGreen: new THREE.MeshStandardMaterial({ color: C(0x005a43), roughness: 0.45, metalness: 0.4 }),
        green: new THREE.MeshStandardMaterial({ color: C(0x1e6b3c), roughness: 0.6 }),
        white: new THREE.MeshStandardMaterial({ color: C(0xf7f7f4), roughness: 0.5 }),
        red: new THREE.MeshStandardMaterial({ color: C(0xc74634), roughness: 0.45, metalness: 0.1, emissive: C(0xc74634), emissiveIntensity: lighting === 'day' ? 0 : 0.25 }),
        gold: new THREE.MeshStandardMaterial({ color: C(0xd8a23a), roughness: 0.35, metalness: 0.7 }),
        wood: new THREE.MeshStandardMaterial({ color: C(0x5b3a26), roughness: 0.7 }),
        step: new THREE.MeshStandardMaterial({ color: C(0xbdb7ad), roughness: 0.9 }),
        glass: new THREE.MeshStandardMaterial({ color: C(0x8fb8d8), roughness: 0.05, metalness: 0.6, envMapIntensity: 1.7 }),
        tealGlass: new THREE.MeshStandardMaterial({ color: C(0x7fb6c4), roughness: 0.04, metalness: 0.65, envMapIntensity: 1.8 }),
        litGlass: new THREE.MeshStandardMaterial({ color: C(0xffe7b0), roughness: 0.2, metalness: 0.1, emissive: C(0xffd98a), emissiveIntensity: lit }),
        saffron: new THREE.MeshStandardMaterial({ color: C(0xff9933), roughness: 0.6 }),
        indiaGreen: new THREE.MeshStandardMaterial({ color: C(0x138808), roughness: 0.6 }),
        navy: new THREE.MeshStandardMaterial({ color: C(0x1f2a6b), roughness: 0.6 }),
        bush: new THREE.MeshStandardMaterial({ color: C(0x3f7a35), roughness: 0.9 }),
    };
    return m;
}

/** Collects geometry per material and merges it into a few meshes. */
class Builder {
    constructor(materials) {
        this.mats = materials;
        this.buckets = new Map();
        this.extra = [];
    }
    add(geo, mat) {
        const g = geo.index ? geo.toNonIndexed() : geo;
        g.clearGroups();
        for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
        if (!this.buckets.has(mat)) this.buckets.set(mat, []);
        this.buckets.get(mat).push(g);
    }
    /** Axis-aligned box: x0..x1, game y gyTop..gyBottom, z zBack..zFront. */
    box(x0, x1, gyTop, gyBottom, zBack, zFront, mat) {
        const g = new THREE.BoxGeometry(x1 - x0, gyBottom - gyTop, zFront - zBack);
        g.translate((x0 + x1) / 2, -(gyTop + gyBottom) / 2, (zBack + zFront) / 2);
        // World-scaled UVs so textures keep their size on every face.
        const uv = g.attributes.uv, n = g.attributes.normal, p = g.attributes.position;
        for (let i = 0; i < uv.count; i++) {
            const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
            if (ax > 0.5) uv.setXY(i, p.getZ(i), p.getY(i));
            else if (ay > 0.5) uv.setXY(i, p.getX(i), p.getZ(i));
            else uv.setXY(i, p.getX(i), p.getY(i));
        }
        this.add(g, mat);
    }
    cyl(x, gyTop, gyBottom, z, r, mat, seg = 18, rTop = r) {
        const g = new THREE.CylinderGeometry(rTop, r, gyBottom - gyTop, seg);
        g.translate(x, -(gyTop + gyBottom) / 2, z);
        this.add(g, mat);
    }
    /** A framed window standing slightly proud of a wall whose front is at z. */
    window(x, gyTop, w, h, z, { frame = this.mats.white, glass = this.mats.glass, sill = true, mullions = 1 } = {}) {
        this.box(x - w / 2 - 1.4, x + w / 2 + 1.4, gyTop - 1.4, gyTop + h + 1.4, z - 0.5, z + 0.9, frame);
        this.box(x - w / 2, x + w / 2, gyTop, gyTop + h, z - 0.2, z + 1.15, glass);
        if (mullions) {
            this.box(x - 0.45, x + 0.45, gyTop, gyTop + h, z, z + 1.35, frame);
            if (h > w * 1.2) this.box(x - w / 2, x + w / 2, gyTop + h * 0.45 - 0.45, gyTop + h * 0.45 + 0.45, z, z + 1.35, frame);
        }
        if (sill) this.box(x - w / 2 - 2.5, x + w / 2 + 2.5, gyTop + h + 1.4, gyTop + h + 3.2, z - 0.5, z + 2.4, frame);
    }
    /** A flat panel showing text (signs, lettering), facing the camera at z. */
    label(text, x, gy, w, h, z, { color = '#ffffff', bg = null, glow = false } = {}) {
        const c = document.createElement('canvas');
        c.width = 1024;
        c.height = Math.max(32, Math.round((1024 * h) / w));
        const ctx = c.getContext('2d');
        if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
        let size = c.height * 0.78;
        const font = () => `bold ${size}px "Poppins", Arial, sans-serif`;
        ctx.font = font();
        while (ctx.measureText(text).width > c.width * 0.94 && size > 8) { size -= 2; ctx.font = font(); }
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, c.width / 2, c.height / 2 + size * 0.04);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        const mat = new THREE.MeshStandardMaterial({
            map: tex, transparent: true, roughness: 0.5,
            emissive: C(glow ? 0xffffff : 0x000000), emissiveMap: glow ? tex : null, emissiveIntensity: glow ? 0.7 : 0,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
        mesh.position.set(x, -gy, z);
        this.extra.push(mesh);
    }
    build() {
        const group = new THREE.Group();
        for (const [mat, geos] of this.buckets) {
            const merged = mergeGeometries(geos, false);
            geos.forEach(g => g.dispose());
            const mesh = new THREE.Mesh(merged, mat);
            mesh.castShadow = mesh.receiveShadow = true;
            mesh.frustumCulled = false;
            group.add(mesh);
        }
        this.extra.forEach(e => group.add(e));
        return group;
    }
}

/* ── The institutions ─────────────────────────────────────────────────────── */

function school(B, m, { x, gy }) {
    const w = 300, h = 220, x0 = x - w / 2, x1 = x + w / 2, top = gy - h;
    const floors = 3, fh = (h - 30) / floors;
    // Classroom wall behind open verandas
    B.box(x0, x1, top, gy, -46, -10, m.plaster);
    // Floor slabs and the roof parapet run the full width at the front
    for (let f = 0; f <= floors; f++) {
        const y = gy - f * fh;
        B.box(x0 - 4, x1 + 4, y - 7, y, -46, 1, f === 0 ? m.step : m.cream);
        B.box(x0 - 4, x1 + 4, y - 9, y - 7, -46, 1.6, m.terracotta);
    }
    B.box(x0 - 4, x1 + 4, top, top + 30, -46, 1, m.plaster);            // parapet band (the 2D sign sits here)
    B.box(x0 - 6, x1 + 6, top - 4, top, -48, 2.5, m.terracotta);
    // Columns along the verandas, railings on the upper floors
    const bays = 8, bw = w / bays;
    for (let f = 0; f < floors; f++) {
        const yb = gy - f * fh - 7, yt = gy - (f + 1) * fh;
        for (let b = 0; b <= bays; b++) B.box(x0 + b * bw - 3.5, x0 + b * bw + 3.5, yt, yb, -6, 0.5, m.cream);
        if (f > 0) {
            B.box(x0, x1, yb - 14, yb - 12, -1.5, 0.5, m.green);         // handrail
            for (let xx = x0 + 4; xx < x1; xx += 6) B.box(xx - 0.7, xx + 0.7, yb - 12, yb, -1, 0, m.green);
        }
        // Classroom windows and doors on the back wall
        for (let b = 0; b < bays; b++) {
            const cx = x0 + (b + 0.5) * bw;
            if (f === 0 && b === bays / 2 - 1) continue;
            B.window(cx, yt + 14, 18, fh - 34, -10, { frame: m.green, glass: m.glass });
        }
    }
    // Entrance: arched door frame, steps
    B.box(x - 26, x + 26, gy - 66, gy - 7, -10, -6, m.terracotta);
    B.box(x - 20, x + 20, gy - 60, gy - 7, -10, -5, m.wood);
    for (let s = 0; s < 3; s++) B.box(x - 34 - s * 6, x + 34 + s * 6, gy - 7 + s * 2.3, gy - 4.7 + s * 2.3, -10, 6 + s * 4, m.step);
    // Bell tower with a pyramid roof, bell and the Indian flag
    const tw = 44, tTop = top - 54;
    B.box(x - tw / 2, x + tw / 2, tTop, top, -34, -10, m.cream);
    B.box(x - tw / 2 + 8, x + tw / 2 - 8, tTop + 10, top - 8, -16, -9, m.darkConcrete);
    B.cyl(x, tTop + 16, tTop + 32, -12, 7, m.gold, 18, 4);
    const roof = new THREE.ConeGeometry((tw / 2 + 8) * Math.SQRT2, 34, 4, 1);
    roof.rotateY(Math.PI / 4);
    roof.translate(x, -(tTop - 17), -22);
    B.add(roof, m.terracotta);
    B.cyl(x + tw / 2 + 6, tTop - 46, top - 2, -10, 1, m.darkMetal, 8);
    const fx = x + tw / 2 + 7;
    B.box(fx, fx + 26, tTop - 46, tTop - 40, -10.5, -9.5, m.saffron);
    B.box(fx, fx + 26, tTop - 40, tTop - 34, -10.5, -9.5, m.white);
    B.box(fx, fx + 26, tTop - 34, tTop - 28, -10.5, -9.5, m.indiaGreen);
    B.cyl(fx + 13, tTop - 39, tTop - 35, -9.3, 2, m.navy, 12);
    return { box: [x0 - 40, tTop - 60, x1 + 40, gy + 4], depth: 50 };
}

function gtu(B, m, { x, gy }) {
    // Wings 230 tall, a 270-tall glass atrium in the middle (the 2D "GTU" sign sits on it).
    const w = 400, h = 270, x0 = x - w / 2, x1 = x + w / 2;
    const wingTop = gy - 230, atriumTop = gy - h, aw = 110;
    const floors = 5, fh = 230 / floors;
    for (const [a, b] of [[x0, x - aw / 2], [x + aw / 2, x1]]) {
        B.box(a, b, wingTop, gy, -60, -8, m.stonePanel);                       // stone-coloured infill
        // Exposed concrete frame: columns and floor beams
        const bays = 4, bw = (b - a) / bays;
        for (let i = 0; i <= bays; i++) B.box(a + i * bw - 3, a + i * bw + 3, wingTop, gy, -60, 1, m.concrete);
        for (let f = 0; f <= floors; f++) B.box(a - 3, b + 3, gy - f * fh - 4, gy - f * fh + (f === 0 ? 0 : 1), -60, 1.5, m.concrete);
        // Windows with vertical shading fins
        for (let f = 0; f < floors; f++) {
            for (let i = 0; i < bays; i++) {
                const cx = a + (i + 0.5) * bw, yt = gy - (f + 1) * fh + 9;
                B.box(cx - bw / 2 + 7, cx + bw / 2 - 7, yt, yt + fh - 18, -8.5, -6.5, m.glass);
                for (let k = 0; k < 4; k++) {
                    const fxp = cx - bw / 2 + 10 + k * ((bw - 20) / 3);
                    B.box(fxp - 1.1, fxp + 1.1, yt - 2, yt + fh - 16, -7, -0.5, m.concrete);
                }
            }
        }
        B.box(a - 5, b + 5, wingTop - 6, wingTop, -62, 3, m.darkConcrete);      // roof slab
    }
    // Central glass atrium with a concrete crown, entrance canopy and steps
    B.box(x - aw / 2, x + aw / 2, atriumTop + 66, gy, -50, -4, m.tealGlass);
    for (let k = 1; k < 5; k++) B.box(x - aw / 2 + k * aw / 5 - 1, x - aw / 2 + k * aw / 5 + 1, atriumTop + 66, gy - 50, -4, -2, m.darkMetal);
    for (let f = 1; f < 4; f++) B.box(x - aw / 2, x + aw / 2, gy - f * 46 - 1, gy - f * 46 + 1, -4, -2, m.darkMetal);
    B.box(x - aw / 2 - 6, x + aw / 2 + 6, atriumTop, atriumTop + 66, -54, 1.5, m.concrete);
    B.box(x - aw / 2 - 8, x + aw / 2 + 8, atriumTop - 5, atriumTop, -56, 3, m.darkConcrete);
    B.box(x - 80, x + 80, gy - 70, gy - 63, -24, 14, m.concrete);               // cantilevered canopy
    B.box(x - 28, x + 28, gy - 62, gy, -6, -3, m.glass);
    B.box(x - 1, x + 1, gy - 62, gy, -3, -2, m.darkMetal);
    for (let s = 0; s < 3; s++) B.box(x - 60 - s * 8, x + 60 + s * 8, gy - 6 + s * 2, gy - 4 + s * 2, -6, 8 + s * 5, m.step);
    // Rooftop solar panels
    for (const [a, b] of [[x0 + 12, x - aw / 2 - 12], [x + aw / 2 + 12, x1 - 12]]) {
        for (let px = a; px < b - 18; px += 24) {
            const panel = new THREE.BoxGeometry(20, 1, 26);
            panel.rotateX(-0.45);
            panel.translate(px + 10, -(wingTop - 9), -30);
            B.add(panel, m.darkMetal);
        }
    }
    return { box: [x0 - 30, atriumTop - 30, x1 + 40, gy + 4], depth: 62 };
}

function binghamton(B, m, { x, gy }) {
    const w = 420, h = 280, x0 = x - w / 2, x1 = x + w / 2, top = gy - h;
    const floors = 4, fh = (h - 26) / floors;
    B.box(x0, x1, top, gy, -60, -1, m.brick);
    // Stair tower on the left
    B.box(x0 - 30, x0 + 5, top + 60, gy, -50, 0.5, m.brick);
    B.box(x0 - 34, x0 + 9, top + 54, top + 60, -52, 1.5, m.steelGreen);
    for (let f = 0; f < 3; f++) B.box(x0 - 20, x0 - 6, top + 76 + f * 62, top + 116 + f * 62, -1, 1, m.glass);
    // Green trims (the 2D "BU" lettering sits on the top band)
    B.box(x0 - 3, x1 + 3, top - 6, top, -62, 2, m.steelGreen);
    B.box(x0, x1, top + 4, top + 26, -61, 0.2, m.brick);
    B.box(x0 - 2, x1 + 2, gy - 4, gy, -61, 1.5, m.steelGreen);
    for (let f = 1; f < floors; f++) B.box(x0, x1, gy - f * fh - 2, gy - f * fh + 1.5, -61, 1.2, m.steelGreen);
    // Green roundel behind the "BU" lettering on the top band
    const roundel = new THREE.CylinderGeometry(15, 15, 2, 40);
    roundel.rotateX(Math.PI / 2);
    roundel.translate(x, -(top + 14), 1.2);
    B.add(roundel, m.steelGreen);
    // Tall windows in pairs
    const cols = 7, cw = w / cols;
    for (let f = 0; f < floors; f++) {
        for (let c = 0; c < cols; c++) {
            const cx = x0 + (c + 0.5) * cw;
            if (f === 0 && c === 3) continue;
            B.window(cx, gy - (f + 1) * fh + 12, 28, fh - 26, -1, { frame: m.cream, glass: m.glass });
        }
    }
    // Entrance: glass doors under a green canopy, steps
    B.box(x - 30, x + 30, gy - 72, gy, -2, 0, m.glass);
    B.box(x - 1, x + 1, gy - 72, gy, 0, 0.6, m.darkMetal);
    B.box(x - 50, x + 50, gy - 80, gy - 72, -6, 16, m.steelGreen);
    for (let s = 0; s < 3; s++) B.box(x - 44 - s * 7, x + 44 + s * 7, gy - 6 + s * 2, gy - 4 + s * 2, -2, 6 + s * 5, m.step);
    // The Clock Tower: brick shaft with clock faces, crowned by an open green steel frame
    const tw = 56, shaftTop = top - 90;
    B.box(x - tw / 2, x + tw / 2, shaftTop, top, -40, 2, m.brick);
    B.box(x - tw / 2 - 3, x + tw / 2 + 3, shaftTop - 5, shaftTop, -43, 4.5, m.steelGreen);
    const clockY = shaftTop + 40;
    const faceTex = canvasTexture('clock-face', 256, (ctx, n) => {
        ctx.fillStyle = '#f6f1e4';
        ctx.beginPath(); ctx.arc(n / 2, n / 2, n / 2 - 4, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#1d4d3a'; ctx.lineWidth = 10;
        ctx.beginPath(); ctx.arc(n / 2, n / 2, n / 2 - 9, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#1d2a24';
        for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2;
            ctx.save(); ctx.translate(n / 2, n / 2); ctx.rotate(a);
            ctx.fillRect(-3, -(n / 2 - 22), 6, k % 3 === 0 ? 24 : 14);
            ctx.restore();
        }
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#1d2a24';
        ctx.lineWidth = 9;
        ctx.beginPath(); ctx.moveTo(n / 2, n / 2); ctx.lineTo(n / 2 - 38, n / 2 - 40); ctx.stroke();
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(n / 2, n / 2); ctx.lineTo(n / 2 + 66, n / 2 - 56); ctx.stroke();
        ctx.fillStyle = '#1d2a24';
        ctx.beginPath(); ctx.arc(n / 2, n / 2, 9, 0, Math.PI * 2); ctx.fill();
    }, 1);
    faceTex.wrapS = faceTex.wrapT = THREE.ClampToEdgeWrapping;
    faceTex.repeat.set(1, 1);
    const face = new THREE.Mesh(new THREE.CircleGeometry(19, 48), new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.4 }));
    face.position.set(x, -clockY, 2.7);
    B.extra.push(face);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(19.5, 1.6, 10, 48), m.steelGreen);
    rim.position.set(x, -clockY, 2.8);
    B.extra.push(rim);
    // Open steel frame: four corner posts, horizontal rings, diagonal bracing
    const frameTop = shaftTop - 110, fw = tw - 6;
    const corners = [[-fw / 2, 0], [fw / 2, 0], [-fw / 2, -fw], [fw / 2, -fw]];
    for (const [dx, dz] of corners) B.box(x + dx - 1.8, x + dx + 1.8, frameTop, shaftTop - 5, dz - 1.8 - 6, dz + 1.8 - 6, m.steelGreen);
    for (let r = 0; r <= 5; r++) {
        const y = frameTop + (r * (shaftTop - 5 - frameTop)) / 5;
        B.box(x - fw / 2, x + fw / 2, y - 1.2, y + 1.2, -7.8, -4.2, m.steelGreen);
        B.box(x - fw / 2 - 1.2, x - fw / 2 + 1.2, y - 1.2, y + 1.2, -fw - 6, -6, m.steelGreen);
        B.box(x + fw / 2 - 1.2, x + fw / 2 + 1.2, y - 1.2, y + 1.2, -fw - 6, -6, m.steelGreen);
        if (r < 5) {
            const y2 = frameTop + ((r + 1) * (shaftTop - 5 - frameTop)) / 5;
            const len = Math.hypot(fw, y2 - y);
            const brace = new THREE.BoxGeometry(len, 1.4, 1.4);
            brace.rotateZ((r % 2 ? 1 : -1) * Math.atan2(y2 - y, fw));
            brace.translate(x, -(y + y2) / 2, -5);
            B.add(brace, m.steelGreen);
        }
    }
    B.cyl(x, frameTop - 26, frameTop, -6 - fw / 2, 1.2, m.steelGreen, 8);   // mast
    return { box: [x0 - 40, frameTop - 40, x1 + 40, gy + 4], depth: 62 };
}

function midway(B, m, { x, gy }) {
    const w = 280, h = 180, x0 = x - w / 2, x1 = x + w / 2, top = gy - h;
    B.box(x0, x1, top, gy, -60, -1, m.tanBrick);
    B.box(x0 - 4, x1 + 4, top - 8, top, -62, 2, m.darkMetal);                  // coping
    B.box(x0, x1, gy - 10, gy, -60, 0.5, m.darkConcrete);                       // base course
    // Two floors of ribbon windows with dark aluminium frames
    for (const yt of [top + 22, top + 92]) {
        B.box(x0 + 14, x1 - 14, yt, yt + 46, -1.5, 0.6, m.darkMetal);
        for (let k = 0; k < 9; k++) {
            const a = x0 + 16 + k * ((w - 32) / 9);
            B.box(a + 1.5, a + (w - 32) / 9 - 1.5, yt + 2, yt + 44, -0.5, 1, m.glass);
        }
        B.box(x0 + 12, x1 - 12, yt + 46, yt + 49, -1.5, 2.5, m.cream);
    }
    // Glass entrance vestibule with a flat canopy and the tooth logo panel above
    B.box(x - 34, x + 34, gy - 64, gy, -1, 12, m.glass);
    B.box(x - 34, x + 34, gy - 66, gy - 62, -1, 13, m.darkMetal);
    B.box(x - 44, x + 44, gy - 74, gy - 66, -2, 20, m.white);
    B.box(x - 1, x + 1, gy - 62, gy, 12, 13, m.darkMetal);
    B.label('MIDWAY DENTAL', x, top + 8, 150, 10, 2.3, { color: '#ffffff' });
    // Rooftop units and a few shrubs
    B.box(x0 + 30, x0 + 70, top - 22, top - 8, -40, -20, m.metal);
    B.box(x1 - 80, x1 - 50, top - 18, top - 8, -44, -26, m.metal);
    for (let k = 0; k < 6; k++) {
        const s = new THREE.IcosahedronGeometry(7 + (k % 3), 2);
        s.scale(1.3, 0.8, 1);
        s.translate(x0 + 20 + k * 22 + (k > 2 ? 140 : 0), -(gy - 5), 8);
        B.add(s, m.bush);
    }
    return { box: [x0 - 30, top - 30, x1 + 40, gy + 4], depth: 62 };
}

/** Cerner's Innovations Campus: two towers of silver panels and blue glass strips over a stone
    base, the left one with a curved dark-glass end and the logo, joined by a glass atrium. */
function cerner(B, m, { x, gy }) {
    const w = 340, x0 = x - w / 2, x1 = x + w / 2;
    const leftTop = gy - 236, rightTop = gy - 300, linkTop = gy - 112;
    const silver = new THREE.MeshStandardMaterial({ color: C(0xdfe3e8), roughness: 0.32, metalness: 0.55, envMapIntensity: 1.2 });
    const blueGlass = new THREE.MeshStandardMaterial({ color: C(0x4f86b8), roughness: 0.05, metalness: 0.7, envMapIntensity: 1.8 });
    const darkGlass = new THREE.MeshStandardMaterial({ color: C(0x22324f), roughness: 0.05, metalness: 0.75, envMapIntensity: 1.6 });
    const stone = new THREE.MeshStandardMaterial({ color: C(0xd6ccbc), map: PLASTER(), roughness: 0.85 });
    const rnd = (k) => { const v = Math.sin(k * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

    // A facade of silver panels with vertical glass strips in a staggered, irregular rhythm.
    const stripFacade = (a, b, topY, baseY, z, seed) => {
        B.box(a, b, topY, baseY, z - 60, z - 0.5, silver);
        const floors = Math.round((baseY - topY) / 25);
        const fh = (baseY - topY) / floors;
        for (let f = 0; f < floors; f++) {
            for (let xx = a + 4; xx < b - 6; xx += 7) {
                const r = rnd(seed + f * 31 + xx);
                if (r < 0.42) continue;
                const wdt = r > 0.85 ? 9 : 4.5;
                B.box(xx, Math.min(b - 3, xx + wdt), topY + f * fh + 3, topY + (f + 1) * fh - 3, z - 1, z + 0.4, blueGlass);
            }
        }
    };
    // Stone podium with columns along the bottom two floors
    const podium = (a, b, z) => {
        B.box(a, b, gy - 44, gy, z - 58, z - 8, m.glass);
        for (let xx = a + 6; xx <= b - 6; xx += 24) B.box(xx - 3, xx + 3, gy - 44, gy, z - 6, z + 0.5, stone);
        B.box(a - 2, b + 2, gy - 50, gy - 44, z - 60, z + 1, stone);
    };

    // Left building: patterned facade, a glass corner, and the curved dark-glass end toward the atrium
    const lb = x - 26, curveR = 42;
    stripFacade(x0, lb - curveR, leftTop, gy - 50, 0, 1);
    B.box(x0, x0 + 26, leftTop + 40, gy - 50, -20, 0.8, blueGlass);       // glass corner bay
    for (let y = leftTop + 40; y < gy - 50; y += 25) B.box(x0, x0 + 26, y - 1, y + 1, -20, 1.2, silver);
    const curve = new THREE.CylinderGeometry(curveR, curveR, gy - 50 - leftTop, 28, 1, false, 0, Math.PI / 2);
    curve.translate(lb - curveR, -(leftTop + gy - 50) / 2, -curveR);
    B.add(curve, darkGlass);
    for (let y = leftTop + 14; y < gy - 52; y += 25) {                      // window rhythm on the dark glass
        const band = new THREE.CylinderGeometry(curveR + 0.4, curveR + 0.4, 9, 28, 1, true, 0.15, Math.PI / 2 - 0.3);
        band.translate(lb - curveR, -y, -curveR);
        B.add(band, blueGlass);
    }
    B.box(x0 - 2, lb + 1, leftTop - 4, leftTop, -62, 1.2, silver);
    podium(x0, lb, 0);
    B.label('Cerner', x0 + 78, leftTop + 18, 96, 22, 0.9, { color: '#2a6fb5' });
    // Cerner mark: a blue-green swirl
    const mark = document.createElement('canvas');
    mark.width = mark.height = 256;
    const mctx = mark.getContext('2d');
    mctx.lineWidth = 26;
    mctx.lineCap = 'round';
    [['#5aa63c', 0.2], ['#2a8fb5', 1.15], ['#1f5fa0', 2.1]].forEach(([c, a0]) => {
        mctx.strokeStyle = c;
        mctx.beginPath();
        mctx.ellipse(128, 128, 96, 52, -0.35, a0, a0 + 1.7);
        mctx.stroke();
    });
    const markTex = new THREE.CanvasTexture(mark);
    markTex.colorSpace = THREE.SRGBColorSpace;
    const markMesh = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.MeshStandardMaterial({ map: markTex, transparent: true, roughness: 0.4 }));
    markMesh.position.set(x0 + 18, -(leftTop + 18), 1);
    B.extra.push(markMesh);

    // Glass atrium between the buildings (the entrance)
    B.box(x - 26, x + 26, linkTop, gy, -50, -2, m.tealGlass);
    for (let k = 0; k <= 4; k++) B.box(x - 26 + k * 13 - 0.6, x - 26 + k * 13 + 0.6, linkTop, gy, -2, -1, m.white);
    for (let y = linkTop + 28; y < gy; y += 28) B.box(x - 26, x + 26, y - 0.6, y + 0.6, -2, -1, m.white);
    B.box(x - 28, x + 28, linkTop - 4, linkTop, -52, 0, silver);

    // Right building: taller, patterned facade with a sloped crown
    const ra = x + 26;
    stripFacade(ra, x1, rightTop + 16, gy - 50, 0, 7);
    const crown = new THREE.Shape([new THREE.Vector2(ra, -(rightTop + 16)), new THREE.Vector2(x1, -(rightTop + 16)), new THREE.Vector2(x1, -rightTop), new THREE.Vector2(ra, -(rightTop + 10))]);
    const crownGeo = new THREE.ExtrudeGeometry(crown, { depth: 60, bevelEnabled: false });
    crownGeo.translate(0, 0, -60.5);
    B.add(crownGeo, silver);
    podium(ra, x1, 0);
    for (let s2 = 0; s2 < 3; s2++) B.box(x - 40 - s2 * 7, x + 40 + s2 * 7, gy - 6 + s2 * 2, gy - 4 + s2 * 2, -4, 8 + s2 * 4, m.step);
    return { box: [x0 - 30, rightTop - 30, x1 + 40, gy + 4], depth: 70 };
}

/** Oracle's Redwood Shores headquarters: a blue-glass cylinder banded in white, "ORACLE" at the
    top, a glass wing behind it, and the fountain jet in front. */
function oracle(B, m, { x, gy }) {
    const ow = 400, x0 = x - ow / 2, x1 = x + ow / 2, top = gy - 340;
    const blue = new THREE.MeshStandardMaterial({ color: C(0x2f63ad), roughness: 0.04, metalness: 0.75, envMapIntensity: 2 });
    const bands = new THREE.MeshStandardMaterial({ color: C(0xf2f5f8), roughness: 0.35, metalness: 0.2 });
    const floors = 11, fh = (340 - 12) / floors;

    // The glass wing behind, slightly lower, with white floor bands and stepped corners
    const wa = x - 10, wb = x1, wTop = gy - 300;
    B.box(wa, wb, wTop, gy, -150, -36, blue);
    for (let f = 0; f <= 10; f++) {
        const y = gy - 12 - f * ((300 - 12) / 10);
        B.box(wa - 1.5, wb + 1.5, y - 2.4, y + 0.6, -151, -35, bands);
    }
    B.box(wb - 30, wb, wTop, gy, -36, -24, blue);                           // stepped corner
    for (let f = 0; f <= 10; f++) {
        const y = gy - 12 - f * ((300 - 12) / 10);
        B.box(wb - 31.5, wb + 1.5, y - 2.4, y + 0.6, -37, -23, bands);
    }

    // The cylinder: front face on the facade plane
    const cx = x - 60, R = 92;
    const drum = new THREE.CylinderGeometry(R, R, 340 - 12, 64);
    drum.translate(cx, -(top + gy - 12) / 2, -R);
    B.add(drum, blue);
    for (let f = 0; f <= floors; f++) {
        const ring = new THREE.CylinderGeometry(R + 1.6, R + 1.6, f === floors ? 7 : 3, 64, 1, true);
        ring.translate(cx, -(gy - 12 - f * fh), -R);
        B.add(ring, bands);
    }
    const cap = new THREE.CylinderGeometry(R + 2, R + 2, 6, 64);
    cap.translate(cx, -(top - 2), -R);
    B.add(cap, bands);
    B.label('ORACLE', cx, top + 20, 86, 15, 1.8, { color: '#ffffff', glow: true });
    // Lobby at the base
    B.box(cx - 70, cx + 70, gy - 12, gy, -60, 2, m.darkConcrete);
    B.box(x - 36, x + 36, gy - 58, gy, -4, 10, m.tealGlass);
    B.box(x - 40, x + 40, gy - 62, gy - 58, -6, 13, bands);
    for (let s2 = 0; s2 < 3; s2++) B.box(x - 48 - s2 * 7, x + 48 + s2 * 7, gy - 6 + s2 * 2, gy - 4 + s2 * 2, -2, 14 + s2 * 4, m.step);

    // The fountain: a stone basin and a tall jet that breaks into spray at the top
    const fx = x + 150, water = new THREE.MeshStandardMaterial({ color: C(0xeaf6ff), roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.82, emissive: C(0xcfe8ff), emissiveIntensity: 0.25 });
    const basin = new THREE.CylinderGeometry(30, 32, 6, 40);
    basin.translate(fx, -(gy - 3), -14);
    B.add(basin, m.step);
    const pool = new THREE.CylinderGeometry(27, 27, 1, 40);
    pool.translate(fx, -(gy - 6.4), -14);
    B.add(pool, m.tealGlass);
    const jet = new THREE.CylinderGeometry(1.2, 3.6, 170, 16);
    jet.translate(fx, -(gy - 6 - 85), -14);
    B.add(jet, water);
    for (let k = 0; k < 26; k++) {
        const a = (k / 26) * Math.PI * 2, rr = 4 + (k % 5) * 3, hgt = 160 + (k % 7) * 6 - rr * 1.6;
        const drop = new THREE.IcosahedronGeometry(3.5 + (k % 3), 1);
        drop.translate(fx + Math.cos(a) * rr, -(gy - 6 - hgt), -14 + Math.sin(a) * rr * 0.6);
        B.add(drop, water);
    }
    return { box: [x0 - 30, top - 40, x1 + 50, gy + 4], depth: 160 };
}

const MODELS = { school, gtu, binghamton, midway, cerner, oracle };

/** Build an institution model. spec: { id, x, gy, lighting: 'day' | 'dusk' | 'night' }. */
export function buildInstitution(spec) {
    const m = makeMaterials(spec.lighting || 'day');
    const B = new Builder(m);
    const { box, depth } = MODELS[spec.id](B, m, spec);
    return { group: B.build(), box, depth };
}
