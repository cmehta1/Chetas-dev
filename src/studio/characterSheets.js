import * as THREE from 'three';
import { loadCharacterModel } from '../three/characterSprites';
import { createGlasses } from '../three/characterKit';
import { getRenderer } from './sceneryTo3D';

/* Renders the 3D character (the building-interior model) into sprite sheets: a run cycle,
   jump poses, idle breathing and a little victory dance, for each growth stage. */

export const STAGE_LOOKS = {
    1: { shirt: '#E53935', pants: '#5D4037', head: 1.32, legs: 0.86 },   // toddler
    2: { shirt: '#F5F5F5', pants: '#263238', head: 1.2, legs: 0.92 },    // school uniform
    3: { shirt: '#1E88E5', pants: '#37474F', head: 1.1, legs: 0.97 },    // college
    4: { shirt: '#2E7D32', pants: '#37474F', head: 1.05, legs: 1 },      // grad student
    5: { shirt: '#1565C0', pants: '#212121', head: 1, legs: 1, glasses: true },
    6: { shirt: '#C62828', pants: '#1A1A2E', head: 1, legs: 1, glasses: true },
};

export const ANIMS = { run: 12, idle: 8, jump: 3, dance: 8 };
const FRAME_W = 200, FRAME_H = 330;     // pixels per frame
const CHAR_PX = 292;                     // standing height in pixels
const FOOT_PAD = 14;                     // pixels below the feet
const VIEW_YAW = 0.42;                   // turn the side view toward the camera to show the face

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion();

/** Point a bone (its +Y axis) along a world direction, keeping its parent where it is. */
function aim(bone, dir) {
    if (!bone) return;
    bone.updateWorldMatrix(true, false);
    const wq = bone.getWorldQuaternion(new THREE.Quaternion());
    const cur = V(0, 1, 0).applyQuaternion(wq).normalize();
    const delta = tmpQ.setFromUnitVectors(cur, dir.clone().normalize());
    const parentWQ = bone.parent.getWorldQuaternion(tmpQ2);
    bone.quaternion.copy(parentWQ.invert().multiply(delta.multiply(wq)));
    bone.updateMatrixWorld(true);
}

/** Rotate a bone about a world axis. */
function turn(bone, axis, angle) {
    if (!bone || !angle) return;
    bone.updateWorldMatrix(true, false);
    const wq = bone.getWorldQuaternion(new THREE.Quaternion());
    const delta = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    const parentWQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parentWQ.invert().multiply(delta.multiply(wq)));
    bone.updateMatrixWorld(true);
}

// Directions in the model's space: it faces +Z, up is +Y, its left is +X.
const limb = (angle, side = 0) => V(side, -Math.cos(angle), Math.sin(angle));

/**
 * Apply a pose. Angles in radians, measured from straight down, positive = forward.
 * knee/elbow are bends; foot is the foot's pitch (positive = toes up).
 */
function applyPose(m, look, P) {
    const { bones: b, rest, root } = m;
    for (const [n, r] of Object.entries(rest)) { b[n].quaternion.copy(r.q); b[n].position.copy(r.p); b[n].scale.copy(r.s); }
    if (b.spine006) b.spine006.scale.setScalar(look.head);
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);

    const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
    turn(b.spine, Y, P.twist || 0);
    turn(b.spine001, X, P.lean || 0);
    turn(b.spine003, X, (P.lean || 0) * 0.4);
    turn(b.spine006, X, P.nod || 0);
    turn(b.spine006, Z, P.tilt || 0);

    for (const s of ['L', 'R']) {
        const sideX = s === 'L' ? 1 : -1;
        const th = P[`thigh${s}`] ?? 0, kn = P[`knee${s}`] ?? 0.05;
        aim(b[`thigh${s}`], limb(th, 0.04 * sideX));
        aim(b[`shin${s}`], limb(th - kn, 0.02 * sideX));
        const fp = P[`foot${s}`] ?? 0;   // pitch: 0 = flat forward
        aim(b[`foot${s}`], V(0, Math.sin(-0.35 + fp), Math.cos(-0.35 + fp)));
        const arm = P[`arm${s}`] ?? 0.05, el = P[`elbow${s}`] ?? 0.15, out = P[`armOut${s}`] ?? 0.16;
        aim(b[`upper_arm${s}`], limb(arm, out * sideX));
        aim(b[`forearm${s}`], limb(arm + el, (out * 0.6) * sideX));
        aim(b[`hand${s}`], limb(arm + el * 1.05, (out * 0.5) * sideX));
    }
    root.updateMatrixWorld(true);
}

function lowestPoint(m) {
    let low = Infinity;
    const v = new THREE.Vector3();
    for (const n of ['toeL', 'toeR', 'heel02L', 'heel02R', 'footL', 'footR']) {
        const bone = m.bones[n];
        if (!bone) continue;
        bone.getWorldPosition(v);
        low = Math.min(low, v.y);
    }
    return low;
}

/* ── Poses ──────────────────────────────────────────────────────────────── */

function runPose(phase) {
    const P = { lean: 0.2, nod: -0.08 };
    for (const [s, off] of [['L', 0], ['R', Math.PI]]) {
        const ph = phase + off;
        const swing = Math.sin(ph);
        P[`thigh${s}`] = 0.12 + 0.64 * swing;
        // Knee folds most while the leg swings through under the body, straightens to land.
        P[`knee${s}`] = 0.22 + 1.45 * Math.pow(Math.max(0, Math.cos(ph + 0.35)), 1.3);
        P[`foot${s}`] = 0.25 * Math.cos(ph) - 0.15;
        // Arms pump opposite to the legs, elbows bent near 90 degrees.
        // Arms pump hard: back to the hip, then up to the chest.
        P[`arm${s}`] = -0.35 - 0.95 * swing;
        P[`elbow${s}`] = 1.55 + 0.35 * swing;
        P[`armOut${s}`] = 0.12;
    }
    P.twist = 0.12 * Math.sin(phase);
    return P;
}

function idlePose(t) {
    const breath = Math.sin(t * Math.PI * 2);
    return {
        lean: 0.02 + 0.012 * breath, nod: -0.02 * breath, tilt: 0.02 * Math.sin(t * Math.PI * 2 + 1),
        thighL: 0.02, thighR: -0.02, kneeL: 0.06, kneeR: 0.06,
        armL: 0.06, armR: 0.06, elbowL: 0.18 + 0.03 * breath, elbowR: 0.18 + 0.03 * breath, armOutL: 0.2, armOutR: 0.2,
    };
}

const JUMP_POSES = [
    // rising: front knee driven up, back leg trailing, arms swinging up
    { lean: 0.12, thighL: 1.15, kneeL: 1.5, thighR: -0.35, kneeR: 0.55, footR: -0.4, armL: -0.4, elbowL: 1.3, armR: 1.9, elbowR: 0.6, armOutL: 0.2, armOutR: 0.25 },
    // apex: knees tucked, arms out for balance
    { lean: 0.1, thighL: 1.25, kneeL: 2.0, thighR: 0.7, kneeR: 1.9, footL: 0.3, footR: 0.3, armL: 2.3, elbowL: 0.4, armR: 2.0, elbowR: 0.5, armOutL: 0.5, armOutR: 0.5 },
    // falling: legs reaching down for the landing, arms up
    { lean: 0.02, thighL: 0.45, kneeL: 0.55, thighR: 0.05, kneeR: 0.3, footL: 0.2, armL: 2.2, elbowL: 0.4, armR: 2.0, elbowR: 0.5, armOutL: 0.45, armOutR: 0.45 },
];

function dancePose(t) {
    const a = Math.sin(t * Math.PI * 2), b = Math.sin(t * Math.PI * 4);
    return {
        lean: 0.02, twist: 0.25 * a, tilt: 0.08 * a, nod: 0.05 * b,
        thighL: 0.15 + 0.2 * Math.max(0, a), kneeL: 0.3 + 0.5 * Math.max(0, a),
        thighR: 0.15 + 0.2 * Math.max(0, -a), kneeR: 0.3 + 0.5 * Math.max(0, -a),
        armL: 2.6 + 0.3 * b, elbowL: 0.5, armOutL: 0.7, armR: 2.6 - 0.3 * b, elbowR: 0.5, armOutR: 0.7,
    };
}

/* ── Rendering ──────────────────────────────────────────────────────────── */

let sceneCache = null;
async function stage3D() {
    if (sceneCache) return sceneCache;
    const m = await loadCharacterModel();
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xf2f4ff, 0x4a3e34, 0.6));
    const key = new THREE.DirectionalLight(0xfff4e8, 2.1);
    key.position.set(-6, 14, 12);
    const rim = new THREE.DirectionalLight(0xdfeaff, 1.1);
    rim.position.set(8, 10, -10);
    const fill = new THREE.DirectionalLight(0xffffff, 0.35);
    fill.position.set(6, 2, 10);
    scene.add(key, rim, fill);
    scene.add(m.root);
    sceneCache = { m, scene };
    return sceneCache;
}

function dressUp(m, look) {
    // The body mesh has two materials: Material.008 is the shirt (shared in the file with the
    // trousers) and Material.010 the cuffs and collar trim. Each mesh gets its own copy so
    // stages can differ; the fabric sheen is toned down so colours stay true.
    const tone = (mat, hex, sheen = 0.2) => {
        // The model's fabric colour texture has a pink cast that tints any colour; drop it and
        // keep the normal map (the folds), so outfits come out true.
        mat.map = null;
        mat.color.set(hex);
        if ('sheen' in mat) {
            mat.sheen = sheen;
            mat.sheenRoughness = 0.9;
            mat.sheenColor?.set(hex).lerp(new THREE.Color(0xffffff), 0.2);
            mat.sheenColorMap = null;
        }
        mat.needsUpdate = true;
    };
    m.root.traverse((o) => {
        if (!o.isMesh) return;
        const inBody = o.parent?.name === 'BODYSHIRT';
        if (!inBody && o.name !== 'Pant') return;
        if (!o.userData.own) { o.material = o.material.clone(); o.userData.own = true; o.userData.mat = o.material.name; }
        if (o.name === 'Pant') tone(o.material, look.pants, 0.15);
        else if (o.userData.mat === 'Material.010') tone(o.material, new THREE.Color(look.shirt).multiplyScalar(0.7).getHexString().padStart(6, '0').replace(/^/, '#'));
        else tone(o.material, look.shirt);
    });
    const head = m.bones.spine006;
    let glasses = head?.getObjectByName('studio-glasses');
    if (look.glasses && head && !glasses) {
        glasses = createGlasses();
        glasses.name = 'studio-glasses';
        glasses.position.set(0, 0.04, 0);
        head.add(glasses);
    }
    if (glasses) glasses.visible = !!look.glasses;
}

/** Render every frame for a stage into one sheet. Returns the canvas and frame layout. */
export async function renderCharacterSheet(stage, env) {
    const { m, scene } = await stage3D();
    const look = STAGE_LOOKS[stage];
    dressUp(m, look);
    if (env) { scene.environment = env; scene.environmentIntensity = 0.55; }

    // Measure the standing figure to frame every pose the same way.
    applyPose(m, look, idlePose(0));
    const box = new THREE.Box3();
    m.root.traverse((o) => { if (o.isMesh && o.visible) box.expandByObject(o, true); });
    const standH = box.max.y - lowestPoint(m) + 0.15;
    const unitsPerPx = standH / CHAR_PX;
    const halfW = (FRAME_W / 2) * unitsPerPx;
    const top = (FRAME_H - FOOT_PAD) * unitsPerPx, bottom = -FOOT_PAD * unitsPerPx;

    const r = getRenderer();
    const SS = 2;
    r.setSize(FRAME_W * SS, FRAME_H * SS, false);
    r.shadowMap.enabled = false;
    const cam = new THREE.OrthographicCamera(-halfW, halfW, top, bottom, 0.1, 200);

    const frames = [];
    const add = (name, pose, { ground = true, view = 'side', lift = 0 } = {}) => {
        applyPose(m, look, pose);
        // Plant the lowest foot on the ground line (y = 0), so the figure bobs naturally; at full
        // stride a runner is airborne, so lift the body there.
        const low = ground ? lowestPoint(m) : lowestPointStanding;
        m.root.position.y = -low + lift * standH;
        m.root.updateMatrixWorld(true);
        const yaw = view === 'front' ? 1.05 : VIEW_YAW;
        // Camera on the character's left, turned toward its front; the figure faces screen right.
        cam.position.set(-Math.cos(yaw) * 60, 0, Math.sin(yaw) * 60);
        cam.up.set(0, 1, 0);
        cam.lookAt(0, 0, 0);
        cam.updateProjectionMatrix();
        r.render(scene, cam);
        const c = document.createElement('canvas');
        c.width = FRAME_W;
        c.height = FRAME_H;
        const ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(r.domElement, 0, 0, FRAME_W, FRAME_H);
        frames.push({ name, canvas: c });
    };
    applyPose(m, look, idlePose(0));
    const lowestPointStanding = lowestPoint(m);

    for (let i = 0; i < ANIMS.run; i++) {
        const ph = (i / ANIMS.run) * Math.PI * 2;
        add(`run${i}`, runPose(ph), { lift: 0.035 * (1 - Math.cos(2 * ph)) / 2 });
    }
    for (let i = 0; i < ANIMS.idle; i++) add(`idle${i}`, idlePose(i / ANIMS.idle), { view: 'front' });
    JUMP_POSES.forEach((p, i) => add(`jump${i}`, p, { ground: false }));
    for (let i = 0; i < ANIMS.dance; i++) add(`dance${i}`, dancePose(i / ANIMS.dance), { view: 'front' });

    // Pack into a sheet, with a soft outline so the figure reads against busy scenery.
    const cols = 8, rows = Math.ceil(frames.length / cols);
    const sheet = document.createElement('canvas');
    sheet.width = cols * FRAME_W;
    sheet.height = rows * FRAME_H;
    const sctx = sheet.getContext('2d');
    const layout = {};
    frames.forEach((f, i) => {
        const x = (i % cols) * FRAME_W, y = Math.floor(i / cols) * FRAME_H;
        outline(f.canvas, 1.6, 'rgba(20,14,12,0.45)');
        sctx.drawImage(f.canvas, x, y);
        layout[f.name] = [x, y, FRAME_W, FRAME_H];
    });
    r.shadowMap.enabled = true;
    return { canvas: sheet, frames: layout, frameW: FRAME_W, frameH: FRAME_H, charPx: CHAR_PX, footPad: FOOT_PAD };
}

function outline(canvas, px, color) {
    const sil = document.createElement('canvas');
    sil.width = canvas.width;
    sil.height = canvas.height;
    const s = sil.getContext('2d');
    s.drawImage(canvas, 0, 0);
    s.globalCompositeOperation = 'source-in';
    s.fillStyle = color;
    s.fillRect(0, 0, sil.width, sil.height);
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        ctx.drawImage(sil, Math.cos(a) * px, Math.sin(a) * px);
    }
    ctx.restore();
}
