import * as THREE from 'three';
import { createScrapsSignTexture } from './textures';

export class UnderCounterPigeon {
  public readonly group: THREE.Group;
  public readonly hitMesh: THREE.Mesh;

  private readonly pigeonMesh: THREE.Group;
  private readonly wingL: THREE.Mesh;
  private readonly wingR: THREE.Mesh;
  private readonly scene: THREE.Scene;
  private active = false;
  private timer = 0;
  private cleared = false;
  private onClearCb?: () => void;
  private crumbs: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; age: number }> = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.position.set(-0.62, 0.0, 0.86);
    this.scene.add(this.group);

    // Cute wooden cutout box label "SCRAPS" sitting on front-left counter edge
    const signTex = createScrapsSignTexture();
    const binBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.18, 0.28),
      new THREE.MeshStandardMaterial({ color: '#6E4C34', roughness: 0.8 }),
    );
    binBox.position.y = -0.02;
    binBox.castShadow = true;
    this.group.add(binBox);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.36, 0.14),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    sign.position.set(0, 0.028, 0.145);
    this.group.add(sign);

    // Hidden cheeky pigeon that pops up to devour ruined waffles!
    this.pigeonMesh = new THREE.Group();
    this.pigeonMesh.position.set(0, -0.35, 0);
    this.group.add(this.pigeonMesh);

    const greyMat = new THREE.MeshStandardMaterial({ color: '#838C98', roughness: 0.72 });
    const tealMat = new THREE.MeshStandardMaterial({ color: '#5DA686', roughness: 0.5 });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), greyMat);
    body.scale.set(0.95, 1.1, 1.0);
    body.position.y = 0.14;
    this.pigeonMesh.add(body);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.14, 10), tealMat);
    neck.position.y = 0.29;
    this.pigeonMesh.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), greyMat);
    head.position.y = 0.39;
    this.pigeonMesh.add(head);

    const beak = new THREE.Mesh(
      new THREE.ConeGeometry(0.036, 0.09, 6),
      new THREE.MeshStandardMaterial({ color: '#3E3A37' }),
    );
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.38, 0.12);
    this.pigeonMesh.add(beak);

    const eyeGeo = new THREE.SphereGeometry(0.022, 6, 6);
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#F29F3D' });
    const eL = new THREE.Mesh(eyeGeo, eyeMat);
    eL.position.set(-0.06, 0.41, 0.075);
    const eR = eL.clone();
    eR.position.x = 0.06;
    this.pigeonMesh.add(eL, eR);

    const wingGeo = new THREE.SphereGeometry(0.1, 8, 6);
    this.wingL = new THREE.Mesh(wingGeo, greyMat);
    this.wingL.scale.set(0.35, 0.8, 1.15);
    this.wingL.position.set(-0.15, 0.16, 0);
    this.wingR = this.wingL.clone();
    this.wingR.position.x = 0.15;
    this.pigeonMesh.add(this.wingL, this.wingR);

    this.hitMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.45, 0.42),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.hitMesh.position.y = 0.12;
    this.hitMesh.userData.role = 'pigeon';
    this.group.add(this.hitMesh);
  }

  public gobbleTrash(onClear: () => void): void {
    if (this.active) return;
    this.active = true;
    this.timer = 0;
    this.cleared = false;
    this.onClearCb = onClear;
  }

  private spawnCrumbs(): void {
    const geo = new THREE.BoxGeometry(0.045, 0.045, 0.045);
    const mat = new THREE.MeshStandardMaterial({ color: '#C8924C', roughness: 0.8 });
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(
        this.group.position.x + (Math.random() - 0.5) * 0.25,
        0.35,
        this.group.position.z + (Math.random() - 0.5) * 0.2,
      );
      this.scene.add(m);
      this.crumbs.push({
        mesh: m,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 1.4,
          1.3 + Math.random() * 0.9,
          (Math.random() - 0.5) * 1.1,
        ),
        age: 0,
      });
    }
  }

  public update(dt: number): void {
    if (this.active) {
      this.timer += dt;
      if (this.timer < 0.26) {
        const t = this.timer / 0.26;
        this.pigeonMesh.position.y = THREE.MathUtils.lerp(-0.38, 0.04, t);
      } else if (this.timer < 0.82) {
        this.pigeonMesh.position.y = 0.04 + Math.sin(this.timer * 34) * 0.035;
        this.pigeonMesh.rotation.x = Math.sin(this.timer * 30) * 0.25;
        if (!this.cleared) {
          this.cleared = true;
          this.spawnCrumbs();
          this.onClearCb?.();
        }
      } else if (this.timer < 1.1) {
        const t = (this.timer - 0.82) / 0.28;
        this.pigeonMesh.position.y = THREE.MathUtils.lerp(0.04, -0.38, t);
        this.pigeonMesh.rotation.x = 0;
      } else {
        this.active = false;
        this.pigeonMesh.position.y = -0.38;
        this.pigeonMesh.rotation.set(0, 0, 0);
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
