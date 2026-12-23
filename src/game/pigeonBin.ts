import * as THREE from 'three';
import { HATCH_HOME } from './scene';
import { SpringValue } from './springs';
import { createScrapsPlaqueTexture } from './textures';

/**
 * Flush brass-rimmed wooden countertop "SCRAPS" trapdoor hatch at HATCH_HOME (-1.08, 0, -0.32).
 * Zero clipping with the iron or counter! Swings open with a spring when tapped or when a
 * ruined waffle is dragged over it, letting the cheeky pigeon pop up and gobble scraps!
 */
export class UnderCounterPigeon {
  public readonly group: THREE.Group;
  public readonly hitMesh: THREE.Mesh;

  private readonly lidPivot: THREE.Group;
  private readonly pigeonMesh: THREE.Group;
  private readonly wingL: THREE.Mesh;
  private readonly wingR: THREE.Mesh;
  private readonly scene: THREE.Scene;
  private readonly lidSpring = new SpringValue(0, 190, 15);

  private active = false;
  private timer = 0;
  private cleared = false;
  private onClearCb?: () => void;
  private crumbs: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; age: number }> = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.position.copy(HATCH_HOME);
    this.scene.add(this.group);

    const brassMat = new THREE.MeshStandardMaterial({
      color: '#CCA04E',
      metalness: 0.76,
      roughness: 0.26,
    });
    const darkHoleMat = new THREE.MeshBasicMaterial({ color: '#241912' });

    // Flush recessed brass frame bezel sitting neatly at y = 0.008
    const rim = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.016, 0.34), brassMat);
    rim.position.y = 0.008;
    rim.receiveShadow = true;
    this.group.add(rim);

    // Dark chute interior underneath hatch lid
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.26), darkHoleMat);
    hole.rotation.x = -Math.PI / 2;
    hole.position.y = 0.017;
    this.group.add(hole);

    // Hinged brass & walnut trapdoor lid with engraved "SCRAPS" plaque
    this.lidPivot = new THREE.Group();
    this.lidPivot.position.set(0, 0.02, -0.15);
    this.group.add(this.lidPivot);

    const door = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 0.018, 0.27),
      new THREE.MeshStandardMaterial({ color: '#7D5435', roughness: 0.65 }),
    );
    door.position.set(0, 0, 0.145);
    door.castShadow = true;
    this.lidPivot.add(door);

    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.105),
      new THREE.MeshStandardMaterial({
        map: createScrapsPlaqueTexture(),
        metalness: 0.55,
        roughness: 0.32,
      }),
    );
    plaque.rotation.x = -Math.PI / 2;
    plaque.position.set(0, 0.011, 0.145);
    this.lidPivot.add(plaque);

    const pullRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.007, 6, 12), brassMat);
    pullRing.rotation.x = Math.PI / 2;
    pullRing.position.set(0, 0.012, 0.245);
    this.lidPivot.add(pullRing);

    // Cheeky sculpted pigeon hidden below the hatch until summoned!
    this.pigeonMesh = new THREE.Group();
    this.pigeonMesh.position.set(0, -0.42, 0);
    this.pigeonMesh.visible = false;
    this.group.add(this.pigeonMesh);

    const greyMat = new THREE.MeshStandardMaterial({ color: '#838C98', roughness: 0.72 });
    const tealMat = new THREE.MeshPhysicalMaterial({
      color: '#4F9E80',
      roughness: 0.32,
      clearcoat: 0.45,
    });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), greyMat);
    body.scale.set(0.95, 1.08, 1.0);
    body.position.y = 0.13;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.13, 12), tealMat);
    neck.position.y = 0.27;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), greyMat);
    head.position.y = 0.36;
    const beak = new THREE.Mesh(
      new THREE.ConeGeometry(0.032, 0.085, 8),
      new THREE.MeshStandardMaterial({ color: '#3B342E' }),
    );
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.35, 0.11);

    const eyeGeo = new THREE.SphereGeometry(0.022, 8, 6);
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#F59F3D' });
    const eL = new THREE.Mesh(eyeGeo, eyeMat);
    eL.position.set(-0.055, 0.38, 0.068);
    const eR = eL.clone();
    eR.position.x = 0.055;
    this.pigeonMesh.add(body, neck, head, beak, eL, eR);

    const wingGeo = new THREE.SphereGeometry(0.095, 10, 8);
    this.wingL = new THREE.Mesh(wingGeo, greyMat);
    this.wingL.scale.set(0.35, 0.78, 1.15);
    this.wingL.position.set(-0.135, 0.15, 0);
    this.wingR = this.wingL.clone();
    this.wingR.position.x = 0.135;
    this.pigeonMesh.add(this.wingL, this.wingR);

    this.hitMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.32, 0.44),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.hitMesh.position.y = 0.14;
    this.hitMesh.userData = { role: 'pigeon' };
    this.group.add(this.hitMesh);
  }

  public gobbleTrash(onClear: () => void): void {
    if (this.active) return;
    this.active = true;
    this.timer = 0;
    this.cleared = false;
    this.onClearCb = onClear;
    this.pigeonMesh.visible = true;
    this.lidSpring.target = -1.75; // Flip hatch open!
  }

  private spawnCrumbs(): void {
    const geo = new THREE.BoxGeometry(0.04, 0.04, 0.04);
    const mat = new THREE.MeshStandardMaterial({ color: '#C8924C', roughness: 0.8 });
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(
        this.group.position.x + (Math.random() - 0.5) * 0.24,
        0.34,
        this.group.position.z + (Math.random() - 0.5) * 0.2,
      );
      this.scene.add(m);
      this.crumbs.push({
        mesh: m,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 1.4,
          1.35 + Math.random() * 0.9,
          (Math.random() - 0.5) * 1.0,
        ),
        age: 0,
      });
    }
  }

  public update(dt: number): void {
    this.lidPivot.rotation.x = this.lidSpring.update(dt);

    if (this.active) {
      this.timer += dt;
      if (this.timer < 0.24) {
        const t = this.timer / 0.24;
        this.pigeonMesh.position.y = THREE.MathUtils.lerp(-0.42, 0.02, t);
      } else if (this.timer < 0.82) {
        this.pigeonMesh.position.y = 0.02 + Math.sin(this.timer * 34) * 0.035;
        this.pigeonMesh.rotation.x = Math.sin(this.timer * 30) * 0.25;
        if (!this.cleared) {
          this.cleared = true;
          this.spawnCrumbs();
          this.onClearCb?.();
        }
      } else if (this.timer < 1.08) {
        const t = (this.timer - 0.82) / 0.26;
        this.pigeonMesh.position.y = THREE.MathUtils.lerp(0.02, -0.42, t);
        this.pigeonMesh.rotation.x = 0;
        this.lidSpring.target = 0;
      } else {
        this.active = false;
        this.pigeonMesh.visible = false;
        this.pigeonMesh.position.y = -0.42;
      }

      const flap = Math.sin(this.timer * 42) * 0.65;
      this.wingL.rotation.z = flap;
      this.wingR.rotation.z = -flap;
    }

    for (let i = this.crumbs.length - 1; i >= 0; i--) {
      const c = this.crumbs[i];
      c.age += dt;
      if (c.age > 0.65) {
        this.scene.remove(c.mesh);
        this.crumbs.splice(i, 1);
        continue;
      }
      c.vel.y -= 6.5 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += dt * 8;
      c.mesh.scale.setScalar(1 - c.age / 0.65);
    }
  }
}
