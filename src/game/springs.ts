import * as THREE from 'three';

/**
 * Damped harmonic 1D spring for juicy squash-and-stretch, lid bounces,
 * temperature needle sweeps, and tactile wobble impulses.
 */
export class SpringValue {
  public value: number;
  public target: number;
  public velocity = 0;

  constructor(initial: number, public stiffness = 180, public damping = 16) {
    this.value = initial;
    this.target = initial;
  }

  public impulse(deltaVel: number): void {
    this.velocity += deltaVel;
  }

  public snap(v: number): void {
    this.value = v;
    this.target = v;
    this.velocity = 0;
  }

  public update(dt: number): number {
    const step = Math.min(dt, 0.033);
    const force = (this.target - this.value) * this.stiffness;
    this.velocity += (force - this.velocity * this.damping) * step;
    this.value += this.velocity * step;
    return this.value;
  }
}

/**
 * Damped 3D spring for physical tool grabs, coaster returns, and weight inertia.
 */
export class SpringVec3 {
  public readonly value: THREE.Vector3;
  public readonly target: THREE.Vector3;
  public readonly velocity = new THREE.Vector3();

  constructor(initial: THREE.Vector3, public stiffness = 210, public damping = 20) {
    this.value = initial.clone();
    this.target = initial.clone();
  }

  public snap(v: THREE.Vector3): void {
    this.value.copy(v);
    this.target.copy(v);
    this.velocity.set(0, 0, 0);
  }

  public update(dt: number): THREE.Vector3 {
    const step = Math.min(dt, 0.033);
    const fx = (this.target.x - this.value.x) * this.stiffness;
    const fy = (this.target.y - this.value.y) * this.stiffness;
    const fz = (this.target.z - this.value.z) * this.stiffness;

    this.velocity.x += (fx - this.velocity.x * this.damping) * step;
    this.velocity.y += (fy - this.velocity.y * this.damping) * step;
    this.velocity.z += (fz - this.velocity.z * this.damping) * step;

    this.value.addScaledVector(this.velocity, step);
    return this.value;
  }
}
