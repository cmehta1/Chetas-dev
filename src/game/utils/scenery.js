import Phaser from 'phaser';

/* Reusable scenery painters. They only issue Graphics drawing commands; the baker
   (bakeGraphics.js) then paints them once with lighting, soft shadows and grain. */

export const LEAVES = {
    green: [0x1B5E20, 0x2E7D32, 0x43A047, 0x7CB342],
    deep: [0x0F3D1A, 0x1B5E20, 0x2E7D32, 0x558B2F],
    spring: [0x2E7D32, 0x388E3C, 0x66BB6A, 0x9CCC65],
    fall: [0x8D2A0B, 0xBF360C, 0xEF6C00, 0xFFB74D],
    gold: [0xA0522D, 0xE65100, 0xF9A825, 0xFFE082],
};

function shade(color, f) {
    const c = Phaser.Display.Color.IntegerToColor(color);
    const k = (v) => Phaser.Math.Clamp(Math.round(v * f), 0, 255);
    return Phaser.Display.Color.GetColor(k(c.red), k(c.green), k(c.blue));
}

/**
 * A leafy tree: tapered trunk with branches, a canopy built from overlapping clumps in four
 * tones (dark at the back and underside, light where the sun hits the upper left), loose
 * highlight leaves, and a soft contact shadow on the ground.
 *
 * kind: 'round' | 'banyan' (wide, with hanging aerial roots) | 'tall' (narrow, upright)
 */
export function paintTree(g, x, groundY, opts = {}) {
    const {
        height = 75, spread = 1, leaves = LEAVES.green, trunk = 0x5D4037, kind = 'round', seed = x,
    } = opts;
    // Remember the parameters: the 3D art studio grows a real tree from them.
    (g.treeSpecs ||= []).push({ x, groundY, height, spread, leaves, trunk, kind, seed });
    g.art = 'tree';
    const rng = new Phaser.Math.RandomDataGenerator([`tree-${Math.round(seed)}`]);
    const s = spread;
    const wide = kind === 'banyan' ? 1.55 : kind === 'tall' ? 0.72 : 1;
    const rx = 27 * s * wide;                  // canopy half-width
    const ry = (kind === 'tall' ? 34 : 24) * s; // canopy half-height
    const cy = groundY - height + ry * 0.85;   // canopy centre
    const trunkTop = cy + ry * 0.35;

    // Contact shadow
    g.fillStyle(0x10131f, 0.18);
    g.fillEllipse(x + 5 * s, groundY + 1, rx * 1.7, 7 * s);

    // Trunk: tapered, flared at the roots
    const baseW = (kind === 'banyan' ? 9 : 6) * s, topW = 3.2 * s;
    g.fillStyle(trunk);
    g.beginPath();
    g.moveTo(x - baseW - 4 * s, groundY);
    g.lineTo(x - baseW, groundY - 5 * s);
    g.lineTo(x - topW, trunkTop);
    g.lineTo(x + topW, trunkTop);
    g.lineTo(x + baseW, groundY - 5 * s);
    g.lineTo(x + baseW + 4 * s, groundY);
    g.closePath();
    g.fillPath();
    // Branches into the canopy
    g.lineStyle(3 * s, trunk);
    g.lineBetween(x, trunkTop + 6 * s, x - rx * 0.5, cy + 2 * s);
    g.lineBetween(x, trunkTop + 2 * s, x + rx * 0.45, cy - 2 * s);
    g.lineStyle(2 * s, trunk);
    g.lineBetween(x, trunkTop, x + 2 * s, cy - ry * 0.4);
    // Bark
    g.lineStyle(1, shade(trunk, 0.6), 0.55);
    for (let i = 0; i < 3; i++) {
        const bx = x + (i - 1) * baseW * 0.45;
        g.lineBetween(bx, groundY - 4 * s, bx + (i - 1) * 0.6, trunkTop + 10 * s);
    }

    // Banyan aerial roots hang from the canopy
    if (kind === 'banyan') {
        g.lineStyle(1.4 * s, shade(trunk, 0.85), 0.75);
        for (let i = 0; i < 7; i++) {
            const rxp = x + (rng.frac() * 2 - 1) * rx * 0.85;
            if (Math.abs(rxp - x) < baseW + 3) continue;
            g.lineBetween(rxp, cy + ry * 0.3, rxp + rng.between(-2, 2), groundY - rng.between(0, 18) * s);
        }
    }

    // Canopy clumps, back to front. Each clump is placed inside the canopy ellipse and biased:
    // dark ones low and to the right (in shade), light ones high and to the left (in sun).
    const clump = (count, rMin, rMax, biasX, biasY, color, alpha = 1) => {
        g.fillStyle(color, alpha);
        for (let i = 0; i < count; i++) {
            const a = rng.frac() * Math.PI * 2;
            const d = Math.sqrt(rng.frac()) * 0.78;
            const px = x + Math.cos(a) * rx * d + biasX * rx;
            const py = cy + Math.sin(a) * ry * d + biasY * ry;
            g.fillCircle(px, py, rng.realInRange(rMin, rMax) * s);
        }
    };
    const [dark, mid, light, sun] = leaves;
    const big = kind === 'tall' ? 0.85 : 1;
    clump(16, 7 * big, 11 * big, 0.06, 0.12, dark);
    clump(16, 6 * big, 9.5 * big, -0.02, -0.02, mid);
    clump(12, 4.5 * big, 7.5 * big, -0.14, -0.16, light);
    clump(9, 3, 5, -0.22, -0.26, sun);
    // Loose highlight leaves around the sunny edge
    g.fillStyle(sun, 0.85);
    for (let i = 0; i < 10; i++) {
        const a = Math.PI * (1.05 + rng.frac() * 0.9);
        const px = x + Math.cos(a) * rx * rng.realInRange(0.75, 0.98);
        const py = cy + Math.sin(a) * ry * rng.realInRange(0.75, 0.98);
        g.fillEllipse(px, py, rng.realInRange(2.5, 4.5) * s, rng.realInRange(1.8, 3) * s);
    }
}

/** A low bush of leafy clumps with a ground shadow. */
export function paintBush(g, x, groundY, opts = {}) {
    const { size = 1, leaves = LEAVES.green, seed = x } = opts;
    const rng = new Phaser.Math.RandomDataGenerator([`bush-${Math.round(seed)}`]);
    g.fillStyle(0x10131f, 0.15);
    g.fillEllipse(x + 3, groundY + 1, 40 * size, 6 * size);
    const [dark, mid, light] = leaves;
    [[dark, 6, 9], [mid, 5, 7.5], [light, 3.5, 5.5]].forEach(([color, rMin, rMax], layer) => {
        g.fillStyle(color);
        for (let i = 0; i < 5; i++) {
            const px = x + (rng.frac() * 2 - 1) * 15 * size - layer * 2;
            const py = groundY - (rMax * 0.8 + layer * 3) * size + rng.frac() * 3;
            g.fillCircle(px, py, rng.realInRange(rMin, rMax) * size);
        }
    });
}

/**
 * Detail along the top of a zone's ground: a darker topsoil band with pebbles, and either a
 * grassy fringe (parks, campuses, villages) or a kerb with a pavement edge (city zones).
 * `ySurface(x)` gives the ground height at x.
 */
export function paintGroundSurface(g, x0, x1, ySurface, zone) {
    const rng = new Phaser.Math.RandomDataGenerator([`ground-${zone.id}`]);
    const base = zone.groundColor;
    const grassy = ['india-school', 'hobby-park'].includes(zone.theme);
    const earthy = ['india-village', 'india-college', 'usa-campus'].includes(zone.theme);
    const city = !grassy && !earthy;
    const step = 6;

    // Topsoil / pavement band just under the surface line.
    g.fillStyle(shade(base, city ? 0.82 : 0.78), 0.9);
    g.beginPath();
    g.moveTo(x0, ySurface(x0) + 2);
    for (let x = x0; x <= x1; x += step) g.lineTo(x, ySurface(x) + 2);
    g.lineTo(x1, ySurface(x1) + 2);
    for (let x = x1; x >= x0; x -= step) g.lineTo(x, ySurface(x) + (city ? 9 : 12) + Math.sin(x * 0.05) * (city ? 0 : 2));
    g.closePath();
    g.fillPath();

    if (city) {
        // Kerb: a light top edge and evenly spaced joints.
        g.fillStyle(shade(base, 1.45), 0.85);
        for (let x = x0; x < x1; x += step) g.fillRect(x, ySurface(x) - 1, step + 0.5, 2.5);
        g.lineStyle(1, shade(base, 0.6), 0.5);
        for (let x = x0 + 20; x < x1; x += 40) g.lineBetween(x, ySurface(x) + 2, x, ySurface(x) + 9);
    }

    // Pebbles and specks in the soil.
    for (let i = 0; i < (x1 - x0) / 9; i++) {
        const x = rng.between(x0, x1);
        const y = ySurface(x) + rng.between(6, city ? 22 : 34);
        g.fillStyle(rng.frac() < 0.5 ? shade(base, 1.25) : shade(base, 0.7), rng.realInRange(0.35, 0.7));
        g.fillEllipse(x, y, rng.realInRange(2, 5), rng.realInRange(1.2, 2.6));
    }

    if (city) return;
    // Grass fringe: thin blades in three greens, dense on grassy ground, in tufts on earthy ground.
    const greens = grassy ? [0x33691E, 0x558B2F, 0x7CB342, 0x9CCC65] : [0x3E6B23, 0x5B8C2A, 0x7FA843, 0x9DBF5A];
    for (let x = x0; x < x1; x += grassy ? 2.2 : 3) {
        if (!grassy && Math.sin(x * 0.013) + Math.sin(x * 0.041) < 0.6) continue;   // patches
        const y = ySurface(x) + 1.5;
        const h = rng.realInRange(4, grassy ? 11 : 8);
        const lean = rng.realInRange(-2.5, 2.5);
        g.fillStyle(greens[rng.between(0, 3)], 0.95);
        g.fillTriangle(x - 1.3, y, x + 1.3, y, x + lean, y - h);
    }
}
