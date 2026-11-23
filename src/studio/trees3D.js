import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/* Realistic 3D trees for the art studio: a tapered trunk and branch structure, a canopy made of
   thousands of individual leaves clustered at the branch tips (lit and self-shadowing), aerial
   roots for banyans, and a soft contact shadow. Built from the same spec the 2D painter uses
   (see paintTree in src/game/utils/scenery.js). Coordinates: x right, y up (= -game y), the
   trunk stands on the 2D plane (z = 0) and the canopy extends behind and a little in front. */

let leafTexture = null;
function leafMap() {
    if (leafTexture) return leafTexture;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    // Three leaves per card in a loose spray, so cards read as foliage, not as squares.
    const leaf = (x, y, a, len, wid) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(wid, -len * 0.45, 0, -len);
        ctx.quadraticCurveTo(-wid, -len * 0.45, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = 'rgba(170,170,170,0.9)';      // midrib
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -2);
        ctx.lineTo(0, -len * 0.92);
        ctx.stroke();
        ctx.restore();
    };
    leaf(64, 120, -0.05, 70, 26);
    leaf(58, 92, -0.85, 52, 20);
    leaf(70, 90, 0.8, 50, 19);
    leafTexture = new THREE.CanvasTexture(c);
    leafTexture.colorSpace = THREE.SRGBColorSpace;
    leafTexture.anisotropy = 8;
    return leafTexture;
}

let barkTexture = null;
function barkMap() {
    if (barkTexture) return barkTexture;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#e8e2dc';
    ctx.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 40; i++) {
        const x = Math.random() * 64;
        ctx.strokeStyle = `rgba(90,70,60,${0.2 + Math.random() * 0.35})`;
        ctx.lineWidth = 1 + Math.random() * 2.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        for (let y = 0; y <= 256; y += 16) ctx.lineTo(x + Math.sin(y * 0.05 + i) * 3, y);
        ctx.stroke();
    }
    barkTexture = new THREE.CanvasTexture(c);
    barkTexture.wrapS = barkTexture.wrapT = THREE.RepeatWrapping;
    barkTexture.colorSpace = THREE.SRGBColorSpace;
    return barkTexture;
}

let blobTexture = null;
function shadowBlob() {
    if (blobTexture) return blobTexture;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 32;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 16, 0, 64, 16, 64);
    g.addColorStop(0, 'rgba(10,12,20,0.55)');
    g.addColorStop(0.6, 'rgba(10,12,20,0.18)');
    g.addColorStop(1, 'rgba(10,12,20,0)');
    ctx.setTransform(1, 0, 0, 0.25, 0, 12);
    ctx.fillStyle = g;
    ctx.fillRect(0, -48, 128, 128);
    blobTexture = new THREE.CanvasTexture(c);
    return blobTexture;
}

function rng(seed) {
    let s = (Math.abs(Math.floor(seed * 9301 + 49297)) % 233280) || 1;
    return () => {
        s = (s * 9301 + 49297) % 233280;
        return s / 233280;
    };
}

/** A tapered limb from a to b (THREE.Vector3), radius r0 -> r1. */
function limb(a, b, r0, r1) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(r1, r0, len, 8, 3, false);
    geo.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    geo.applyQuaternion(q);
    geo.translate(a.x, a.y, a.z);
    return geo;
}

/**
 * spec: { x, groundY, height, spread, kind: 'round' | 'banyan' | 'tall', leaves: [dark, mid, light, sun], trunk, seed }
 * detail: 1 for foreground trees, lower for distant ones.
 */
export function buildTree(spec, detail = 1) {
    const { x, groundY, height = 75, spread = 1, kind = 'round', leaves, trunk = 0x5D4037, seed = x } = spec;
    const rand = rng(seed + 11);
    const wide = kind === 'banyan' ? 1.6 : kind === 'tall' ? 0.7 : 1;
    const R = 27 * spread * wide;                       // canopy half-width
    const RY = (kind === 'tall' ? 36 : 24) * spread;    // canopy half-height
    const baseY = -groundY;
    const crownY = baseY + height - RY * 0.9;           // canopy centre height
    const trunkTop = new THREE.Vector3(x, crownY - RY * 0.15, -R * 0.25);
    const group = new THREE.Group();

    // ── Trunk and branches ──
    const wood = [];
    const base = new THREE.Vector3(x, baseY - 1, 0);
    const rBase = (kind === 'banyan' ? 7.5 : 5) * spread;
    wood.push(limb(base, trunkTop, rBase, rBase * 0.55));
    // Root flare
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + rand();
        wood.push(limb(new THREE.Vector3(x + Math.cos(a) * rBase * 1.6, baseY - 1, Math.sin(a) * rBase * 1.6 * 0.6), new THREE.Vector3(x, baseY + rBase * 1.6, -0.5), rBase * 0.45, rBase * 0.3));
    }
    const tips = [];
    const nBranches = kind === 'tall' ? 6 : 7;
    for (let k = 0; k < nBranches; k++) {
        const a = (k / nBranches) * Math.PI * 2 + rand() * 0.6;
        const up = kind === 'tall' ? 0.75 + rand() * 0.2 : 0.2 + rand() * 0.35;
        const reach = R * (0.55 + rand() * 0.35);
        const start = trunkTop.clone().add(new THREE.Vector3(0, -RY * 0.25 * rand(), 0));
        const end = start.clone().add(new THREE.Vector3(Math.cos(a) * reach, RY * up * 1.1, Math.sin(a) * reach * 0.75));
        wood.push(limb(start, end, rBase * 0.42, rBase * 0.16));
        tips.push(end);
        // a fork near the end
        const fork = end.clone().add(new THREE.Vector3(Math.cos(a + 0.8) * reach * 0.35, RY * 0.25, Math.sin(a + 0.8) * reach * 0.3));
        wood.push(limb(end.clone().lerp(start, 0.3), fork, rBase * 0.2, rBase * 0.08));
        tips.push(fork);
    }
    tips.push(trunkTop.clone().add(new THREE.Vector3(0, RY * 0.9, 0)));
    if (kind === 'banyan') {
        // Aerial roots hanging from the canopy to the ground.
        for (let k = 0; k < 9; k++) {
            const px = x + (rand() * 2 - 1) * R * 0.85, pz = -R * 0.25 + (rand() * 2 - 1) * R * 0.5;
            if (Math.abs(px - x) < rBase * 1.5) continue;
            wood.push(limb(new THREE.Vector3(px + (rand() - 0.5) * 2, baseY - 1, pz), new THREE.Vector3(px, crownY - RY * 0.2, pz), 0.9 * spread, 0.6 * spread));
        }
    }
    const woodGeo = mergeGeometries(wood.map(g => g.toNonIndexed()), false);
    wood.forEach(g => g.dispose());
    const bark = new THREE.MeshStandardMaterial({ color: new THREE.Color(trunk), map: barkMap(), bumpMap: barkMap(), bumpScale: 1.5, roughness: 0.9 });
    const woodMesh = new THREE.Mesh(woodGeo, bark);
    woodMesh.castShadow = woodMesh.receiveShadow = true;
    group.add(woodMesh);

    // ── Leaves: cards clustered through a rounded crown ──
    const [dark, mid, light, sun] = (leaves || [0x1B5E20, 0x2E7D32, 0x43A047, 0x7CB342]).map(c => new THREE.Color(c));
    const crown = new THREE.Vector3(x, crownY, -R * 0.3);
    const RZ = R * 0.8;
    const inCrown = (v) => {
        const ox = (v.x - crown.x) / R, oy = (v.y - crown.y) / RY, oz = (v.z - crown.z) / RZ;
        return ox * ox + oy * oy + oz * oz;
    };
    // Clump centres: the branch tips plus points spread through the crown (more near the shell).
    const centers = tips.filter(t => inCrown(t) < 1.4);
    const nClumps = Math.round((kind === 'banyan' ? 34 : 26) * Math.max(0.6, detail));
    for (let k = 0; k < nClumps; k++) {
        const u = rand() * 2 - 1, th = rand() * Math.PI * 2, rr = Math.pow(rand(), 0.5) * 0.78;
        const sq = Math.sqrt(1 - u * u);
        centers.push(new THREE.Vector3(crown.x + R * rr * sq * Math.cos(th), crown.y + RY * rr * u, crown.z + RZ * rr * sq * Math.sin(th)));
    }
    const perClump = Math.round((kind === 'banyan' ? 120 : 110) * detail);
    const count = centers.length * perClump;
    const card = new THREE.PlaneGeometry(1, 1);
    const leafMat = new THREE.MeshStandardMaterial({ map: leafMap(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 });
    // Shade the crown as one soft volume: bend each leaf's normal toward "outward from the crown"
    // (and don't flip it for the back face), the usual trick for convincing foliage.
    leafMat.onBeforeCompile = (shader) => {
        shader.uniforms.crownCenter = { value: crown.clone() };
        shader.uniforms.crownSize = { value: new THREE.Vector3(R, RY, RZ) };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform vec3 crownCenter;\nuniform vec3 crownSize;')
            .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
                vec3 leafAt = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
                vec3 bent = normalize((leafAt - crownCenter) / crownSize + vec3(0.0, 0.35, 0.0));
                transformedNormal = normalize(normalMatrix * normalize(mix(normalize(objectNormal), bent, 0.8)));`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };
    const leavesMesh = new THREE.InstancedMesh(card, leafMat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const col = new THREE.Color();
    let n = 0;
    const clumpR = Math.max(6, R * 0.3);
    for (const c of centers) {
        for (let k = 0, tries = 0; k < perClump && tries < perClump * 4; tries++) {
            const u = rand() * 2 - 1, th = rand() * Math.PI * 2, rr = Math.pow(rand(), 0.45) * clumpR;
            const sq = Math.sqrt(1 - u * u);
            p.set(c.x + rr * sq * Math.cos(th), c.y + rr * u * 0.8, c.z + rr * sq * Math.sin(th));
            if (inCrown(p) > 1.12) continue;
            k++;
            e.set(rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2);
            q.setFromEuler(e);
            const size = (4.2 + rand() * 2) * Math.max(0.8, spread) * (detail < 1 ? 1.6 : 1);
            sc.set(size, size, size);
            m.compose(p, q, sc);
            leavesMesh.setMatrixAt(n, m);
            // Colour: darker inside and underneath, lighter toward the sunny upper left and front.
            const shell = Math.sqrt(inCrown(p));
            const lit = 0.25 + 0.45 * shell + 0.35 * (p.y - crown.y) / RY - 0.15 * (p.x - crown.x) / R + 0.1 * (p.z - crown.z) / RZ;
            const pick = lit + (rand() - 0.5) * 0.3;
            if (pick < 0.3) col.copy(dark);
            else if (pick < 0.58) col.copy(dark).lerp(mid, (pick - 0.3) / 0.28);
            else if (pick < 0.85) col.copy(mid).lerp(light, (pick - 0.58) / 0.27);
            else col.copy(light).lerp(sun, Math.min(1, (pick - 0.85) / 0.25));
            leavesMesh.setColorAt(n, col);
            n++;
        }
    }
    leavesMesh.count = n;
    leavesMesh.instanceMatrix.needsUpdate = true;
    if (leavesMesh.instanceColor) leavesMesh.instanceColor.needsUpdate = true;
    leavesMesh.castShadow = leavesMesh.receiveShadow = true;
    leavesMesh.frustumCulled = false;
    group.add(leavesMesh);

    // ── Contact shadow on the ground line ──
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(R * 2.4, R * 0.5), new THREE.MeshBasicMaterial({ map: shadowBlob(), transparent: true, depthWrite: false }));
    blob.position.set(x + R * 0.15, baseY + R * 0.02, 2);
    blob.renderOrder = -1;
    group.add(blob);

    // Extents in 2D game units (y down), for framing the render.
    const box = [x - R * 1.35, groundY - height - RY * 0.5, x + R * 1.45, groundY + 3];
    return { group, box, depth: R * 1.3 };
}
