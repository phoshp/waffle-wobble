import * as THREE from 'three';
import { SPECIES_DATA } from '../data/animals';
import type { AccessoryId, CustomerProfile, ReactionAnim } from '../types';
import { CUSTOMER_HOME } from './scene';

type AnimState =
  | 'walkIn'
  | 'idle'
  | 'impatient'
  | 'bonked'
  | 'eating'
  | 'sniffing'
  | ReactionAnim
  | 'walkOut';

const SWEATER_PALETTES = [
  { main: '#D97B59', collar: '#FAF2E3', button: '#5A3E2B' },
  { main: '#6E8E72', collar: '#F5E9D4', button: '#DFAA47' },
  { main: '#C97B8D', collar: '#FFF6EB', button: '#7A4250' },
  { main: '#5D7B9B', collar: '#F8EFE0', button: '#D49A4A' },
  { main: '#D9A64C', collar: '#FFF8EB', button: '#6B492C' },
];

/**
 * Handcrafted expressive Ghibli / Animal-Crossing-style animal customers:
 *  - Cozy knit sweater/cardigan torso with ribbed collar & buttons
 *  - Articulated rounded arms & paws resting CLEANLY on top of the window sill (zero clipping!)
 *  - Multi-part sculpted head: cheek puffs, rounded snout/beak, animated smile/gasp mouth,
 *    inner-shaded ears, blinking eyelids, expressive angled eyebrows, and rich 3D accessories
 *  - Live head & eye tracking that follows whatever pitcher, bottle, or topping you hold!
 */
export class AnimalCustomer {
  public readonly root: THREE.Group;
  public readonly headGroup: THREE.Group;
  public readonly stuckToppingsGroup: THREE.Group;
  public profile: CustomerProfile | null = null;
  public animState: AnimState = 'idle';

  private readonly scene: THREE.Scene;
  private bodyPivot: THREE.Group | null = null;
  private pawL: THREE.Group | null = null;
  private pawR: THREE.Group | null = null;
  private eyeL: THREE.Group | null = null;
  private eyeR: THREE.Group | null = null;
  private browL: THREE.Mesh | null = null;
  private browR: THREE.Mesh | null = null;
  private smileMesh: THREE.Mesh | null = null;
  private gaspMesh: THREE.Mesh | null = null;

  private lookTargetWorld: THREE.Vector3 | null = null;
  private curLookYaw = 0;
  private curLookPitch = 0;
  private stateTime = 0;
  private elapsed = 0;
  private bonkReturnState: AnimState = 'idle';
  private onWalkOutDone?: () => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.position.copy(CUSTOMER_HOME);
    this.headGroup = new THREE.Group();
    this.stuckToppingsGroup = new THREE.Group();
    this.scene.add(this.root);
  }

  public spawn(profile: CustomerProfile): void {
    this.clearMesh();
    this.profile = profile;
    const meta = SPECIES_DATA[profile.species];
    const palette =
      SWEATER_PALETTES[
        Math.abs(profile.name.charCodeAt(0) + profile.species.charCodeAt(0)) % SWEATER_PALETTES.length
      ];

    const pivot = new THREE.Group();
    this.bodyPivot = pivot;
    this.root.add(pivot);

    const furMat = new THREE.MeshStandardMaterial({ color: meta.bodyColor, roughness: 0.82 });
    const snoutMat = new THREE.MeshStandardMaterial({ color: meta.snoutColor, roughness: 0.72 });
    const accentMat = new THREE.MeshStandardMaterial({ color: meta.accentColor, roughness: 0.78 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#241B16', roughness: 0.22 });
    const cheekMat = new THREE.MeshStandardMaterial({ color: '#E88F93', roughness: 0.85 });
    const innerEarMat = new THREE.MeshStandardMaterial({ color: '#E9B1AD', roughness: 0.82 });
    const sweaterMat = new THREE.MeshStandardMaterial({ color: palette.main, roughness: 0.92 });
    const collarMat = new THREE.MeshStandardMaterial({ color: palette.collar, roughness: 0.85 });
    const buttonMat = new THREE.MeshStandardMaterial({ color: palette.button, roughness: 0.45 });

    // 1. Cozy Knit Sweater Torso (tapered organic silhouette, sits cleanly behind sill at Z = -1.52!)
    const torsoPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.42, 0.0),
      new THREE.Vector2(0.44, 0.34),
      new THREE.Vector2(0.38, 0.68),
      new THREE.Vector2(0.24, 0.86),
      new THREE.Vector2(0.18, 0.92),
    ];
    const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 24), sweaterMat);
    torso.scale.set(1.06, 1.0, 0.84);
    torso.castShadow = true;
    pivot.add(torso);

    // Ribbed knit collar + 2 adorable wooden cardigan buttons
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.052, 10, 20), collarMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.89, 0.01);
    pivot.add(collar);

    for (let b = 0; b < 2; b++) {
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.018, 12), buttonMat);
      btn.rotation.x = Math.PI / 2;
      btn.position.set(0, 0.66 - b * 0.14, 0.335);
      pivot.add(btn);
    }

    // Soft furry neck bridging collar to head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.14, 14), furMat);
    neck.position.set(0, 0.95, 0);
    pivot.add(neck);

    // 2. Articulated Arms & Cute Paws resting cleanly ON TOP of the window sill (world y = 0.22, z = -0.96 -> local z = +0.56)
    const buildPaw = (side: -1 | 1): THREE.Group => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.35, 0.62, 0.14);

      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.28, 6, 10), sweaterMat);
      sleeve.position.set(side * 0.02, -0.18, 0.16);
      sleeve.rotation.x = 0.82;
      sleeve.castShadow = true;
      arm.add(sleeve);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.026, 8, 14), collarMat);
      cuff.position.set(side * 0.02, -0.32, 0.3);
      cuff.rotation.x = 0.82;
      arm.add(cuff);

      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), furMat);
      paw.scale.set(1.06, 0.68, 1.28);
      paw.position.set(side * 0.02, -0.37, 0.4);
      paw.castShadow = true;
      arm.add(paw);

      return arm;
    };

    this.pawL = buildPaw(-1);
    this.pawR = buildPaw(1);
    pivot.add(this.pawL, this.pawR);

    // 3. Multi-Part Sculpted Head Group
    this.headGroup.clear();
    this.headGroup.position.set(0, 1.32, 0.05);
    this.headGroup.rotation.set(0, 0, 0);
    pivot.add(this.headGroup);

    this.stuckToppingsGroup.clear();
    this.headGroup.add(this.stuckToppingsGroup);

    const r = profile.species === 'goose' || profile.species === 'pigeon' ? 0.32 : 0.39;
    let hx = 1.08;
    let hy = 0.96;
    let hz = 1.02;
    if (profile.species === 'capybara') {
      hx = 1.04;
      hy = 0.92;
      hz = 1.18;
    } else if (profile.species === 'frog') {
      hx = 1.24;
      hy = 0.82;
      hz = 0.96;
    }

    const head = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 18), furMat);
    head.scale.set(hx, hy, hz);
    head.castShadow = true;
    this.headGroup.add(head);

    // Soft sculpted lower cheek puffs for adorable chubby character silhouette!
    if (profile.species !== 'goose' && profile.species !== 'pigeon') {
      const puffGeo = new THREE.SphereGeometry(0.16, 12, 10);
      const pL = new THREE.Mesh(puffGeo, furMat);
      pL.position.set(-0.24 * hx, -0.1, r * hz * 0.56);
      pL.scale.set(1.05, 0.86, 0.85);
      const pR = pL.clone();
      pR.position.x = 0.24 * hx;
      this.headGroup.add(pL, pR);
    }

    // Species-specific ears, inner ear cavities, snout/beak, and mouth
    this.buildFeatures(profile.species, r, hx, hz, furMat, snoutMat, accentMat, innerEarMat, darkMat);

    // Expressive Glossy Eyes with Glints & Eyelids
    const eyeY = profile.species === 'frog' ? 0.21 : 0.085;
    const eyeX = profile.species === 'frog' ? 0.22 : 0.16;
    const eyeZ = r * hz * 0.9;

    const makeEye = (xPos: number): THREE.Group => {
      const eg = new THREE.Group();
      eg.position.set(xPos, eyeY, eyeZ);

      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), darkMat);
      ball.scale.set(0.95, 1.08, 0.72);
      eg.add(ball);

      // Dual anime/Pixar specular catchlights!
      const bigGlint = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 6, 6),
        new THREE.MeshBasicMaterial({ color: '#FFFFFF' }),
      );
      bigGlint.position.set(0.018, 0.022, 0.036);
      const tinyGlint = new THREE.Mesh(
        new THREE.SphereGeometry(0.01, 6, 6),
        new THREE.MeshBasicMaterial({ color: '#FFFFFF' }),
      );
      tinyGlint.position.set(-0.014, -0.018, 0.038);
      eg.add(bigGlint, tinyGlint);
      return eg;
    };

    this.eyeL = makeEye(-eyeX);
    this.eyeR = makeEye(eyeX);
    this.headGroup.add(this.eyeL, this.eyeR);

    // Expressive Eyebrows
    const browGeo = new THREE.CapsuleGeometry(0.018, 0.085, 4, 6);
    this.browL = new THREE.Mesh(browGeo, darkMat);
    this.browL.rotation.z = Math.PI / 2;
    this.browL.position.set(-eyeX, eyeY + 0.105, eyeZ + 0.015);
    this.browR = this.browL.clone();
    this.browR.position.x = eyeX;
    this.browL.visible = false;
    this.browR.visible = false;
    this.headGroup.add(this.browL, this.browR);

    // Rosy Cozy Blush Cheeks
    const blushGeo = new THREE.SphereGeometry(0.068, 10, 8);
    const bL = new THREE.Mesh(blushGeo, cheekMat);
    bL.scale.set(1.25, 0.62, 0.3);
    bL.position.set(-0.27 * hx, -0.055, r * hz * 0.82);
    const bR = bL.clone();
    bR.position.x = 0.27 * hx;
    this.headGroup.add(bL, bR);

    // Detailed 3D Accessories
    this.addAccessory(profile.accessory, r, hz);

    // Cheerful waddle-in entrance from left
    this.root.position.set(-2.05, CUSTOMER_HOME.y, CUSTOMER_HOME.z);
    this.animState = 'walkIn';
    this.stateTime = 0;
  }

  private buildFeatures(
    species: CustomerProfile['species'],
    r: number,
    hx: number,
    hz: number,
    furMat: THREE.Material,
    snoutMat: THREE.Material,
    accentMat: THREE.Material,
    innerEarMat: THREE.Material,
    darkMat: THREE.Material,
  ): void {
    const meta = SPECIES_DATA[species];
    if (meta.earStyle === 'pointy') {
      const outerGeo = new THREE.ConeGeometry(0.115, 0.26, 8);
      const innerGeo = new THREE.ConeGeometry(0.065, 0.17, 6);
      for (const side of [-1, 1] as const) {
        const eg = new THREE.Group();
        eg.position.set(side * 0.26, r * 0.86, -0.02);
        eg.rotation.z = -side * 0.34;
        const outer = new THREE.Mesh(outerGeo, furMat);
        const inner = new THREE.Mesh(innerGeo, innerEarMat);
        inner.position.set(0, -0.02, 0.045);
        eg.add(outer, inner);
        this.headGroup.add(eg);
      }
    } else if (meta.earStyle === 'round') {
      for (const side of [-1, 1] as const) {
        const eg = new THREE.Group();
        eg.position.set(side * 0.29 * hx, r * 0.74, -0.03);
        const outer = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), accentMat);
        outer.scale.set(1, 0.95, 0.62);
        const inner = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), innerEarMat);
        inner.scale.set(1, 0.95, 0.5);
        inner.position.z = 0.04;
        eg.add(outer, inner);
        this.headGroup.add(eg);
      }
    } else if (meta.earStyle === 'floppy') {
      for (const side of [-1, 1] as const) {
        const eg = new THREE.Group();
        eg.position.set(side * 0.22, r * 1.15, -0.05);
        eg.rotation.z = -side * 0.18;
        const outer = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.38, 6, 12), furMat);
        const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.28, 4, 8), innerEarMat);
        inner.position.z = 0.048;
        eg.add(outer, inner);
        this.headGroup.add(eg);
      }
    } else if (meta.earStyle === 'frog') {
      for (const side of [-1, 1] as const) {
        const bump = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), furMat);
        bump.position.set(side * 0.22, r * 0.65, 0.08);
        this.headGroup.add(bump);
      }
    }

    // Sculpted Snout / Beak + Expressive Smile & Shocked-Gasp Mouth!
    if (species === 'goose' || species === 'pigeon') {
      const beak = new THREE.Mesh(
        new THREE.ConeGeometry(0.105, 0.25, 10),
        species === 'goose' ? snoutMat : accentMat,
      );
      beak.rotation.x = Math.PI / 2;
      beak.scale.set(1.15, 1, 0.72);
      beak.position.set(0, -0.02, r * hz + 0.08);
      this.headGroup.add(beak);
    } else {
      const snoutZ = r * hz * 0.86;
      if (species !== 'frog') {
        const snout = new THREE.Mesh(new THREE.SphereGeometry(0.175, 14, 12), snoutMat);
        snout.scale.set(1.18, 0.78, 0.92);
        snout.position.set(0, -0.095, snoutZ);
        this.headGroup.add(snout);

        const nose = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), darkMat);
        nose.scale.set(1.3, 0.82, 0.8);
        nose.position.set(0, -0.04, snoutZ + 0.135);
        this.headGroup.add(nose);
      }

      // Cute curved smile arc
      const smile = new THREE.Mesh(
        new THREE.TorusGeometry(0.068, 0.013, 6, 14, Math.PI),
        darkMat,
      );
      smile.rotation.z = Math.PI;
      smile.position.set(0, -0.115, snoutZ + (species === 'frog' ? 0.04 : 0.145));
      this.headGroup.add(smile);
      this.smileMesh = smile;

      // Funny surprised "O" mouth shown when bonked or horrified!
      const gasp = new THREE.Mesh(
        new THREE.TorusGeometry(0.048, 0.015, 8, 14),
        darkMat,
      );
      gasp.position.set(0, -0.145, snoutZ + (species === 'frog' ? 0.05 : 0.15));
      gasp.visible = false;
      this.headGroup.add(gasp);
      this.gaspMesh = gasp;
    }

    // Adorable cat/fox/shiba whiskers
    if (species === 'cat' || species === 'fox' || species === 'shiba') {
      const wGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.22, 5);
      for (const side of [-1, 1] as const) {
        for (const row of [-1, 1]) {
          const w = new THREE.Mesh(wGeo, darkMat);
          w.rotation.z = Math.PI / 2 + side * row * 0.12;
          w.position.set(side * 0.26, -0.09 + row * 0.032, r * hz * 0.86);
          this.headGroup.add(w);
        }
      }
    }
  }

  private addAccessory(accessory: AccessoryId, headRadius: number, hz: number): void {
    switch (accessory) {
      case 'beret': {
        const beret = new THREE.Mesh(
          new THREE.SphereGeometry(0.29, 16, 10),
          new THREE.MeshStandardMaterial({ color: '#9E3240', roughness: 0.82 }),
        );
        beret.scale.set(1.14, 0.34, 1.06);
        beret.position.set(0.06, headRadius * 0.94, 0);
        beret.rotation.z = -0.22;
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(0.015, 0.02, 0.07, 6),
          new THREE.MeshStandardMaterial({ color: '#7A202D' }),
        );
        stem.position.set(0.09, headRadius * 1.12, 0);
        this.headGroup.add(beret, stem);
        break;
      }
      case 'trench_collar': {
        const collar = new THREE.Mesh(
          new THREE.TorusGeometry(0.32, 0.078, 10, 18),
          new THREE.MeshStandardMaterial({ color: '#B39B78', roughness: 0.85 }),
        );
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, -headRadius * 0.88, 0.02);
        this.headGroup.add(collar);
        break;
      }
      case 'sunglasses': {
        const frameMat = new THREE.MeshStandardMaterial({ color: '#262120', roughness: 0.25, metalness: 0.4 });
        const lensMat = new THREE.MeshPhysicalMaterial({ color: '#1F242D', roughness: 0.08, clearcoat: 1.0 });
        for (const s of [-1, 1]) {
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.014, 8, 18), frameMat);
          rim.position.set(s * 0.16, 0.085, headRadius * hz + 0.03);
          const lens = new THREE.Mesh(new THREE.CircleGeometry(0.082, 16), lensMat);
          lens.position.set(s * 0.16, 0.085, headRadius * hz + 0.032);
          this.headGroup.add(rim, lens);
        }
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.02), frameMat);
        bridge.position.set(0, 0.09, headRadius * hz + 0.03);
        this.headGroup.add(bridge);
        break;
      }
      case 'tiny_crown': {
        const crownMat = new THREE.MeshStandardMaterial({ color: '#F2C14E', metalness: 0.72, roughness: 0.2 });
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.11, 0.14, 6), crownMat);
        crown.position.set(0, headRadius * 0.96, 0);
        const gem = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.036, 0),
          new THREE.MeshPhysicalMaterial({ color: '#D4485E', clearcoat: 1, roughness: 0.1 }),
        );
        gem.position.set(0, headRadius * 0.96, 0.125);
        this.headGroup.add(crown, gem);
        break;
      }
      case 'scarf': {
        const scarfMat = new THREE.MeshStandardMaterial({ color: '#C46344', roughness: 0.9 });
        const loop = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.072, 10, 18), scarfMat);
        loop.rotation.x = Math.PI / 2;
        loop.position.set(0, -headRadius * 0.9, 0.04);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.28, 0.04), scarfMat);
        tail.position.set(0.18, -headRadius * 1.15, 0.22);
        tail.rotation.z = -0.18;
        this.headGroup.add(loop, tail);
        break;
      }
      case 'party_hat': {
        const hat = new THREE.Mesh(
          new THREE.ConeGeometry(0.145, 0.35, 12),
          new THREE.MeshStandardMaterial({ color: '#E883A2', roughness: 0.45 }),
        );
        hat.position.set(-0.08, headRadius * 1.12, 0);
        hat.rotation.z = 0.22;
        const pom = new THREE.Mesh(
          new THREE.SphereGeometry(0.052, 10, 8),
          new THREE.MeshStandardMaterial({ color: '#FFD166', roughness: 0.7 }),
        );
        pom.position.set(-0.12, headRadius * 1.48, 0);
        this.headGroup.add(hat, pom);
        break;
      }
      case 'sprout': {
        const stemMat = new THREE.MeshStandardMaterial({ color: '#5A8B50', roughness: 0.65 });
        const leafMat = new THREE.MeshStandardMaterial({ color: '#78B65F', roughness: 0.55 });
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.17, 6), stemMat);
        stem.position.set(0, headRadius * 0.98, 0);
        const l1 = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 8), leafMat);
        l1.scale.set(1.32, 0.26, 0.68);
        l1.position.set(0.078, headRadius * 1.15, 0);
        l1.rotation.z = 0.36;
        const l2 = l1.clone();
        l2.position.set(-0.068, headRadius * 1.12, 0);
        l2.rotation.z = -0.42;
        l2.scale.multiplyScalar(0.8);
        this.headGroup.add(stem, l1, l2);
        break;
      }
      case 'bowtie': {
        const mat = new THREE.MeshStandardMaterial({ color: '#467494', roughness: 0.65 });
        const l = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.15, 4), mat);
        l.rotation.z = -Math.PI / 2;
        l.position.set(-0.075, -headRadius * 0.96, 0.27);
        const ri = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.15, 4), mat);
        ri.rotation.z = Math.PI / 2;
        ri.position.set(0.075, -headRadius * 0.96, 0.27);
        const knot = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), mat);
        knot.position.set(0, -headRadius * 0.96, 0.28);
        this.headGroup.add(l, ri, knot);
        break;
      }
      default:
        break;
    }
  }

  public setLookTarget(worldPos: THREE.Vector3 | null): void {
    this.lookTargetWorld = worldPos;
  }

  public attachBonkedTopping(mesh: THREE.Group, hitWorldPos: THREE.Vector3): void {
    const localPos = this.headGroup.worldToLocal(hitWorldPos.clone());
    localPos.clampLength(0.28, 0.44);
    if (localPos.z < 0.24) localPos.z = 0.38;
    mesh.position.copy(localPos);
    mesh.scale.setScalar(0.95);
    this.stuckToppingsGroup.add(mesh);

    if (this.animState !== 'walkOut') {
      this.bonkReturnState = this.animState === 'bonked' ? 'idle' : this.animState;
      this.animState = 'bonked';
      this.stateTime = 0;
    }
  }

  public getHeadWorldCenter(): THREE.Vector3 {
    const out = new THREE.Vector3();
    this.headGroup.getWorldPosition(out);
    return out;
  }

  public setImpatient(flag: boolean): void {
    if (flag && this.animState === 'idle') {
      this.animState = 'impatient';
      this.stateTime = 0;
    } else if (!flag && this.animState === 'impatient') {
      this.animState = 'idle';
      this.stateTime = 0;
    }
  }

  public startEating(): void {
    this.animState = 'eating';
    this.stateTime = 0;
  }

  public startSniffing(): void {
    this.animState = 'sniffing';
    this.stateTime = 0;
  }

  public triggerReaction(anim: ReactionAnim): void {
    this.animState = anim;
    this.stateTime = 0;
  }

  public walkOut(onDone?: () => void): void {
    this.animState = 'walkOut';
    this.stateTime = 0;
    this.onWalkOutDone = onDone;
  }

  public clearMesh(): void {
    if (this.bodyPivot) {
      this.root.remove(this.bodyPivot);
      this.bodyPivot = null;
    }
    this.stuckToppingsGroup.clear();
    this.profile = null;
    this.pawL = null;
    this.pawR = null;
    this.eyeL = null;
    this.eyeR = null;
    this.browL = null;
    this.browR = null;
    this.smileMesh = null;
    this.gaspMesh = null;
  }

  public update(dt: number): void {
    if (!this.bodyPivot) return;
    this.elapsed += dt;
    this.stateTime += dt;

    // Animated natural eye blinking & emotion squint
    const blink = this.elapsed % 4.3 > 4.16;
    if (this.eyeL && this.eyeR) {
      const eyeScaleY =
        this.animState === 'bonked'
          ? 1.42
          : this.animState === 'reactZen' || blink
            ? 0.16
            : this.animState === 'reactHappy' || this.animState === 'eating'
              ? 0.58
              : 1.0;
      this.eyeL.scale.y = THREE.MathUtils.lerp(this.eyeL.scale.y, eyeScaleY, 0.35);
      this.eyeR.scale.y = THREE.MathUtils.lerp(this.eyeR.scale.y, eyeScaleY, 0.35);
    }

    // Expressive eyebrows
    if (this.browL && this.browR) {
      const angry =
        this.animState === 'reactCatBat' ||
        this.animState === 'reactDisgust' ||
        this.animState === 'sniffing';
      const worried = this.animState === 'impatient' || this.animState === 'bonked';
      this.browL.visible = angry || worried;
      this.browR.visible = angry || worried;
      this.browL.rotation.z = Math.PI / 2 + (angry ? -0.45 : 0.34);
      this.browR.rotation.z = Math.PI / 2 + (angry ? 0.45 : -0.34);
    }

    // Animated Smile vs Shocked/Chomping Mouth!
    if (this.smileMesh && this.gaspMesh) {
      const chompOpen = this.animState === 'eating' && Math.sin(this.stateTime * 16) > 0.15;
      const shocked =
        chompOpen ||
        this.animState === 'bonked' ||
        this.animState === 'reactDisgust' ||
        this.animState === 'reactCatBat';
      this.smileMesh.visible = !shocked;
      this.gaspMesh.visible = shocked;
    }

    // Live head & eye look-at tracking toward whatever tool/topping the player drags!
    let targetYaw = 0;
    let targetPitch = 0;
    if (this.lookTargetWorld && (this.animState === 'idle' || this.animState === 'impatient')) {
      const headW = this.getHeadWorldCenter();
      const dx = this.lookTargetWorld.x - headW.x;
      const dy = this.lookTargetWorld.y - headW.y;
      const dz = Math.max(0.3, this.lookTargetWorld.z - headW.z);
      targetYaw = THREE.MathUtils.clamp(Math.atan2(dx, dz) * 0.45, -0.38, 0.38);
      targetPitch = THREE.MathUtils.clamp(-Math.atan2(dy, dz) * 0.35, -0.22, 0.3);
    }
    const lookDamp = 1 - Math.exp(-dt * 8);
    this.curLookYaw = THREE.MathUtils.lerp(this.curLookYaw, targetYaw, lookDamp);
    this.curLookPitch = THREE.MathUtils.lerp(this.curLookPitch, targetPitch, lookDamp);

    // Reset arm & lean transforms before per-state motion
    if (this.pawL) this.pawL.rotation.set(0, 0, 0);
    if (this.pawR) this.pawR.rotation.set(0, 0, 0);
    this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, 0, dt * 8);

    switch (this.animState) {
      case 'walkIn': {
        this.root.position.x = THREE.MathUtils.lerp(this.root.position.x, CUSTOMER_HOME.x, Math.min(1, dt * 6));
        const hop = Math.abs(Math.sin(this.stateTime * 11));
        this.bodyPivot.position.y = hop * 0.11;
        this.bodyPivot.scale.set(1 + (1 - hop) * 0.04, 1 - (1 - hop) * 0.04, 1 + (1 - hop) * 0.04);
        this.bodyPivot.rotation.z = Math.sin(this.stateTime * 11) * 0.06;
        if (Math.abs(this.root.position.x - CUSTOMER_HOME.x) < 0.03) {
          this.root.position.x = CUSTOMER_HOME.x;
          this.bodyPivot.scale.set(1, 1, 1);
          this.animState = 'idle';
          this.stateTime = 0;
        }
        break;
      }
      case 'idle': {
        this.bodyPivot.position.y = Math.sin(this.elapsed * 2.2) * 0.022;
        this.bodyPivot.rotation.z = Math.sin(this.elapsed * 1.4) * 0.018;
        this.headGroup.rotation.set(
          this.curLookPitch,
          this.curLookYaw,
          Math.sin(this.elapsed * 1.1) * 0.035,
        );
        break;
      }
      case 'impatient': {
        this.bodyPivot.position.y = Math.abs(Math.sin(this.elapsed * 5.2)) * 0.03;
        this.headGroup.rotation.set(
          this.curLookPitch - 0.04,
          this.curLookYaw,
          Math.sin(this.elapsed * 4.5) * 0.08,
        );
        if (this.pawL) this.pawL.rotation.x = Math.max(0, Math.sin(this.elapsed * 10)) * -0.22;
        if (this.pawR) this.pawR.rotation.x = Math.max(0, Math.sin(this.elapsed * 10 + Math.PI)) * -0.22;
        break;
      }
      case 'eating': {
        // Enthusiastic forward lean + lively chomp head-bobs + happy paws near the served plate!
        this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, 0.24, dt * 9);
        const chomp = Math.sin(this.stateTime * 16);
        this.bodyPivot.position.y = -0.04 + Math.abs(chomp) * 0.05;
        this.headGroup.rotation.set(0.28 + chomp * 0.16, 0, Math.sin(this.stateTime * 8) * 0.09);
        if (this.pawL) this.pawL.rotation.set(-0.32 + chomp * 0.14, 0.18, 0);
        if (this.pawR) this.pawR.rotation.set(-0.32 - chomp * 0.14, -0.18, 0);
        break;
      }
      case 'sniffing': {
        // Suspicious cat lean-in & sniff right before dramatic plate-batting!
        this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, 0.2, dt * 8);
        this.headGroup.rotation.set(0.26 + Math.sin(this.stateTime * 22) * 0.06, 0, 0.08);
        this.bodyPivot.position.y = -0.02;
        break;
      }
      case 'bonked': {
        const wobble = Math.sin(this.stateTime * 28) * 0.25 * Math.exp(-this.stateTime * 3.2);
        this.headGroup.rotation.set(-0.32 * Math.exp(-this.stateTime * 2.4), 0, wobble);
        this.bodyPivot.position.y = -0.07 * Math.exp(-this.stateTime * 4);
        if (this.pawL) this.pawL.rotation.x = -0.45 * Math.exp(-this.stateTime * 2.5);
        if (this.pawR) this.pawR.rotation.x = -0.45 * Math.exp(-this.stateTime * 2.5);
        if (this.stateTime > 0.78) {
          this.animState = this.bonkReturnState;
          this.stateTime = 0;
        }
        break;
      }
      case 'reactHappy':
      case 'reactPigeonFeast': {
        const bounce = Math.abs(Math.sin(this.stateTime * 11));
        this.bodyPivot.position.y = bounce * 0.18;
        this.bodyPivot.scale.set(1 + (1 - bounce) * 0.05, 1 - (1 - bounce) * 0.05, 1);
        this.headGroup.rotation.set(0.08, 0, Math.sin(this.stateTime * 8) * 0.13);
        if (this.pawL) this.pawL.rotation.x = -0.55 - Math.sin(this.stateTime * 16) * 0.28;
        if (this.pawR) this.pawR.rotation.x = -0.55 - Math.sin(this.stateTime * 16) * 0.28;
        break;
      }
      case 'reactZen': {
        this.bodyPivot.position.y = Math.sin(this.stateTime * 2.4) * 0.03;
        this.headGroup.rotation.set(0.04, 0, Math.sin(this.stateTime * 1.8) * 0.05);
        break;
      }
      case 'reactCatBat': {
        this.bodyPivot.position.y = Math.sin(this.stateTime * 16) * 0.05;
        this.headGroup.rotation.set(-0.1, 0, Math.sin(this.stateTime * 18) * 0.12);
        if (this.pawR) {
          const swipe = Math.sin(Math.min(this.stateTime * 8.5, Math.PI));
          this.pawR.rotation.set(-0.85 * swipe, -0.75 * swipe, 0.35 * swipe);
        }
        break;
      }
      case 'reactDisgust': {
        this.headGroup.rotation.set(-0.16, Math.sin(this.stateTime * 14) * 0.26, 0);
        this.bodyPivot.position.y = -0.04;
        break;
      }
      case 'walkOut': {
        this.root.position.x += dt * 3.1;
        this.bodyPivot.position.y = Math.abs(Math.sin(this.stateTime * 12)) * 0.11;
        if (this.root.position.x > 2.35) {
          const cb = this.onWalkOutDone;
          this.onWalkOutDone = undefined;
          this.clearMesh();
          cb?.();
        }
        break;
      }
    }
  }
}
