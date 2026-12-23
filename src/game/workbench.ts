import * as THREE from 'three';
import { BATTERS, SYRUPS } from '../data/catalog';
import type { BatterId, SyrupId, ToppingId } from '../types';
import { FluidSyrupSystem } from './fluidSyrup';
import { IRON_HOME } from './scene';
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
 * 100% Diegetic Physical Counter Workbench (optimized with shared stoneware materials/geometries
 * + instanced FluidSyrupSystem so all 3 pitchers + 3 bottles + 9 bowls run smoothly at 60fps!).
 */
export class CounterWorkbench {
  public readonly root = new THREE.Group();
  public readonly hitMeshes: THREE.Mesh[] = [];
  public readonly fluid: FluidSyrupSystem;

  private readonly scene: THREE.Scene;
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly riserGroup = new THREE.Group();

  // Shared cached geometries & bowl material (huge GPU perf win when all 9 bowls are unlocked!)
  private readonly sharedBowlGeo: THREE.LatheGeometry;
  private readonly sharedBowlMat: THREE.MeshStandardMaterial;
  private readonly sharedPitcherGeo: THREE.LatheGeometry;
  private readonly sharedBottleGeo: THREE.LatheGeometry;
  private readonly sharedShadowGeo = new THREE.PlaneGeometry(1, 1);

  private pitchers: PitcherStation[] = [];
  private bottles: BottleStation[] = [];
  private bowls: BowlStation[] = [];

  // Active physical pitcher pouring state
  private activePitcher: PitcherStation | null = null;
  private pitcherTargetWorld = new THREE.Vector3();
  private batterStreamMesh: THREE.Mesh;
  private batterStreamMat: THREE.MeshStandardMaterial;
  private isPouringBatter = false;

  // Active physical syrup fluid pouring state
  private activeBottle: BottleStation | null = null;
  private isSquirtingSyrup = false;
  private emitTimer = 0;
  private prevNozzlePos = new THREE.Vector3();
  private nozzleVel = new THREE.Vector3();

  public onSquirtTick?: () => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.shadowTex = createContactShadowTexture();
    this.fluid = new FluidSyrupSystem(scene);
    this.fluid.onSplashTick = () => this.onSquirtTick?.();

    this.scene.add(this.root);
    this.root.add(this.riserGroup);

    // Pre-build shared Lathe geometries & stoneware bowl material once
    this.sharedBowlGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.12, 0),
        new THREE.Vector2(0.178, 0.055),
        new THREE.Vector2(0.195, 0.125),
        new THREE.Vector2(0.18, 0.132),
        new THREE.Vector2(0.158, 0.065),
        new THREE.Vector2(0.105, 0.02),
        new THREE.Vector2(0.001, 0.02),
      ],
      20,
    );
    this.sharedBowlMat = new THREE.MeshStandardMaterial({
      map: createStonewareSpeckleTexture('#FAF2E4', '#C96D4B'),
      roughness: 0.28,
      metalness: 0.04,
    });

    this.sharedPitcherGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, 0.0),
        new THREE.Vector2(0.11, 0.0),
        new THREE.Vector2(0.145, 0.08),
        new THREE.Vector2(0.135, 0.18),
        new THREE.Vector2(0.105, 0.25),
        new THREE.Vector2(0.125, 0.305),
        new THREE.Vector2(0.112, 0.305),
        new THREE.Vector2(0.092, 0.245),
      ],
      20,
    );

    this.sharedBottleGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.078, 0),
        new THREE.Vector2(0.088, 0.03),
        new THREE.Vector2(0.088, 0.21),
        new THREE.Vector2(0.072, 0.25),
        new THREE.Vector2(0.048, 0.27),
        new THREE.Vector2(0.048, 0.295),
      ],
      20,
    );

    // Glossy batter pour stream connecting spout -> iron
    this.batterStreamMat = new THREE.MeshStandardMaterial({
      color: BATTERS.vanilla.liquidHex,
      roughness: 0.18,
      metalness: 0.05,
    });
    this.batterStreamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.036, 0.52, 10),
      this.batterStreamMat,
    );
    this.batterStreamMesh.visible = false;
    this.scene.add(this.batterStreamMesh);
  }

  public get dropsOnWaffle(): Record<SyrupId, number> {
    return this.fluid.dropsOnWaffle;
  }

  public get dropsMissed(): number {
    return this.fluid.dropsMissed;
  }

  public setMegaNozzle(enabled: boolean): void {
    this.fluid.setMegaNozzle(enabled);
  }

  public setWaffleBounds(active: boolean, radius: number, topY: number): void {
    this.fluid.setWaffleBounds(active, radius, topY);
  }

  public syncUnlocked(
    batters: BatterId[],
    syrups: SyrupId[],
    toppings: ToppingId[],
  ): void {
    for (const p of this.pitchers) this.root.remove(p.group);
    for (const b of this.bottles) this.root.remove(b.group);
    for (const bw of this.bowls) this.root.remove(bw.group);
    this.riserGroup.clear();
    this.pitchers = [];
    this.bottles = [];
    this.bowls = [];
    this.hitMeshes.length = 0;

    // 1. Left Rail: Batter Pitchers (Z = 0.90)
    const pSpacing = 0.35;
    const pStartX = -0.64 - ((batters.length - 1) * pSpacing) / 2;
    batters.forEach((id, idx) => {
      const homePos = new THREE.Vector3(pStartX + idx * pSpacing, 0.0, 0.9);
      const station = this.buildPitcher(id, homePos);
      this.pitchers.push(station);
      this.root.add(station.group);
      this.hitMeshes.push(station.hitMesh);
    });

    // 2. Right Rail: Diner Syrup Squeeze Bottles (Z = 0.90)
    const bSpacing = 0.3;
    const bStartX = 0.62 - ((syrups.length - 1) * bSpacing) / 2;
    syrups.forEach((id, idx) => {
      const homePos = new THREE.Vector3(bStartX + idx * bSpacing, 0.0, 0.9);
      const station = this.buildSyrupBottle(id, homePos);
      this.bottles.push(station);
      this.root.add(station.group);
      this.hitMeshes.push(station.hitMesh);
    });

    // 3. Front Tiered Oak Spice Rack + Glazed Ceramic Topping Bowls
    const twoTiers = toppings.length > 4;
    this.buildOakSpiceRack(twoTiers);

    if (!twoTiers) {
      const spacing = Math.min(0.54, 1.82 / Math.max(1, toppings.length));
      const startX = -((toppings.length - 1) * spacing) / 2;
      toppings.forEach((id, idx) => {
        const homePos = new THREE.Vector3(startX + idx * spacing, 0.036, 1.48);
        const bw = this.buildToppingBowl(id, homePos, 1.06, false);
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
        const bw = this.buildToppingBowl(id, homePos, 0.92, true);
        this.bowls.push(bw);
        this.root.add(bw.group);
        this.hitMeshes.push(bw.hitMesh);
      });

      const fSpan = Math.min(0.48, 1.95 / Math.max(1, frontCount));
      const fX0 = -((frontCount - 1) * fSpan) / 2;
      frontRow.forEach((id, idx) => {
        const homePos = new THREE.Vector3(fX0 + idx * fSpan, 0.035, 1.76);
        const bw = this.buildToppingBowl(id, homePos, 0.95, true);
        this.bowls.push(bw);
        this.root.add(bw.group);
        this.hitMeshes.push(bw.hitMesh);
      });
    }
  }

  private buildOakSpiceRack(twoTiers: boolean): void {
    const rackMat = new THREE.MeshStandardMaterial({ color: '#A77447', roughness: 0.62 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#8A5B34', roughness: 0.7 });

    if (!twoTiers) {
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
      this.sharedShadowGeo,
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.66,
        depthWrite: false,
      }),
    );
    m.scale.setScalar(radius * 2.3);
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
    const rimHex = id === 'vanilla' ? '#DFAA47' : id === 'chocolate' ? '#5E3823' : '#7B9B54';
    const ceramicMat = new THREE.MeshStandardMaterial({
      map: createStonewareSpeckleTexture('#F7EFE1', rimHex),
      roughness: 0.26,
      metalness: 0.04,
    });

    const body = new THREE.Mesh(this.sharedPitcherGeo, ceramicMat);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const spout = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.1, 7), ceramicMat);
    spout.rotation.z = Math.PI / 2 + 0.32;
    spout.position.set(-0.125, 0.285, 0);
    g.add(spout);

    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.108, 0.255, 0),
      new THREE.Vector3(0.195, 0.22, 0),
      new THREE.Vector3(0.185, 0.11, 0),
      new THREE.Vector3(0.132, 0.085, 0),
    ]);
    const handle = new THREE.Mesh(new THREE.TubeGeometry(handleCurve, 12, 0.018, 7, false), ceramicMat);
    g.add(handle);

    const liquid = new THREE.Mesh(
      new THREE.CircleGeometry(0.098, 16),
      new THREE.MeshStandardMaterial({ color: def.liquidHex, roughness: 0.15, metalness: 0.05 }),
    );
    liquid.rotation.x = -Math.PI / 2;
    liquid.position.y = 0.258;
    g.add(liquid);

    const badge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.012, 12),
      new THREE.MeshStandardMaterial({ color: def.swatchHex, roughness: 0.35 }),
    );
    badge.rotation.x = Math.PI / 2;
    badge.position.set(0, 0.14, 0.138);
    g.add(badge);

    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.38, 10),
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
    const bottleMat = new THREE.MeshStandardMaterial({
      color: def.bottleColor,
      roughness: 0.2,
      metalness: 0.06,
    });
    const bottle = new THREE.Mesh(this.sharedBottleGeo, bottleMat);
    bottle.castShadow = true;
    bottle.receiveShadow = true;
    g.add(bottle);

    const label = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.12, 20, 1, true),
      new THREE.MeshStandardMaterial({ map: createSyrupLabelTexture(id), roughness: 0.65 }),
    );
    label.position.y = 0.125;
    label.rotation.y = -Math.PI / 2;
    g.add(label);

    const capMat = new THREE.MeshStandardMaterial({ color: def.capColor, roughness: 0.3 });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.054, 0.038, 14), capMat);
    cap.position.y = 0.305;
    const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.095, 12), capMat);
    nozzle.position.y = 0.365;
    g.add(cap, nozzle);

    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.44, 10),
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

  private buildToppingBowl(
    id: ToppingId,
    homePos: THREE.Vector3,
    scale: number,
    denseRack: boolean,
  ): BowlStation {
    const g = new THREE.Group();
    g.position.copy(homePos);
    g.scale.setScalar(scale);

    this.addShadow(g, 0.2);

    const bowl = new THREE.Mesh(this.sharedBowlGeo, this.sharedBowlMat);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    g.add(bowl);

    // Fewer filler pieces + castShadow=false on inner filler keeps 9 bowls silky smooth!
    const count = denseRack ? 4 : id === 'blueberry' || id === 'mystery_sprinkles' ? 6 : 5;
    const offsets = [
      { x: -0.065, y: 0.09, z: -0.035, ry: 0.4, rx: 0.22 },
      { x: 0.068, y: 0.095, z: -0.02, ry: 1.8, rx: -0.18 },
      { x: -0.045, y: 0.1, z: 0.06, ry: 2.9, rx: 0.15 },
      { x: 0.055, y: 0.105, z: 0.055, ry: 4.1, rx: -0.2 },
      { x: 0.0, y: 0.142, z: 0.005, ry: 0.9, rx: 0.08 },
      { x: -0.08, y: 0.115, z: 0.02, ry: 3.3, rx: 0.3 },
    ];
    const pieceScale = id === 'fried_egg' || id === 'ice_cream' ? 0.62 : 0.72;
    for (let i = 0; i < count; i++) {
      const o = offsets[i];
      const piece = createHeroToppingMesh(id, pieceScale, false);
      piece.position.set(o.x, o.y, o.z);
      piece.rotation.set(o.rx, o.ry, 0);
      g.add(piece);
    }

    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.28, 10),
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
      this.activePitcher.posSpring.target.set(IRON_HOME.x + 0.26, 0.62, IRON_HOME.z + 0.04);
      this.activePitcher.tiltSpring.target = 0.88;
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
    this.emitTimer = 0;
    st.posSpring.target.set(worldPt.x, 0.78, worldPt.z);
    st.flipSpring.target = 1;
    this.prevNozzlePos.copy(st.group.position);
    return id;
  }

  public moveSyrupGrab(worldPt: THREE.Vector3, waffleTopY: number, hasWaffle: boolean): void {
    if (!this.activeBottle) return;
    const x = THREE.MathUtils.clamp(worldPt.x, -1.2, 1.25);
    const z = THREE.MathUtils.clamp(worldPt.z, -0.5, 1.15);

    const nozzleHeight = (hasWaffle ? waffleTopY : 0.08) + 0.42;
    this.activeBottle.posSpring.target.set(x, nozzleHeight + 0.38, z);
    this.activeBottle.flipSpring.target = 1;

    // Start fluid stream only once bottle crosses cleanly into plating/cooking zone (z < 0.56)
    const inPourZone = z < 0.56;
    this.isSquirtingSyrup = inPourZone;
    this.activeBottle.squashSpring.target = inPourZone ? 1 : 0;
  }

  public endSyrupGrab(): void {
    if (!this.activeBottle) return;
    this.activeBottle.posSpring.target.copy(this.activeBottle.homePos);
    this.activeBottle.flipSpring.target = 0;
    this.activeBottle.squashSpring.target = 0;
    this.activeBottle = null;
    this.isSquirtingSyrup = false;
  }

  public shiftWaffleDrops(dx: number, dz: number): void {
    this.fluid.shiftWaffleFluid(dx, dz);
  }

  public eatSyrupBite(remainingScale: number): void {
    this.fluid.eatBiteFraction(remainingScale);
  }

  public clearSyrup(): void {
    this.fluid.clearAll();
  }

  public getActiveHeldWorldPos(): THREE.Vector3 | null {
    if (this.activePitcher) return this.activePitcher.group.position.clone();
    if (this.activeBottle) return this.activeBottle.group.position.clone();
    return null;
  }

  public update(dt: number, time: number): void {
    for (const p of this.pitchers) {
      p.posSpring.update(dt);
      const tilt = p.tiltSpring.update(dt);
      p.group.position.copy(p.posSpring.value);
      p.group.rotation.z = tilt;
      p.shadowMesh.visible = p.group.position.y < 0.06;
    }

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

    for (const b of this.bottles) {
      b.posSpring.update(dt);
      const flip = b.flipSpring.update(dt);
      const sq = b.squashSpring.update(dt);
      b.group.position.copy(b.posSpring.value);
      b.group.rotation.x = flip * (Math.PI - 0.12);
      const squeeze = 1 - sq * 0.11;
      b.group.scale.set(squeeze, 1 + sq * 0.07, squeeze);
      b.shadowMesh.visible = b.group.position.y < 0.06;
    }

    // Emit real falling fluid droplets from the inverted bottle nozzle tip!
    if (this.activeBottle && this.isSquirtingSyrup && this.activeBottle.flipSpring.value > 0.72) {
      const nozzlePos = this.activeBottle.group.position.clone();
      nozzlePos.y -= 0.4; // Tip of inverted nozzle
      if (dt > 0.001) {
        this.nozzleVel.copy(nozzlePos).sub(this.prevNozzlePos).divideScalar(dt);
      }
      this.prevNozzlePos.copy(nozzlePos);

      this.emitTimer += dt;
      while (this.emitTimer >= 0.032) {
        this.emitTimer -= 0.032;
        this.fluid.emitFromNozzle(this.activeBottle.id, nozzlePos, this.nozzleVel);
      }
    }

    // Step fluid physics (auto-sleeps when idle -> 0ms!)
    this.fluid.update(dt);

    for (const bw of this.bowls) {
      const pop = bw.popSpring.update(dt);
      const baseScale = this.bowls.length > 4 ? 0.93 : 1.06;
      bw.group.scale.y = (1 + pop * 0.09) * baseScale;
      bw.group.scale.x = (1 - pop * 0.05) * baseScale;
      bw.group.scale.z = bw.group.scale.x;
    }
  }
}
