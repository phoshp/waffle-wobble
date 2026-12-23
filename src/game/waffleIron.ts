import * as THREE from 'three';
import { BATTERS } from '../data/catalog';
import type { BatterId, DonenessState, IronState, PourQuality } from '../types';
import { IRON_HOME, PLATE_HOME } from './scene';
import { createWaffleGridBump } from './textures';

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
  private readonly ledMat: THREE.MeshStandardMaterial;
  private readonly batterBlobGroup: THREE.Group;
  private readonly batterBlobMat: THREE.MeshStandardMaterial;
  private readonly overflowBlobs: THREE.Mesh[] = [];
  private readonly ladleGroup: THREE.Group;
  private readonly pourStream: THREE.Mesh;
  private readonly pourStreamMat: THREE.MeshStandardMaterial;
  private readonly gridBump: THREE.CanvasTexture;
  private readonly steamPuffs: SteamPuff[] = [];
  private readonly steamGeo = new THREE.SphereGeometry(0.06, 8, 6);

  private lidAngle = -1.25; // open
  private targetLidAngle = -1.25;
  private popAnimProgress = 0;
  private isPopping = false;
  private puffTimer = 0;
  private warnedCrispy = false;
  private enteredBurnt = false;
  private hasFastIron = false;
  private hasBurnDing = false;

  public onBurnWarning?: () => void;
  public onBurnt?: () => void;
  public onWaffleLanded?: (info: CookedWaffleInfo) => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.gridBump = createWaffleGridBump();

    this.group = new THREE.Group();
    this.group.position.copy(IRON_HOME);
    this.scene.add(this.group);

    // Mint retro enamel base
    const mintMat = new THREE.MeshStandardMaterial({ color: '#9AC2B0', roughness: 0.38, metalness: 0.08 });
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#3E3A37', roughness: 0.55, metalness: 0.45 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#B57B4C', roughness: 0.65 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, 0.14, 24), mintMat);
    base.position.y = 0.07;
    base.castShadow = true;
    base.receiveShadow = true;
    this.group.add(base);

    // Little rubber feet
    const footGeo = new THREE.CylinderGeometry(0.04, 0.045, 0.03, 8);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const foot = new THREE.Mesh(footGeo, darkMetalMat);
      foot.position.set(Math.cos(a) * 0.32, 0.01, Math.sin(a) * 0.32);
      this.group.add(foot);
    }

    // Lower non-stick waffle grid plate
    const lowerPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 0.035, 24),
      new THREE.MeshStandardMaterial({
        color: '#46413E',
        bumpMap: this.gridBump,
        bumpScale: 0.03,
        roughness: 0.5,
        metalness: 0.5,
      }),
    );
    lowerPlate.position.y = 0.145;
    lowerPlate.receiveShadow = true;
    this.group.add(lowerPlate);

    // Front status LED indicator
    this.ledMat = new THREE.MeshStandardMaterial({
      color: '#5C554F',
      emissive: '#33302E',
      emissiveIntensity: 0.25,
      roughness: 0.25,
    });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 8), this.ledMat);
    led.position.set(0, 0.09, 0.435);
    this.group.add(led);

    // Hinged top lid
    this.lidPivot = new THREE.Group();
    this.lidPivot.position.set(0, 0.17, -0.36);
    this.lidPivot.rotation.x = this.lidAngle;
    this.group.add(this.lidPivot);

    const lidBody = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.42, 0.1, 24), mintMat);
    lidBody.position.set(0, 0.05, 0.36);
    lidBody.castShadow = true;
    this.lidPivot.add(lidBody);

    const lidDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.39, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      mintMat,
    );
    lidDome.scale.set(1, 0.26, 1);
    lidDome.position.set(0, 0.1, 0.36);
    lidDome.castShadow = true;
    this.lidPivot.add(lidDome);

    const upperPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.35, 0.025, 20),
      new THREE.MeshStandardMaterial({
        color: '#46413E',
        bumpMap: this.gridBump,
        bumpScale: 0.025,
        roughness: 0.5,
        metalness: 0.5,
      }),
    );
    upperPlate.position.set(0, 0.004, 0.36);
    this.lidPivot.add(upperPlate);

    // Wooden handle on front of lid
    const handlePostL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.09), darkMetalMat);
    handlePostL.position.set(-0.12, 0.06, 0.78);
    const handlePostR = handlePostL.clone();
    handlePostR.position.x = 0.12;
    const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.34, 12), woodMat);
    handleBar.rotation.z = Math.PI / 2;
    handleBar.position.set(0, 0.06, 0.84);
    handleBar.castShadow = true;
    this.lidPivot.add(handlePostL, handlePostR, handleBar);

    // Batter pooling blob inside the iron while pouring
    this.batterBlobGroup = new THREE.Group();
    this.batterBlobGroup.position.set(0, 0.165, 0);
    this.batterBlobGroup.visible = false;
    this.group.add(this.batterBlobGroup);

    this.batterBlobMat = new THREE.MeshStandardMaterial({
      color: BATTERS.vanilla.liquidHex,
      roughness: 0.28,
      metalness: 0.02,
    });
    const centerBlob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.3, 0.055, 20),
      this.batterBlobMat,
    );
    centerBlob.position.y = 0.022;
    this.batterBlobGroup.add(centerBlob);

    // Overflowing lumpy rim drips shown when fillAmount > 1.05
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const drip = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), this.batterBlobMat);
      drip.scale.set(1.2, 0.55, 1.0);
      drip.position.set(Math.cos(a) * 0.36, 0.015, Math.sin(a) * 0.36);
      drip.visible = false;
      this.batterBlobGroup.add(drip);
      this.overflowBlobs.push(drip);
    }

    // Pouring Ladle & stream (aligned right over center of lower waffle plate)
    this.ladleGroup = new THREE.Group();
    this.ladleGroup.position.set(0.0, 0.8, 0.0);
    this.ladleGroup.visible = false;
    this.group.add(this.ladleGroup);

    const ladleCup = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#D7C4B0', roughness: 0.35, metalness: 0.55, side: THREE.DoubleSide }),
    );
    this.ladleGroup.add(ladleCup);
    const ladleHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 8), woodMat);
    ladleHandle.position.set(0.16, 0.14, 0);
    ladleHandle.rotation.z = -0.82;
    this.ladleGroup.add(ladleHandle);

    this.pourStreamMat = new THREE.MeshStandardMaterial({
      color: BATTERS.vanilla.liquidHex,
      roughness: 0.22,
    });
    this.pourStream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.042, 0.62, 10),
      this.pourStreamMat,
    );
    this.pourStream.position.set(0, 0.49, 0);
    this.pourStream.visible = false;
    this.group.add(this.pourStream);

    // Invisible forgiving hit target for direct tapping/holding on the iron
    this.hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.54, 0.54, 0.55, 14),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.hitMesh.position.y = 0.22;
    this.hitMesh.userData.role = 'iron';
    this.group.add(this.hitMesh);
  }

  public setUpgrades(fastIron: boolean, burnDing: boolean): void {
    this.hasFastIron = fastIron;
    this.hasBurnDing = burnDing;
  }

  public setBatter(batter: BatterId): void {
    this.selectedBatter = batter;
    const hex = BATTERS[batter].liquidHex;
    this.batterBlobMat.color.setHex(hex);
    this.pourStreamMat.color.setHex(hex);
  }

  public beginPour(): void {
    if (this.state !== 'empty' && this.state !== 'ready_to_close') return;
    this.state = 'pouring';
    this.targetLidAngle = -1.25;
    this.batterBlobGroup.visible = true;
    this.ladleGroup.visible = true;
    this.pourStream.visible = true;
    this.setBatter(this.selectedBatter);
  }

  public endPour(): void {
    if (this.state !== 'pouring') return;
    this.ladleGroup.visible = false;
    this.pourStream.visible = false;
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
    if (this.fillAmount < 0.58) {
      this.pourQuality = 'tiny';
    } else if (this.fillAmount <= 1.05) {
      this.pourQuality = 'perfect';
    } else {
      this.pourQuality = 'mega';
    }
  }

  public closeAndCook(): boolean {
    if (this.state !== 'ready_to_close' && this.state !== 'pouring') return false;
    if (this.state === 'pouring') this.endPour();
    if (this.fillAmount < 0.24) return false;
    this.updatePourQuality();
    this.state = 'cooking';
    this.targetLidAngle = 0;
    this.cookTime = 0;
    this.doneness = 'raw';
    this.warnedCrispy = false;
    this.enteredBurnt = false;
    this.ladleGroup.visible = false;
    this.pourStream.visible = false;
    return true;
  }

  public popOpen(): CookedWaffleInfo | null {
    if (this.state !== 'cooking' && this.state !== 'ready_to_close') return null;
    if (this.state === 'ready_to_close') {
      // Allow silly raw pop if they really want to, or just treat as raw
      this.doneness = 'raw';
    }
    this.targetLidAngle = -1.25;
    this.batterBlobGroup.visible = false;
    this.state = 'popped';

    const waffleInfo = this.buildCookedWaffleMesh();
    waffleInfo.mesh.position.set(IRON_HOME.x, IRON_HOME.y + 0.24, IRON_HOME.z);
    this.scene.add(waffleInfo.mesh);
    this.cookedWaffle = waffleInfo;
    this.isPopping = true;
    this.popAnimProgress = 0;

    // Burst of happy steam puffs
    for (let i = 0; i < 6; i++) {
      this.spawnSteam(this.doneness === 'burnt');
    }

    return waffleInfo;
  }

  private buildCookedWaffleMesh(): CookedWaffleInfo {
    const batterDef = BATTERS[this.selectedBatter];
    const colorHex = batterDef.colors[this.doneness];
    const radius =
      this.pourQuality === 'tiny' ? 0.24 : this.pourQuality === 'perfect' ? 0.34 : 0.41;
    const thickness =
      this.pourQuality === 'tiny' ? 0.085 : this.pourQuality === 'perfect' ? 0.115 : 0.145;

    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      bumpMap: this.gridBump,
      bumpScale: 0.038,
      roughness: this.doneness === 'burnt' ? 0.92 : this.doneness === 'raw' ? 0.45 : 0.72,
      metalness: 0.02,
    });

    // Main plump Belgian cylinder waffle
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius * 0.96, thickness, 26),
      mat,
    );
    body.position.y = thickness * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Subtle crisp crisscross Belgian ridges on top face for unmistakable waffle texture
    const ridgeMat = new THREE.MeshStandardMaterial({
      color: batterDef.colors[this.doneness],
      roughness: this.doneness === 'burnt' ? 0.95 : 0.65,
    });
    const rCount = 3;
    for (let i = -1; i <= 1; i++) {
      const offset = i * (radius * 0.36);
      const len = Math.sqrt(Math.max(0.01, (radius * 0.92) ** 2 - offset ** 2)) * 1.9;
      const barX = new THREE.Mesh(new THREE.BoxGeometry(len, 0.022, 0.036), ridgeMat);
      barX.position.set(0, thickness + 0.008, offset);
      barX.castShadow = true;
      barX.receiveShadow = true;
      g.add(barX);

      const barZ = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.022, len), ridgeMat);
      barZ.position.set(offset, thickness + 0.008, 0);
      barZ.castShadow = true;
      barZ.receiveShadow = true;
      g.add(barZ);
    }

    // Also add 4 darker recessed grid pocket hints on top if not burnt
    if (this.doneness !== 'burnt' && rCount > 0) {
      const pocketColor = new THREE.Color(batterDef.colors[this.doneness]).multiplyScalar(0.76);
      const pocketMat = new THREE.MeshStandardMaterial({ color: pocketColor, roughness: 0.85 });
      const pGeo = new THREE.BoxGeometry(radius * 0.28, 0.01, radius * 0.28);
      for (const px of [-1, 1]) {
        for (const pz of [-1, 1]) {
          const pocket = new THREE.Mesh(pGeo, pocketMat);
          pocket.position.set(px * radius * 0.18, thickness + 0.004, pz * radius * 0.18);
          pocket.receiveShadow = true;
          g.add(pocket);
        }
      }
    }

    // Extra lumpy rim blobs for over-poured mega waffles!
    if (this.pourQuality === 'mega') {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + 0.25;
        const lump = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), mat);
        lump.scale.set(1.25, 0.58, 0.95);
        lump.position.set(
          Math.cos(a) * (radius - 0.03),
          thickness * 0.42,
          Math.sin(a) * (radius - 0.03),
        );
        lump.castShadow = true;
        lump.receiveShadow = true;
        g.add(lump);
      }
    }

    const plateTopY = PLATE_HOME.y + 0.028;
    return {
      batter: this.selectedBatter,
      pourQuality: this.pourQuality,
      doneness: this.doneness,
      radius,
      thickness,
      topY: plateTopY + thickness + 0.018,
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
    this.targetLidAngle = -1.25;
    this.batterBlobGroup.visible = false;
    this.ladleGroup.visible = false;
    this.pourStream.visible = false;
    this.warnedCrispy = false;
    this.enteredBurnt = false;
    this.overflowBlobs.forEach((b) => (b.visible = false));
    this.ledMat.color.set('#5C554F');
    this.ledMat.emissive.set('#33302E');
    this.ledMat.emissiveIntensity = 0.25;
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
      opacity: dark ? 0.62 : 0.48,
      roughness: 1,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.steamGeo, mat);
    mesh.position.set(
      IRON_HOME.x + (Math.random() - 0.5) * 0.42,
      IRON_HOME.y + 0.24,
      IRON_HOME.z + (Math.random() - 0.5) * 0.32,
    );
    const startScale = dark ? 0.9 + Math.random() * 0.5 : 0.6 + Math.random() * 0.45;
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.steamPuffs.push({
      mesh,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 0.18,
        dark ? 0.68 + Math.random() * 0.25 : 0.55 + Math.random() * 0.2,
        (Math.random() - 0.5) * 0.12,
      ),
      age: 0,
      maxAge: dark ? 1.5 : 1.05,
      startScale,
      dark,
    });
  }

  public update(dt: number, time: number): void {
    // Pouring fill progression
    if (this.state === 'pouring') {
      this.fillAmount = Math.min(1.36, this.fillAmount + dt * 0.68);
      this.updatePourQuality();
      const s = 0.28 + Math.min(this.fillAmount, 1.08) * 0.88;
      this.batterBlobGroup.scale.set(s, 0.5 + this.fillAmount * 0.55, s);
      this.overflowBlobs.forEach((b, i) => {
        b.visible = this.fillAmount > 1.02 + i * 0.04;
      });
      this.ladleGroup.rotation.z = 0.52 + Math.sin(time * 8) * 0.06;
      this.pourStream.scale.set(1 + Math.sin(time * 18) * 0.12, 1, 1);
    }

    // Cooking progression & iron rattle
    if (this.state === 'cooking') {
      const rate = this.hasFastIron ? 0.22 : 0.165;
      this.cookTime += dt * rate;
      const th = this.getCookThresholds();

      if (this.cookTime < th.goldenStart) {
        this.doneness = 'raw';
        this.ledMat.color.set('#E9C46A');
        this.ledMat.emissive.set('#DFAA47');
        this.ledMat.emissiveIntensity = 0.6;
      } else if (this.cookTime < th.crispyStart) {
        this.doneness = 'golden';
        this.ledMat.color.set('#80B972');
        this.ledMat.emissive.set('#6D8768');
        this.ledMat.emissiveIntensity = 1.2 + Math.sin(time * 8) * 0.3;
      } else if (this.cookTime < th.burntStart) {
        this.doneness = 'crispy';
        const blink = Math.sin(time * 16) > 0;
        this.ledMat.color.set(blink ? '#FF9F43' : '#C46344');
        this.ledMat.emissive.set(blink ? '#FF9F43' : '#C46344');
        this.ledMat.emissiveIntensity = this.hasBurnDing ? 1.8 : 1.1;
        if (!this.warnedCrispy) {
          this.warnedCrispy = true;
          this.onBurnWarning?.();
        }
      } else {
        this.doneness = 'burnt';
        const blink = Math.sin(time * 24) > 0;
        this.ledMat.color.set(blink ? '#E03E3E' : '#4A1818');
        this.ledMat.emissive.set('#E03E3E');
        this.ledMat.emissiveIntensity = blink ? 2.0 : 0.3;
        if (!this.enteredBurnt) {
          this.enteredBurnt = true;
          this.onBurnt?.();
        }
      }

      // Cozy gentle sizzle rattle
      const rattleAmt = this.doneness === 'burnt' ? 0.015 : 0.006;
      this.group.position.x = IRON_HOME.x + Math.sin(time * 42) * rattleAmt;
      this.group.position.z = IRON_HOME.z + Math.cos(time * 37) * rattleAmt;

      // Rising steam / smoke puffs
      this.puffTimer += dt;
      const puffRate = this.doneness === 'burnt' ? 0.14 : this.doneness === 'crispy' ? 0.2 : 0.32;
      if (this.puffTimer >= puffRate) {
        this.puffTimer = 0;
        this.spawnSteam(this.doneness === 'burnt');
      }
    } else {
      this.group.position.copy(IRON_HOME);
    }

    // Smooth hinge lid animation
    this.lidAngle = THREE.MathUtils.lerp(this.lidAngle, this.targetLidAngle, Math.min(1, dt * 11));
    this.lidPivot.rotation.x = this.lidAngle;

    // Popped waffle arc hop from iron to plate
    if (this.isPopping && this.cookedWaffle) {
      this.popAnimProgress = Math.min(1, this.popAnimProgress + dt * 2.8);
      const t = this.popAnimProgress;
      const startX = IRON_HOME.x;
      const startZ = IRON_HOME.z;
      const endX = PLATE_HOME.x;
      const endZ = PLATE_HOME.z;
      const startY = IRON_HOME.y + 0.24;
      const endY = PLATE_HOME.y + 0.028;

      const x = THREE.MathUtils.lerp(startX, endX, t);
      const z = THREE.MathUtils.lerp(startZ, endZ, t);
      const arcH = Math.sin(t * Math.PI) * 0.62;
      const y = THREE.MathUtils.lerp(startY, endY, t) + arcH;

      this.cookedWaffle.mesh.position.set(x, y, z);
      this.cookedWaffle.mesh.rotation.z = Math.sin(t * Math.PI) * 0.35;
      this.cookedWaffle.mesh.rotation.x = Math.sin(t * Math.PI * 2) * 0.18;

      if (t >= 1) {
        this.isPopping = false;
        this.cookedWaffle.mesh.rotation.set(0, 0, 0);
        this.onWaffleLanded?.(this.cookedWaffle);
      }
    }

    // Subtle smoke rising from a burnt waffle sitting on the plate
    if (this.cookedWaffle && !this.isPopping && this.cookedWaffle.doneness === 'burnt') {
      this.puffTimer += dt;
      if (this.puffTimer >= 0.42) {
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
        mesh.position.set(p.x + (Math.random() - 0.5) * 0.22, p.y + 0.16, p.z + (Math.random() - 0.5) * 0.22);
        this.scene.add(mesh);
        this.steamPuffs.push({
          mesh,
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.1, 0.45, 0),
          age: 0,
          maxAge: 1.2,
          startScale: 0.7,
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
