import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

/* Loads the 3D character (public/models/character.glb, the same model as the building
   interiors) without its desk, so it can be posed and rendered into sprite frames. */

let modelPromise = null;

export function loadCharacterModel() {
    if (modelPromise) return modelPromise;
    modelPromise = new Promise((resolve, reject) => {
        const loader = new GLTFLoader();
        const draco = new DRACOLoader();
        draco.setDecoderPath('/draco/');
        loader.setDRACOLoader(draco);
        loader.load('/models/character.glb', (gltf) => {
            const root = gltf.scene;
            // Keep only the character: the model ships with a desk, keyboard, monitor and floor.
            const rig = root.getObjectByName('metarig002');
            root.traverse((o) => {
                if (!o.isMesh) return;
                let inRig = false;
                for (let p = o.parent; p; p = p.parent) if (p === rig) inRig = true;
                o.visible = inRig;
                o.frustumCulled = false;
            });
            const bones = {};
            root.traverse((o) => { if (o.isBone) bones[o.name] = o; });
            const rest = {};
            for (const [name, b] of Object.entries(bones)) rest[name] = { q: b.quaternion.clone(), p: b.position.clone(), s: b.scale.clone() };
            draco.dispose();
            resolve({ root, bones, rest, animations: gltf.animations });
        }, undefined, reject);
    });
    return modelPromise;
}
