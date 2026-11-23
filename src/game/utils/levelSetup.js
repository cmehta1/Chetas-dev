import Phaser from 'phaser';
import EventBus from '../EventBus';
import { GAME_WIDTH, ZONES, getCameraMargin, getTerrainY } from '../config/constants';
import { bakeStaticGraphics } from './bakeGraphics';
import { applyRenderedArt, manifestEntries, releaseLevelArt } from './renderedArt';

/* Shared performance plumbing for the level scenes. */

/** Per-frame multiplier so frame-based animation runs at the same speed at 30, 60 or 120 fps. */
export function frameScale(delta) {
    return Phaser.Math.Clamp((delta || 16.67) / 16.67, 0.25, 3);
}

/** Exponential damping that is independent of frame rate: `v *= damp(0.92, k)`. */
export function damp(perFrame, k) {
    return Math.pow(perFrame, k);
}

/**
 * Width in canvas pixels of the part of the canvas that is actually on screen. Phones use
 * Phaser's ENVELOP scale mode, so in portrait most of the 16:9 canvas is cropped away.
 */
function visibleCanvasWidth(scene) {
    const scale = scene.scale;
    const full = scale.width;
    if (scale.scaleMode !== Phaser.Scale.ENVELOP) return full;
    const { width: pw, height: ph } = scale.parentSize;
    if (!pw || !ph) return full;
    const fraction = Math.min(1, (pw / ph) / (scale.width / scale.height));
    const w = Math.ceil(full * fraction) + 4;
    return Math.min(full, w + (w % 2));
}

/** Camera width (canvas px) the parallax layouts were designed for: the original 2x canvas. */
const DESIGN_CAMERA_WIDTH = GAME_WIDTH * 2;

/**
 * Narrow the camera to the strip of the canvas that is visible, so phones in portrait stop
 * drawing the ~70% of each frame that is cropped off screen.
 *
 * Phaser's parallax maths depends on the camera's width in canvas pixels, which now varies
 * with the device (adaptive canvas scale, cropped viewport). Scroll-factor layers are shifted
 * so they sit where they were designed to on the original 2560-px-wide camera.
 */
export function fitCameraViewport(scene) {
    const cam = scene.cameras.main;
    const full = scene.scale.width;
    // The scenes widen their camera bounds by this margin so a full-width camera can centre on
    // the level edges; a camera narrowed to the visible strip doesn't need it.
    const margin = getCameraMargin();
    const b = cam.getBounds();
    cam.setBounds(b.x + margin, b.y, b.width - margin * 2, b.height);

    let current = DESIGN_CAMERA_WIDTH;
    const apply = () => {
        const W = visibleCanvasWidth(scene);
        if (W === current) return;
        const delta = (W - current) / 2;
        scene.children.list.forEach(o => {
            if (o.scrollFactorX !== undefined && o.scrollFactorX !== 1) o.x += (1 - o.scrollFactorX) * delta;
        });
        if (W !== cam.width) cam.setViewport((full - W) / 2, 0, W, scene.scale.height);
        current = W;
    };
    apply();
    scene.scale.on(Phaser.Scale.Events.RESIZE, apply);
    scene.events.once('shutdown', () => scene.scale.off(Phaser.Scale.Events.RESIZE, apply));
}

/**
 * Each zone's distant layers (mountains, hills, skyline, far trees) fade in as the camera
 * approaches that zone and out as it leaves, cross-fading with the next zone's.
 */
function crossFadeZoneLayers(scene) {
    const FADE = 500;
    const layers = scene.children.list
        .filter(o => o.zoneId !== undefined && o.scrollFactorX < 1)
        .map(o => ({ o, base: o.alpha, zone: ZONES[o.zoneId] }));
    if (!layers.length) return;
    const update = () => {
        const x = scene.cameras.main.midPoint.x;
        for (const l of layers) {
            const inside = Math.min(x - l.zone.startX, l.zone.endX - x);   // > 0 inside the zone
            const t = Phaser.Math.Clamp(0.5 + inside / FADE, 0, 1);
            const w = t * t * (3 - 2 * t);
            l.o.setAlpha(l.base * w);
            l.o.setVisible(w > 0.004);
        }
    };
    update();
    scene.events.on('preupdate', update);
    scene.events.once('shutdown', () => scene.events.off('preupdate', update));
}

/** Call at the end of a level's create(): crop the camera, then bake the static scenery. */
export function finishLevelSetup(scene) {
    scene.lastHud = null;
    fitCameraViewport(scene);
    if (window.__studioMode) return;   // the art studio renders the original Graphics itself
    applyRenderedArt(scene, manifestEntries(scene));   // 3D-rendered scenery, where available
    // Images are destroyed with the scene first (display list shuts down before this runs).
    scene.events.once('shutdown', () => releaseLevelArt(scene));
    bakeStaticGraphics(scene);                          // everything else is baked from its drawing
    crossFadeZoneLayers(scene);
}

/**
 * Tell the React HUD where the player is, but only when something it shows has changed.
 * (Emitting every frame re-rendered five React components 60 times a second.)
 */
export function emitHud(scene, zone, zoneData, year, progress) {
    const pct = Math.round(progress * 100);   // the progress bar shows whole percents
    const last = scene.lastHud;
    if (!last || last.year !== year) EventBus.emit('year-updated', year);
    if (!last || last.zone !== zone.id || last.pct !== pct) {
        EventBus.emit('zone-changed', {
            id: zone.id, name: zone.name, city: zoneData.city,
            flag: zone.flag, subtitle: zone.subtitle,
            progress,
        });
    }
    scene.lastHud = { year, zone: zone.id, pct };
}

/**
 * Is the player standing on the ground? Arcade's blocked.down flickers off on slopes (the ground
 * body moves under the player every frame), which made the character flash into jump poses and
 * refused jumps; treat being within a few units of the terrain surface as standing too.
 */
export function onGround(scene) {
    const body = scene.player.body;
    if (body.blocked.down || body.touching.down) return true;
    return body.velocity.y > -60 && getTerrainY(scene.player.x) - body.bottom < 8;
}
