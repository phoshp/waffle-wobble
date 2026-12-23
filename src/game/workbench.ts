import * as THREE from 'three';
import { BATTERS, SYRUPS } from '../data/catalog';
import type { BatterId, SyrupId, ToppingId } from '../types';
import { IRON_HOME, PLATE_HOME } from './scene';
import { SpringValue, SpringVec3 } from './springs';
import {
  createContactShadowTexture,
  createStonewareSpeckleTexture,
  createSyrupLabelTexture,
} from './textures';
import { createHeroToppingMesh } from './toppingModels';

interface PitcherStation {
  id: BatterId;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  homePos: THREE.Vector3;
  posSpring: SpringVec3;
  tiltSpring: SpringValue;
  shadowMesh: THREE.Mesh;
}

interface BottleStation {
  id: SyrupId;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  homePos: THREE.Vector3;
  posSpring: SpringVec3;
  flipSpring: SpringValue;
  squashSpring: SpringValue;
  shadowMesh: THREE.Mesh;
}

interface BowlStation {
  id: ToppingId;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  homePos: THREE.Vector3;
  popSpring: SpringValue;
}

/**
 * 100% Diegetic Physical Counter Workbench:
 *  - Left rail (Z = 0.78): Stoneware Batter Pitchers you physically grab & tilt over the waffle iron
 *  - Right rail (Z = 0.78): Diner Syrup Squeeze Bottles you physically grab & squeeze over the waffle
 *  - Front tiered oak spice rack (Z = 1.28..1.72): Speckled ceramic bowls overflowing with hero-sculpted toppings
 */
export class CounterWorkbench {
  public readonly root = new THREE.Group();
  public readonly hitMeshes: THREE.Mesh[] = [];
  public readonly dropsOnWaffle: Record<SyrupId, number> = {
    maple: 0,
    chocolate: 0,
    berry: 0,
  };
  public dropsMissed = 0;

  private readonly scene: THREE.Scene;
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly riserGroup = new THREE.Group();

  private pitchers: PitcherStation[] = [];
  private bottles: BottleStation[] = [];
  private bowls: BowlStation[] = [];

  // Active physical pitcher pouring state
  private activePitcher: PitcherStation | null = null;
  private pitcherTargetWorld = new THREE.Vector3();
  private batterStreamMesh: THREE.Mesh;
  private batterStreamMat: THREE.MeshPhysicalMaterial;
  private isPouringBatter = false;

  // Active physical syrup squeeze state
  private activeBottle: BottleStation | null = null;
  private syrupStreamMesh: THREE.Mesh;
  private syrupStreamMat: THREE.MeshPhysicalMaterial;
  private isSquirtingSyrup = false;
  private megaNozzle = false;
  private emitTimer = 0;
  private lastDropPoint = new THREE.Vector3();
  private syrupMeshes: THREE.Mesh[] = [];
  private waffleSyrupMeshes: THREE.Mesh[] = [];
  private readonly dropGeo = new THREE.SphereGeometry(0.048, 10, 8);

  public onSquirtTick?: () => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.shadowTex = createContactShadowTexture();
    this.scene.add(this.root);
    this.root.add(this.riserGroup);

    // Glossy curved batter pour stream connecting spout -> iron
    this.batterStreamMat = new THREE.MeshPhysicalMaterial({
      color: BATTERS.vanilla.liquidHex,
      roughness: 0.16,
      clearcoat: 0.85,
    });
    this.batterStreamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.036, 0.52, 12),
      this.batterStreamMat,
    );
    this.batterStreamMesh.visible = false;
    this.scene.add(this.batterStreamMesh);

    // Glossy thin syrup stream flowing out of inverted bottle nozzle
    this.syrupStreamMat = new THREE.MeshPhysicalMaterial({
      color: SYRUPS.maple.color,
      roughness: 0.08,
      clearcoat: 0.95,
    });
    this.syrupStreamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.016, 0.44, 10),
      this.syrupStreamMat,
    );
    this.syrupStreamMesh.visible = false;
    this.scene.add(this.syrupStreamMesh);
  }

  public setMegaNozzle(enabled: boolean): void {
    this.megaNozzle = enabled;
  }

  public syncUnlocked(
    batters: BatterId[],
    syrups: SyrupId[],
    toppings: ToppingId[],
  ): void {
    // Clear previous rack meshes cleanly
    for (const p of this.pitchers) this.root.remove(p.group);
    for (const b of this.bottles) this.root.remove(b.group);
    for (const bw of this.bowls) this.root.remove(bw.group);
    this.riserGroup.clear();
    this.pitchers = [];
    this.bottles = [];
    this.bowls = [];
    this.hitMeshes.length = 0;

    // 1. Left Rail: Batter Pitchers (Z = 0.90, X centered around -0.64)
    const pSpacing = 0.35;
    const pStartX = -0.64 - ((batters.length - 1) * pSpacing) / 2;
    batters.forEach((id, idx) => {
      const homePos = new THREE.Vector3(pStartX + idx * pSpacing, 0.0, 0.90);
      const station = this.buildPitcher(id, homePos);
      this.pitchers.push(station);
      this.root.add(station.group);
      this.hitMeshes.push(station.hitMesh);
    });

    // 2. Right Rail: Diner Syrup Squeeze Bottles (Z = 0.90, cleanly clear of marble slab gold rim!)
    const bSpacing = 0.30;
    const bStartX = 0.62 - ((syrups.length - 1) * bSpacing) / 2;
    syrups.forEach((id, idx) => {
      const homePos = new THREE.Vector3(bStartX + idx * bSpacing, 0.0, 0.90);
      const station = this.buildSyrupBottle(id, homePos);
      this.bottles.push(station);
      this.root.add(station.group);
      this.hitMeshes.push(station.hitMesh);
    });

    // 3. Front Tiered Oak Spice Rack + Glazed Ceramic Topping Bowls!
    const twoTiers = toppings.length > 4;
    this.buildOakSpiceRack(twoTiers);

    if (!twoTiers) {
      const spacing = Math.min(0.54, 1.82 / Math.max(1, toppings.length));
      const startX = -((toppings.length - 1) * spacing) / 2;
      toppings.forEach((id, idx) => {
        const homePos = new THREE.Vector3(startX + idx * spacing, 0.036, 1.48);
        const bw = this.buildToppingBowl(id, homePos, 1.06);
        this.bowls.push(bw);
        this.root.add(bw.group);
        this.hitMeshes.push(bw.hitMesh);
      });
    } else {
      const backCount = Math.ceil(toppings.length / 2);
      const frontCount = toppings.length - backCount;
      const backRow = toppings.slice(0, backCount);
      const frontRow = toppings.slice(backCount);

      const bSpan = Math.min(0.46, 1.95 / Math.max(1, backCount));
      const bX0 = -((backCount - 1) * bSpan) / 2;
      backRow.forEach((id, idx) => {
        const homePos = new THREE.Vector3(bX0 + idx * bSpan, 0.115, 1.34);
        const bw = this.buildToppingBowl(id, homePos, 0.92);
        this.bowls.push(bw);
        this.root.add(bw.group);
        this.hitMeshes.push(bw.hitMesh);
      });

      const fSpan = Math.min(0.48, 1.95 / Math.max(1, frontCount));
      const fX0 = -((frontCount - 1) * fSpan) / 2;
      frontRow.forEach((id, idx) => {
        const homePos = new THREE.Vector3(fX0 + idx * fSpan, 0.035, 1.76);
        const bw = this.buildToppingBowl(id, homePos, 0.95);
        this.bowls.push(bw);
        this.root.add(bw.group);
        this.hitMeshes.push(bw.hitMesh);
      });
    }
  }

  private buildOakSpiceRack(twoTiers: boolean): void {
    const rackMat = new THREE.MeshStandardMaterial({ color: '#A77447', roughness: 0.6 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#8A5B34', roughness: 0.7 });

    if (!twoTiers) {
      // Single sculpted serving caddy tray under the bowls
      const tray = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.036, 0.56), rackMat);
      tray.position.set(0, 0.018, 1.48);
      tray.receiveShadow = true;
      tray.castShadow = true;
      const lipF = new THREE.Mesh(new THREE.BoxGeometry(2.07, 0.044, 0.028), trimMat);
      lipF.position.set(0, 0.022, 1.76);
      const lipB = lipF.clone();
      lipB.position.z = 1.2;
      this.riserGroup.add(tray, lipF, lipB);
    } else {
      // Two-tier stepped bakery mise-en-place riser
      const lower = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.035, 0.9), rackMat);
      lower.position.set(0, 0.0175, 1.56);
      lower.receiveShadow = true;
      const upper = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.08, 0.42), trimMat);
      upper.position.set(0, 0.075, 1.34);
      upper.receiveShadow = true;
      upper.castShadow = true;
      this.riserGroup.add(lower, upper);
    }
  }

  private addShadow(parent: THREE.Object3D, radius: number): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2.3, radius * 2.3),
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.003;
    parent.add(m);
    return m;
  }

  private buildPitcher(id: BatterId, homePos: THREE.Vector3): PitcherStation {
    const def = BATTERS[id];
    const g = new THREE.Group();
    g.position.copy(homePos);

    const shadowMesh = this.addShadow(g, 0.16);

    // Speckled stoneware ceramic pitcher (LatheGeometry with flared pouring rim)
    const rimHex = id === 'vanilla' ? '#DFAA47' : id === 'chocolate' ? '#5E3823' : '#7B9B54';
    const ceramicTex = createStonewareSpeckleTexture('#F7EFE1', rimHex);
    const ceramicMat = new THREE.MeshPhysicalMaterial({
      map: ceramicTex,
      roughness: 0.24,
      clearcoat: 0.68,
      clearcoatRoughness: 0.18,
    });

    const pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.11, 0.0),
      new THREE.Vector2(0.145, 0.08),
      new THREE.Vector2(0.135, 0.18),
      new THREE.Vector2(0.105, 0.25),
      new THREE.Vector2(0.125, 0.305),
      new THREE.Vector2(0.112, 0.305),
      new THREE.Vector2(0.092, 0.245),
    ];
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), ceramicMat);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Pinched pouring spout on left side (-X) so tilting left pours cleanly!
    const spout = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.1, 8), ceramicMat);
    spout.rotation.z = Math.PI / 2 + 0.32;
    spout.position.set(-0.125, 0.285, 0);
    g.add(spout);

    // Curved ceramic ear handle on right side (+X)
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.108, 0.255, 0),
      new THREE.Vector3(0.195, 0.22, 0),
      new THREE.Vector3(0.185, 0.11, 0),
      new THREE.Vector3(0.132, 0.085, 0),
    ]);
    const handle = new THREE.Mesh(
      new THREE.TubeGeometry(handleCurve, 16, 0.018, 8, false),
      ceramicMat,
    );
    handle.castShadow = true;
    g.add(handle);

    // Visible glossy batter surface inside the pitcher!
    const liquid = new THREE.Mesh(
      new THREE.CircleGeometry(0.098, 20),
      new THREE.MeshPhysicalMaterial({
        color: def.liquidHex,
        roughness: 0.15,
        clearcoat: 0.85,
      }),
    );
    liquid.rotation.x = -Math.PI / 2;
    liquid.position.y = 0.258;
    g.add(liquid);

    // Cute front flavor dot badge
    const badge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.012, 16),
      new THREE.MeshStandardMaterial({ color: def.swatchHex, roughness: 0.35 }),
    );
    badge.rotation.x = Math.PI / 2;
    badge.position.set(0, 0.14, 0.138);
    g.add(badge);

    // Forgiving invisible grab hit volume
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.38, 12),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.position.y = 0.18;
    hitMesh.userData = { role: 'pitcher', id };
    g.add(hitMesh);

    return {
      id,
      group: g,
      hitMesh,
      homePos,
      posSpring: new SpringVec3(homePos, 210, 20),
      tiltSpring: new SpringValue(0, 170, 16),
      shadowMesh,
    };
  }

  private buildSyrupBottle(id: SyrupId, homePos: THREE.Vector3): BottleStation {
    const def = SYRUPS[id];
    const g = new THREE.Group();
    g.position.copy(homePos);

    const shadowMesh = this.addShadow(g, 0.12);

    // Contoured diner squeeze bottle (LatheGeometry)
    const bodyPts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.078, 0),
      new THREE.Vector2(0.088, 0.03),
      new THREE.Vector2(0.088, 0.21),
      new THREE.Vector2(0.072, 0.25),
      new THREE.Vector2(0.048, 0.27),
      new THREE.Vector2(0.048, 0.295),
    ];
    const bottleMat = new THREE.MeshPhysicalMaterial({
      color: def.bottleColor,
      roughness: 0.2,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    const bottle = new THREE.Mesh(new THREE.LatheGeometry(bodyPts, 24), bottleMat);
    bottle.castShadow = true;
    bottle.receiveShadow = true;
    g.add(bottle);

    // Wraparound illustrated Canvas2D diner label
    const label = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.12, 24, 1, true),
      new THREE.MeshStandardMaterial({
        map: createSyrupLabelTexture(id),
        roughness: 0.65,
      }),
    );
    label.position.y = 0.125;
    label.rotation.y = -Math.PI / 2; // Center text cleanly toward player camera
    g.add(label);

    // Ribbed cap + fine tapered pouring nozzle
    const capMat = new THREE.MeshPhysicalMaterial({
      color: def.capColor,
      roughness: 0.3,
      clearcoat: 0.45,
    });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.054, 0.038, 18), capMat);
    cap.position.y = 0.305;
    const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.095, 14), capMat);
    nozzle.position.y = 0.365;
    g.add(cap, nozzle);

    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.44, 12),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.position.y = 0.21;
    hitMesh.userData = { role: 'syrup', id };
    g.add(hitMesh);

    return {
      id,
      group: g,
      hitMesh,
      homePos,
      posSpring: new SpringVec3(homePos, 230, 21),
      flipSpring: new SpringValue(0, 180, 16),
      squashSpring: new SpringValue(0, 240, 16),
      shadowMesh,
    };
  }

  private buildToppingBowl(id: ToppingId, homePos: THREE.Vector3, scale: number): BowlStation {
    const g = new THREE.Group();
    g.position.copy(homePos);
    g.scale.setScalar(scale);

    this.addShadow(g, 0.2);

    // Hand-turned speckled ceramic bowl (LatheGeometry)
    const bowlTex = createStonewareSpeckleTexture('#FAF2E4', '#C96D4B');
    const bowlMat = new THREE.MeshPhysicalMaterial({
      map: bowlTex,
      roughness: 0.24,
      clearcoat: 0.65,
    });
    const bowlPts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.12, 0),
      new THREE.Vector2(0.178, 0.055),
      new THREE.Vector2(0.195, 0.125),
      new THREE.Vector2(0.18, 0.132),
      new THREE.Vector2(0.158, 0.065),
      new THREE.Vector2(0.105, 0.02),
      new THREE.Vector2(0.001, 0.02),
    ];
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 24), bowlMat);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    g.add(bowl);

    // Lush stacked mound of miniature hero-sculpted toppings peeking over the rim!
    const count = id === 'blueberry' || id === 'mystery_sprinkles' ? 7 : 5;
    const offsets = [
      { x: -0.065, y: 0.09, z: -0.035, ry: 0.4, rx: 0.22 },
      { x: 0.068, y: 0.095, z: -0.02, ry: 1.8, rx: -0.18 },
      { x: -0.045, y: 0.1, z: 0.06, ry: 2.9, rx: 0.15 },
      { x: 0.055, y: 0.105, z: 0.055, ry: 4.1, rx: -0.2 },
      { x: 0.0, y: 0.145, z: 0.005, ry: 0.9, rx: 0.08 },
      { x: -0.08, y: 0.115, z: 0.02, ry: 3.3, rx: 0.3 },
      { x: 0.08, y: 0.115, z: 0.015, ry: 5.0, rx: -0.25 },
    ];
    const pieceScale = id === 'fried_egg' || id === 'ice_cream' ? 0.62 : 0.72;
    for (let i = 0; i < count; i++) {
      const o = offsets[i];
      const piece = createHeroToppingMesh(id, pieceScale);
      piece.position.set(o.x, o.y, o.z);
      piece.rotation.set(o.rx, o.ry, 0);
      g.add(piece);
    }

    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.28, 12),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.position.y = 0.13;
    hitMesh.userData = { role: 'bowl', id };
    g.add(hitMesh);

    return {
      id,
      group: g,
      hitMesh,
      homePos,
      popSpring: new SpringValue(0, 280, 15),
    };
  }

  public popBowl(id: ToppingId): void {
    const bw = this.bowls.find((b) => b.id === id);
    if (bw) bw.popSpring.impulse(2.6);
  }

  /* ==================== PHYSICAL BATTER PITCHER GRAB ==================== */

  public beginPitcherGrab(id: BatterId): BatterId | null {
    const st = this.pitchers.find((p) => p.id === id);
    if (!st) return null;
    this.activePitcher = st;
    this.isPouringBatter = false;
    this.batterStreamMat.color.setHex(BATTERS[id].liquidHex);
    this.pitcherTargetWorld.set(st.homePos.x, 0.45, st.homePos.z);
    st.posSpring.target.copy(this.pitcherTargetWorld);
    return id;
  }

  public movePitcherGrab(worldPt: THREE.Vector3, ironCanPour: boolean): boolean {
    if (!this.activePitcher) return false;
    const x = THREE.MathUtils.clamp(worldPt.x, -1.25, 1.2);
    const z = THREE.MathUtils.clamp(worldPt.z, -0.45, 1.3);

    const distToIron = Math.hypot(x - IRON_HOME.x, z - IRON_HOME.z);
    if (ironCanPour && distToIron < 0.68) {
      // Snap gently to the cozy pouring sweet spot right over the open waffle iron!
      this.activePitcher.posSpring.target.set(IRON_HOME.x + 0.26, 0.62, IRON_HOME.z + 0.04);
      this.activePitcher.tiltSpring.target = 0.88; // Tilt spout down toward iron center!
      this.isPouringBatter = true;
    } else {
      this.activePitcher.posSpring.target.set(x, 0.52, z);
      this.activePitcher.tiltSpring.target = 0.12;
      this.isPouringBatter = false;
    }
    return this.isPouringBatter;
  }

  public endPitcherGrab(): void {
    if (!this.activePitcher) return;
    this.activePitcher.posSpring.target.copy(this.activePitcher.homePos);
    this.activePitcher.tiltSpring.target = 0;
    this.activePitcher = null;
    this.isPouringBatter = false;
    this.batterStreamMesh.visible = false;
  }

  public getActivePitcherId(): BatterId | null {
    return this.activePitcher ? this.activePitcher.id : null;
  }

  public isActivelyPouringBatter(): boolean {
    return this.activePitcher !== null && this.isPouringBatter;
  }

  /* ==================== PHYSICAL SYRUP BOTTLE GRAB ==================== */

  public beginSyrupGrab(id: SyrupId, worldPt: THREE.Vector3): SyrupId | null {
    const st = this.bottles.find((b) => b.id === id);
    if (!st) return null;
    this.activeBottle = st;
    this.isSquirtingSyrup = false;
    this.syrupStreamMat.color.setHex(SYRUPS[id].color);
    st.posSpring.target.set(worldPt.x, 0.78, worldPt.z);
    st.flipSpring.target = 1; // Flip upside-down smoothly!
    return id;
  }

  public moveSyrupGrab(
    worldPt: THREE.Vector3,
    waffleTopY: number,
    waffleRadius: number,
    hasWaffle: boolean,
  ): void {
    if (!this.activeBottle) return;
    const x = THREE.MathUtils.clamp(worldPt.x, -1.2, 1.25);
    const z = THREE.MathUtils.clamp(worldPt.z, -0.5, 1.15);

    const nozzleHeight = (hasWaffle ? waffleTopY : 0.05) + 0.52;
    this.activeBottle.posSpring.target.set(x, nozzleHeight + 0.34, z);
    this.activeBottle.flipSpring.target = 1;

    // Start squirting once the bottle reaches the waffle/plate zone (avoids pickup drips!)
    const inPourZone = z < 0.56;
    this.isSquirtingSyrup = inPourZone;
    if (!inPourZone) return;

    this.activeBottle.squashSpring.target = 1;

    const dx = x - PLATE_HOME.x;
    const dz = z - PLATE_HOME.z;
    const dist = Math.hypot(dx, dz);
    const onWaffle = hasWaffle && dist <= waffleRadius + 0.04;

    const moved = this.lastDropPoint.distanceTo(new THREE.Vector3(x, 0, z));
    if (moved > 0.042 || this.emitTimer > 0.068) {
      this.emitSyrupDrop(
        this.activeBottle.id,
        x,
        z,
        onWaffle ? waffleTopY + 0.008 : 0.022,
        onWaffle,
      );
      this.lastDropPoint.set(x, 0, z);
      this.emitTimer = 0;
    }
  }

  public endSyrupGrab(): void {
    if (!this.activeBottle) return;
    this.activeBottle.posSpring.target.copy(this.activeBottle.homePos);
    this.activeBottle.flipSpring.target = 0;
    this.activeBottle.squashSpring.target = 0;
    this.activeBottle = null;
    this.isSquirtingSyrup = false;
    this.syrupStreamMesh.visible = false;
  }

  private emitSyrupDrop(id: SyrupId, x: number, z: number, y: number, onWaffle: boolean): void {
    const def = SYRUPS[id];
    const mat = new THREE.MeshPhysicalMaterial({
      color: def.color,
      roughness: 0.08,
      clearcoat: 0.98,
      clearcoatRoughness: 0.06,
    });
    const m = new THREE.Mesh(this.dropGeo, mat);
    const s = this.megaNozzle ? 1.24 : 0.96;
    m.scale.set(s, 0.34, s);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    this.scene.add(m);
    this.syrupMeshes.push(m);

    if (onWaffle) {
      this.waffleSyrupMeshes.push(m);
      this.dropsOnWaffle[id] += 1;
    } else {
      this.dropsMissed += 1;
    }
    this.onSquirtTick?.();
  }

  public shiftWaffleDrops(dx: number, dz: number): void {
    for (const m of this.waffleSyrupMeshes) {
      m.position.x += dx;
      m.position.z += dz;
    }
  }

  public clearSyrup(): void {
    for (const m of this.syrupMeshes) {
      this.scene.remove(m);
      (m.material as THREE.Material).dispose();
    }
    this.syrupMeshes.length = 0;
    this.waffleSyrupMeshes.length = 0;
    this.dropsOnWaffle.maple = 0;
    this.dropsOnWaffle.chocolate = 0;
    this.dropsOnWaffle.berry = 0;
    this.dropsMissed = 0;
  }

  public getActiveHeldWorldPos(): THREE.Vector3 | null {
    if (this.activePitcher) return this.activePitcher.group.position.clone();
    if (this.activeBottle) return this.activeBottle.group.position.clone();
    return null;
  }

  public update(dt: number, time: number): void {
    // Update pitchers
    for (const p of this.pitchers) {
      p.posSpring.update(dt);
      const tilt = p.tiltSpring.update(dt);
      p.group.position.copy(p.posSpring.value);
      p.group.rotation.z = tilt;
      p.shadowMesh.visible = p.group.position.y < 0.06;
    }

    // Animated batter pouring stream directly from tilted spout into iron center!
    if (this.activePitcher && this.isPouringBatter && this.activePitcher.tiltSpring.value > 0.55) {
      this.batterStreamMesh.visible = true;
      const topY = this.activePitcher.group.position.y + 0.08;
      const botY = IRON_HOME.y + 0.17;
      const h = Math.max(0.15, topY - botY);
      this.batterStreamMesh.position.set(IRON_HOME.x, botY + h * 0.5, IRON_HOME.z);
      const pulse = 1 + Math.sin(time * 22) * 0.12;
      this.batterStreamMesh.scale.set(pulse, h / 0.52, pulse);
    } else {
      this.batterStreamMesh.visible = false;
    }

    // Update syrup bottles
    for (const b of this.bottles) {
      b.posSpring.update(dt);
      const flip = b.flipSpring.update(dt);
      const sq = b.squashSpring.update(dt);
      b.group.position.copy(b.posSpring.value);
      b.group.rotation.x = flip * (Math.PI - 0.14);
      const squeeze = 1 - sq * 0.11;
      b.group.scale.set(squeeze, 1 + sq * 0.07, squeeze);
      b.shadowMesh.visible = b.group.position.y < 0.06;
    }

    // Animated glossy syrup stream from inverted nozzle tip
    if (this.activeBottle && this.isSquirtingSyrup && this.activeBottle.flipSpring.value > 0.72) {
      this.emitTimer += dt;
      this.syrupStreamMesh.visible = true;
      const bp = this.activeBottle.group.position;
      this.syrupStreamMesh.position.set(bp.x, bp.y - 0.56, bp.z);
      const pulse = 1 + Math.sin(time * 28) * 0.15;
      this.syrupStreamMesh.scale.set(pulse, 1, pulse);
    } else {
      this.syrupStreamMesh.visible = false;
    }

    // Update topping bowl pop springs
    for (const bw of this.bowls) {
      const pop = bw.popSpring.update(dt);
      bw.group.scale.y = (1 + pop * 0.09) * (this.bowls.length > 4 ? 0.93 : 1.04);
      bw.group.scale.x = (1 - pop * 0.05) * (this.bowls.length > 4 ? 0.93 : 1.04);
      bw.group.scale.z = bw.group.scale.x;
    }
  }
}
