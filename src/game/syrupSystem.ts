import * as THREE from 'three';
import { SYRUPS } from '../data/catalog';
import type { SyrupId } from '../types';
import { PLATE_HOME } from './scene';

export class SyrupSystem {
  public readonly bottleGroup: THREE.Group;
  public readonly dropsOnWaffle: Record<SyrupId, number> = {
    maple: 0,
    chocolate: 0,
    berry: 0,
  };
  public dropsMissed = 0;

  private readonly scene: THREE.Scene;
  private readonly bottleBodyMat: THREE.MeshStandardMaterial;
  private readonly bottleCapMat: THREE.MeshStandardMaterial;
  private readonly streamMesh: THREE.Mesh;
  private readonly streamMat: THREE.MeshStandardMaterial;
  private readonly dropMeshes: THREE.Mesh[] = [];
  private readonly waffleDropMeshes: THREE.Mesh[] = [];
  private readonly dropGeo = new THREE.SphereGeometry(0.052, 8, 6);

  private activeSyrup: SyrupId | null = null;
  private isSquirting = false;
  private megaNozzle = false;
  private emitTimer = 0;
  private lastDropPoint = new THREE.Vector3();

  public onSquirtTick?: () => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Cute hovering squeeze bottle
    this.bottleGroup = new THREE.Group();
    this.bottleGroup.visible = false;

    this.bottleBodyMat = new THREE.MeshStandardMaterial({
      color: SYRUPS.maple.bottleColor,
      roughness: 0.32,
    });
    this.bottleCapMat = new THREE.MeshStandardMaterial({
      color: SYRUPS.maple.capColor,
      roughness: 0.4,
    });

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.095, 0.28, 16),
      this.bottleBodyMat,
    );
    body.position.y = 0.14;
    body.castShadow = true;
    this.bottleGroup.add(body);

    const shoulder = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 14, 8),
      this.bottleBodyMat,
    );
    shoulder.position.y = 0.28;
    this.bottleGroup.add(shoulder);

    const nozzle = new THREE.Mesh(
      new THREE.ConeGeometry(0.048, 0.12, 12),
      this.bottleCapMat,
    );
    nozzle.position.y = 0.38;
    this.bottleGroup.add(nozzle);

    // Flip bottle upside-down when pouring
    this.bottleGroup.rotation.x = Math.PI - 0.18;

    this.streamMat = new THREE.MeshStandardMaterial({
      color: SYRUPS.maple.color,
      roughness: 0.12,
      metalness: 0.05,
    });
    this.streamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.022, 0.56, 8),
      this.streamMat,
    );
    this.streamMesh.position.set(0, 0.68, 0);
    this.streamMesh.visible = false;
    this.bottleGroup.add(this.streamMesh);

    this.scene.add(this.bottleGroup);
  }

  public setMegaNozzle(enabled: boolean): void {
    this.megaNozzle = enabled;
  }

  public setActiveSyrup(id: SyrupId | null): void {
    this.activeSyrup = id;
    if (!id) {
      this.isSquirting = false;
      this.bottleGroup.visible = false;
      this.streamMesh.visible = false;
      return;
    }
    const def = SYRUPS[id];
    this.bottleBodyMat.color.setHex(def.bottleColor);
    this.bottleCapMat.color.setHex(def.capColor);
    this.streamMat.color.setHex(def.color);
  }

  public beginSquirt(worldPoint: THREE.Vector3, waffleTopY: number, waffleRadius: number): void {
    if (!this.activeSyrup) return;
    this.isSquirting = true;
    this.bottleGroup.visible = true;
    this.streamMesh.visible = true;
    this.moveSquirt(worldPoint, waffleTopY, waffleRadius, true);
  }

  public moveSquirt(
    worldPoint: THREE.Vector3,
    waffleTopY: number,
    waffleRadius: number,
    forceEmit = false,
  ): void {
    if (!this.activeSyrup || !this.isSquirting) return;

    const x = THREE.MathUtils.clamp(worldPoint.x, -1.25, 1.35);
    const z = THREE.MathUtils.clamp(worldPoint.z, -0.5, 1.05);
    this.bottleGroup.position.set(x, waffleTopY + 0.92, z);

    const dx = x - PLATE_HOME.x;
    const dz = z - PLATE_HOME.z;
    const dist = Math.hypot(dx, dz);
    const onWaffle = dist <= waffleRadius + 0.05;

    const moved = this.lastDropPoint.distanceTo(new THREE.Vector3(x, 0, z));
    if (forceEmit || moved > 0.048 || this.emitTimer > 0.075) {
      this.emitDrop(x, z, onWaffle ? waffleTopY + 0.008 : 0.012, onWaffle);
      this.lastDropPoint.set(x, 0, z);
      this.emitTimer = 0;
    }
  }

  public endSquirt(): void {
    this.isSquirting = false;
    this.bottleGroup.visible = false;
    this.streamMesh.visible = false;
  }

  private emitDrop(x: number, z: number, y: number, onWaffle: boolean): void {
    if (!this.activeSyrup) return;
    const def = SYRUPS[this.activeSyrup];
    const mat = new THREE.MeshStandardMaterial({
      color: def.color,
      roughness: 0.14,
      metalness: 0.08,
    });
    const m = new THREE.Mesh(this.dropGeo, mat);
    const scaleXZ = this.megaNozzle ? 1.25 : 0.96;
    m.scale.set(scaleXZ, 0.34, scaleXZ);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    this.scene.add(m);
    this.dropMeshes.push(m);

    if (onWaffle) {
      this.waffleDropMeshes.push(m);
      this.dropsOnWaffle[this.activeSyrup] += 1;
    } else {
      this.dropsMissed += 1;
    }
    this.onSquirtTick?.();
  }

  public getWaffleDropMeshes(): THREE.Mesh[] {
    return this.waffleDropMeshes;
  }

  public shiftWaffleDrops(deltaX: number, deltaZ: number): void {
    for (const m of this.waffleDropMeshes) {
      m.position.x += deltaX;
      m.position.z += deltaZ;
    }
  }

  public clearAll(): void {
    for (const m of this.dropMeshes) {
      this.scene.remove(m);
      (m.material as THREE.Material).dispose();
    }
    this.dropMeshes.length = 0;
    this.waffleDropMeshes.length = 0;
    this.dropsOnWaffle.maple = 0;
    this.dropsOnWaffle.chocolate = 0;
    this.dropsOnWaffle.berry = 0;
    this.dropsMissed = 0;
    this.endSquirt();
  }

  public update(dt: number): void {
    if (this.isSquirting) {
      this.emitTimer += dt;
      const pulse = 1 + Math.sin(performance.now() * 0.03) * 0.08;
      this.streamMesh.scale.set(pulse, 1, pulse);
    }
  }
}
