import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT, CANVAS_SCALE, isMobilePortrait } from '../config/constants';
import { visibleWidth } from '../utils/CameraLead';
import { addCanvasTexture } from '../utils/bakeGraphics';
import { characterSheet, queueCharacterSheets, prefetchLevelArt } from '../utils/renderedArt';

/* Title screen: who this is, where the journey goes, how to play, and a start button.
   While it shows, Level 1's 3D art downloads in the background. */

const GOLD = 0xFFD54A;
const FONT = 'Poppins, sans-serif';

export default class PreloaderScene extends Phaser.Scene {
    constructor() {
        super('PreloaderScene');
    }

    preload() {
        queueCharacterSheets(this, [6]);
    }

    create() {
        const cam = this.cameras.main;
        cam.setZoom(CANVAS_SCALE);
        cam.centerOn(GAME_WIDTH / 2, GAME_HEIGHT / 2);
        cam.setBackgroundColor('#0b1026');
        const mobile = isMobilePortrait();
        const vw = Math.min(visibleWidth(), GAME_WIDTH);
        const cx = GAME_WIDTH / 2;
        const s = Math.min(1, vw / 760);                    // scale content down on narrow screens

        this.drawBackdrop();

        // ── Title block ──
        const kicker = this.add.text(cx, 118, 'AN INTERACTIVE JOURNEY', {
            fontFamily: FONT, fontSize: `${Math.round(13 * Math.max(s, 0.8))}px`, color: '#FFD54A', fontStyle: 'bold', letterSpacing: 5,
        }).setOrigin(0.5);
        const title = this.add.text(cx, 170, 'Chetas Mehta', {
            fontFamily: FONT, fontSize: `${Math.round(58 * Math.max(s, 0.58))}px`, color: '#ffffff', fontStyle: 'bold',
        }).setOrigin(0.5).setShadow(0, 4, 'rgba(0,0,0,0.45)', 14, false, true);
        const route = this.add.text(cx, 222, mobile ? 'Gujarat → New York\n→ Michigan → Kansas' : 'Gujarat  →  New York  →  Michigan  →  Kansas', {
            fontFamily: FONT, fontSize: `${Math.round(16 * Math.max(s, 0.8))}px`, color: '#b9c3e6', align: 'center', lineSpacing: 4,
        }).setOrigin(0.5, 0);
        [kicker, title, route].forEach(t => { if (t.width > vw - 32) t.setScale((vw - 32) / t.width); });

        // ── The character, standing on a soft pool of light ──
        const groundY = mobile ? 486 : 470;
        const glow = this.add.ellipse(cx, groundY, 220 * Math.max(s, 0.6), 34, 0x8fb4ff, 0.16);
        this.add.ellipse(cx, groundY, 90, 14, 0x000000, 0.35);
        const sheet = characterSheet(this, 6);
        let hero = null;
        if (sheet) {
            hero = this.add.sprite(cx, groundY + 2, sheet.key, 'idle0')
                .setOrigin(0.5, 1 - sheet.footPad / sheet.frameH)
                .setScale((mobile ? 190 : 200) / sheet.charPx);
        }

        // ── How to play ──
        const hint = mobile
            ? '◀ ▶  move     ▲  jump     tap a building to go in'
            : '←  →  or scroll to move      ↑  jump      Space  enter a building';
        const hintText = this.add.text(cx, groundY + 34, hint, {
            fontFamily: FONT, fontSize: `${mobile ? 12 : 14}px`, color: '#93a0c8',
        }).setOrigin(0.5);
        if (hintText.width > vw - 32) hintText.setScale((vw - 32) / hintText.width);

        // ── Start button ──
        const btnY = groundY + 98;
        const btnW = Math.min(300, vw - 60), btnH = 54;
        const button = this.add.container(cx, btnY);
        const halo = this.add.graphics();
        halo.fillStyle(GOLD, 0.18);
        halo.fillRoundedRect(-btnW / 2 - 8, -btnH / 2 - 8, btnW + 16, btnH + 16, (btnH + 16) / 2);
        const pill = this.add.graphics();
        pill.fillStyle(GOLD, 1);
        pill.fillRoundedRect(-btnW / 2, -btnH / 2, btnW, btnH, btnH / 2);
        pill.fillStyle(0xffffff, 0.22);
        pill.fillRoundedRect(-btnW / 2 + 6, -btnH / 2 + 4, btnW - 12, btnH / 2 - 4, (btnH / 2 - 4) / 2);
        const label = this.add.text(0, 0, mobile ? '▶  Tap to start' : '▶  Start the journey', {
            fontFamily: FONT, fontSize: '19px', color: '#1d1400', fontStyle: 'bold',
        }).setOrigin(0.5);
        const keyHint = this.add.text(cx, btnY + 46, mobile ? '' : 'or press Enter', {
            fontFamily: FONT, fontSize: '12px', color: '#6f7aa3',
        }).setOrigin(0.5);
        button.add([halo, pill, label]);
        button.setSize(btnW, btnH).setInteractive({ useHandCursor: true });

        // ── Entrance ──
        const items = [kicker, title, route, glow, hero, hintText, button, keyHint].filter(Boolean);
        items.forEach((o, i) => {
            o.setAlpha(0);
            const y = o.y;
            o.y += 14;
            this.tweens.add({ targets: o, alpha: 1, y, duration: 700, delay: 150 + i * 110, ease: 'Cubic.easeOut' });
        });
        this.tweens.add({ targets: halo, alpha: 0.35, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: 1200 });
        this.tweens.add({ targets: glow, scaleX: 1.08, alpha: 0.24, duration: 1800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        if (hero) this.time.addEvent({ delay: 140, loop: true, callback: () => hero.setFrame(`idle${(this.idleFrame = ((this.idleFrame || 0) + 1) % 8)}`) });

        // ── Start ──
        const start = () => this.startGame();
        button.on('pointerover', () => button.setScale(1.04));
        button.on('pointerout', () => button.setScale(1));
        this.input.keyboard.once('keydown-ENTER', start);
        this.input.keyboard.once('keydown-SPACE', start);
        this.input.once('pointerdown', start);

        // Fetch Level 1 (and the young character) while the visitor reads the screen.
        prefetchLevelArt(this, 'Level1Scene', [1, 2]);
    }

    /** Night-to-dawn sky with twinkling stars and a distant horizon glow. */
    drawBackdrop() {
        const key = 'title-sky';
        if (!this.textures.exists(key)) {
            const c = document.createElement('canvas');
            c.width = 8;
            c.height = 256;
            const ctx = c.getContext('2d');
            const g = ctx.createLinearGradient(0, 0, 0, 256);
            g.addColorStop(0, '#070b1d');
            g.addColorStop(0.55, '#16204a');
            g.addColorStop(0.82, '#3b2f63');
            g.addColorStop(1, '#a35a4e');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 8, 256);
            addCanvasTexture(this, key, c);
        }
        this.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, key).setDisplaySize(GAME_WIDTH + 40, GAME_HEIGHT + 40);

        const rng = new Phaser.Math.RandomDataGenerator(['title-stars']);
        for (let i = 0; i < 90; i++) {
            const star = this.add.circle(rng.between(0, GAME_WIDTH), rng.between(0, GAME_HEIGHT * 0.7), rng.realInRange(0.6, 1.8), 0xffffff, rng.realInRange(0.25, 0.85));
            this.tweens.add({ targets: star, alpha: 0.12, duration: rng.between(1200, 3200), yoyo: true, repeat: -1, delay: rng.between(0, 2500), ease: 'Sine.easeInOut' });
        }
        // Distant hills along the bottom.
        const hills = this.add.graphics();
        hills.fillStyle(0x10142e, 1);
        hills.beginPath();
        hills.moveTo(-20, GAME_HEIGHT);
        for (let x = -20; x <= GAME_WIDTH + 20; x += 40) hills.lineTo(x, 600 - 26 * Math.sin(x * 0.006) - 14 * Math.sin(x * 0.017 + 1));
        hills.lineTo(GAME_WIDTH + 20, GAME_HEIGHT);
        hills.closePath();
        hills.fillPath();
    }

    startGame() {
        if (this.starting) return;
        this.starting = true;
        this.cameras.main.fadeOut(500, 0, 0, 0);
        this.cameras.main.once('camerafadeoutcomplete', () => {
            this.scene.start('LevelTransition', { levelId: 1 });
        });
    }
}
