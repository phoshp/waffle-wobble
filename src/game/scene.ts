import * as THREE from 'three';
import type { CameraMode, DecorId } from '../types';
import {
  createAwningTexture,
  createPlatePatternTexture,
  createTileWallTexture,
  createWoodCounterTexture,
} from './textures';

export const PLATE_HOME = new THREE.Vector3(0.4, 0.045, 0.28);
export const BELL_HOME = new THREE.Vector3(0.84, 0.0, 0.7);
export const IRON_HOME = new THREE.Vector3(-0.46, 0.0, 0.24);
export const CUSTOMER_HOME = new THREE.Vector3(0.0, -0.28, -1.16);

interface CameraPose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
}

const CAMERA_POSES: Record<CameraMode, CameraPose> = {
  overview: {
    pos: new THREE.Vector3(0.0, 2.75, 4.78),
    target: new THREE.Vector3(0.0, 0.62, -0.18),
  },
  iron: {
    pos: new THREE.Vector3(-0.08, 2.52, 4.32),
    target: new THREE.Vector3(-0.06, 0.56, -0.12),
  },
  plate: {
    pos: new THREE.Vector3(0.08, 2.68, 4.22),
    target: new THREE.Vector3(0.06, 0.5, -0.16),
  },
  reaction: {
    pos: new THREE.Vector3(0.0, 1.88, 3.25),
    target: new THREE.Vector3(0.0, 1.08, -1.05),
  },
};

export class CafeScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly plateGroup: THREE.Group;
  public readonly bellGroup: THREE.Group;
  public readonly bellHitMesh: THREE.Mesh;
  public readonly counterMesh: THREE.Mesh;
  public readonly decorGroups: Record<DecorId, THREE.Group>;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly pendantLight: THREE.PointLight;
  private readonly fairyLight: THREE.PointLight;
  private readonly skyMat: THREE.MeshBasicMaterial;
  private readonly sunbeamMat: THREE.MeshBasicMaterial;
  private readonly clouds: THREE.Group[] = [];
  private readonly fairyBulbs: THREE.MeshStandardMaterial[] = [];
  private luckyCatPaw: THREE.Object3D | null = null;
  private radioBody: THREE.Object3D | null = null;
  private radioNotes: THREE.Mesh[] = [];
  private bellPlunger: THREE.Mesh;

  private camMode: CameraMode = 'overview';
  private desiredPos = CAMERA_POSES.overview.pos.clone();
  private desiredTarget = CAMERA_POSES.overview.target.clone();
  private currentTarget = CAMERA_POSES.overview.target.clone();
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private bellPressTimer = 0;
  private plateOffset = new THREE.Vector3();
  private plateSlideTarget = new THREE.Vector3();
  private elapsed = 0;
  private dayProgress = 0;
  private resizeObserver: ResizeObserver;

  private readonly skyMorning = new THREE.Color('#B9E0F2');
  private readonly skyMidday = new THREE.Color('#CFEBF8');
  private readonly skySunset = new THREE.Color('#F5AE82');
  private readonly skyTwilight = new THREE.Color('#6C6B98');

  private readonly sunMorning = new THREE.Color('#FFF1D0');
  private readonly sunMidday = new THREE.Color('#FFFDF5');
  private readonly sunSunset = new THREE.Color('#FF9D5C');
  private readonly sunTwilight = new THREE.Color('#B8B2E8');

  constructor(canvas: HTMLCanvasElement, container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#D7EBF3');
    this.scene.fog = new THREE.Fog('#F0DFCA', 8.5, 22);

    this.camera = new THREE.PerspectiveCamera(46, 9 / 16, 0.1, 40);
    this.camera.position.copy(CAMERA_POSES.overview.pos);
    this.camera.lookAt(CAMERA_POSES.overview.target);

    // Lighting
    this.hemiLight = new THREE.HemisphereLight('#FFF8EC', '#C9A984', 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#FFF3D8', 1.65);
    this.sunLight.position.set(3.2, 5.2, 3.0);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 16;
    this.sunLight.shadow.camera.left = -3.4;
    this.sunLight.shadow.camera.right = 3.4;
    this.sunLight.shadow.camera.top = 3.8;
    this.sunLight.shadow.camera.bottom = -2.2;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);

    this.pendantLight = new THREE.PointLight('#FFD293', 0.45, 7, 1.8);
    this.pendantLight.position.set(0, 2.35, 0.25);
    this.scene.add(this.pendantLight);

    this.fairyLight = new THREE.PointLight('#FFE09E', 0.0, 5.5, 1.6);
    this.fairyLight.position.set(0, 1.85, -0.75);
    this.scene.add(this.fairyLight);

    // Sky backdrop plane outside order window
    this.skyMat = new THREE.MeshBasicMaterial({ color: this.skyMorning.clone() });
    const skyPlane = new THREE.Mesh(new THREE.PlaneGeometry(14, 9), this.skyMat);
    skyPlane.position.set(0, 2.0, -4.4);
    this.scene.add(skyPlane);

    // Soft puffy drifting clouds outside
    this.buildClouds();

    // Distant pastel hills
    const hillMat = new THREE.MeshStandardMaterial({ color: '#9DBE8D', roughness: 0.95 });
    const hill1 = new THREE.Mesh(new THREE.SphereGeometry(2.6, 20, 12), hillMat);
    hill1.scale.set(1.6, 0.55, 0.6);
    hill1.position.set(-2.2, -0.55, -3.5);
    this.scene.add(hill1);

    const hill2 = new THREE.Mesh(
      new THREE.SphereGeometry(2.4, 20, 12),
      new THREE.MeshStandardMaterial({ color: '#8BB07C', roughness: 0.95 }),
    );
    hill2.scale.set(1.6, 0.58, 0.6);
    hill2.position.set(2.0, -0.62, -3.7);
    this.scene.add(hill2);

    // Countertop & bakery architecture
    this.counterMesh = this.buildArchitecture();

    // Sunbeam glow plane gently grazing the window background
    this.sunbeamMat = new THREE.MeshBasicMaterial({
      color: '#FFF1C8',
      transparent: true,
      opacity: 0.085,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const sunbeam = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 2.4), this.sunbeamMat);
    sunbeam.position.set(0.45, 1.15, -1.45);
    sunbeam.rotation.set(-0.25, 0.14, 0.22);
    this.scene.add(sunbeam);

    // Ceramic Plate
    this.plateGroup = this.buildPlate();
    this.plateGroup.position.copy(PLATE_HOME);
    this.scene.add(this.plateGroup);

    // Brass Service Bell
    const bell = this.buildServiceBell();
    this.bellGroup = bell.group;
    this.bellPlunger = bell.plunger;
    this.bellHitMesh = bell.hitMesh;
    this.bellGroup.position.copy(BELL_HOME);
    this.scene.add(this.bellGroup);

    // Upgradeable 3D Decor Groups
    this.decorGroups = {
      fairy_lights: this.buildFairyLights(),
      potted_plant: this.buildPottedPlant(),
      lucky_cat: this.buildLuckyCat(),
      lofi_radio: this.buildLofiRadio(),
    };
    (Object.keys(this.decorGroups) as DecorId[]).forEach((id) => {
      this.decorGroups[id].visible = false;
      this.scene.add(this.decorGroups[id]);
    });

    // Strict ResizeObserver sizing against #game-shell
    const applySize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    };
    applySize();
    this.resizeObserver = new ResizeObserver(applySize);
    this.resizeObserver.observe(container);
  }

  private buildClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#FFFBF3',
      roughness: 0.9,
      metalness: 0.0,
    });
    const specs = [
      { x: -1.8, y: 2.35, z: -3.6, s: 0.55 },
      { x: 1.4, y: 2.65, z: -3.85, s: 0.45 },
      { x: 0.2, y: 2.1, z: -3.95, s: 0.38 },
    ];
    for (const sp of specs) {
      const g = new THREE.Group();
      const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), cloudMat);
      const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), cloudMat);
      b2.position.set(0.36, -0.06, 0);
      const b3 = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), cloudMat);
      b3.position.set(-0.34, -0.08, 0);
      g.add(b1, b2, b3);
      g.scale.setScalar(sp.s);
      g.position.set(sp.x, sp.y, sp.z);
      this.scene.add(g);
      this.clouds.push(g);
    }
  }

  private buildArchitecture(): THREE.Mesh {
    const woodTex = createWoodCounterTexture();
    const tileTex = createTileWallTexture();
    const awningTex = createAwningTexture();

    // Main Oak Countertop (top surface sits exactly at y = 0)
    const counterMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.62,
      metalness: 0.02,
    });
    const counter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 2.25), counterMat);
    counter.position.set(0, -0.07, 0.1);
    counter.receiveShadow = true;
    counter.castShadow = true;
    this.scene.add(counter);

    // Rounded front counter lip
    const apronMat = new THREE.MeshStandardMaterial({ color: '#7D9777', roughness: 0.85 });
    const frontApron = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.35, 0.14), apronMat);
    frontApron.position.set(0, -0.81, 1.12);
    frontApron.receiveShadow = true;
    this.scene.add(frontApron);

    // Decorative front bead molding
    const moldingMat = new THREE.MeshStandardMaterial({ color: '#F3E8D5', roughness: 0.72 });
    const frontMolding = new THREE.Mesh(new THREE.BoxGeometry(4.46, 0.06, 0.1), moldingMat);
    frontMolding.position.set(0, -0.15, 1.2);
    this.scene.add(frontMolding);

    // Side tiled walls framing the order window
    const wallMat = new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.85 });
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(1.75, 3.6, 0.2), wallMat);
    leftWall.position.set(-1.92, 1.45, -0.92);
    leftWall.receiveShadow = true;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(1.75, 3.6, 0.2), wallMat);
    rightWall.position.set(1.92, 1.45, -0.92);
    rightWall.receiveShadow = true;
    this.scene.add(rightWall);

    const headerWall = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.1, 0.22), wallMat);
    headerWall.position.set(0, 2.75, -0.92);
    this.scene.add(headerWall);

    // Cream window frame + sill
    const frameMat = new THREE.MeshStandardMaterial({ color: '#FAF2E4', roughness: 0.65 });
    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.12, 0.36), frameMat);
    sill.position.set(0, 0.06, -0.9);
    sill.receiveShadow = true;
    sill.castShadow = true;
    this.scene.add(sill);

    const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.25, 0.28), frameMat);
    jambL.position.set(-1.08, 1.15, -0.9);
    this.scene.add(jambL);

    const jambR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.25, 0.28), frameMat);
    jambR.position.set(1.08, 1.15, -0.9);
    this.scene.add(jambR);

    // Cute striped awning hanging over the order window
    const awningMat = new THREE.MeshStandardMaterial({
      map: awningTex,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const awning = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.08, 0.56), awningMat);
    awning.position.set(0, 2.24, -0.68);
    awning.rotation.x = 0.42;
    awning.castShadow = true;
    this.scene.add(awning);

    // Scalloped awning edge
    const scallopGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.06, 10);
    for (let i = -4; i <= 4; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? '#D47353' : '#FAF3E6',
        roughness: 0.8,
      });
      const sc = new THREE.Mesh(scallopGeo, mat);
      sc.rotation.x = Math.PI / 2;
      sc.position.set(i * 0.25, 2.08, -0.42);
      this.scene.add(sc);
    }

    // Little sage back shelf on left wall with cozy jar
    const shelfMat = new THREE.MeshStandardMaterial({ color: '#B58356', roughness: 0.7 });
    const shelfL = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 0.22), shelfMat);
    shelfL.position.set(-1.38, 1.25, -0.78);
    this.scene.add(shelfL);

    const jarMat = new THREE.MeshStandardMaterial({ color: '#F5B84B', roughness: 0.25 });
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.18, 12), jarMat);
    jar.position.set(-1.32, 1.37, -0.76);
    this.scene.add(jar);

    // Tiny cozy pendant lamp above center
    const lampCord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.9, 6),
      new THREE.MeshStandardMaterial({ color: '#4A3A2E' }),
    );
    lampCord.position.set(0, 3.05, 0.25);
    this.scene.add(lampCord);

    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.2, 16, 1, true),
      new THREE.MeshStandardMaterial({
        color: '#E69B5C',
        roughness: 0.55,
        side: THREE.DoubleSide,
      }),
    );
    shade.position.set(0, 2.58, 0.25);
    this.scene.add(shade);

    return counter;
  }

  private buildPlate(): THREE.Group {
    const g = new THREE.Group();
    const plateTex = createPlatePatternTexture();
    const plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.22,
      metalness: 0.04,
    });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.34, 0.055, 28), plateMat);
    base.castShadow = true;
    base.receiveShadow = true;
    base.position.y = 0;
    g.add(base);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.44, 0.036, 10, 32),
      new THREE.MeshStandardMaterial({ color: '#FFFDF8', roughness: 0.2 }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.028;
    rim.receiveShadow = true;
    g.add(rim);

    return g;
  }

  private buildServiceBell(): {
    group: THREE.Group;
    plunger: THREE.Mesh;
    hitMesh: THREE.Mesh;
  } {
    const group = new THREE.Group();

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.16, 0.032, 20),
      new THREE.MeshStandardMaterial({ color: '#45352B', roughness: 0.65 }),
    );
    base.position.y = 0.016;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.125, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: '#E6B951',
        roughness: 0.22,
        metalness: 0.78,
      }),
    );
    dome.position.y = 0.032;
    dome.castShadow = true;
    group.add(dome);

    const plunger = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.045, 12),
      new THREE.MeshStandardMaterial({ color: '#C46344', roughness: 0.35 }),
    );
    plunger.position.y = 0.165;
    group.add(plunger);

    // Slightly larger invisible hit target for easy thumb tapping
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.32, 12),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.position.y = 0.14;
    hitMesh.userData.role = 'bell';
    group.add(hitMesh);

    return { group, plunger, hitMesh };
  }

  private buildFairyLights(): THREE.Group {
    const g = new THREE.Group();
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-1.06, 2.02, -0.74),
      new THREE.Vector3(0.0, 1.72, -0.7),
      new THREE.Vector3(1.06, 2.02, -0.74),
    );
    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 20, 0.012, 6, false),
      new THREE.MeshStandardMaterial({ color: '#4B3A2C', roughness: 0.8 }),
    );
    g.add(wire);

    for (let i = 1; i <= 7; i++) {
      const t = i / 8;
      const p = curve.getPoint(t);
      const mat = new THREE.MeshStandardMaterial({
        color: '#FFF4C2',
        emissive: '#FFCC66',
        emissiveIntensity: 0.85,
        roughness: 0.2,
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), mat);
      bulb.position.set(p.x, p.y - 0.036, p.z);
      g.add(bulb);
      this.fairyBulbs.push(mat);
    }
    return g;
  }

  private buildPottedPlant(): THREE.Group {
    const g = new THREE.Group();
    g.position.set(-0.92, 0.12, -0.82);

    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.1, 0.2, 14),
      new THREE.MeshStandardMaterial({ color: '#C96D4B', roughness: 0.78 }),
    );
    pot.position.y = 0.1;
    pot.castShadow = true;
    g.add(pot);

    const soil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.125, 0.125, 0.03, 12),
      new THREE.MeshStandardMaterial({ color: '#5A3E2B', roughness: 0.95 }),
    );
    soil.position.y = 0.19;
    g.add(soil);

    const leafMat = new THREE.MeshStandardMaterial({ color: '#5F8D59', roughness: 0.72 });
    const leafAngles = [0, 1.1, 2.2, 3.4, 4.7];
    leafAngles.forEach((ang, idx) => {
      const stem = new THREE.Group();
      stem.position.y = 0.19;
      stem.rotation.y = ang;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), leafMat);
      leaf.scale.set(0.65, 0.18, 1.25);
      leaf.position.set(0, 0.16 + (idx % 2) * 0.07, 0.12);
      leaf.rotation.x = 0.5;
      leaf.castShadow = true;
      stem.add(leaf);
      g.add(stem);
    });

    return g;
  }

  private buildLuckyCat(): THREE.Group {
    const g = new THREE.Group();
    g.position.set(0.88, 0.12, -0.78);
    g.rotation.y = -0.3;

    const goldMat = new THREE.MeshStandardMaterial({
      color: '#F2C14E',
      roughness: 0.3,
      metalness: 0.35,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.22, 14), goldMat);
    body.position.y = 0.11;
    body.castShadow = true;
    g.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), goldMat);
    head.position.y = 0.26;
    g.add(head);

    const earGeo = new THREE.ConeGeometry(0.04, 0.07, 6);
    const eL = new THREE.Mesh(earGeo, goldMat);
    eL.position.set(-0.06, 0.34, 0);
    const eR = new THREE.Mesh(earGeo, goldMat);
    eR.position.set(0.06, 0.34, 0);
    g.add(eL, eR);

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.09, 0.018, 6, 14),
      new THREE.MeshStandardMaterial({ color: '#C94444' }),
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.19;
    g.add(collar);

    const pawGroup = new THREE.Group();
    pawGroup.position.set(0.1, 0.21, 0.05);
    const paw = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.09, 4, 8), goldMat);
    paw.position.y = 0.06;
    pawGroup.add(paw);
    g.add(pawGroup);
    this.luckyCatPaw = pawGroup;

    return g;
  }

  private buildLofiRadio(): THREE.Group {
    const g = new THREE.Group();
    g.position.set(-0.92, 0.0, 0.0);
    g.rotation.y = 0.45;

    const bodyGroup = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.2, 0.16),
      new THREE.MeshStandardMaterial({ color: '#8FB2A1', roughness: 0.45 }),
    );
    box.position.y = 0.1;
    box.castShadow = true;
    bodyGroup.add(box);

    const grille = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.02, 16),
      new THREE.MeshStandardMaterial({ color: '#FAF0DE', roughness: 0.8 }),
    );
    grille.rotation.x = Math.PI / 2;
    grille.position.set(-0.07, 0.1, 0.08);
    bodyGroup.add(grille);

    const dial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.03, 12),
      new THREE.MeshStandardMaterial({ color: '#C46344', roughness: 0.4 }),
    );
    dial.rotation.x = Math.PI / 2;
    dial.position.set(0.08, 0.1, 0.08);
    bodyGroup.add(dial);

    g.add(bodyGroup);
    this.radioBody = bodyGroup;

    // Tiny floating music note blocks
    const noteMat = new THREE.MeshBasicMaterial({ color: '#C46344' });
    for (let i = 0; i < 2; i++) {
      const note = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 6), noteMat);
      note.position.set((i - 0.5) * 0.12, 0.3 + i * 0.1, 0);
      g.add(note);
      this.radioNotes.push(note);
    }

    return g;
  }

  public setDecorOwned(owned: DecorId[]): void {
    (Object.keys(this.decorGroups) as DecorId[]).forEach((id) => {
      this.decorGroups[id].visible = owned.includes(id);
    });
  }

  public setCameraMode(mode: CameraMode): void {
    this.camMode = mode;
    const pose = CAMERA_POSES[mode];
    this.desiredPos.copy(pose.pos);
    this.desiredTarget.copy(pose.target);
  }

  public getCameraMode(): CameraMode {
    return this.camMode;
  }

  public triggerShake(intensity = 0.06, duration = 0.25): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  public triggerBellPress(): void {
    this.bellPressTimer = 0.22;
  }

  public setPlateSlide(x: number, y: number, z: number): void {
    this.plateSlideTarget.set(x, y, z);
  }

  public resetPlate(): void {
    this.plateOffset.set(0, 0, 0);
    this.plateSlideTarget.set(0, 0, 0);
    this.plateGroup.position.copy(PLATE_HOME);
    this.plateGroup.rotation.set(0, 0, 0);
    this.plateGroup.visible = true;
  }

  public updateDayProgress(t: number): void {
    this.dayProgress = THREE.MathUtils.clamp(t, 0, 1);
    const sky = new THREE.Color();
    const sun = new THREE.Color();

    if (this.dayProgress < 0.45) {
      const k = this.dayProgress / 0.45;
      sky.lerpColors(this.skyMorning, this.skyMidday, k);
      sun.lerpColors(this.sunMorning, this.sunMidday, k);
      this.sunLight.intensity = THREE.MathUtils.lerp(1.5, 1.75, k);
      this.sunLight.position.set(
        THREE.MathUtils.lerp(3.5, 1.2, k),
        THREE.MathUtils.lerp(4.4, 6.0, k),
        3.0,
      );
    } else if (this.dayProgress < 0.82) {
      const k = (this.dayProgress - 0.45) / 0.37;
      sky.lerpColors(this.skyMidday, this.skySunset, k);
      sun.lerpColors(this.sunMidday, this.sunSunset, k);
      this.sunLight.intensity = THREE.MathUtils.lerp(1.75, 1.35, k);
      this.sunLight.position.set(
        THREE.MathUtils.lerp(1.2, -3.4, k),
        THREE.MathUtils.lerp(6.0, 3.3, k),
        2.6,
      );
    } else {
      const k = (this.dayProgress - 0.82) / 0.18;
      sky.lerpColors(this.skySunset, this.skyTwilight, k);
      sun.lerpColors(this.sunSunset, this.sunTwilight, k);
      this.sunLight.intensity = THREE.MathUtils.lerp(1.35, 0.85, k);
      this.sunLight.position.set(-3.4, 2.8, 2.4);
    }

    this.skyMat.color.copy(sky);
    this.sunLight.color.copy(sun);
    this.scene.background = sky;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(sky).lerp(new THREE.Color('#F2E0CA'), 0.65);
    }

    const duskFactor = THREE.MathUtils.smoothstep(this.dayProgress, 0.55, 0.95);
    this.pendantLight.intensity = THREE.MathUtils.lerp(0.4, 1.55, duskFactor);
    this.sunbeamMat.opacity = THREE.MathUtils.lerp(0.16, 0.04, duskFactor);
    this.fairyLight.intensity = this.decorGroups.fairy_lights.visible
      ? THREE.MathUtils.lerp(0.6, 1.85, duskFactor)
      : 0;
  }

  public update(dt: number): void {
    this.elapsed += dt;

    // Gentle cloud drift
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.position.x += dt * (0.06 + i * 0.025);
      if (c.position.x > 3.2) c.position.x = -3.2;
    }

    // Fairy lights warm twinkle
    if (this.decorGroups.fairy_lights.visible) {
      this.fairyBulbs.forEach((m, i) => {
        m.emissiveIntensity = 0.75 + Math.sin(this.elapsed * 3.1 + i * 1.1) * 0.25;
      });
    }

    // Lucky cat wave
    if (this.luckyCatPaw && this.decorGroups.lucky_cat.visible) {
      this.luckyCatPaw.rotation.x = Math.sin(this.elapsed * 3.6) * 0.42;
    }

    // Lo-fi radio gentle vibe + floating notes
    if (this.radioBody && this.decorGroups.lofi_radio.visible) {
      const b = 1 + Math.sin(this.elapsed * 5.2) * 0.03;
      this.radioBody.scale.set(1, b, 1);
      this.radioNotes.forEach((n, i) => {
        const phase = (this.elapsed * 0.7 + i * 0.5) % 1;
        n.position.y = 0.26 + phase * 0.42;
        n.position.x = (i - 0.5) * 0.12 + Math.sin(phase * 6) * 0.04;
        n.scale.setScalar(1 - phase * 0.6);
      });
    }

    // Bell plunger spring animation
    if (this.bellPressTimer > 0) {
      this.bellPressTimer = Math.max(0, this.bellPressTimer - dt);
      const dip = Math.sin((this.bellPressTimer / 0.22) * Math.PI) * 0.032;
      this.bellPlunger.position.y = 0.165 - dip;
    } else {
      this.bellPlunger.position.y = 0.165;
    }

    // Smooth plate slide offset (used on serve)
    if (this.plateGroup.visible) {
      this.plateOffset.lerp(this.plateSlideTarget, Math.min(1, dt * 7));
      this.plateGroup.position.copy(PLATE_HOME).add(this.plateOffset);
    }

    // Smooth camera focus damping + subtle idle breathing
    const damp = 1 - Math.exp(-dt * 4.8);
    this.camera.position.lerp(this.desiredPos, damp);
    this.currentTarget.lerp(this.desiredTarget, damp);

    let sx = Math.sin(this.elapsed * 0.55) * 0.015;
    let sy = Math.cos(this.elapsed * 0.4) * 0.01;

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const mag = this.shakeIntensity * (this.shakeTimer / 0.25);
      sx += (Math.random() - 0.5) * mag * 2;
      sy += (Math.random() - 0.5) * mag * 2;
    }

    this.camera.lookAt(
      this.currentTarget.x + sx,
      this.currentTarget.y + sy,
      this.currentTarget.z,
    );
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    this.renderer.dispose();
  }
}
