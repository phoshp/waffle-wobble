import * as THREE from 'three';
import { SPECIES_DATA } from '../data/animals';
import type { AccessoryId, CustomerProfile, ReactionAnim } from '../types';
import { CUSTOMER_HOME } from './scene';

type AnimState =
  | 'walkIn'
  | 'idle'
  | 'impatient'
  | 'bonked'
  | ReactionAnim
  | 'walkOut';

export class AnimalCustomer {
  public readonly root: THREE.Group;
  public readonly headGroup: THREE.Group;
  public readonly stuckToppingsGroup: THREE.Group;
  public profile: CustomerProfile | null = null;
  public animState: AnimState = 'idle';

  private readonly scene: THREE.Scene;
  private bodyPivot: THREE.Group | null = null;
  private pawR: THREE.Object3D | null = null;
  private eyeL: THREE.Mesh | null = null;
  private eyeR: THREE.Mesh | null = null;
  private browL: THREE.Mesh | null = null;
  private browR: THREE.Mesh | null = null;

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

    const pivot = new THREE.Group();
    this.bodyPivot = pivot;
    this.root.add(pivot);

    const bodyMat = new THREE.MeshStandardMaterial({ color: meta.bodyColor, roughness: 0.78 });
    const snoutMat = new THREE.MeshStandardMaterial({ color: meta.snoutColor, roughness: 0.72 });
    const accentMat = new THREE.MeshStandardMaterial({ color: meta.accentColor, roughness: 0.72 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#2B211B', roughness: 0.35 });
    const cheekMat = new THREE.MeshStandardMaterial({ color: '#E89295', roughness: 0.85 });

    // Torso peeking above order window sill
    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.36, 0.42, 6, 12),
      bodyMat,
    );
    torso.position.y = 0.64;
    torso.scale.set(1.12, 1.0, 0.92);
    torso.castShadow = true;
    pivot.add(torso);

    // Cute paws resting neatly on the cream window sill
    const pawGeo = new THREE.SphereGeometry(0.115, 10, 8);
    const pawL = new THREE.Mesh(pawGeo, accentMat);
    pawL.position.set(-0.28, 0.34, 0.28);
    pawL.scale.set(1.05, 0.72, 1.25);
    const pawR = new THREE.Mesh(pawGeo, accentMat);
    pawR.position.set(0.28, 0.34, 0.28);
    pawR.scale.set(1.05, 0.72, 1.25);
    pivot.add(pawL, pawR);
    this.pawR = pawR;

    // Head Group
    this.headGroup.clear();
    this.headGroup.position.set(0, 1.32, 0.04);
    this.headGroup.rotation.set(0, 0, 0);
    pivot.add(this.headGroup);

    // Attach stuck toppings container directly to head so bonked food rides animations!
    this.stuckToppingsGroup.clear();
    this.headGroup.add(this.stuckToppingsGroup);

    const headRadius = profile.species === 'goose' || profile.species === 'pigeon' ? 0.31 : 0.39;
    let headXScale = 1.06;
    let headYScale = 0.96;
    let headZScale = 1.0;
    const head = new THREE.Mesh(new THREE.SphereGeometry(headRadius, 18, 14), bodyMat);
    if (profile.species === 'capybara') {
      headXScale = 1.05;
      headYScale = 0.92;
      headZScale = 1.18;
    } else if (profile.species === 'frog') {
      headXScale = 1.22;
      headYScale = 0.85;
      headZScale = 0.95;
    }
    head.scale.set(headXScale, headYScale, headZScale);
    head.castShadow = true;
    this.headGroup.add(head);

    // Species-specific ears / snout / beak
    this.buildFeatures(profile.species, headRadius, bodyMat, snoutMat, accentMat, darkMat);

    // Expressive eyes (account for stretched headZScale so eyes sit cleanly outside the mesh!)
    const eyeGeo = new THREE.SphereGeometry(0.056, 10, 8);
    const eyeL = new THREE.Mesh(eyeGeo, darkMat);
    const eyeR = new THREE.Mesh(eyeGeo, darkMat);
    const eyeY = profile.species === 'frog' ? 0.19 : 0.085;
    const eyeX = profile.species === 'frog' ? 0.22 : 0.155;
    const eyeZ = headRadius * headZScale * 0.89;
    eyeL.position.set(-eyeX, eyeY, eyeZ);
    eyeR.position.set(eyeX, eyeY, eyeZ);
    this.headGroup.add(eyeL, eyeR);
    this.eyeL = eyeL;
    this.eyeR = eyeR;

    // Tiny white sparkle highlights
    const glintGeo = new THREE.SphereGeometry(0.019, 6, 6);
    const glintMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
    const gL = new THREE.Mesh(glintGeo, glintMat);
    gL.position.set(0.016, 0.02, 0.044);
    eyeL.add(gL);
    const gR = gL.clone();
    eyeR.add(gR);

    // Eyebrows for dramatic emotion
    const browGeo = new THREE.BoxGeometry(0.11, 0.026, 0.03);
    const browL = new THREE.Mesh(browGeo, darkMat);
    const browR = new THREE.Mesh(browGeo, darkMat);
    browL.position.set(-eyeX, eyeY + 0.1, eyeZ + 0.02);
    browR.position.set(eyeX, eyeY + 0.1, eyeZ + 0.02);
    browL.visible = false;
    browR.visible = false;
    this.headGroup.add(browL, browR);
    this.browL = browL;
    this.browR = browR;

    // Rosy cozy blush cheeks
    const blushGeo = new THREE.SphereGeometry(0.06, 8, 6);
    const bL = new THREE.Mesh(blushGeo, cheekMat);
    bL.scale.set(1.2, 0.65, 0.35);
    bL.position.set(-0.24 * headXScale, -0.05, headRadius * headZScale * 0.83);
    const bR = bL.clone();
    bR.position.x = 0.24 * headXScale;
    this.headGroup.add(bL, bR);

    // Mix-and-match Accessory
    this.addAccessory(profile.accessory, headRadius);

    // Walk-in entrance from left side
    this.root.position.set(-1.9, CUSTOMER_HOME.y, CUSTOMER_HOME.z);
    this.animState = 'walkIn';
    this.stateTime = 0;
  }

  private buildFeatures(
    species: CustomerProfile['species'],
    r: number,
    bodyMat: THREE.Material,
    snoutMat: THREE.Material,
    accentMat: THREE.Material,
    darkMat: THREE.Material,
  ): void {
    const meta = SPECIES_DATA[species];
    if (meta.earStyle === 'pointy') {
      const geo = new THREE.ConeGeometry(0.11, 0.24, 6);
      const l = new THREE.Mesh(geo, bodyMat);
      l.position.set(-0.25, r * 0.88, -0.02);
      l.rotation.z = 0.32;
      const ri = new THREE.Mesh(geo, bodyMat);
      ri.position.set(0.25, r * 0.88, -0.02);
      ri.rotation.z = -0.32;
      this.headGroup.add(l, ri);
    } else if (meta.earStyle === 'round') {
      const geo = new THREE.SphereGeometry(0.11, 10, 8);
      const l = new THREE.Mesh(geo, accentMat);
      l.position.set(-0.28, r * 0.78, -0.04);
      const ri = new THREE.Mesh(geo, accentMat);
      ri.position.set(0.28, r * 0.78, -0.04);
      this.headGroup.add(l, ri);
    } else if (meta.earStyle === 'floppy') {
      const geo = new THREE.CapsuleGeometry(0.085, 0.38, 6, 10);
      const l = new THREE.Mesh(geo, bodyMat);
      l.position.set(-0.22, r * 1.15, -0.06);
      l.rotation.z = 0.16;
      const ri = new THREE.Mesh(geo, bodyMat);
      ri.position.set(0.22, r * 1.15, -0.06);
      ri.rotation.z = -0.22;
      this.headGroup.add(l, ri);
    } else if (meta.earStyle === 'frog') {
      const bump = new THREE.SphereGeometry(0.13, 10, 8);
      const l = new THREE.Mesh(bump, bodyMat);
      l.position.set(-0.22, r * 0.65, 0.08);
      const ri = new THREE.Mesh(bump, bodyMat);
      ri.position.set(0.22, r * 0.65, 0.08);
      this.headGroup.add(l, ri);
    }

    // Snout / Beak
    if (species === 'goose' || species === 'pigeon') {
      const beak = new THREE.Mesh(
        new THREE.ConeGeometry(0.1, 0.24, 8),
        species === 'goose' ? snoutMat : accentMat,
      );
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, -0.02, r + 0.08);
      this.headGroup.add(beak);
    } else if (species === 'frog') {
      const smile = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.03, 0.05),
        darkMat,
      );
      smile.position.set(0, -0.06, r * 0.92);
      this.headGroup.add(smile);
    } else {
      const zBoost = species === 'capybara' ? 0.09 : 0;
      const snout = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), snoutMat);
      snout.scale.set(1.18, 0.78, 0.95);
      snout.position.set(0, -0.08, r * 0.85 + zBoost);
      this.headGroup.add(snout);

      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), darkMat);
      nose.scale.set(1.25, 0.82, 0.8);
      nose.position.set(0, -0.03, r * 0.85 + zBoost + 0.13);
      this.headGroup.add(nose);
    }
  }

  private addAccessory(accessory: AccessoryId, headRadius: number): void {
    switch (accessory) {
      case 'beret': {
        const beret = new THREE.Mesh(
          new THREE.SphereGeometry(0.28, 14, 8),
          new THREE.MeshStandardMaterial({ color: '#9E3240', roughness: 0.8 }),
        );
        beret.scale.set(1.12, 0.34, 1.05);
        beret.position.set(0.06, headRadius * 0.95, 0);
        beret.rotation.z = -0.2;
        this.headGroup.add(beret);
        const nub = new THREE.Mesh(
          new THREE.SphereGeometry(0.04, 6, 6),
          new THREE.MeshStandardMaterial({ color: '#7D2430' }),
        );
        nub.position.set(0.09, headRadius * 1.12, 0);
        this.headGroup.add(nub);
        break;
      }
      case 'trench_collar': {
        const collar = new THREE.Mesh(
          new THREE.TorusGeometry(0.32, 0.08, 8, 16),
          new THREE.MeshStandardMaterial({ color: '#B39B78', roughness: 0.85 }),
        );
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, -headRadius * 0.88, 0.02);
        this.headGroup.add(collar);
        break;
      }
      case 'sunglasses': {
        const glassMat = new THREE.MeshStandardMaterial({ color: '#222228', roughness: 0.12, metalness: 0.6 });
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.04), glassMat);
        l.position.set(-0.15, 0.06, headRadius + 0.02);
        const ri = l.clone();
        ri.position.x = 0.15;
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 0.03), glassMat);
        bridge.position.set(0, 0.07, headRadius + 0.02);
        this.headGroup.add(l, ri, bridge);
        break;
      }
      case 'tiny_crown': {
        const crown = new THREE.Mesh(
          new THREE.CylinderGeometry(0.15, 0.11, 0.14, 6),
          new THREE.MeshStandardMaterial({ color: '#F2C14E', metalness: 0.65, roughness: 0.25 }),
        );
        crown.position.set(0, headRadius * 0.96, 0);
        this.headGroup.add(crown);
        break;
      }
      case 'scarf': {
        const scarf = new THREE.Mesh(
          new THREE.TorusGeometry(0.3, 0.075, 8, 16),
          new THREE.MeshStandardMaterial({ color: '#C46344', roughness: 0.9 }),
        );
        scarf.rotation.x = Math.PI / 2;
        scarf.position.set(0, -headRadius * 0.86, 0.04);
        this.headGroup.add(scarf);
        break;
      }
      case 'party_hat': {
        const hat = new THREE.Mesh(
          new THREE.ConeGeometry(0.14, 0.34, 10),
          new THREE.MeshStandardMaterial({ color: '#E883A2', roughness: 0.5 }),
        );
        hat.position.set(-0.08, headRadius * 1.12, 0);
        hat.rotation.z = 0.2;
        this.headGroup.add(hat);
        const pom = new THREE.Mesh(
          new THREE.SphereGeometry(0.05, 8, 6),
          new THREE.MeshStandardMaterial({ color: '#FFD166' }),
        );
        pom.position.set(-0.11, headRadius * 1.48, 0);
        this.headGroup.add(pom);
        break;
      }
      case 'sprout': {
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(0.014, 0.018, 0.16, 6),
          new THREE.MeshStandardMaterial({ color: '#5E8D54' }),
        );
        stem.position.set(0, headRadius * 0.98, 0);
        const leaf = new THREE.Mesh(
          new THREE.SphereGeometry(0.08, 8, 6),
          new THREE.MeshStandardMaterial({ color: '#7BB662' }),
        );
        leaf.scale.set(1.3, 0.28, 0.7);
        leaf.position.set(0.07, headRadius * 1.14, 0);
        leaf.rotation.z = 0.35;
        this.headGroup.add(stem, leaf);
        break;
      }
      case 'bowtie': {
        const mat = new THREE.MeshStandardMaterial({ color: '#4B7B9C', roughness: 0.65 });
        const l = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 4), mat);
        l.rotation.z = -Math.PI / 2;
        l.position.set(-0.07, -headRadius * 0.95, 0.26);
        const r = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 4), mat);
        r.rotation.z = Math.PI / 2;
        r.position.set(0.07, -headRadius * 0.95, 0.26);
        this.headGroup.add(l, r);
        break;
      }
      default:
        break;
    }
  }

  public attachBonkedTopping(mesh: THREE.Group, hitWorldPos: THREE.Vector3): void {
    const localPos = this.headGroup.worldToLocal(hitWorldPos.clone());
    // Gently clamp toward front face so it stays adorably visible
    localPos.clampLength(0.24, 0.42);
    if (localPos.z < 0.2) localPos.z = 0.34;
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
    this.pawR = null;
    this.eyeL = null;
    this.eyeR = null;
    this.browL = null;
    this.browR = null;
  }

  public update(dt: number): void {
    if (!this.bodyPivot) return;
    this.elapsed += dt;
    this.stateTime += dt;

    // Blink occasionally during idle
    const blink = this.elapsed % 4.1 > 3.96;
    if (this.eyeL && this.eyeR) {
      const eyeScaleY =
        this.animState === 'bonked'
          ? 1.5
          : this.animState === 'reactZen' || blink
            ? 0.22
            : 1.0;
      this.eyeL.scale.y = THREE.MathUtils.lerp(this.eyeL.scale.y, eyeScaleY, 0.35);
      this.eyeR.scale.y = THREE.MathUtils.lerp(this.eyeR.scale.y, eyeScaleY, 0.35);
    }

    if (this.browL && this.browR) {
      const angry = this.animState === 'reactCatBat' || this.animState === 'reactDisgust';
      const worried = this.animState === 'impatient' || this.animState === 'bonked';
      this.browL.visible = angry || worried;
      this.browR.visible = angry || worried;
      this.browL.rotation.z = angry ? -0.42 : 0.32;
      this.browR.rotation.z = angry ? 0.42 : -0.32;
    }

    switch (this.animState) {
      case 'walkIn': {
        this.root.position.x = THREE.MathUtils.lerp(this.root.position.x, CUSTOMER_HOME.x, Math.min(1, dt * 6));
        this.bodyPivot.position.y = Math.abs(Math.sin(this.stateTime * 11)) * 0.1;
        this.bodyPivot.rotation.z = Math.sin(this.stateTime * 11) * 0.06;
        if (Math.abs(this.root.position.x - CUSTOMER_HOME.x) < 0.03) {
          this.root.position.x = CUSTOMER_HOME.x;
          this.animState = 'idle';
          this.stateTime = 0;
        }
        break;
      }
      case 'idle': {
        this.bodyPivot.position.y = Math.sin(this.elapsed * 2.2) * 0.025;
        this.bodyPivot.rotation.z = Math.sin(this.elapsed * 1.4) * 0.02;
        this.headGroup.rotation.z = Math.sin(this.elapsed * 1.1) * 0.035;
        this.headGroup.rotation.x = 0;
        if (this.pawR) this.pawR.position.set(0.28, 0.34, 0.28);
        break;
      }
      case 'impatient': {
        this.bodyPivot.position.y = Math.abs(Math.sin(this.elapsed * 5.2)) * 0.035;
        this.headGroup.rotation.z = Math.sin(this.elapsed * 4.5) * 0.09;
        this.headGroup.rotation.x = -0.05;
        break;
      }
      case 'bonked': {
        const wobble = Math.sin(this.stateTime * 28) * 0.25 * Math.exp(-this.stateTime * 3.5);
        this.headGroup.rotation.x = -0.35 * Math.exp(-this.stateTime * 2.5);
        this.headGroup.rotation.z = wobble;
        this.bodyPivot.position.y = -0.08 * Math.exp(-this.stateTime * 4);
        if (this.stateTime > 0.72) {
          this.animState = this.bonkReturnState;
          this.stateTime = 0;
        }
        break;
      }
      case 'reactHappy':
      case 'reactPigeonFeast': {
        this.bodyPivot.position.y = Math.abs(Math.sin(this.stateTime * 11)) * 0.2;
        this.headGroup.rotation.z = Math.sin(this.stateTime * 8) * 0.14;
        this.headGroup.rotation.x = 0.08;
        break;
      }
      case 'reactZen': {
        this.bodyPivot.position.y = Math.sin(this.stateTime * 2.5) * 0.03;
        this.headGroup.rotation.z = Math.sin(this.stateTime * 1.8) * 0.04;
        this.headGroup.rotation.x = 0.04;
        break;
      }
      case 'reactCatBat': {
        this.bodyPivot.position.y = Math.sin(this.stateTime * 16) * 0.06;
        this.headGroup.rotation.z = Math.sin(this.stateTime * 18) * 0.12;
        if (this.pawR) {
          // Dramatic swipe across the counter!
          const swipe = Math.sin(Math.min(this.stateTime * 9, Math.PI));
          this.pawR.position.set(0.28 - swipe * 0.35, 0.24 + swipe * 0.24, 0.28 + swipe * 0.8);
        }
        break;
      }
      case 'reactDisgust': {
        this.headGroup.rotation.y = Math.sin(this.stateTime * 14) * 0.28;
        this.headGroup.rotation.x = -0.18;
        this.bodyPivot.position.y = -0.04;
        break;
      }
      case 'walkOut': {
        this.root.position.x += dt * 3.1;
        this.bodyPivot.position.y = Math.abs(Math.sin(this.stateTime * 12)) * 0.11;
        if (this.root.position.x > 2.2) {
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
