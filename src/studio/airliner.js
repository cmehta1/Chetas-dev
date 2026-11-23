import * as THREE from 'three';
import { getRenderer, skyEnvironment } from './sceneryTo3D';

/* An Airbus A380-style airliner for the India-to-USA flight: double-deck fuselage with two rows
   of windows, four engines, "AIRBUS A380" along the upper deck. Rendered as one image facing
   right, seen a little from the front and above. */

const RZ = 5;          // fuselage half-width (toward the camera)
const RY = 6.6;        // fuselage half-height: the A380's tall, double-deck oval

/** A patch of the fuselage's outer surface, for decals (lettering, cheat line). */
function hullPatch(xa, xb, th0, th1, lift = 0.06, segX = 24, segT = 8) {
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= segT; j++) {
        const th = th0 + ((th1 - th0) * j) / segT;   // angle from the side (+z) toward the top (+y)
        for (let i = 0; i <= segX; i++) {
            const x = xa + ((xb - xa) * i) / segX;
            pos.push(x, (RY + lift) * Math.sin(th), (RZ + lift) * Math.cos(th));
            uv.push(i / segX, j / segT);
        }
    }
    for (let j = 0; j < segT; j++) {
        for (let i = 0; i < segX; i++) {
            const a = j * (segX + 1) + i, b = a + 1, c = a + segX + 1, d = c + 1;
            idx.push(a, b, d, a, d, c);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

function textTexture(text, color) {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = color;
    ctx.font = 'bold 96px "Poppins", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 512, 70, 1000);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
}

function airliner() {
    const plane = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.32, metalness: 0.15 });
    const grey = new THREE.MeshStandardMaterial({ color: 0xc8cfd9, roughness: 0.42, metalness: 0.35 });
    const navy = new THREE.MeshStandardMaterial({ color: 0x1f3a6e, roughness: 0.4, metalness: 0.2 });
    const saffron = new THREE.MeshStandardMaterial({ color: 0xff9933, roughness: 0.45 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x1c2a3f, roughness: 0.05, metalness: 0.8 });

    // Fuselage along +x (nose at +x): a tall oval for the two passenger decks.
    const body = new THREE.CapsuleGeometry(RZ, 66, 16, 40);
    body.rotateZ(-Math.PI / 2);
    body.scale(1, RY / RZ, 1);
    plane.add(new THREE.Mesh(body, white));

    // Two decks of windows on the side facing the camera (+z), following the curved hull.
    const windowAt = (x, y) => {
        const z = RZ * Math.sqrt(Math.max(0, 1 - (y / RY) ** 2)) - 0.12;
        const w = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), glass);
        w.scale.set(0.8, 1.15, 0.4);
        w.position.set(x, y, z);
        plane.add(w);
    };
    for (let x = -28; x <= 28; x += 2.1) windowAt(x, -0.6);          // main deck
    for (let x = -22; x <= 24; x += 2.1) windowAt(x, 3.1);           // upper deck

    // Cheat line (navy over saffron) below the main deck, and the lettering on the upper deck.
    const decal = (mat) => Object.assign(mat.clone(), { side: THREE.DoubleSide });
    const band = (th0, th1, mat) => plane.add(new THREE.Mesh(hullPatch(-31, 31, th0, th1), decal(mat)));
    band(-0.42, -0.32, navy);
    band(-0.5, -0.44, saffron);
    const letters = new THREE.MeshStandardMaterial({ map: textTexture('AIRBUS A380', '#1f3a6e'), transparent: true, roughness: 0.4, depthWrite: false, side: THREE.DoubleSide });
    const name = new THREE.Mesh(hullPatch(-21, 23, 0.56, 1.08, 0.08), letters);
    name.renderOrder = 1;
    plane.add(name);

    // Tail cone and cockpit
    const tail = new THREE.Mesh(new THREE.ConeGeometry(RZ, 18, 32), white);
    tail.rotateZ(Math.PI / 2);
    tail.scale.set(1, RY / RZ * 0.9, 0.95);
    tail.position.set(-42, 1.6, 0);
    plane.add(tail);
    const windshield = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), glass);
    windshield.scale.set(1.5, 0.6, 1.9);
    windshield.position.set(36.5, 1.2, 0);
    windshield.rotateZ(-0.45);
    plane.add(windshield);

    // Big swept wings with four engines and wingtip fences
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.lineTo(-15, 38);
    wingShape.lineTo(-21, 38);
    wingShape.lineTo(-22, 0);
    wingShape.closePath();
    for (const side of [1, -1]) {
        const wing = new THREE.Mesh(new THREE.ExtrudeGeometry(wingShape, { depth: 1, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 2 }), grey);
        wing.rotation.x = side * Math.PI / 2;
        wing.position.set(8, -3.4, side * 4);
        plane.add(wing);
        const fence = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.4), grey);
        fence.position.set(-10.5, -3.2, side * 42.2);
        plane.add(fence);
        for (const [dz, dx] of [[13, 2], [24, -4]]) {
            const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 1.8, 8.5, 24), white);
            nacelle.rotateZ(Math.PI / 2);
            nacelle.position.set(dx, -6.2, side * dz);
            plane.add(nacelle);
            const intake = new THREE.Mesh(new THREE.TorusGeometry(2, 0.32, 8, 24), navy);
            intake.rotateY(Math.PI / 2);
            intake.position.set(dx + 4.2, -6.2, side * dz);
            plane.add(intake);
        }
        const stab = new THREE.Mesh(new THREE.ExtrudeGeometry((() => {
            const s = new THREE.Shape();
            s.moveTo(0, 0); s.lineTo(-7, 15); s.lineTo(-10, 15); s.lineTo(-10, 0); s.closePath();
            return s;
        })(), { depth: 0.6, bevelEnabled: false }), grey);
        stab.rotation.x = side * Math.PI / 2;
        stab.position.set(-36, 1.5, side * 1.6);
        plane.add(stab);
    }
    // Tall tail fin in navy with a saffron stripe
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(-11, 21);
    finShape.lineTo(-18, 21);
    finShape.lineTo(-16, 0);
    finShape.closePath();
    const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(finShape, { depth: 0.8, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 2 }), navy);
    fin.position.set(-31, 5.2, -0.4);
    plane.add(fin);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(8, 1.5, 1.5), saffron);
    stripe.position.set(-40.5, 16.5, 0);
    stripe.rotation.z = -1.05;
    plane.add(stripe);
    return plane;
}

/** Render the airliner side-on (facing right, slightly from the front and above), moonlit. */
export function renderAirliner() {
    const r = getRenderer();
    const scene = new THREE.Scene();
    scene.environment = skyEnvironment(r, true);
    scene.environmentIntensity = 0.8;
    scene.add(new THREE.HemisphereLight(0xc9d6ff, 0x1a1c2a, 0.95));
    const moon = new THREE.DirectionalLight(0xdfe8ff, 2.2);
    moon.position.set(-30, 60, 60);
    const rim = new THREE.DirectionalLight(0xffc28a, 1.2);
    rim.position.set(40, 10, -40);
    scene.add(moon, rim);
    const plane = airliner();
    plane.rotation.y = -0.3;   // turn the near side toward the camera a little
    plane.rotation.x = 0.06;
    scene.add(plane);

    const W = 600, H = 240, SS = 2;
    r.setSize(W * SS, H * SS, false);
    r.shadowMap.enabled = false;
    const cam = new THREE.OrthographicCamera(-55, 50, 27, -15, 0.1, 400);
    cam.position.set(0, 14, 160);
    cam.lookAt(0, 0, 0);
    r.render(scene, cam);
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(r.domElement, 0, 0, W, H);
    r.shadowMap.enabled = true;
    return out;
}
