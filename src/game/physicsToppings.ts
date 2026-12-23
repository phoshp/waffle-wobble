import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { TOPPINGS } from '../data/catalog';
import type { ToppingId } from '../types';
import { PLATE_HOME } from './scene';
import { SpringValue, SpringVec3 } from './springs';
import { createHeroToppingMesh } from './toppingModels';

const GRAVITY = -16;
const FIXED_DT = 1 / 60;

interface ToppingEntity {
  id: ToppingId;
  body: CANNON.Body;
  mesh: THREE.Group;
  radius: number;
  height: number;
  stuckOnWaffle: boolean;
  hitPlayed: boolean;
  age: number;
  squashSpring: SpringValue;
  wobblePhase: number;
}

interface StarParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface FlungExtra {
  body: CANNON.Body;
  mesh: THREE.Object3D;
}

/**
 * Tactile physics-based drag-and-drop & wobble-stick topping system:
 *  - Grab hero-sculpted toppings directly out of ceramic bowls on the counter
 *  - Drag smoothly with spring weight-inertia + soft drop reticle projected onto the waffle
 *  - Drop with gravity -> juicy squash-and-stretch bounce -> STICK magnetically onto waffle or stacked toppings!
 *  - Dragging onto the customer's face still triggers hilarious BONK sticking!
 */
export class ToppingPhysicsSystem {
  public readonly world: CANNON.World;
  public faceBonks = 0;

  private readonly scene: THREE.Scene;
  private readonly counterMat: CANNON.Material;
  private readonly toppingMat: CANNON.Material;
  private readonly contactMat: CANNON.ContactMaterial;
  private readonly toppingSelfMat: CANNON.ContactMaterial;
  private waffleBody: CANNON.Body;
  private plateBody: CANNON.Body;

  private entities: ToppingEntity[] = [];
  private flungExtras: FlungExtra[] = [];
  private stars: StarParticle[] = [];
  private starGeo = new THREE.OctahedronGeometry(0.044, 0);

  // Active dragged topping state
  private grabbedId: ToppingId | null = null;
  private grabbedMesh: THREE.Group | null = null;
  private grabSpring = new SpringVec3(new THREE.Vector3(), 260, 22);
  private hoveringCustomerFace = false;

  // Crisp glowing drop reticle projected directly under the grabbed topping
  private readonly dropReticle: THREE.Mesh;
  private readonly dropReticleMat: THREE.MeshBasicMaterial;

  // Customer face bonk sphere
  private customerHeadCenter = new THREE.Vector3(0, 1.3, -1.52);
  private customerActive = false;

  // Dynamic waffle info
  private waffleTopY = PLATE_HOME.y + 0.14;
  private waffleRadius = 0.34;
  private waffleActive = false;
  private stickyUpgrade = false;

  private accumulator = 0;
  private towerWobbleAmp = 0;
  private elapsed = 0;

  public onToppingPickup?: () => void;
  public onToppingStick?: (id: ToppingId) => void;
  public onToppingSplat?: () => void;
  public onFaceBonk?: (toppingId: ToppingId, mesh: THREE.Group, localHitWorld: THREE.Vector3) => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, GRAVITY, 0),
    });
    this.world.allowSleep = true;
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);

    this.counterMat = new CANNON.Material('counter');
    this.toppingMat = new CANNON.Material('topping');

    this.contactMat = new CANNON.ContactMaterial(this.counterMat, this.toppingMat, {
      friction: 0.9,
      restitution: 0.18,
    });
    this.toppingSelfMat = new CANNON.ContactMaterial(this.toppingMat, this.toppingMat, {
      friction: 1.0,
      restitution: 0.12,
    });
    this.world.addContactMaterial(this.contactMat);
    this.world.addContactMaterial(this.toppingSelfMat);

    // Countertop static slab (top at y = 0)
    const counterBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Box(new CANNON.Vec3(2.4, 0.2, 1.6)),
      position: new CANNON.Vec3(0, -0.2, 0.7),
      material: this.counterMat,
    });
    this.world.addBody(counterBody);

    // Plate static cylinder collider
    this.plateBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Cylinder(0.42, 0.36, 0.05, 16),
      position: new CANNON.Vec3(PLATE_HOME.x, PLATE_HOME.y + 0.006, PLATE_HOME.z),
      material: this.counterMat,
    });
    this.world.addBody(this.plateBody);

    // Waffle cylinder collider (parked underground until waffle lands)
    this.waffleBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Cylinder(0.34, 0.34, 0.12, 16),
      position: new CANNON.Vec3(PLATE_HOME.x, -10, PLATE_HOME.z),
      material: this.counterMat,
    });
    this.world.addBody(this.waffleBody);

    // Soft drop-target shadow ring so players see exact placement over waffle!
    this.dropReticleMat = new THREE.MeshBasicMaterial({
      color: '#4F9E48',
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.dropReticle = new THREE.Mesh(new THREE.RingGeometry(0.085, 0.135, 28), this.dropReticleMat);
    this.dropReticle.rotation.x = -Math.PI / 2;
    this.dropReticle.visible = false;
    this.scene.add(this.dropReticle);
  }

  public setStickyPlate(enabled: boolean): void {
    this.stickyUpgrade = enabled;
  }

  public setWaffleCollider(active: boolean, radius: number, thickness: number, topY: number): void {
    this.waffleActive = active;
    this.waffleRadius = radius;
    this.waffleTopY = topY;

    this.world.removeBody(this.waffleBody);
    this.waffleBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Cylinder(radius, radius, thickness, 16),
      position: new CANNON.Vec3(
        PLATE_HOME.x,
        active ? topY - thickness * 0.5 : -10,
        PLATE_HOME.z,
      ),
      material: this.counterMat,
    });
    this.world.addBody(this.waffleBody);
  }

  public setCustomerHead(active: boolean, center: THREE.Vector3): void {
    this.customerActive = active;
    this.customerHeadCenter.copy(center);
  }

  /* ==================== PHYSICAL DRAG & DROP ==================== */

  public beginGrab(id: ToppingId, startWorld: THREE.Vector3): void {
    this.cancelGrab();
    this.grabbedId = id;
    this.hoveringCustomerFace = false;

    const mesh = createHeroToppingMesh(id, 1.08);
    const liftPos = new THREE.Vector3(startWorld.x, Math.max(0.45, this.waffleTopY + 0.42), startWorld.z);
    mesh.position.copy(liftPos);
    this.scene.add(mesh);
    this.grabbedMesh = mesh;
    this.grabSpring.snap(liftPos);
    this.dropReticle.visible = true;
    this.onToppingPickup?.();
  }

  public moveGrab(worldPt: THREE.Vector3, screenNormY: number): void {
    if (!this.grabbedId || !this.grabbedMesh) return;

    // If user drags up into the customer window band, float topping right in front of customer's nose!
    if (this.customerActive && screenNormY < 0.38 && Math.abs(worldPt.x) < 0.85) {
      this.hoveringCustomerFace = true;
      this.grabSpring.target.set(
        THREE.MathUtils.clamp(worldPt.x * 0.75, -0.45, 0.45),
        this.customerHeadCenter.y + (0.34 - screenNormY) * 1.1,
        this.customerHeadCenter.z + 0.55,
      );
      this.dropReticle.visible = false;
      return;
    }

    this.hoveringCustomerFace = false;
    const x = THREE.MathUtils.clamp(worldPt.x, -1.25, 1.25);
    const z = THREE.MathUtils.clamp(worldPt.z, -0.65, 1.72);
    const hoverY = this.waffleActive ? this.waffleTopY + 0.44 : 0.48;
    this.grabSpring.target.set(x, hoverY, z);

    // Project drop reticle cleanly onto waffle or counter directly underneath
    const dist = Math.hypot(x - PLATE_HOME.x, z - PLATE_HOME.z);
    const overWaffle = this.waffleActive && dist <= this.waffleRadius + 0.08;
    this.dropReticle.visible = true;
    this.dropReticle.position.set(x, overWaffle ? this.waffleTopY + 0.032 : 0.03, z);
    this.dropReticleMat.color.set(overWaffle ? '#4F9E48' : '#C46344');
  }

  public releaseGrab(): boolean {
    if (!this.grabbedId || !this.grabbedMesh) return false;
    const id = this.grabbedId;
    const dropPos = this.grabbedMesh.position.clone();
    const wasFaceHover = this.hoveringCustomerFace;

    // If released right over the customer's face, BONK them hilariously!
    if (wasFaceHover && this.customerActive) {
      const bonkMesh = this.grabbedMesh;
      this.scene.remove(bonkMesh);
      this.grabbedMesh = null;
      this.grabbedId = null;
      this.dropReticle.visible = false;
      this.hoveringCustomerFace = false;

      this.faceBonks += 1;
      const hitPos = this.customerHeadCenter.clone().add(
        new THREE.Vector3(
          THREE.MathUtils.clamp(dropPos.x - this.customerHeadCenter.x, -0.25, 0.25),
          THREE.MathUtils.clamp(dropPos.y - this.customerHeadCenter.y, -0.15, 0.22),
          0.36,
        ),
      );
      this.spawnStarBurst(hitPos);
      this.onFaceBonk?.(id, bonkMesh, hitPos);
      return true;
    }

    // If dropped back down over the front bowl rack, gently cancel without littering
    if (dropPos.z > 1.05) {
      this.cancelGrab();
      return false;
    }

    // Convert grabbed mesh into a live physics body falling straight where aimed!
    const mesh = this.grabbedMesh;
    mesh.scale.setScalar(1.0);
    mesh.rotation.set(0, (Math.random() - 0.5) * 0.8, 0);
    this.grabbedMesh = null;
    this.grabbedId = null;
    this.dropReticle.visible = false;

    const def = TOPPINGS[id];
    const shape =
      id === 'butter' || id === 'cheese_wedge'
        ? new CANNON.Box(new CANNON.Vec3(def.radius * 0.65, def.height * 0.45, def.radius * 0.65))
        : new CANNON.Cylinder(def.radius * 0.78, def.radius * 0.78, def.height * 0.9, 10);

    // Subtle carryover horizontal momentum (strictly clamped so drops stay super accurate!)
    const vx = THREE.MathUtils.clamp(this.grabSpring.velocity.x * 0.08, -0.45, 0.45);
    const vz = THREE.MathUtils.clamp(this.grabSpring.velocity.z * 0.08, -0.45, 0.45);

    const body = new CANNON.Body({
      mass: def.mass,
      shape,
      position: new CANNON.Vec3(dropPos.x, dropPos.y, dropPos.z),
      velocity: new CANNON.Vec3(vx, -0.65, vz),
      angularVelocity: new CANNON.Vec3(
        (Math.random() - 0.5) * 1.4,
        (Math.random() - 0.5) * 2.0,
        (Math.random() - 0.5) * 1.4,
      ),
      material: this.toppingMat,
      linearDamping: 0.22,
      angularDamping: 0.5,
    });

    const entity: ToppingEntity = {
      id,
      body,
      mesh,
      radius: def.radius,
      height: def.height,
      stuckOnWaffle: false,
      hitPlayed: false,
      age: 0,
      squashSpring: new SpringValue(0, 290, 15),
      wobblePhase: Math.random() * Math.PI * 2,
    };

    body.addEventListener('collide', () => {
      if (entity.hitPlayed || entity.age < 0.03) return;
      entity.hitPlayed = true;

      const dist = Math.hypot(body.position.x - PLATE_HOME.x, body.position.z - PLATE_HOME.z);
      const stickRadius = this.waffleRadius + (this.stickyUpgrade ? 0.14 : 0.09);
      const landedOnWaffle =
        this.waffleActive && dist <= stickRadius && body.position.y >= this.waffleTopY - 0.09;

      if (landedOnWaffle) {
        // STICK cleanly onto the waffle / topping tower with juicy squash-and-stretch wobble!
        entity.stuckOnWaffle = true;
        body.type = CANNON.Body.STATIC;
        body.mass = 0;
        body.updateMassProperties();
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);

        // Gently upright tilted piece so it looks nestled naturally into the waffle pockets
        const euler = new THREE.Euler().setFromQuaternion(
          new THREE.Quaternion(
            body.quaternion.x,
            body.quaternion.y,
            body.quaternion.z,
            body.quaternion.w,
          ),
        );
        const upright = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(
            THREE.MathUtils.clamp(euler.x, -0.25, 0.25),
            euler.y,
            THREE.MathUtils.clamp(euler.z, -0.25, 0.25),
          ),
        );
        body.quaternion.set(upright.x, upright.y, upright.z, upright.w);

        entity.squashSpring.impulse(-3.4);
        this.towerWobbleAmp = Math.min(0.11, this.towerWobbleAmp + 0.055);
        this.onToppingStick?.(entity.id);
      } else {
        entity.squashSpring.impulse(-2.1);
        this.onToppingSplat?.();
      }
    });

    this.world.addBody(body);
    this.entities.push(entity);
    return true;
  }

  public cancelGrab(): void {
    if (this.grabbedMesh) {
      this.scene.remove(this.grabbedMesh);
      this.grabbedMesh = null;
    }
    this.grabbedId = null;
    this.hoveringCustomerFace = false;
    this.dropReticle.visible = false;
  }

  public getGrabbedWorldPos(): THREE.Vector3 | null {
    return this.grabbedMesh ? this.grabbedMesh.position.clone() : null;
  }

  public isGrabbing(): boolean {
    return this.grabbedId !== null;
  }

  private spawnStarBurst(pos: THREE.Vector3): void {
    const colors = [0xffd166, 0xfff8dc, 0xff896b];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(
        this.starGeo,
        new THREE.MeshBasicMaterial({ color: colors[i % colors.length] }),
      );
      m.position.copy(pos);
      this.scene.add(m);
      const ang = (i / 8) * Math.PI * 2;
      this.stars.push({
        mesh: m,
        vel: new THREE.Vector3(
          Math.cos(ang) * (1.0 + Math.random() * 0.7),
          1.3 + Math.random() * 1.0,
          Math.sin(ang) * 0.7 + 0.5,
        ),
        age: 0,
        maxAge: 0.62,
      });
    }
  }

  public getStats(): {
    toppingsOnWaffle: ToppingId[];
    toppingsMissed: number;
    maxStackHeight: number;
  } {
    const onWaffle: ToppingId[] = [];
    let missed = 0;
    let maxH = 0;

    for (const e of this.entities) {
      if (e.stuckOnWaffle) {
        onWaffle.push(e.id);
        maxH = Math.max(maxH, e.mesh.position.y - this.waffleTopY + e.height * 0.5);
      } else {
        const dx = e.mesh.position.x - PLATE_HOME.x;
        const dz = e.mesh.position.z - PLATE_HOME.z;
        const dist = Math.hypot(dx, dz);
        if (this.waffleActive && dist <= this.waffleRadius + 0.14 && e.mesh.position.y >= this.waffleTopY - 0.1) {
          onWaffle.push(e.id);
          maxH = Math.max(maxH, e.mesh.position.y - this.waffleTopY + e.height * 0.5);
        } else {
          missed++;
        }
      }
    }

    return { toppingsOnWaffle: onWaffle, toppingsMissed: missed, maxStackHeight: maxH };
  }

  /** Dramatic Cat disaster: converts stuck waffle toppings, waffle & plate into flying rigid bodies! */
  public flingPlateOffCounter(plateGroup: THREE.Group, waffleMesh: THREE.Object3D | null): void {
    for (const e of this.entities) {
      if (e.body.type === CANNON.Body.STATIC) {
        e.body.type = CANNON.Body.DYNAMIC;
        e.body.mass = TOPPINGS[e.id].mass;
        e.body.updateMassProperties();
      }
      e.stuckOnWaffle = false;
      e.body.wakeUp();
      e.body.velocity.set(
        3.2 + Math.random() * 2.0,
        2.9 + Math.random() * 1.4,
        -0.5 + Math.random() * 1.0,
      );
      e.body.angularVelocity.set(6, 5, -9);
    }

    const pBody = new CANNON.Body({
      mass: 1.4,
      shape: new CANNON.Cylinder(0.42, 0.35, 0.05, 12),
      position: new CANNON.Vec3(plateGroup.position.x, plateGroup.position.y + 0.04, plateGroup.position.z),
      velocity: new CANNON.Vec3(3.4, 2.35, 0.4),
      angularVelocity: new CANNON.Vec3(4, 2, -8),
    });
    this.world.addBody(pBody);
    this.flungExtras.push({ body: pBody, mesh: plateGroup });

    if (waffleMesh) {
      const wBody = new CANNON.Body({
        mass: 0.9,
        shape: new CANNON.Cylinder(this.waffleRadius, this.waffleRadius, 0.11, 12),
        position: new CANNON.Vec3(waffleMesh.position.x, waffleMesh.position.y + 0.08, waffleMesh.position.z),
        velocity: new CANNON.Vec3(3.1, 3.0, 0.2),
        angularVelocity: new CANNON.Vec3(-6, 4, -7),
      });
      this.world.addBody(wBody);
      this.flungExtras.push({ body: wBody, mesh: waffleMesh });
    }
  }

  public shiftWaffleToppings(dx: number, dz: number): void {
    for (const e of this.entities) {
      if (e.stuckOnWaffle) {
        e.body.position.x += dx;
        e.body.position.z += dz;
        e.mesh.position.x += dx;
        e.mesh.position.z += dz;
      }
    }
  }

  /** Called on each customer chomp: spawns crunchy golden waffle crumbs and eats stacked toppings! */
  public consumeWaffleBite(biteCenter: THREE.Vector3, finalBite: boolean): void {
    // Spawn lively golden crumb particles popping out of the bite
    const crumbColors = [0xd99238, 0xf2c86b, 0xb86d22];
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(
        this.starGeo,
        new THREE.MeshBasicMaterial({ color: crumbColors[i % crumbColors.length] }),
      );
      m.position.set(
        biteCenter.x + (Math.random() - 0.5) * 0.18,
        biteCenter.y + 0.12,
        biteCenter.z + (Math.random() - 0.5) * 0.16,
      );
      m.scale.setScalar(0.65);
      this.scene.add(m);
      const ang = Math.random() * Math.PI * 2;
      this.stars.push({
        mesh: m,
        vel: new THREE.Vector3(
          Math.cos(ang) * (0.65 + Math.random() * 0.6),
          1.25 + Math.random() * 0.85,
          Math.sin(ang) * 0.55 + 0.35,
        ),
        age: 0,
        maxAge: 0.52,
      });
    }

    // Munch stuck toppings one-by-one (or finish all remaining on final bite)
    let removed = 0;
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i];
      if (!e.stuckOnWaffle) continue;
      if (finalBite || removed < 1) {
        this.world.removeBody(e.body);
        this.scene.remove(e.mesh);
        this.entities.splice(i, 1);
        removed++;
      } else {
        e.squashSpring.impulse(-2.2);
      }
    }
  }

  public clearAll(): void {
    this.cancelGrab();
    for (const e of this.entities) {
      this.world.removeBody(e.body);
      this.scene.remove(e.mesh);
    }
    this.entities = [];
    for (const fx of this.flungExtras) {
      this.world.removeBody(fx.body);
    }
    this.flungExtras = [];
    this.faceBonks = 0;
    this.towerWobbleAmp = 0;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const clamped = Math.min(dt, 0.05);
    this.accumulator += clamped;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 3) {
      this.world.step(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }

    // Update grabbed topping with spring lag & tactile weight-inertia tilt!
    if (this.grabbedMesh) {
      this.grabSpring.update(dt);
      this.grabbedMesh.position.copy(this.grabSpring.value);
      const vx = this.grabSpring.velocity.x;
      const vz = this.grabSpring.velocity.z;
      this.grabbedMesh.rotation.z = THREE.MathUtils.clamp(-vx * 0.08, -0.45, 0.45);
      this.grabbedMesh.rotation.x = THREE.MathUtils.clamp(vz * 0.07, -0.4, 0.4);
      this.grabbedMesh.rotation.y += dt * 0.85;
    }

    // Decay global stack wobble smoothly
    this.towerWobbleAmp *= Math.exp(-dt * 4.5);

    // Sync physics bodies + squash-and-stretch + live stack wobble!
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i];
      e.age += dt;
      const sq = e.squashSpring.update(dt);
      e.mesh.scale.set(1 - sq * 0.1, 1 + sq * 0.14, 1 - sq * 0.1);

      let wobbleX = 0;
      let wobbleZ = 0;
      if (e.stuckOnWaffle && this.towerWobbleAmp > 0.002) {
        const hFactor = Math.max(0, e.body.position.y - this.waffleTopY);
        wobbleX = Math.sin(this.elapsed * 18 + e.wobblePhase) * this.towerWobbleAmp * (0.2 + hFactor * 1.4);
        wobbleZ = Math.cos(this.elapsed * 16 + e.wobblePhase) * this.towerWobbleAmp * (0.2 + hFactor * 1.4);
      }

      e.mesh.position.set(
        e.body.position.x + wobbleX,
        e.body.position.y,
        e.body.position.z + wobbleZ,
      );
      e.mesh.quaternion.set(
        e.body.quaternion.x,
        e.body.quaternion.y,
        e.body.quaternion.z,
        e.body.quaternion.w,
      );

      if (e.body.position.y < -3.5) {
        this.world.removeBody(e.body);
        this.scene.remove(e.mesh);
        this.entities.splice(i, 1);
      }
    }

    for (const fx of this.flungExtras) {
      fx.mesh.position.set(fx.body.position.x, fx.body.position.y, fx.body.position.z);
      fx.mesh.quaternion.set(
        fx.body.quaternion.x,
        fx.body.quaternion.y,
        fx.body.quaternion.z,
        fx.body.quaternion.w,
      );
    }

    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.scene.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.stars.splice(i, 1);
        continue;
      }
      s.vel.y -= 5.4 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += dt * 7;
      s.mesh.rotation.y += dt * 9;
      s.mesh.scale.setScalar(1 - s.age / s.maxAge);
    }
  }
}
