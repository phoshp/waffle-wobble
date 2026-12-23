import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { TOPPINGS } from '../data/catalog';
import type { ToppingId } from '../types';
import { PLATE_HOME } from './scene';

const GRAVITY = -14;
const FIXED_DT = 1 / 60;
const ARC_DOT_COUNT = 12;
const LAUNCH_ORIGIN = new THREE.Vector3(0.2, 0.56, 1.72);

interface ToppingEntity {
  id: ToppingId;
  body: CANNON.Body;
  mesh: THREE.Group;
  radius: number;
  height: number;
  countedLanding: boolean;
  hitPlayed: boolean;
  onWaffle: boolean;
  age: number;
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
  private starGeo = new THREE.OctahedronGeometry(0.048, 0);

  // Aim preview
  private readonly arcDots: THREE.Mesh[] = [];
  private readonly heldGroup: THREE.Group;
  private heldMesh: THREE.Group | null = null;
  private heldId: ToppingId | null = null;
  private isAiming = false;
  private aimVelocity = new THREE.Vector3(0.2, 3.3, -2.6);

  // Dynamic customer face collider sphere
  private customerHeadCenter = new THREE.Vector3(0, 1.38, -1.16);
  private customerHeadRadius = 0.44;
  private customerActive = false;

  // Dynamic waffle info
  private waffleTopY = PLATE_HOME.y + 0.14;
  private waffleRadius = 0.34;
  private waffleActive = false;

  private accumulator = 0;

  public onToppingWhoosh?: () => void;
  public onToppingBounce?: (onWaffle: boolean) => void;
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
      friction: 0.72,
      restitution: 0.28,
    });
    this.toppingSelfMat = new CANNON.ContactMaterial(this.toppingMat, this.toppingMat, {
      friction: 0.85,
      restitution: 0.18,
    });
    this.world.addContactMaterial(this.contactMat);
    this.world.addContactMaterial(this.toppingSelfMat);

    // Countertop static slab (top at y = 0)
    const counterBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Box(new CANNON.Vec3(2.4, 0.2, 1.25)),
      position: new CANNON.Vec3(0, -0.2, 0.1),
      material: this.counterMat,
    });
    this.world.addBody(counterBody);

    // Plate static cylinder collider
    this.plateBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Cylinder(0.45, 0.38, 0.06, 16),
      position: new CANNON.Vec3(PLATE_HOME.x, PLATE_HOME.y - 0.002, PLATE_HOME.z),
      material: this.counterMat,
    });
    this.world.addBody(this.plateBody);

    // Waffle cylinder collider (enabled once waffle lands on plate)
    this.waffleBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      shape: new CANNON.Cylinder(0.34, 0.34, 0.12, 16),
      position: new CANNON.Vec3(PLATE_HOME.x, -10, PLATE_HOME.z), // parked underground until active
      material: this.counterMat,
    });
    this.world.addBody(this.waffleBody);

    // Held topping preview group at bottom center
    this.heldGroup = new THREE.Group();
    this.heldGroup.position.copy(LAUNCH_ORIGIN);
    this.heldGroup.visible = false;
    this.scene.add(this.heldGroup);

    // Soft glowing cream parabolic trajectory dots
    const dotGeo = new THREE.SphereGeometry(0.036, 8, 6);
    for (let i = 0; i < ARC_DOT_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#FFF9EC',
        transparent: true,
        opacity: 0.9 - (i / ARC_DOT_COUNT) * 0.55,
      });
      const dot = new THREE.Mesh(dotGeo, mat);
      dot.visible = false;
      this.scene.add(dot);
      this.arcDots.push(dot);
    }
  }

  public setStickyPlate(enabled: boolean): void {
    this.contactMat.friction = enabled ? 1.15 : 0.72;
    this.contactMat.restitution = enabled ? 0.1 : 0.28;
    this.toppingSelfMat.friction = enabled ? 1.25 : 0.85;
    this.toppingSelfMat.restitution = enabled ? 0.08 : 0.18;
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

  public setCustomerHead(active: boolean, center: THREE.Vector3, radius = 0.44): void {
    this.customerActive = active;
    this.customerHeadCenter.copy(center);
    this.customerHeadRadius = radius;
  }

  public setHeldTopping(id: ToppingId | null): void {
    if (this.heldMesh) {
      this.heldGroup.remove(this.heldMesh);
      this.heldMesh = null;
    }
    this.heldId = id;
    if (!id) {
      this.heldGroup.visible = false;
      this.hideArc();
      this.isAiming = false;
      return;
    }
    this.heldMesh = this.createToppingMesh(id);
    this.heldMesh.scale.setScalar(1.2);
    this.heldGroup.add(this.heldMesh);
    this.heldGroup.position.copy(LAUNCH_ORIGIN);
    this.heldGroup.visible = true;
  }

  public createToppingMesh(id: ToppingId): THREE.Group {
    const def = TOPPINGS[id];
    const g = new THREE.Group();

    switch (id) {
      case 'butter': {
        const pat = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.08, 0.18),
          new THREE.MeshStandardMaterial({ color: def.primaryColor, roughness: 0.35 }),
        );
        pat.castShadow = true;
        pat.receiveShadow = true;
        g.add(pat);
        break;
      }
      case 'strawberry': {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(0.11, 0.18, 12),
          new THREE.MeshStandardMaterial({ color: def.primaryColor, roughness: 0.42 }),
        );
        cone.rotation.x = Math.PI;
        cone.castShadow = true;
        g.add(cone);
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.04, 0.03, 7),
          new THREE.MeshStandardMaterial({ color: def.accentColor, roughness: 0.65 }),
        );
        cap.position.y = 0.095;
        g.add(cap);
        break;
      }
      case 'whipped_cream': {
        const creamMat = new THREE.MeshStandardMaterial({ color: def.primaryColor, roughness: 0.65 });
        const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), creamMat);
        b1.scale.set(1.1, 0.65, 1.1);
        b1.position.y = -0.02;
        b1.castShadow = true;
        const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), creamMat);
        b2.position.y = 0.05;
        const b3 = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.09, 8), creamMat);
        b3.position.y = 0.12;
        g.add(b1, b2, b3);
        break;
      }
      case 'blueberry': {
        const berry = new THREE.Mesh(
          new THREE.SphereGeometry(0.095, 12, 10),
          new THREE.MeshStandardMaterial({ color: def.primaryColor, roughness: 0.36 }),
        );
        berry.scale.set(1, 0.85, 1);
        berry.castShadow = true;
        g.add(berry);
        const crown = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.04, 0.02, 6),
          new THREE.MeshStandardMaterial({ color: def.accentColor }),
        );
        crown.position.y = 0.08;
        g.add(crown);
        break;
      }
      case 'banana': {
        const slice = new THREE.Mesh(
          new THREE.CylinderGeometry(0.13, 0.13, 0.06, 16),
          new THREE.MeshStandardMaterial({ color: def.primaryColor, roughness: 0.55 }),
        );
        slice.castShadow = true;
        const peel = new THREE.Mesh(
          new THREE.TorusGeometry(0.13, 0.015, 6, 16),
          new THREE.MeshStandardMaterial({ color: def.accentColor, roughness: 0.6 }),
        );
        peel.rotation.x = Math.PI / 2;
        g.add(slice, peel);
        break;
      }
      case 'ice_cream': {
        const scoop = new THREE.Mesh(
          new THREE.SphereGeometry(0.16, 16, 12),
          new THREE.MeshStandardMaterial({ color: def.primaryColor, roughness: 0.62 }),
        );
        scoop.position.y = 0.02;
        scoop.castShadow = true;
        const rim = new THREE.Mesh(
          new THREE.TorusGeometry(0.13, 0.04, 8, 14),
          new THREE.MeshStandardMaterial({ color: def.accentColor, roughness: 0.65 }),
        );
        rim.rotation.x = Math.PI / 2;
        rim.position.y = -0.04;
        g.add(scoop, rim);
        break;
      }
      case 'fried_egg': {
        const white = new THREE.Mesh(
          new THREE.CylinderGeometry(0.17, 0.18, 0.038, 16),
          new THREE.MeshStandardMaterial({ color: def.primaryColor, roughness: 0.45 }),
        );
        white.scale.set(1.12, 1, 0.92);
        white.castShadow = true;
        const yolk = new THREE.Mesh(
          new THREE.SphereGeometry(0.075, 12, 10),
          new THREE.MeshStandardMaterial({ color: def.accentColor, roughness: 0.18 }),
        );
        yolk.scale.set(1, 0.65, 1);
        yolk.position.set(0.02, 0.03, 0);
        g.add(white, yolk);
        break;
      }
      case 'cheese_wedge': {
        const shape = new THREE.Shape();
        shape.moveTo(-0.14, -0.1);
        shape.lineTo(0.15, -0.04);
        shape.lineTo(-0.08, 0.14);
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false });
        geo.center();
        const wedge = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({ color: def.primaryColor, roughness: 0.5 }),
        );
        wedge.rotation.x = Math.PI / 2;
        wedge.castShadow = true;
        g.add(wedge);
        break;
      }
      case 'mystery_sprinkles': {
        const colors = [0xff89b5, 0x7fd8be, 0xffd166, 0xa29bfe];
        for (let i = 0; i < 6; i++) {
          const sp = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.03, 0.08, 4, 6),
            new THREE.MeshStandardMaterial({
              color: colors[i % colors.length],
              emissive: colors[i % colors.length],
              emissiveIntensity: 0.2,
              roughness: 0.25,
            }),
          );
          const a = (i / 6) * Math.PI * 2;
          sp.position.set(Math.cos(a) * 0.065, ((i % 2) - 0.5) * 0.03, Math.sin(a) * 0.065);
          sp.rotation.set(a, a * 0.7, 0.9);
          sp.castShadow = true;
          g.add(sp);
        }
        break;
      }
    }

    return g;
  }

  public beginAim(): void {
    if (!this.heldId) return;
    this.isAiming = true;
    this.updateAim(0, -85);
  }

  public updateAim(dragDx: number, dragDy: number): void {
    if (!this.isAiming || !this.heldId) return;

    const upward = Math.max(0, -dragDy);
    const strength = THREE.MathUtils.clamp(upward / 215, 0.06, 1.32);

    // Comfortable rightward default toward plate; horizontal drag steers cleanly between customer & plate
    const vx = THREE.MathUtils.clamp(dragDx / 86 + 0.36, -2.5, 2.7);
    const vz = THREE.MathUtils.lerp(-1.15, -4.45, strength);
    const vy = THREE.MathUtils.lerp(2.05, 5.25, strength);

    this.aimVelocity.set(vx, vy, vz);
    this.heldGroup.position.set(
      LAUNCH_ORIGIN.x + THREE.MathUtils.clamp(dragDx * 0.0022, -0.35, 0.35),
      LAUNCH_ORIGIN.y - Math.min(upward * 0.0005, 0.08),
      LAUNCH_ORIGIN.z,
    );

    const p0 = this.heldGroup.position;
    for (let i = 0; i < ARC_DOT_COUNT; i++) {
      const t = (i + 1) * 0.065;
      const x = p0.x + this.aimVelocity.x * t;
      const y = p0.y + this.aimVelocity.y * t + 0.5 * GRAVITY * t * t;
      const z = p0.z + this.aimVelocity.z * t;
      this.arcDots[i].position.set(x, y, z);
      this.arcDots[i].visible = y > 0.02;
    }
  }

  public releaseThrow(): boolean {
    if (!this.isAiming || !this.heldId) return false;
    this.isAiming = false;
    this.hideArc();

    const id = this.heldId;
    const def = TOPPINGS[id];
    const startPos = this.heldGroup.position.clone();

    const mesh = this.createToppingMesh(id);
    mesh.position.copy(startPos);
    this.scene.add(mesh);

    const shape =
      id === 'butter' || id === 'cheese_wedge'
        ? new CANNON.Box(new CANNON.Vec3(def.radius * 0.72, def.height * 0.52, def.radius * 0.72))
        : new CANNON.Cylinder(def.radius * 0.85, def.radius * 0.85, def.height, 10);

    const body = new CANNON.Body({
      mass: def.mass,
      shape,
      position: new CANNON.Vec3(startPos.x, startPos.y, startPos.z),
      velocity: new CANNON.Vec3(this.aimVelocity.x, this.aimVelocity.y, this.aimVelocity.z),
      angularVelocity: new CANNON.Vec3(
        (Math.random() - 0.5) * 7,
        (Math.random() - 0.5) * 5,
        (Math.random() - 0.5) * 7,
      ),
      material: this.toppingMat,
      linearDamping: 0.14,
      angularDamping: 0.32,
      sleepSpeedLimit: 0.18,
      sleepTimeLimit: 0.5,
    });

    const entity: ToppingEntity = {
      id,
      body,
      mesh,
      radius: def.radius,
      height: def.height,
      countedLanding: false,
      hitPlayed: false,
      onWaffle: false,
      age: 0,
    };

    body.addEventListener('collide', () => {
      if (!entity.hitPlayed && entity.age > 0.08) {
        entity.hitPlayed = true;
        const dist = Math.hypot(body.position.x - PLATE_HOME.x, body.position.z - PLATE_HOME.z);
        const landedOnWaffle =
          this.waffleActive && dist <= this.waffleRadius + 0.14 && body.position.y >= this.waffleTopY - 0.08;
        if (landedOnWaffle) {
          this.onToppingBounce?.(true);
        } else {
          this.onToppingSplat?.();
        }
      }
    });

    this.world.addBody(body);
    this.entities.push(entity);
    this.onToppingWhoosh?.();

    // Reset held topping visual back to ready position
    this.heldGroup.position.copy(LAUNCH_ORIGIN);
    return true;
  }

  public cancelAim(): void {
    this.isAiming = false;
    this.hideArc();
    this.heldGroup.position.copy(LAUNCH_ORIGIN);
  }

  private hideArc(): void {
    for (const d of this.arcDots) {
      d.visible = false;
    }
  }

  private spawnStarBurst(pos: THREE.Vector3): void {
    const colors = [0xffd166, 0xfff8dc, 0xff896b];
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(
        this.starGeo,
        new THREE.MeshBasicMaterial({ color: colors[i % colors.length] }),
      );
      m.position.copy(pos);
      this.scene.add(m);
      const ang = (i / 7) * Math.PI * 2;
      this.stars.push({
        mesh: m,
        vel: new THREE.Vector3(
          Math.cos(ang) * (1.1 + Math.random() * 0.8),
          1.4 + Math.random() * 1.1,
          Math.sin(ang) * 0.8 + 0.6,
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
      const dx = e.mesh.position.x - PLATE_HOME.x;
      const dz = e.mesh.position.z - PLATE_HOME.z;
      const dist = Math.hypot(dx, dz);
      const isOn =
        this.waffleActive &&
        dist <= this.waffleRadius + 0.16 &&
        e.mesh.position.y >= this.waffleTopY - 0.1 &&
        e.mesh.position.y < 1.8;

      if (isOn) {
        onWaffle.push(e.id);
        maxH = Math.max(maxH, e.mesh.position.y - this.waffleTopY + e.height * 0.5);
      } else {
        missed++;
      }
    }

    return { toppingsOnWaffle: onWaffle, toppingsMissed: missed, maxStackHeight: maxH };
  }

  /** Dramatic Cat reaction: flings the served plate, waffle & toppings sideways! */
  public flingPlateOffCounter(plateGroup: THREE.Group, waffleMesh: THREE.Object3D | null): void {
    // Launch all active toppings wildly sideways
    for (const e of this.entities) {
      e.body.wakeUp();
      e.body.velocity.set(
        3.2 + Math.random() * 2.2,
        2.8 + Math.random() * 1.5,
        -0.6 + Math.random() * 1.2,
      );
      e.body.angularVelocity.set(6, 5, -9);
    }

    // Launch plate as a flying rigid body
    const pBody = new CANNON.Body({
      mass: 1.4,
      shape: new CANNON.Cylinder(0.45, 0.35, 0.06, 12),
      position: new CANNON.Vec3(plateGroup.position.x, plateGroup.position.y + 0.04, plateGroup.position.z),
      velocity: new CANNON.Vec3(3.4, 2.35, 0.4),
      angularVelocity: new CANNON.Vec3(4, 2, -8),
    });
    this.world.addBody(pBody);
    this.flungExtras.push({ body: pBody, mesh: plateGroup });

    if (waffleMesh) {
      const wBody = new CANNON.Body({
        mass: 0.9,
        shape: new CANNON.Cylinder(this.waffleRadius, this.waffleRadius, 0.12, 12),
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
      const d = Math.hypot(e.body.position.x - PLATE_HOME.x, e.body.position.z - PLATE_HOME.z);
      if (d <= this.waffleRadius + 0.18 && e.body.position.y >= this.waffleTopY - 0.1) {
        e.body.position.x += dx;
        e.body.position.z += dz;
        e.mesh.position.x += dx;
        e.mesh.position.z += dz;
      }
    }
  }

  public clearAll(): void {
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
  }

  public update(dt: number): void {
    const clamped = Math.min(dt, 0.05);
    this.accumulator += clamped;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 3) {
      this.world.step(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }

    // Gentle hover bob on held topping
    if (this.heldGroup.visible && !this.isAiming && this.heldMesh) {
      this.heldMesh.rotation.y += dt * 1.1;
    }

    // Sync toppings + check face-bonk sphere
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i];
      e.age += dt;
      e.mesh.position.set(e.body.position.x, e.body.position.y, e.body.position.z);
      e.mesh.quaternion.set(
        e.body.quaternion.x,
        e.body.quaternion.y,
        e.body.quaternion.z,
        e.body.quaternion.w,
      );

      // Face-bonk detection while topping is airborne!
      if (this.customerActive && e.age < 1.8 && e.body.velocity.z < -0.6) {
        const distToHead = e.mesh.position.distanceTo(this.customerHeadCenter);
        if (distToHead <= this.customerHeadRadius + e.radius * 0.65) {
          this.faceBonks += 1;
          const hitPos = e.mesh.position.clone();
          this.world.removeBody(e.body);
          this.scene.remove(e.mesh);
          this.entities.splice(i, 1);
          this.spawnStarBurst(hitPos);
          this.onFaceBonk?.(e.id, e.mesh, hitPos);
          continue;
        }
      }

      // Cull anything that fell way off counter
      if (e.body.position.y < -3.5) {
        this.world.removeBody(e.body);
        this.scene.remove(e.mesh);
        this.entities.splice(i, 1);
      }
    }

    // Sync flung plate/waffle during Cat disaster
    for (const fx of this.flungExtras) {
      fx.mesh.position.set(fx.body.position.x, fx.body.position.y, fx.body.position.z);
      fx.mesh.quaternion.set(
        fx.body.quaternion.x,
        fx.body.quaternion.y,
        fx.body.quaternion.z,
        fx.body.quaternion.w,
      );
    }

    // Update cartoon bonk stars
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.scene.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.stars.splice(i, 1);
        continue;
      }
      s.vel.y -= 5.2 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += dt * 7;
      s.mesh.rotation.y += dt * 9;
      s.mesh.scale.setScalar(1 - s.age / s.maxAge);
    }
  }
}
