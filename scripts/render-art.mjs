#!/usr/bin/env node
/*
 * Renders the journey game's 3D art into public/game-art/:
 *   - every level's static scenery (buildings, trees, mountains, ...) as image tiles
 *   - the 3D character's animation frames, one sprite sheet per growth stage
 * and writes public/game-art/manifest.json, which the game reads at startup.
 *
 * Usage (with the dev server running, `npm run dev`):
 *   node scripts/render-art.mjs [--url http://localhost:5173] [--levels 1,2,3,4,5|none] [--stages 1,2,3,4,5,6|none]
 * Re-run whenever the scenery drawing code or the character model changes.
 * Needs Google Chrome (set CHROME=/path/to/chrome if it isn't in the usual place).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'game-art');
const arg = (name, def) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : def;
};
const URL = arg('url', 'http://localhost:5173');
const list = (v) => (v === 'none' ? [] : v.split(',').map(Number));
const LEVELS = list(arg('levels', '1,2,3,4,5'));
const STAGES = list(arg('stages', '1,2,3,4,5,6'));
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const port = 9400 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), 'render-art-'));
const chrome = spawn(CHROME, [
    '--headless=new', '--no-first-run', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
    '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,720', 'about:blank',
], { stdio: 'ignore' });

let ws, id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
});
async function run(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
}
async function waitFor(expr, ms = 30000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
        if (await run(expr).catch(() => false)) return;
        await sleep(250);
    }
    throw new Error(`Timed out waiting for: ${expr}`);
}
const save = (file, dataUrl) => {
    const path = join(OUT, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(dataUrl.split(',')[1], 'base64'));
    return Buffer.byteLength(dataUrl) * 0.75;
};

try {
    let target;
    for (let i = 0; i < 60 && !target; i++) {
        await sleep(250);
        try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); } catch { /* starting */ }
    }
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise(r => ws.addEventListener('open', r));
    ws.addEventListener('message', (e) => {
        const m = JSON.parse(e.data);
        if (m.id && pending.has(m.id)) {
            const p = pending.get(m.id);
            pending.delete(m.id);
            m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
        }
    });
    await send('Runtime.enable');
    await send('Page.navigate', { url: `${URL}/play?studio` });
    await waitFor('!!(window.__studio && window.__game && window.__game.scene.isActive("PreloaderScene"))', 60000);
    await sleep(1500);   // let the dev server finish any dependency reloads

    const manifestPath = join(OUT, 'manifest.json');
    const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
    manifest.version = 1;
    manifest.scenes ??= {};
    manifest.characters ??= {};
    let bytes = 0;

    for (const level of LEVELS) {
        const key = `Level${level}Scene`;
        await run(`(() => { const g = window.__game; g.scene.getScenes(true).forEach(s => g.scene.stop(s)); g.scene.start('${key}', {}); })()`);
        await waitFor(`window.__game.scene.isActive('${key}')`);
        await sleep(600);
        rmSync(join(OUT, `L${level}`), { recursive: true, force: true });   // no stale tiles
        const list = await run(`window.__studio.list('${key}')`);
        const entries = {};
        const t0 = Date.now();
        for (const g of list) {
            if (g.noBake || g.art === 'flat' || !g.cmds) continue;
            const { tiles } = await run(`window.__studio.render('${key}', ${g.i})`);
            if (!tiles.length) continue;
            entries[g.i] = {
                tiles: tiles.map((t, k) => {
                    const file = `L${level}/g${g.i}-${k}.webp`;
                    bytes += save(file, t.data);
                    return { file, x0: +t.x0.toFixed(3), y0: +t.y0.toFixed(3), w: +t.w.toFixed(3), h: +t.h.toFixed(3), res: t.res };
                }),
            };
        }
        manifest.scenes[key] = entries;
        console.log(`${key}: ${Object.keys(entries).length} objects in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    }

    if (process.argv.includes('--plane') || LEVELS.includes(2)) {
        const plane = await run('window.__studio.airplane()');
        bytes += save('plane.webp', plane.data);
        manifest.plane = { file: 'plane.webp', w: plane.w, h: plane.h };
        console.log('airliner rendered');
    }

    for (const stage of STAGES) {
        const sheet = await run(`window.__studio.character(${stage})`);
        const file = `character/stage${stage}.webp`;
        bytes += save(file, sheet.data);
        manifest.characters[stage] = {
            file, frames: sheet.frames, frameW: sheet.frameW, frameH: sheet.frameH, charPx: sheet.charPx, footPad: sheet.footPad,
        };
        console.log(`character stage ${stage}: ${Object.keys(sheet.frames).length} frames`);
    }

    writeFileSync(manifestPath, JSON.stringify(manifest));
    console.log(`Wrote ${(bytes / 1e6).toFixed(1)} MB of art to public/game-art/`);
} catch (e) {
    console.error('render-art failed:', e.message);
    process.exitCode = 1;
} finally {
    ws?.close();
    chrome.kill('SIGKILL');
    await sleep(300);
    rmSync(profile, { recursive: true, force: true });
}
