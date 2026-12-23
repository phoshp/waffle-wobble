import * as THREE from 'three';
import { BATTERS } from '../data/catalog';
import type { BatterId, DonenessState, IronState, PourQuality } from '../types';
import { IRON_HOME, PLATE_HOME } from './scene';
import { SpringValue } from './springs';
import { createContactShadowTexture, createDialFaceTexture, createWaffleCrumbBump } from './textures';

interface SteamPuff {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  dark: boolean;
}

export interface CookedWaffleInfo {
  batter: BatterId;
  pourQuality: PourQuality;
  doneness: DonenessState;
  radius: number;
  thickness: number;
  topY: number;
  mesh: THREE.Group;
}

/**
 * Generates a vertex-sculpted high-resolution circular Belgian waffle with
 * genuine deep 4x4 rounded pockets, pillowy toasted ridges, scalloped outer lip,
 * and baked caramelization vertex colors!
 */
function createSculptedBelgianWaffleGeometry(
  radius: number,
  thickness: number,
  baseHex: number,
  doneness: DonenessState,
): THREE.BufferGeometry {
  const segR = 26;
  const segTheta = 56;
  const geo = new THREE.CylinderGeometry(radius, radius * 0.94, thickness, segTheta, 4, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const baseColor = new THREE.Color(baseHex);
  const ridgeColor = baseColor.clone().multiplyScalar(doneness === 'burnt' ? 1.05 : 1.08);
  const pocketColor = baseColor.clone().multiplyScalar(doneness === 'burnt' ? 0.65 : 0.72);
  const rimColor = baseColor.clone().multiplyScalar(doneness === 'raw' ? 0.96 : 0.82);

  const halfH = thickness * 0.5;
  const gridFreq = (Math.PI * 2) / (radius * 0.48);

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const r = Math.hypot(x, z);
    const nr = r / radius;
    const angle = Math.atan2(z, x);

    // Subtle organic scalloped rim wave
    if (nr > 0.7) {
      const scallop = 1 + Math.sin(angle * 16) * 0.018 * ((nr - 0.7) / 0.3);
      x *= scallop;
      z *= scallop;
    }

    let c = baseColor.clone();

    if (y > halfH * 0.55) {
      // Top waffle face: carve 4x4 Belgian grid pockets cleanly inside the outer crust ring
      const gx = Math.cos(x * gridFreq);
      const gz = Math.cos(z * gridFreq);
      // Pocket mask is high inside cells, low along crisscross walls
      const pocketMask = THREE.MathUtils.clamp((gx + 0.15) * (gz + 0.15), 0, 1);
      const innerFade = 1 - THREE.MathUtils.smoothstep(nr, 0.74, 0.94);
      const carve = pocketMask * innerFade;

      // Pillowy crown curvature + deep recessed pockets
      const pillow = (1 - nr * nr * 0.25) * 0.014;
      y = halfH + pillow - carve * (thickness * 0.44);

      if (nr > 0.82) {
        c.lerpColors(ridgeColor, rimColor, (nr - 0.82) / 0.18);
      } else {
        c.lerpColors(ridgeColor, pocketColor, carve * 0.92);
      }
    } else if (y < -halfH * 0.55) {
      c.copy(rimColor);
    } else {
      // Softly rounded beveled side belly
      const ny = y / halfH;
      const bulge = 1 + (1 - ny * ny) * 0.045;
      x *= bulge;
      z *= bulge;
      c.lerpColors(baseColor, rimColor, 0.5);
    }

    pos.setXYZ(i, x, y, z);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  // Also add extra radial detail on the top cap by using an indexed grid disk overlay?
  // CylinderGeometry already has top cap vertices, wait: standard CylinderGeometry cap has only 1 ring!
  // Let's build a TRUE radial multi-ring vertex-sculpted Belgian waffle mesh so every pocket is crisp 3D geometry!
  void segR;
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-ring radial top/bottom sculpted Belgian waffle BufferGeometry so the 4x4 grid pockets
 * deform smoothly across 18 radial rings x 48 segments (no flat single-ring cap!).
 */
function createHighResWaffleMesh(
  radius: number,
  thickness: number,
  baseHex: number,
  doneness: DonenessState,
  bumpMap: THREE.Texture,
): THREE.Group {
  const g = new THREE.Group();
  const baseColor = new THREE.Color(baseHex);
  const ridgeColor = baseColor.clone().multiplyScalar(doneness === 'burnt' ? 1.05 : 1.08);
  const pocketColor = baseColor.clone().multiplyScalar(doneness === 'burnt' ? 0.62 : 0.68);
  const rimColor = baseColor.clone().multiplyScalar(doneness === 'raw' ? 0.98 : 0.8);

  // Side + bottom beveled body
  const baseGeo = createSculptedBelgianWaffleGeometry(radius, thickness, baseHex, doneness);
  const baseMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    bumpMap,
    bumpScale: 0.008,
    roughness: doneness === 'burnt' ? 0.92 : doneness === 'raw' ? 0.42 : 0.68,
    metalness: 0.02,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = thickness * 0.5;
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  g.add(baseMesh);

  // Sculpted high-res top relief cap (grid plane masked into a smooth circle)
  const res = 36;
  const capGeo = new THREE.PlaneGeometry(radius * 2, radius * 2, res, res);
  capGeo.rotateX(-Math.PI / 2);
  const pos = capGeo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const gridSpacing = radius * 0.46;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);

    // Clamp vertices neatly to circle boundary so silhouette is perfectly round!
    if (r > radius * 0.985) {
      const s = (radius * 0.985) / r;
      x *= s;
      z *= s;
    }

    const nr = Math.hypot(x, z) / radius;
    const gx = Math.abs(Math.sin((x / gridSpacing) * Math.PI));
    const gz = Math.abs(Math.sin((z / gridSpacing) * Math.PI));
    const pocket = Math.pow(gx * gz, 0.72);
    const innerMask = 1 - THREE.MathUtils.smoothstep(nr, 0.73, 0.93);
    const depth = pocket * innerMask;

    // Edge lip tapers smoothly down into the cylinder rim
    const edgeDrop = THREE.MathUtils.smoothstep(nr, 0.86, 0.99) * 0.022;
    const y = thickness + 0.024 - depth * 0.036 - edgeDrop;

    const c = new THREE.Color();
    if (nr > 0.83) {
      c.lerpColors(ridgeColor, rimColor, (nr - 0.83) / 0.17);
    } else {
      c.lerpColors(ridgeColor, pocketColor, depth * 0.95);
    }

    pos.setXYZ(i, x, y, z);
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }

  capGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  capGeo.computeVertexNormals();

  const capMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    bumpMap,
    bumpScale: 0.011,
    roughness: doneness === 'burnt' ? 0.94 : doneness === 'raw' ? 0.45 : 0.78,
    metalness: 0.02,
  });
  const capMesh = new THREE.Mesh(capGeo, capMat);
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  g.add(capMesh);

  return g;
}

export class WaffleIronSystem {
  public readonly group: THREE.Group;
  public readonly hitMesh: THREE.Mesh;
  public state: IronState = 'empty';
  public selectedBatter: BatterId = 'vanilla';
  public fillAmount = 0; // 0..1.35
  public cookTime = 0; // 0..1.3+
  public doneness: DonenessState = 'raw';
  public pourQuality: PourQuality = 'tiny';
  public cookedWaffle: CookedWaffleInfo | null = null;

  private readonly scene: THREE.Scene;
  private readonly lidPivot: THREE.Group;
  private readonly dialNeedlePivot: THREE.Group;
  private readonly heatGlowMat: THREE.MeshStandardMaterial;
  private readonly handleGlowMat: THREE.MeshStandardMaterial;
  private readonly batterBlobGroup: THREE.Group;
  private readonly batterBlobMat: THREE.MeshStandardMaterial;
  private readonly overflowBlobs: THREE.Mesh[] = [];
  private readonly crumbBump: THREE.CanvasTexture;
  private readonly steamPuffs: SteamPuff[] = [];
  private readonly steamGeo = new THREE.SphereGeometry(0.055, 8, 6);

  private readonly lidSpring = new SpringValue(-1.18, 170, 15);
  private readonly bodySquash = new SpringValue(0, 260, 16);
  private readonly waffleBounce = new SpringValue(0, 240, 14);
  private readonly dialSpring = new SpringValue(0, 120, 14);

  private popAnimProgress = 0;
  private isPopping = false;
  private puffTimer = 0;
  private warnedCrispy = false;
  private enteredBurnt = false;
  private hasFastIron = false;
  private hasBurnDing = false;
  private pourActiveThisFrame = false;

  public onBurnWarning?: () => void;
  public onBurnt?: () => void;
  public onWaffleLanded?: (info: CookedWaffleInfo) => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.crumbBump = createWaffleCrumbBump();

    this.group = new THREE.Group();
    this.group.position.copy(IRON_HOME);
    this.scene.add(this.group);

    // Baked contact shadow decal grounding the retro iron cleanly
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.003;
    this.group.add(shadow);

    // Retro Sage-Mint Enamel + Cream Accent + Chrome Hardware Materials
    const enamelMat = new THREE.MeshStandardMaterial({
      color: '#8BB9A6',
      roughness: 0.22,
      metalness: 0.14,
    });
    const creamTrimMat = new THREE.MeshStandardMaterial({ color: '#FAF2E3', roughness: 0.32 });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#E0E2E5',
      metalness: 0.88,
      roughness: 0.18,
    });
    const castIronMat = new THREE.MeshStandardMaterial({
      color: '#34302E',
      roughness: 0.58,
      metalness: 0.55,
    });
    const rubberMat = new THREE.MeshStandardMaterial({ color: '#2F2B28', roughness: 0.88 });
    this.handleGlowMat = new THREE.MeshStandardMaterial({
      color: '#B57745',
      roughness: 0.48,
      emissive: '#E69B3A',
      emissiveIntensity: 0,
    });

    // Rubber feet
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.028, 10), rubberMat);
      foot.position.set(Math.cos(a) * 0.28, 0.014, Math.sin(a) * 0.28);
      this.group.add(foot);
    }

    // Sculpted LatheGeometry lower retro enamel shell
    const baseProfile = [
      new THREE.Vector2(0.001, 0.024),
      new THREE.Vector2(0.32, 0.024),
      new THREE.Vector2(0.37, 0.055),
      new THREE.Vector2(0.385, 0.11),
      new THREE.Vector2(0.37, 0.148),
      new THREE.Vector2(0.335, 0.152),
    ];
    const lowerShell = new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 32), enamelMat);
    lowerShell.castShadow = true;
    lowerShell.receiveShadow = true;
    this.group.add(lowerShell);

    // Cream enamel waist stripe ring
    const waistRing = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.012, 8, 32), creamTrimMat);
    waistRing.rotation.x = Math.PI / 2;
    waistRing.position.y = 0.095;
    this.group.add(waistRing);

    // Glowing heat-coil rim ring (illuminates softly while cooking!)
    this.heatGlowMat = new THREE.MeshStandardMaterial({
      color: '#4A3124',
      emissive: '#FF6B2B',
      emissiveIntensity: 0,
      roughness: 0.4,
    });
    const heatRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.012, 8, 28), this.heatGlowMat);
    heatRing.rotation.x = Math.PI / 2;
    heatRing.position.y = 0.15;
    this.group.add(heatRing);

    // Lower Cast-Iron Embossed Waffle Plate (ACTUAL 3D waffle grid nubs!)
    const lowerPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.024, 28), castIronMat);
    lowerPlate.position.y = 0.142;
    lowerPlate.receiveShadow = true;
    this.group.add(lowerPlate);

    const nubGeo = new THREE.BoxGeometry(0.068, 0.016, 0.068);
    for (let gx = -2; gx <= 2; gx++) {
      for (let gz = -2; gz <= 2; gz++) {
        const nx = gx * 0.105;
        const nz = gz * 0.105;
        if (Math.hypot(nx, nz) > 0.27) continue;
        const nub = new THREE.Mesh(nubGeo, castIronMat);
        nub.position.set(nx, 0.158, nz);
        nub.receiveShadow = true;
        this.group.add(nub);
      }
    }

    // Chrome rear hinge barrel
    const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.22, 14), chromeMat);
    hinge.rotation.z = Math.PI / 2;
    hinge.position.set(0, 0.165, -0.36);
    this.group.add(hinge);

    // Braided retro power cord curving neatly toward back-left wall
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.24, 0.05, -0.28),
      new THREE.Vector3(-0.46, 0.022, -0.52),
      new THREE.Vector3(-0.62, 0.022, -0.82),
    ]);
    const cord = new THREE.Mesh(
      new THREE.TubeGeometry(cordCurve, 16, 0.016, 8, false),
      new THREE.MeshStandardMaterial({ color: '#5A4A3E', roughness: 0.9 }),
    );
    this.group.add(cord);

    // Hinged Sculpted Top Lid
    this.lidPivot = new THREE.Group();
    this.lidPivot.position.set(0, 0.168, -0.35);
    this.lidPivot.rotation.x = this.lidSpring.value;
    this.group.add(this.lidPivot);

    const lidProfile = [
      new THREE.Vector2(0.335, 0.0),
      new THREE.Vector2(0.382, 0.012),
      new THREE.Vector2(0.375, 0.068),
      new THREE.Vector2(0.31, 0.105),
      new THREE.Vector2(0.18, 0.125),
      new THREE.Vector2(0.001, 0.13),
    ];
    const lidShell = new THREE.Mesh(new THREE.LatheGeometry(lidProfile, 32), enamelMat);
    lidShell.position.set(0, 0.004, 0.35);
    lidShell.castShadow = true;
    this.lidPivot.add(lidShell);

    // Prominent Vintage Analog Thermometer Dial built right into the lid crown!
    const dialMount = new THREE.Group();
    dialMount.position.set(0, 0.135, 0.36);
    dialMount.rotation.x = -Math.PI / 2 + 0.18; // Angled slightly toward camera for instant reading!
    this.lidPivot.add(dialMount);

    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.126, 0.028, 28), chromeMat);
    bezel.rotation.x = Math.PI / 2;
    dialMount.add(bezel);

    const dialFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.105, 28),
      new THREE.MeshBasicMaterial({ map: createDialFaceTexture() }),
    );
    dialFace.position.z = 0.016;
    dialMount.add(dialFace);

    this.dialNeedlePivot = new THREE.Group();
    this.dialNeedlePivot.position.set(0, 0, 0.02);
    const needle = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.082, 0.005),
      new THREE.MeshBasicMaterial({ color: '#B8302A' }),
    );
    needle.position.y = 0.032;
    const centerPin = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), chromeMat);
    this.dialNeedlePivot.add(needle, centerPin);
    dialMount.add(this.dialNeedlePivot);

    // Upper cast-iron grid plate with 3D waffle nubs facing downward
    const upperPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.325, 0.325, 0.02, 24), castIronMat);
    upperPlate.position.set(0, 0.005, 0.35);
    this.lidPivot.add(upperPlate);

    for (let gx = -2; gx <= 2; gx++) {
      for (let gz = -2; gz <= 2; gz++) {
        const nx = gx * 0.105;
        const nz = gz * 0.105;
        if (Math.hypot(nx, nz) > 0.25) continue;
        const nub = new THREE.Mesh(nubGeo, castIronMat);
        nub.position.set(nx, -0.006, 0.35 + nz);
        this.lidPivot.add(nub);
      }
    }

    // Turned Beechwood Handle with Chrome Ferrules
    const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.12, 8), chromeMat);
    armL.rotation.x = Math.PI / 2;
    armL.position.set(-0.11, 0.048, 0.74);
    const armR = armL.clone();
    armR.position.x = 0.11;
    const woodHandle = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.032, 0.26, 6, 12),
      this.handleGlowMat,
    );
    woodHandle.rotation.z = Math.PI / 2;
    woodHandle.position.set(0, 0.048, 0.8);
    woodHandle.castShadow = true;
    this.lidPivot.add(armL, armR, woodHandle);

    // Glossy Pooling Batter Blob inside the lower plate
    this.batterBlobGroup = new THREE.Group();
    this.batterBlobGroup.position.set(0, 0.16, 0);
    this.batterBlobGroup.visible = false;
    this.group.add(this.batterBlobGroup);

    this.batterBlobMat = new THREE.MeshStandardMaterial({
      color: BATTERS.vanilla.liquidHex,
      roughness: 0.18,
      metalness: 0.04,
    });
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.045, 24), this.batterBlobMat);
    pool.position.y = 0.02;
    this.batterBlobGroup.add(pool);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const drip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), this.batterBlobMat);
      drip.scale.set(1.22, 0.5, 1.0);
      drip.position.set(Math.cos(a) * 0.34, 0.014, Math.sin(a) * 0.34);
      drip.visible = false;
      this.batterBlobGroup.add(drip);
      this.overflowBlobs.push(drip);
    }

    // Forgiving invisible tap hit volume for direct lid closing/opening
    this.hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.45, 0.52, 14),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.hitMesh.position.y = 0.24;
    this.hitMesh.userData = { role: 'iron' };
    this.group.add(this.hitMesh);
  }

  public setUpgrades(fastIron: boolean, burnDing: boolean): void {
    this.hasFastIron = fastIron;
    this.hasBurnDing = burnDing;
  }

  /**
   * Called continuously by the physical Batter Pitcher when tilted over the open waffle iron!
   */
  public addBatterStream(batterId: BatterId, dt: number): boolean {
    if (this.state !== 'empty' && this.state !== 'pouring' && this.state !== 'ready_to_close') {
      return false;
    }
    this.selectedBatter = batterId;
    this.batterBlobMat.color.setHex(BATTERS[batterId].liquidHex);
    this.batterBlobGroup.visible = true;
    this.state = 'pouring';
    this.lidSpring.target = -1.18;
    this.pourActiveThisFrame = true;

    this.fillAmount = Math.min(1.36, this.fillAmount + dt * 0.72);
    this.updatePourQuality();
    return true;
  }

  public finishBatterStream(): void {
    if (this.state !== 'pouring') return;
    if (this.fillAmount >= 0.24) {
      this.state = 'ready_to_close';
      this.updatePourQuality();
    } else {
      this.state = 'empty';
      this.fillAmount = 0;
      this.batterBlobGroup.visible = false;
    }
  }

  private updatePourQuality(): void {
    if (this.fillAmount < 0.56) {
      this.pourQuality = 'tiny';
    } else if (this.fillAmount <= 1.06) {
      this.pourQuality = 'perfect';
    } else {
      this.pourQuality = 'mega';
    }
  }

  public closeAndCook(): boolean {
    if (this.state !== 'ready_to_close' && this.state !== 'pouring') return false;
    if (this.fillAmount < 0.24) return false;
    this.updatePourQuality();
    this.state = 'cooking';
    this.lidSpring.target = 0;
    this.lidSpring.impulse(3.5);
    this.bodySquash.impulse(-2.2);
    this.cookTime = 0;
    this.doneness = 'raw';
    this.warnedCrispy = false;
    this.enteredBurnt = false;
    for (let i = 0; i < 4; i++) this.spawnSteam(false);
    return true;
  }

  public popOpen(): CookedWaffleInfo | null {
    if (this.state !== 'cooking' && this.state !== 'ready_to_close') return null;
    if (this.state === 'ready_to_close') {
      this.doneness = 'raw';
    }
    this.lidSpring.target = -1.18;
    this.lidSpring.impulse(-4.2);
    this.bodySquash.impulse(1.8);
    this.batterBlobGroup.visible = false;
    this.state = 'popped';

    const waffleInfo = this.buildCookedWaffle();
    this.eatScale = 1;
    waffleInfo.mesh.position.set(IRON_HOME.x, IRON_HOME.y + 0.22, IRON_HOME.z);
    this.scene.add(waffleInfo.mesh);
    this.cookedWaffle = waffleInfo;
    this.isPopping = true;
    this.popAnimProgress = 0;

    for (let i = 0; i < 7; i++) {
      this.spawnSteam(this.doneness === 'burnt');
    }
    return waffleInfo;
  }

  private eatScale = 1;

  public triggerWaffleWobble(strength = 1.6): void {
    this.waffleBounce.impulse(-strength);
  }

  public setEatBiteScale(ratio: number): void {
    this.eatScale = Math.max(0, ratio);
    this.waffleBounce.impulse(-2.2);
    if (this.cookedWaffle && ratio <= 0.02) {
      this.cookedWaffle.mesh.visible = false;
    }
  }

  private buildCookedWaffle(): CookedWaffleInfo {
    const batterDef = BATTERS[this.selectedBatter];
    const colorHex = batterDef.colors[this.doneness];
    const radius =
      this.pourQuality === 'tiny' ? 0.23 : this.pourQuality === 'perfect' ? 0.33 : 0.39;
    const thickness =
      this.pourQuality === 'tiny' ? 0.08 : this.pourQuality === 'perfect' ? 0.11 : 0.135;

    const g = createHighResWaffleMesh(radius, thickness, colorHex, this.doneness, this.crumbBump);

    // Extra lumpy crispy rim overflows for Mega waffles!
    if (this.pourQuality === 'mega') {
      const lumpMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        bumpMap: this.crumbBump,
        bumpScale: 0.009,
        roughness: 0.72,
      });
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + 0.2;
        const lump = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 8), lumpMat);
        lump.scale.set(1.25, 0.56, 0.95);
        lump.position.set(
          Math.cos(a) * (radius - 0.025),
          thickness * 0.45,
          Math.sin(a) * (radius - 0.025),
        );
        lump.castShadow = true;
        g.add(lump);
      }
    }

    const plateTopY = PLATE_HOME.y + 0.032;
    return {
      batter: this.selectedBatter,
      pourQuality: this.pourQuality,
      doneness: this.doneness,
      radius,
      thickness,
      topY: plateTopY + thickness + 0.022,
      mesh: g,
    };
  }

  public clearCookedWaffle(): void {
    if (this.cookedWaffle) {
      this.scene.remove(this.cookedWaffle.mesh);
      this.cookedWaffle = null;
    }
    this.isPopping = false;
  }

  public resetIron(): void {
    this.state = 'empty';
    this.fillAmount = 0;
    this.cookTime = 0;
    this.doneness = 'raw';
    this.pourQuality = 'tiny';
    this.lidSpring.target = -1.18;
    this.dialSpring.target = 0;
    this.batterBlobGroup.visible = false;
    this.warnedCrispy = false;
    this.enteredBurnt = false;
    this.overflowBlobs.forEach((b) => (b.visible = false));
    this.heatGlowMat.emissiveIntensity = 0;
    this.handleGlowMat.emissiveIntensity = 0;
  }

  public getCookThresholds(): { goldenStart: number; crispyStart: number; burntStart: number } {
    return this.hasFastIron
      ? { goldenStart: 0.36, crispyStart: 0.88, burntStart: 1.15 }
      : { goldenStart: 0.42, crispyStart: 0.84, burntStart: 1.08 };
  }

  private spawnSteam(dark: boolean): void {
    const mat = new THREE.MeshStandardMaterial({
      color: dark ? '#4A433E' : '#FFFDF8',
      transparent: true,
      opacity: dark ? 0.62 : 0.44,
      roughness: 1,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.steamGeo, mat);
    mesh.position.set(
      IRON_HOME.x + (Math.random() - 0.5) * 0.38,
      IRON_HOME.y + 0.22,
      IRON_HOME.z + (Math.random() - 0.5) * 0.28,
    );
    const startScale = dark ? 0.9 + Math.random() * 0.45 : 0.55 + Math.random() * 0.42;
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.steamPuffs.push({
      mesh,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 0.16,
        dark ? 0.68 + Math.random() * 0.25 : 0.52 + Math.random() * 0.2,
        (Math.random() - 0.5) * 0.12,
      ),
      age: 0,
      maxAge: dark ? 1.5 : 1.05,
      startScale,
      dark,
    });
  }

  public update(dt: number, time: number): void {
    // Batter visual scale while pouring or filled
    if (this.state === 'pouring' || this.state === 'ready_to_close') {
      const ripple = this.pourActiveThisFrame ? 1 + Math.sin(time * 24) * 0.035 : 1;
      const s = (0.28 + Math.min(this.fillAmount, 1.08) * 0.84) * ripple;
      this.batterBlobGroup.scale.set(s, 0.5 + this.fillAmount * 0.52, s);
      this.overflowBlobs.forEach((b, i) => {
        b.visible = this.fillAmount > 1.02 + i * 0.04;
      });
    }
    this.pourActiveThisFrame = false;

    // Gentle handle highlight pulse when ready to close or golden-ready to pop!
    const pulse = 0.5 + Math.sin(time * 6.5) * 0.5;
    if (this.state === 'ready_to_close') {
      this.handleGlowMat.emissive.set('#F5B84B');
      this.handleGlowMat.emissiveIntensity = 0.28 + pulse * 0.32;
    } else if (this.state === 'cooking' && this.doneness === 'golden') {
      this.handleGlowMat.emissive.set('#73B86A');
      this.handleGlowMat.emissiveIntensity = 0.35 + pulse * 0.42;
    } else if (this.state === 'cooking' && (this.doneness === 'crispy' || this.doneness === 'burnt')) {
      this.handleGlowMat.emissive.set('#E0523A');
      const warnBoost = this.hasBurnDing ? 0.9 : 0.65;
      this.handleGlowMat.emissiveIntensity = 0.4 + Math.abs(Math.sin(time * 16)) * warnBoost;
    } else {
      this.handleGlowMat.emissiveIntensity = 0;
    }

    // Cooking progression, glowing coils, analog dial sweep & steam
    if (this.state === 'cooking') {
      const rate = this.hasFastIron ? 0.3 : 0.24;
      this.cookTime += dt * rate;
      const th = this.getCookThresholds();

      if (this.cookTime < th.goldenStart) {
        this.doneness = 'raw';
      } else if (this.cookTime < th.crispyStart) {
        this.doneness = 'golden';
      } else if (this.cookTime < th.burntStart) {
        this.doneness = 'crispy';
        if (!this.warnedCrispy) {
          this.warnedCrispy = true;
          this.onBurnWarning?.();
        }
      } else {
        this.doneness = 'burnt';
        if (!this.enteredBurnt) {
          this.enteredBurnt = true;
          this.onBurnt?.();
        }
      }

      // Analog dial sweeps smoothly from 0..1 across raw -> golden -> crispy -> burnt
      this.dialSpring.target = THREE.MathUtils.clamp(this.cookTime / 1.22, 0, 1);
      this.heatGlowMat.emissiveIntensity =
        this.doneness === 'burnt'
          ? 1.6 + Math.sin(time * 22) * 0.5
          : 0.75 + Math.sin(time * 6) * 0.2;

      const rattleAmt = this.doneness === 'burnt' ? 0.014 : 0.005;
      this.group.position.x = IRON_HOME.x + Math.sin(time * 42) * rattleAmt;
      this.group.position.z = IRON_HOME.z + Math.cos(time * 37) * rattleAmt;

      this.puffTimer += dt;
      const puffRate = this.doneness === 'burnt' ? 0.14 : this.doneness === 'crispy' ? 0.2 : 0.32;
      if (this.puffTimer >= puffRate) {
        this.puffTimer = 0;
        this.spawnSteam(this.doneness === 'burnt');
      }
    } else {
      this.group.position.copy(IRON_HOME);
      this.heatGlowMat.emissiveIntensity = THREE.MathUtils.lerp(
        this.heatGlowMat.emissiveIntensity,
        0,
        dt * 5,
      );
      if (this.state === 'pouring' || this.state === 'ready_to_close') {
        // Show batter fill on the dial too!
        this.dialSpring.target = THREE.MathUtils.clamp(this.fillAmount / 1.35, 0, 1);
      } else {
        this.dialSpring.target = 0;
      }
    }

    // Update analog dial needle angle (+135deg to -135deg clockwise!)
    const dialVal = this.dialSpring.update(dt);
    this.dialNeedlePivot.rotation.z = THREE.MathUtils.lerp(Math.PI * 0.75, -Math.PI * 0.75, dialVal);

    // Update lid & body squash springs
    this.lidPivot.rotation.x = this.lidSpring.update(dt);
    const sq = this.bodySquash.update(dt);
    this.group.scale.set(1 - sq * 0.06, 1 + sq * 0.08, 1 - sq * 0.06);

    // Popped waffle arc hop from iron to plate
    if (this.isPopping && this.cookedWaffle) {
      this.popAnimProgress = Math.min(1, this.popAnimProgress + dt * 2.6);
      const t = this.popAnimProgress;
      const startY = IRON_HOME.y + 0.24;
      const endY = PLATE_HOME.y + 0.032;

      const x = THREE.MathUtils.lerp(IRON_HOME.x, PLATE_HOME.x, t);
      const z = THREE.MathUtils.lerp(IRON_HOME.z, PLATE_HOME.z, t);
      const arcH = Math.sin(t * Math.PI) * 0.64;
      const y = THREE.MathUtils.lerp(startY, endY, t) + arcH;

      this.cookedWaffle.mesh.position.set(x, y, z);
      this.cookedWaffle.mesh.rotation.z = Math.sin(t * Math.PI) * 0.42;
      this.cookedWaffle.mesh.rotation.x = Math.sin(t * Math.PI * 2) * 0.2;

      if (t >= 1) {
        this.isPopping = false;
        this.cookedWaffle.mesh.rotation.set(0, 0, 0);
        this.waffleBounce.impulse(-2.5);
        this.onWaffleLanded?.(this.cookedWaffle);
      }
    } else if (this.cookedWaffle) {
      // Live juicy squash-and-stretch wobble + customer eating bite shrink!
      const wb = this.waffleBounce.update(dt);
      const es = this.eatScale;
      this.cookedWaffle.mesh.scale.set(
        (1 - wb * 0.075) * es,
        (1 + wb * 0.11) * es,
        (1 - wb * 0.075) * es,
      );
    }

    // Lingering smoke if burnt waffle sits on plate
    if (this.cookedWaffle && !this.isPopping && this.cookedWaffle.doneness === 'burnt') {
      this.puffTimer += dt;
      if (this.puffTimer >= 0.4) {
        this.puffTimer = 0;
        const p = new THREE.Vector3();
        this.cookedWaffle.mesh.getWorldPosition(p);
        const mat = new THREE.MeshStandardMaterial({
          color: '#4A433E',
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(this.steamGeo, mat);
        mesh.position.set(p.x + (Math.random() - 0.5) * 0.2, p.y + 0.14, p.z + (Math.random() - 0.5) * 0.2);
        this.scene.add(mesh);
        this.steamPuffs.push({
          mesh,
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.1, 0.46, 0),
          age: 0,
          maxAge: 1.2,
          startScale: 0.65,
          dark: true,
        });
      }
    }

    // Update steam particles
    for (let i = this.steamPuffs.length - 1; i >= 0; i--) {
      const p = this.steamPuffs[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.steamPuffs.splice(i, 1);
        continue;
      }
      const k = p.age / p.maxAge;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.setScalar(p.startScale * (1 + k * 1.45));
      (p.mesh.material as THREE.MeshStandardMaterial).opacity = (p.dark ? 0.55 : 0.44) * (1 - k);
    }
  }
}
