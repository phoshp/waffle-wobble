import * as THREE from 'three';
import { SYRUPS } from '../data/catalog';
import type { SyrupId } from '../types';
import { PLATE_HOME } from './scene';

const MAX_FLUID_PARTICLES = 150;
const SMOOTHING_RADIUS = 0.11;
const REST_SPACING = 0.056;
const GRAVITY = -14.5;

type FluidState = 'falling' | 'waffle' | 'rim_ooze' | 'plate' | 'counter';

interface FluidParticle {
  active: boolean;
  syrup: SyrupId;
  state: FluidState;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  spread: number; // grows smoothly on impact for wet liquid pooling
  age: number;
  sleeping: boolean;
  countedOnWaffle: boolean;
  onWafflePlate: boolean; // moves with plate when served!
}

/**
 * Ultra-fast SPH-inspired 3D Surface Fluid Physics for Syrup:
 *  - Rendered via ONE single THREE.InstancedMesh (1 GPU draw call for all 150 droplets!)
 *  - Airborne droplets fall with gravity & bottle momentum, stretching vertically like real liquid
 *  - Upon landing on the waffle, droplets squash/spread via soft SPH pressure repulsion,
 *    naturally flow & pool inside the 4x4 Belgian waffle pockets, and slowly ooze down the
 *    beveled waffle rim onto the porcelain plate if over-poured!
 *  - Automatically puts settled particles to sleep so idle CPU cost drops to ~0ms!
 */
export class FluidSyrupSystem {
  public readonly dropsOnWaffle: Record<SyrupId, number> = {
    maple: 0,
    chocolate: 0,
    berry: 0,
  };
  public dropsMissed = 0;

  private readonly scene: THREE.Scene;
  private readonly instancedMesh: THREE.InstancedMesh;
  private readonly particles: FluidParticle[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly colorObj = new THREE.Color();

  private activeCount = 0;
  private nextSlot = 0;
  private megaNozzle = false;

  // Dynamic waffle info synced when waffle lands
  private waffleActive = false;
  private waffleTopY = PLATE_HOME.y + 0.14;
  private waffleRadius = 0.33;
  private waffleOriginX = PLATE_HOME.x;
  private waffleOriginZ = PLATE_HOME.z;

  public onSplashTick?: () => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Single glossy translucent-feel wet liquid geometry + shared material = 1 draw call!
    const geo = new THREE.SphereGeometry(0.052, 10, 7);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.07,
      metalness: 0.14,
      envMapIntensity: 1.55,
    });

    this.instancedMesh = new THREE.InstancedMesh(geo, mat, MAX_FLUID_PARTICLES);
    this.instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.instancedMesh.frustumCulled = false;
    this.instancedMesh.receiveShadow = true;
    this.instancedMesh.castShadow = false;
    this.instancedMesh.count = 0;
    this.scene.add(this.instancedMesh);

    for (let i = 0; i < MAX_FLUID_PARTICLES; i++) {
      this.particles.push({
        active: false,
        syrup: 'maple',
        state: 'falling',
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: 1,
        spread: 1,
        age: 0,
        sleeping: true,
        countedOnWaffle: false,
        onWafflePlate: false,
      });
    }
  }

  public setMegaNozzle(enabled: boolean): void {
    this.megaNozzle = enabled;
  }

  public setWaffleBounds(active: boolean, radius: number, topY: number): void {
    this.waffleActive = active;
    this.waffleRadius = radius;
    this.waffleTopY = topY;
    this.waffleOriginX = PLATE_HOME.x;
    this.waffleOriginZ = PLATE_HOME.z;
  }

  /**
   * Emits a real falling fluid droplet from the inverted squeeze bottle nozzle tip
   * carrying nozzle velocity inertia so the liquid stream curves naturally!
   */
  public emitFromNozzle(
    syrup: SyrupId,
    nozzlePos: THREE.Vector3,
    nozzleVel: THREE.Vector3,
  ): void {
    const idx = this.nextSlot;
    this.nextSlot = (this.nextSlot + 1) % MAX_FLUID_PARTICLES;

    const p = this.particles[idx];
    p.active = true;
    p.syrup = syrup;
    p.state = 'falling';
    p.x = nozzlePos.x + (Math.random() - 0.5) * 0.012;
    p.y = nozzlePos.y;
    p.z = nozzlePos.z + (Math.random() - 0.5) * 0.012;
    p.vx = THREE.MathUtils.clamp(nozzleVel.x * 0.22, -0.55, 0.55);
    p.vy = -1.25 - Math.random() * 0.35;
    p.vz = THREE.MathUtils.clamp(nozzleVel.z * 0.22, -0.55, 0.55);
    p.radius = this.megaNozzle ? 1.18 : 0.96;
    p.spread = 0.55;
    p.age = 0;
    p.sleeping = false;
    p.countedOnWaffle = false;
    p.onWafflePlate = false;

    this.colorObj.setHex(SYRUPS[syrup].color);
    this.instancedMesh.setColorAt(idx, this.colorObj);
    if (this.instancedMesh.instanceColor) {
      this.instancedMesh.instanceColor.needsUpdate = true;
    }

    if (this.activeCount < MAX_FLUID_PARTICLES) {
      this.activeCount++;
      this.instancedMesh.count = this.activeCount;
    }

    // Wake nearby particles slightly so fresh pours push existing syrup puddles!
    for (let i = 0; i < this.activeCount; i++) {
      const o = this.particles[i];
      if (!o.active || !o.sleeping) continue;
      const dx = o.x - p.x;
      const dz = o.z - p.z;
      if (dx * dx + dz * dz < 0.032) {
        o.sleeping = false;
      }
    }
  }

  public shiftWaffleFluid(dx: number, dz: number): void {
    this.waffleOriginX += dx;
    this.waffleOriginZ += dz;
    let moved = false;
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.particles[i];
      if (!p.active || !p.onWafflePlate) continue;
      p.x += dx;
      p.z += dz;
      moved = true;
    }
    if (moved) this.syncInstanceMatrices();
  }

  /** Shrinks/eats syrup droplets along with the waffle during customer eating bites! */
  public eatBiteFraction(remainingScale: number): void {
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.particles[i];
      if (!p.active || !p.onWafflePlate) continue;
      if (remainingScale <= 0.05) {
        p.active = false;
      } else {
        p.x = this.waffleOriginX + (p.x - this.waffleOriginX) * 0.72;
        p.z = this.waffleOriginZ + (p.z - this.waffleOriginZ) * 0.72;
        p.radius *= 0.82;
      }
    }
    this.syncInstanceMatrices();
  }

  public clearAll(): void {
    this.activeCount = 0;
    this.nextSlot = 0;
    this.instancedMesh.count = 0;
    for (const p of this.particles) {
      p.active = false;
      p.sleeping = true;
    }
    this.dropsOnWaffle.maple = 0;
    this.dropsOnWaffle.chocolate = 0;
    this.dropsOnWaffle.berry = 0;
    this.dropsMissed = 0;
    this.waffleOriginX = PLATE_HOME.x;
    this.waffleOriginZ = PLATE_HOME.z;
  }

  public update(dt: number): void {
    if (this.activeCount === 0) return;
    const step = Math.min(dt, 0.033);
    let anyDirty = false;

    const plateY = PLATE_HOME.y + 0.036;
    const counterY = 0.016;
    const gridSpacing = this.waffleRadius * 0.46;

    // Pass 1: Gravity, impact transitions, Belgian pocket pooling & rim oozing
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.particles[i];
      if (!p.active || p.sleeping) continue;
      anyDirty = true;
      p.age += step;

      if (p.state === 'falling') {
        p.vy += GRAVITY * step;
        p.x += p.vx * step;
        p.y += p.vy * step;
        p.z += p.vz * step;

        const dx = p.x - this.waffleOriginX;
        const dz = p.z - this.waffleOriginZ;
        const dist = Math.hypot(dx, dz);

        if (this.waffleActive && dist <= this.waffleRadius + 0.02 && p.y <= this.waffleTopY + 0.015) {
          // Splash onto Belgian waffle!
          p.state = 'waffle';
          p.y = this.waffleTopY + 0.004;
          p.vy = 0;
          p.vx *= 0.35;
          p.vz *= 0.35;
          p.spread = 0.85;
          p.onWafflePlate = true;
          if (!p.countedOnWaffle) {
            p.countedOnWaffle = true;
            this.dropsOnWaffle[p.syrup] += 1;
            this.onSplashTick?.();
          }
        } else if (dist <= 0.38 && p.y <= plateY) {
          p.state = 'plate';
          p.y = plateY;
          p.vy = 0;
          p.vx *= 0.3;
          p.vz *= 0.3;
          p.spread = 0.9;
          p.onWafflePlate = true;
          this.dropsMissed += 1;
        } else if (p.y <= counterY) {
          p.state = 'counter';
          p.y = counterY;
          p.vy = 0;
          p.vx *= 0.28;
          p.vz *= 0.28;
          p.spread = 0.92;
          this.dropsMissed += 1;
        }
      } else if (p.state === 'waffle') {
        // Gentle Belgian 4x4 pocket attraction so syrup visibly pools inside the grid cells!
        const lx = p.x - this.waffleOriginX;
        const lz = p.z - this.waffleOriginZ;
        const dist = Math.hypot(lx, lz);
        const pocketForce = 0.36;
        p.vx += Math.sin((lx / gridSpacing) * Math.PI * 2) * pocketForce * step;
        p.vz += Math.sin((lz / gridSpacing) * Math.PI * 2) * pocketForce * step;

        // Viscous spread expansion after splash
        p.spread = THREE.MathUtils.lerp(p.spread, 1.38, Math.min(1, step * 7));

        // If pushed past the waffle rim, slowly OOZE down the curved side wall onto the plate!
        if (dist > this.waffleRadius - 0.015) {
          p.state = 'rim_ooze';
          const nx = lx / Math.max(0.001, dist);
          const nz = lz / Math.max(0.001, dist);
          p.x = this.waffleOriginX + nx * (this.waffleRadius + 0.008);
          p.z = this.waffleOriginZ + nz * (this.waffleRadius + 0.008);
          p.vx = nx * 0.08;
          p.vz = nz * 0.08;
          p.vy = -0.22;
        }
      } else if (p.state === 'rim_ooze') {
        // Thick honey-like slow drip sliding down the waffle edge!
        p.vy = Math.max(-0.36, p.vy - 0.8 * step);
        p.y += p.vy * step;
        p.x += p.vx * step * 0.45;
        p.z += p.vz * step * 0.45;
        if (p.y <= plateY) {
          p.state = 'plate';
          p.y = plateY;
          p.vy = 0;
          p.spread = 1.25;
        }
      } else {
        // Spreading on plate or counter
        p.spread = THREE.MathUtils.lerp(p.spread, 1.35, Math.min(1, step * 6));
      }
    }

    // Pass 2: Lightweight SPH Fluid Pressure Relaxation (makes syrup genuinely flow & level out!)
    const h2 = SMOOTHING_RADIUS * SMOOTHING_RADIUS;
    for (let i = 0; i < this.activeCount; i++) {
      const a = this.particles[i];
      if (!a.active || a.sleeping || a.state === 'falling' || a.state === 'rim_ooze') continue;

      let fx = 0;
      let fz = 0;

      for (let j = 0; j < this.activeCount; j++) {
        if (i === j) continue;
        const b = this.particles[j];
        if (!b.active || b.state !== a.state) continue;

        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > h2 || d2 < 1e-6) continue;

        const d = Math.sqrt(d2);
        if (d < REST_SPACING) {
          // Soft fluid pressure pushes overlapping syrup smoothly outward
          const q = 1 - d / REST_SPACING;
          const mag = q * 2.45;
          fx += (dx / d) * mag;
          fz += (dz / d) * mag;
        } else {
          // Gentle surface-tension cohesion keeps puddles connected & organic
          const mag = 0.08 * (1 - d / SMOOTHING_RADIUS);
          fx -= (dx / d) * mag;
          fz -= (dz / d) * mag;
        }
      }

      a.vx = (a.vx + fx * step) * Math.exp(-step * 9.5); // Warm syrup viscosity
      a.vz = (a.vz + fz * step) * Math.exp(-step * 9.5);
      a.x += a.vx * step;
      a.z += a.vz * step;

      // Keep waffle droplets slightly recessed inside pockets
      if (a.state === 'waffle') {
        const lx = a.x - this.waffleOriginX;
        const lz = a.z - this.waffleOriginZ;
        const gx = Math.abs(Math.sin((lx / gridSpacing) * Math.PI));
        const gz = Math.abs(Math.sin((lz / gridSpacing) * Math.PI));
        const pocketDepth = Math.pow(gx * gz, 0.72) * 0.022;
        a.y = this.waffleTopY + 0.008 - pocketDepth;
      }

      // Put fully settled viscous droplets to sleep to keep CPU at 0ms when idle!
      if (a.age > 0.75 && a.vx * a.vx + a.vz * a.vz < 0.00018 && a.spread > 1.28) {
        a.vx = 0;
        a.vz = 0;
        a.sleeping = true;
      }
    }

    if (anyDirty) {
      this.syncInstanceMatrices();
    }
  }

  private syncInstanceMatrices(): void {
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.particles[i];
      if (!p.active) {
        this.dummy.position.set(0, -10, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.instancedMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      this.dummy.position.set(p.x, p.y, p.z);
      if (p.state === 'falling') {
        // Vertically stretched teardrop falling through air!
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(0.42 * p.radius, 1.55 * p.radius, 0.42 * p.radius);
      } else if (p.state === 'rim_ooze') {
        // Dripping tear sliding slowly down the waffle rim!
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(0.55 * p.radius, 1.15 * p.radius, 0.55 * p.radius);
      } else {
        // Glossy flattened wet liquid pool blob (stretches slightly in flow direction!)
        const spd = Math.hypot(p.vx, p.vz);
        const angle = spd > 0.02 ? Math.atan2(p.vx, p.vz) : 0;
        const stretch = 1 + Math.min(0.45, spd * 0.8);
        this.dummy.rotation.set(0, angle, 0);
        this.dummy.scale.set(
          p.spread * p.radius,
          0.26 * p.radius,
          p.spread * stretch * p.radius,
        );
      }
      this.dummy.updateMatrix();
      this.instancedMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
  }
}
