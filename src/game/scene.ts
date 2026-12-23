import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CameraMode, DecorId } from '../types';
import { SpringValue } from './springs';
import {
  createAwningTexture,
  createChalkboardTexture,
  createContactShadowTexture,
  createDustMoteTexture,
  createMarbleSlabTexture,
  createPlatePatternTexture,
  createSkyGradientTexture,
  createTileWallTexture,
  createWoodCounterTexture,
} from './textures';

/**
 * Strict, non-overlapping counter coordinate map (zero clipping guarantee):
 *  - Customer stands behind sill at Z = -1.52 (sill Z in [-1.18, -0.82])
 *  - Mid-counter cooking zone Z in [-0.36, 0.58]:
 *      * Recessed Scraps Hatch: (-1.08, 0.0, -0.30)
 *      * Waffle Iron:           (-0.56, 0.0,  0.10)  (radius ~0.37)
 *      * Marble Slab:           center (0.50, 0.008, 0.14), W=1.18, D=0.92
 *      * Ceramic Plate:         (0.44, 0.018, 0.15)  (radius ~0.41)
 *      * Brass Service Bell:    (1.04, 0.018, -0.22) (radius ~0.12)
 *  - Front physical tool & bowl workbench Z in [0.78, 1.76] (built in workbench.ts)
 */
export const IRON_HOME = new THREE.Vector3(-0.56, 0.0, 0.10);
export const PLATE_HOME = new THREE.Vector3(0.44, 0.018, 0.15);
export const BELL_HOME = new THREE.Vector3(1.02, 0.018, -0.22);
export const HATCH_HOME = new THREE.Vector3(-1.08, 0.0, -0.32);
export const CUSTOMER_HOME = new THREE.Vector3(0.0, 0.0, -1.52);

interface CameraPose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
}

const CAMERA_POSES: Record<CameraMode, CameraPose> = {
  overview: {
    pos: new THREE.Vector3(0.0, 3.68, 5.25),
    target: new THREE.Vector3(0.0, 0.72, 0.22),
  },
  iron: {
    pos: new THREE.Vector3(-0.06, 3.55, 5.05),
    target: new THREE.Vector3(-0.05, 0.68, 0.20),
  },
  plate: {
    pos: new THREE.Vector3(0.04, 3.62, 5.12),
    target: new THREE.Vector3(0.03, 0.68, 0.26),
  },
  reaction: {
    pos: new THREE.Vector3(0.0, 2.1, 3.42),
    target: new THREE.Vector3(0.0, 1.02, -1.35),
  },
};

export class CafeScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly plateGroup: THREE.Group;
  public readonly plateHitMesh: THREE.Mesh;
  public readonly bellGroup: THREE.Group;
  public readonly bellHitMesh: THREE.Mesh;
  public readonly counterMesh: THREE.Mesh;
  public readonly decorGroups: Record<DecorId, THREE.Group>;
  public readonly contactShadowTex: THREE.CanvasTexture;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly pendantLight: THREE.PointLight;
  private readonly fairyLight: THREE.PointLight;
  private readonly skyPlaneMat: THREE.MeshBasicMaterial;
  private readonly skyMorningTex: THREE.CanvasTexture;
  private readonly skySunsetTex: THREE.CanvasTexture;
  private readonly skyTwilightTex: THREE.CanvasTexture;
  private readonly clouds: THREE.Group[] = [];
  private readonly dustPoints: THREE.Points;
  private readonly dustPhases: Float32Array;
  private readonly fairyBulbs: THREE.MeshStandardMaterial[] = [];
  private readonly bellGlowMat: THREE.MeshBasicMaterial;
  private readonly bellSpring = new SpringValue(0, 320, 14);
  private luckyCatPaw: THREE.Object3D | null = null;
  private radioBody: THREE.Object3D | null = null;
  private radioNotes: THREE.Mesh[] = [];
  private bellPlunger: THREE.Mesh;
  private bellReadyPulse = false;

  private camMode: CameraMode = 'overview';
  private desiredPos = CAMERA_POSES.overview.pos.clone();
  private desiredTarget = CAMERA_POSES.overview.target.clone();
  private currentTarget = CAMERA_POSES.overview.target.clone();
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private plateOffset = new THREE.Vector3();
  private plateSlideTarget = new THREE.Vector3();
  private elapsed = 0;
  private dayProgress = 0;
  private resizeObserver: ResizeObserver;
  private pmrem: THREE.PMREMGenerator;

  private readonly fogMorning = new THREE.Color('#EEDEC8');
  private readonly fogSunset = new THREE.Color('#EAB18B');
  private readonly fogTwilight = new THREE.Color('#77729B');
  private readonly sunMorning = new THREE.Color('#FFF2D4');
  private readonly sunMidday = new THREE.Color('#FFFDF6');
  private readonly sunSunset = new THREE.Color('#FF9B5A');
  private readonly sunTwilight = new THREE.Color('#BCB4E8');

  constructor(canvas: HTMLCanvasElement, container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#CBE5F2');
    this.scene.fog = new THREE.Fog('#EEDEC8', 9.5, 24);

    // Rich studio/café IBL reflections for gleaming brass, glazed stoneware, and syrup!
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.45;

    this.contactShadowTex = createContactShadowTexture();

    this.camera = new THREE.PerspectiveCamera(44, 9 / 16, 0.1, 45);
    this.camera.position.copy(CAMERA_POSES.overview.pos);
    this.camera.lookAt(CAMERA_POSES.overview.target);

    // Three-point warm café lighting
    this.hemiLight = new THREE.HemisphereLight('#FFF8EC', '#C49F78', 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#FFF3D8', 1.65);
    this.sunLight.position.set(3.4, 5.8, 3.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 18;
    this.sunLight.shadow.camera.left = -3.4;
    this.sunLight.shadow.camera.right = 3.4;
    this.sunLight.shadow.camera.top = 3.6;
    this.sunLight.shadow.camera.bottom = -2.8;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.022;
    this.scene.add(this.sunLight);

    // Soft warm backlight rim from outside window
    this.rimLight = new THREE.DirectionalLight('#FFE4B8', 0.52);
    this.rimLight.position.set(-2.0, 3.0, -3.5);
    this.scene.add(this.rimLight);

    this.pendantLight = new THREE.PointLight('#FFD08A', 0.55, 8, 1.6);
    this.pendantLight.position.set(0, 2.5, 0.4);
    this.scene.add(this.pendantLight);

    this.fairyLight = new THREE.PointLight('#FFDC94', 0.0, 6, 1.5);
    this.fairyLight.position.set(0, 1.9, -0.8);
    this.scene.add(this.fairyLight);

    // Storybook outside panorama (sky gradient + village + trees + flowerbox)
    this.skyMorningTex = createSkyGradientTexture('#8BC5E8', '#C6E4F4', '#F8EDD8');
    this.skySunsetTex = createSkyGradientTexture('#6E6BA8', '#E99573', '#F9D39D');
    this.skyTwilightTex = createSkyGradientTexture('#2F335E', '#575587', '#9B85A6');
    this.skyPlaneMat = new THREE.MeshBasicMaterial({ map: this.skyMorningTex });
    const skyPlane = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), this.skyPlaneMat);
    skyPlane.position.set(0, 2.2, -5.6);
    this.scene.add(skyPlane);

    this.buildOutsideDiorama();
    this.counterMesh = this.buildArchitecture();

    // Floating sunlit dust motes
    const { points, phases } = this.buildDustMotes();
    this.dustPoints = points;
    this.dustPhases = phases;
    this.scene.add(this.dustPoints);

    // Sculpted Ceramic Plate + Cork Trivet
    const plateBuilt = this.buildPlate();
    this.plateGroup = plateBuilt.group;
    this.plateHitMesh = plateBuilt.hitMesh;
    this.plateGroup.position.copy(PLATE_HOME);
    this.scene.add(this.plateGroup);

    // Polished Brass Service Bell
    const bell = this.buildServiceBell();
    this.bellGroup = bell.group;
    this.bellPlunger = bell.plunger;
    this.bellHitMesh = bell.hitMesh;
    this.bellGlowMat = bell.glowMat;
    this.bellGroup.position.copy(BELL_HOME);
    this.scene.add(this.bellGroup);

    // Upgradeable 3D Cafe Decor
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

    // Strict ResizeObserver against #game-shell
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

  public addContactShadow(parent: THREE.Object3D, radius: number, yOffset = 0.004, opacity = 0.78): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2.35, radius * 2.35),
      new THREE.MeshBasicMaterial({
        map: this.contactShadowTex,
        transparent: true,
        opacity,
        depthWrite: false,
      }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = yOffset;
    parent.add(m);
    return m;
  }

  private buildOutsideDiorama(): void {
    // Soft puffy drifting clouds
    const cloudMat = new THREE.MeshStandardMaterial({ color: '#FFFDF7', roughness: 0.92 });
    const specs = [
      { x: -1.9, y: 2.55, z: -4.6, s: 0.62 },
      { x: 1.5, y: 2.85, z: -4.8, s: 0.5 },
      { x: 0.1, y: 2.25, z: -4.9, s: 0.44 },
    ];
    for (const sp of specs) {
      const g = new THREE.Group();
      const p1 = new THREE.Mesh(new THREE.SphereGeometry(0.44, 12, 8), cloudMat);
      const p2 = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), cloudMat);
      p2.position.set(0.35, -0.05, 0);
      const p3 = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), cloudMat);
      p3.position.set(-0.34, -0.07, 0);
      g.add(p1, p2, p3);
      g.scale.setScalar(sp.s);
      g.position.set(sp.x, sp.y, sp.z);
      this.scene.add(g);
      this.clouds.push(g);
    }

    // Layered rolling pastel hills
    const hillBack = new THREE.Mesh(
      new THREE.SphereGeometry(3.8, 24, 14),
      new THREE.MeshStandardMaterial({ color: '#8FB283', roughness: 0.96 }),
    );
    hillBack.scale.set(1.8, 0.45, 0.5);
    hillBack.position.set(-1.5, -0.6, -4.6);
    this.scene.add(hillBack);

    const hillMid = new THREE.Mesh(
      new THREE.SphereGeometry(3.4, 24, 14),
      new THREE.MeshStandardMaterial({ color: '#A3C492', roughness: 0.94 }),
    );
    hillMid.scale.set(1.7, 0.42, 0.5);
    hillMid.position.set(1.7, -0.7, -4.1);
    this.scene.add(hillMid);

    // Storybook distant cottage silhouettes with pitched roofs
    const cottages = [
      { x: -1.35, z: -3.9, w: 0.62, h: 0.65, wall: '#F5E4CE', roof: '#C96C52' },
      { x: 1.25, z: -3.7, w: 0.72, h: 0.78, wall: '#EBDAC6', roof: '#768F72' },
    ];
    for (const c of cottages) {
      const cg = new THREE.Group();
      cg.position.set(c.x, 0.25, c.z);
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(c.w, c.h, 0.5),
        new THREE.MeshStandardMaterial({ color: c.wall, roughness: 0.9 }),
      );
      box.position.y = c.h / 2;
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(c.w * 0.78, 0.44, 4),
        new THREE.MeshStandardMaterial({ color: c.roof, roughness: 0.85 }),
      );
      roof.rotation.y = Math.PI / 4;
      roof.position.y = c.h + 0.2;
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(0.14, 0.16),
        new THREE.MeshBasicMaterial({ color: '#FFE5A3' }),
      );
      win.position.set(0, c.h * 0.56, 0.255);
      cg.add(box, roof, win);
      this.scene.add(cg);
    }

    // Stylized multi-puff storybook trees flanking the window view
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#7D583E', roughness: 0.9 });
    const leafMats = [
      new THREE.MeshStandardMaterial({ color: '#6E9963', roughness: 0.85 }),
      new THREE.MeshStandardMaterial({ color: '#84AF74', roughness: 0.85 }),
    ];
    const treePositions = [
      { x: -1.02, z: -3.05, s: 0.92 },
      { x: 0.96, z: -2.95, s: 0.82 },
    ];
    treePositions.forEach((tp, idx) => {
      const tg = new THREE.Group();
      tg.position.set(tp.x, 0.0, tp.z);
      tg.scale.setScalar(tp.s);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.85, 8), trunkMat);
      trunk.position.y = 0.42;
      const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 1), leafMats[idx % 2]);
      c1.position.set(0, 1.02, 0);
      const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 1), leafMats[(idx + 1) % 2]);
      c2.position.set(0.22, 0.88, 0.08);
      const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 1), leafMats[(idx + 1) % 2]);
      c3.position.set(-0.2, 0.9, 0.06);
      tg.add(trunk, c1, c2, c3);
      this.scene.add(tg);
    });

    // Cute wooden window flowerbox outside the sill with tiny pastel blossoms!
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.96, 0.22, 0.24),
      new THREE.MeshStandardMaterial({ color: '#9D6A43', roughness: 0.82 }),
    );
    box.position.set(0, 0.02, -1.24);
    this.scene.add(box);

    const flowerColors = ['#F28B82', '#F7D060', '#FFF9EE', '#E799B0', '#A4C88B'];
    const bushMat = new THREE.MeshStandardMaterial({ color: '#5E8D54', roughness: 0.82 });
    for (let i = -5; i <= 5; i++) {
      if (Math.abs(i) <= 1) continue; // Keep clear behind center customer paws!
      const fx = i * 0.165;
      const bush = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), bushMat);
      bush.position.set(fx, 0.14, -1.24);
      this.scene.add(bush);
      const bloom = new THREE.Mesh(
        new THREE.SphereGeometry(0.036, 6, 6),
        new THREE.MeshStandardMaterial({
          color: flowerColors[Math.abs(i) % flowerColors.length],
          roughness: 0.6,
        }),
      );
      bloom.position.set(fx + ((i % 2) - 0.5) * 0.04, 0.21, -1.21);
      this.scene.add(bloom);
    }
  }

  private buildArchitecture(): THREE.Mesh {
    const woodTex = createWoodCounterTexture();
    const marbleTex = createMarbleSlabTexture();
    const tileTex = createTileWallTexture();
    const awningTex = createAwningTexture();
    const chalkTex = createChalkboardTexture();

    // Deep Butcher-Block Oak Countertop (top surface at y = 0.0, Z in [-0.84, 2.35])
    const counterMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.54,
      metalness: 0.03,
    });
    const counter = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.18, 3.2), counterMat);
    counter.position.set(0, -0.09, 0.76);
    counter.receiveShadow = true;
    this.scene.add(counter);

    // Chamfered oak front bullnose trim + sage café cabinet base
    const trim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 4.8, 12),
      new THREE.MeshStandardMaterial({ color: '#B47E4D', roughness: 0.55 }),
    );
    trim.rotation.z = Math.PI / 2;
    trim.position.set(0, -0.04, 2.36);
    this.scene.add(trim);

    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 1.5, 0.16),
      new THREE.MeshStandardMaterial({ color: '#6E896B', roughness: 0.82 }),
    );
    apron.position.set(0, -0.92, 2.28);
    this.scene.add(apron);

    // Inlaid Cream Carrara Marble Pastry Slab under Plate & Bell (y top = 0.018)
    const marbleSlab = new THREE.Mesh(
      new THREE.BoxGeometry(1.24, 0.018, 0.94),
      new THREE.MeshPhysicalMaterial({
        map: marbleTex,
        roughness: 0.22,
        clearcoat: 0.45,
        clearcoatRoughness: 0.18,
      }),
    );
    marbleSlab.position.set(0.56, 0.009, 0.12);
    marbleSlab.receiveShadow = true;
    marbleSlab.castShadow = true;
    this.scene.add(marbleSlab);

    // Subtle brass inlay border strip around marble slab
    const brassStripMat = new THREE.MeshStandardMaterial({
      color: '#CFA14E',
      metalness: 0.72,
      roughness: 0.28,
    });
    const slabTrimFront = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.019, 0.016), brassStripMat);
    slabTrimFront.position.set(0.56, 0.009, 0.595);
    const slabTrimLeft = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.019, 0.96), brassStripMat);
    slabTrimLeft.position.set(-0.065, 0.009, 0.12);
    this.scene.add(slabTrimFront, slabTrimLeft);

    // Glossy handmade ceramic subway tile walls flanking order window
    const wallMat = new THREE.MeshStandardMaterial({
      map: tileTex,
      roughness: 0.34,
      metalness: 0.02,
    });
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(1.8, 3.8, 0.22), wallMat);
    leftWall.position.set(-2.06, 1.55, -0.98);
    leftWall.receiveShadow = true;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(1.8, 3.8, 0.22), wallMat);
    rightWall.position.set(2.06, 1.55, -0.98);
    rightWall.receiveShadow = true;
    this.scene.add(rightWall);

    const headerWall = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.2, 0.24), wallMat);
    headerWall.position.set(0, 2.86, -0.98);
    this.scene.add(headerWall);

    // Thick beveled cream wood window casing & deep sill (Z in [-1.18, -0.82], y top = 0.18)
    const creamWoodMat = new THREE.MeshStandardMaterial({ color: '#F9F0E1', roughness: 0.55 });
    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.18, 0.36), creamWoodMat);
    sill.position.set(0, 0.09, -1.0);
    sill.receiveShadow = true;
    sill.castShadow = true;
    this.scene.add(sill);

    const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 2.4, 0.32), creamWoodMat);
    jambL.position.set(-1.17, 1.24, -1.0);
    const jambR = jambL.clone();
    jambR.position.x = 1.17;
    const transom = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.12, 0.32), creamWoodMat);
    transom.position.set(0, 2.34, -1.0);
    this.scene.add(jambL, jambR, transom);

    // Colonial upper window muntin bars (adds architectural depth!)
    const muntinBarH = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.04, 0.04), creamWoodMat);
    muntinBarH.position.set(0, 1.98, -1.05);
    this.scene.add(muntinBarH);
    for (const mx of [-0.55, 0.55]) {
      const muntinV = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.36, 0.04), creamWoodMat);
      muntinV.position.set(mx, 2.16, -1.05);
      this.scene.add(muntinV);
    }

    // Striped terracotta café awning + scalloped cloth valance
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.07, 0.58),
      new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.8 }),
    );
    awning.position.set(0, 2.38, -0.76);
    awning.rotation.x = 0.42;
    awning.castShadow = true;
    this.scene.add(awning);

    const scallopGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.05, 12);
    for (let i = -5; i <= 5; i++) {
      const sc = new THREE.Mesh(
        scallopGeo,
        new THREE.MeshStandardMaterial({
          color: i % 2 === 0 ? '#CE6B4B' : '#FAF3E6',
          roughness: 0.82,
        }),
      );
      sc.rotation.x = Math.PI / 2;
      sc.position.set(i * 0.22, 2.22, -0.49);
      this.scene.add(sc);
    }

    // Left Wall Framed Chalkboard Menu
    const chalkFrame = new THREE.Group();
    chalkFrame.position.set(-1.54, 1.24, -0.84);
    const frameBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.68, 0.045),
      new THREE.MeshStandardMaterial({ color: '#7D5435', roughness: 0.68 }),
    );
    const chalkFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.49, 0.61),
      new THREE.MeshStandardMaterial({ map: chalkTex, roughness: 0.88 }),
    );
    chalkFace.position.z = 0.024;
    chalkFrame.add(frameBox, chalkFace);
    this.scene.add(chalkFrame);

    // Right Wall Cozy Shelf with Miniature Copper Moka Pot & Stacked Espresso Cups!
    const shelfWoodMat = new THREE.MeshStandardMaterial({ color: '#B07B4B', roughness: 0.65 });
    const shelfR = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.05, 0.24), shelfWoodMat);
    shelfR.position.set(1.52, 1.15, -0.78);
    shelfR.castShadow = true;
    this.scene.add(shelfR);

    // Miniature copper espresso pot
    const copperMat = new THREE.MeshStandardMaterial({
      color: '#C87849',
      metalness: 0.78,
      roughness: 0.26,
    });
    const mokaBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.11, 8), copperMat);
    mokaBase.position.set(1.36, 1.23, -0.76);
    const mokaTop = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.05, 0.1, 8), copperMat);
    mokaTop.position.set(1.36, 1.33, -0.76);
    const mokaKnob = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 6, 6),
      new THREE.MeshStandardMaterial({ color: '#3B2B21' }),
    );
    mokaKnob.position.set(1.36, 1.4, -0.76);
    this.scene.add(mokaBase, mokaTop, mokaKnob);

    // Stacked cream espresso cups
    const cupMat = new THREE.MeshPhysicalMaterial({ color: '#FAF2E4', roughness: 0.2, clearcoat: 0.5 });
    const cup1 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.075, 14), cupMat);
    cup1.position.set(1.56, 1.21, -0.76);
    const cup2 = cup1.clone();
    cup2.position.set(1.56, 1.28, -0.76);
    cup2.rotation.z = 0.06;
    this.scene.add(cup1, cup2);

    // Warm brass pendant lamp hanging softly above
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.9, 6),
      new THREE.MeshStandardMaterial({ color: '#3E3128' }),
    );
    cord.position.set(0, 3.12, 0.35);
    const shade = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.04, 0.22),
          new THREE.Vector2(0.14, 0.16),
          new THREE.Vector2(0.28, 0.02),
          new THREE.Vector2(0.3, 0),
        ],
        20,
      ),
      new THREE.MeshStandardMaterial({
        color: '#D6864C',
        roughness: 0.35,
        metalness: 0.35,
        side: THREE.DoubleSide,
      }),
    );
    shade.position.set(0, 2.55, 0.35);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 10, 8),
      new THREE.MeshBasicMaterial({ color: '#FFF3C4' }),
    );
    bulb.position.set(0, 2.56, 0.35);
    this.scene.add(cord, shade, bulb);

    return counter;
  }

  private buildDustMotes(): { points: THREE.Points; phases: Float32Array } {
    const count = 42;
    const pos = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 3.0;
      pos[i * 3 + 1] = 0.25 + Math.random() * 2.1;
      pos[i * 3 + 2] = -1.2 + Math.random() * 2.8;
      phases[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: createDustMoteTexture(),
      size: 0.075,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return { points: new THREE.Points(geo, mat), phases };
  }

  private buildPlate(): { group: THREE.Group; hitMesh: THREE.Mesh } {
    const g = new THREE.Group();
    this.addContactShadow(g, 0.44, 0.002, 0.65);

    // Subtle woven cork/wood trivet ring underneath
    const trivet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.37, 0.012, 24),
      new THREE.MeshStandardMaterial({ color: '#B38556', roughness: 0.9 }),
    );
    trivet.position.y = 0.006;
    g.add(trivet);

    // Sculpted LatheGeometry porcelain plate profile with gentle upturned lip
    const pts = [
      new THREE.Vector2(0.001, 0.012),
      new THREE.Vector2(0.28, 0.012),
      new THREE.Vector2(0.36, 0.026),
      new THREE.Vector2(0.415, 0.052),
      new THREE.Vector2(0.422, 0.044),
      new THREE.Vector2(0.355, 0.018),
      new THREE.Vector2(0.27, 0.005),
      new THREE.Vector2(0.001, 0.005),
    ];
    const plateGeo = new THREE.LatheGeometry(pts, 36);
    const plateMat = new THREE.MeshPhysicalMaterial({
      color: '#FCF8F0',
      roughness: 0.16,
      clearcoat: 0.72,
      clearcoatRoughness: 0.14,
    });
    const dish = new THREE.Mesh(plateGeo, plateMat);
    dish.castShadow = true;
    dish.receiveShadow = true;
    g.add(dish);

    // Crisp hand-painted top ceramic medallion disc
    const patternDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.39, 32),
      new THREE.MeshPhysicalMaterial({
        map: createPlatePatternTexture(),
        roughness: 0.18,
        clearcoat: 0.65,
      }),
    );
    patternDisc.rotation.x = -Math.PI / 2;
    patternDisc.position.y = 0.032;
    patternDisc.receiveShadow = true;
    g.add(patternDisc);

    // Forgiving invisible hit volume for plate/waffle drag-to-serve or scrap
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.44, 0.44, 0.28, 14),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.position.y = 0.14;
    hitMesh.userData = { role: 'plate' };
    g.add(hitMesh);

    return { group: g, hitMesh };
  }

  private buildServiceBell(): {
    group: THREE.Group;
    plunger: THREE.Mesh;
    hitMesh: THREE.Mesh;
    glowMat: THREE.MeshBasicMaterial;
  } {
    const group = new THREE.Group();
    this.addContactShadow(group, 0.16, 0.002, 0.7);

    // Walnut wood stepped base
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.15, 0.028, 22),
      new THREE.MeshStandardMaterial({ color: '#4B3424', roughness: 0.55 }),
    );
    base.position.y = 0.014;
    base.castShadow = true;
    group.add(base);

    // Sculpted LatheGeometry gleaming brass bell dome
    const bellPts = [
      new THREE.Vector2(0.125, 0.026),
      new THREE.Vector2(0.122, 0.055),
      new THREE.Vector2(0.105, 0.095),
      new THREE.Vector2(0.068, 0.128),
      new THREE.Vector2(0.022, 0.142),
      new THREE.Vector2(0.001, 0.144),
    ];
    const dome = new THREE.Mesh(
      new THREE.LatheGeometry(bellPts, 28),
      new THREE.MeshStandardMaterial({
        color: '#E6B74E',
        roughness: 0.16,
        metalness: 0.88,
      }),
    );
    dome.castShadow = true;
    group.add(dome);

    // Red enamel plunger button
    const plunger = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.024, 0.036, 14),
      new THREE.MeshPhysicalMaterial({ color: '#C8523A', roughness: 0.22, clearcoat: 0.8 }),
    );
    plunger.position.y = 0.156;
    group.add(plunger);

    // Warm subtle pulsing glow ring on counter when waffle is ready to serve!
    const glowMat = new THREE.MeshBasicMaterial({
      color: '#F5C451',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.155, 0.215, 28), glowMat);
    glowRing.rotation.x = -Math.PI / 2;
    glowRing.position.y = 0.005;
    group.add(glowRing);

    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.34, 12),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitMesh.position.y = 0.15;
    hitMesh.userData = { role: 'bell' };
    group.add(hitMesh);

    return { group, plunger, hitMesh, glowMat };
  }

  private buildFairyLights(): THREE.Group {
    const g = new THREE.Group();
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-1.12, 2.08, -0.82),
      new THREE.Vector3(0.0, 1.76, -0.78),
      new THREE.Vector3(1.12, 2.08, -0.82),
    );
    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 24, 0.01, 6, false),
      new THREE.MeshStandardMaterial({ color: '#4B3A2C', roughness: 0.8 }),
    );
    g.add(wire);

    for (let i = 1; i <= 9; i++) {
      const p = curve.getPoint(i / 10);
      const mat = new THREE.MeshStandardMaterial({
        color: '#FFF6CE',
        emissive: '#FFCC66',
        emissiveIntensity: 0.9,
        roughness: 0.18,
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), mat);
      bulb.position.set(p.x, p.y - 0.032, p.z);
      g.add(bulb);
      this.fairyBulbs.push(mat);
    }
    return g;
  }

  private buildPottedPlant(): THREE.Group {
    // Sits cleanly on left window sill corner (zero clipping with counter or customer!)
    const g = new THREE.Group();
    g.position.set(-0.98, 0.18, -0.98);
    this.addContactShadow(g, 0.14, 0.002, 0.55);

    const pot = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.001, 0),
          new THREE.Vector2(0.088, 0),
          new THREE.Vector2(0.118, 0.17),
          new THREE.Vector2(0.128, 0.175),
          new THREE.Vector2(0.128, 0.205),
          new THREE.Vector2(0.108, 0.205),
        ],
        18,
      ),
      new THREE.MeshStandardMaterial({ color: '#C96A47', roughness: 0.72 }),
    );
    pot.castShadow = true;
    g.add(pot);

    const leafMat = new THREE.MeshStandardMaterial({ color: '#4E8248', roughness: 0.55 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.2;
      const stem = new THREE.Group();
      stem.position.y = 0.19;
      stem.rotation.y = a;
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.18, 6), leafMat);
      stalk.position.set(0, 0.08, 0.05);
      stalk.rotation.x = 0.45;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), leafMat);
      leaf.scale.set(0.75, 0.14, 1.28);
      leaf.position.set(0, 0.16 + (i % 2) * 0.05, 0.12);
      leaf.rotation.x = 0.52;
      leaf.castShadow = true;
      stem.add(stalk, leaf);
      g.add(stem);
    }
    return g;
  }

  private buildLuckyCat(): THREE.Group {
    // Sits cleanly on right window sill corner
    const g = new THREE.Group();
    g.position.set(0.98, 0.18, -0.96);
    g.rotation.y = -0.35;
    this.addContactShadow(g, 0.13, 0.002, 0.55);

    const goldMat = new THREE.MeshStandardMaterial({
      color: '#F2C14E',
      roughness: 0.24,
      metalness: 0.5,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.115, 0.2, 16), goldMat);
    body.position.y = 0.1;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), goldMat);
    head.position.y = 0.24;
    const earGeo = new THREE.ConeGeometry(0.036, 0.068, 6);
    const eL = new THREE.Mesh(earGeo, goldMat);
    eL.position.set(-0.056, 0.32, 0);
    const eR = eL.clone();
    eR.position.x = 0.056;
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.084, 0.016, 6, 16),
      new THREE.MeshStandardMaterial({ color: '#C8423F' }),
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.175;
    g.add(body, head, eL, eR, collar);

    const pawGroup = new THREE.Group();
    pawGroup.position.set(0.095, 0.2, 0.04);
    const paw = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.085, 4, 8), goldMat);
    paw.position.y = 0.055;
    pawGroup.add(paw);
    g.add(pawGroup);
    this.luckyCatPaw = pawGroup;
    return g;
  }

  private buildLofiRadio(): THREE.Group {
    // Sits cleanly on right-back shelf below espresso cups or left-back counter edge
    const g = new THREE.Group();
    g.position.set(1.52, 0.0, -0.58);
    g.rotation.y = -0.45;
    this.addContactShadow(g, 0.2, 0.002, 0.55);

    const bodyGroup = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.2, 0.16),
      new THREE.MeshStandardMaterial({ color: '#86AE9B', roughness: 0.38 }),
    );
    box.position.y = 0.1;
    box.castShadow = true;
    const grille = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.018, 16),
      new THREE.MeshStandardMaterial({ color: '#FAF0DE', roughness: 0.75 }),
    );
    grille.rotation.x = Math.PI / 2;
    grille.position.set(-0.07, 0.1, 0.082);
    const dial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.03, 12),
      new THREE.MeshStandardMaterial({ color: '#C96342', roughness: 0.32 }),
    );
    dial.rotation.x = Math.PI / 2;
    dial.position.set(0.08, 0.1, 0.082);
    bodyGroup.add(box, grille, dial);
    g.add(bodyGroup);
    this.radioBody = bodyGroup;

    const noteMat = new THREE.MeshBasicMaterial({ color: '#D46B49' });
    for (let i = 0; i < 2; i++) {
      const note = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), noteMat);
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

  public setBellReady(ready: boolean): void {
    this.bellReadyPulse = ready;
    if (!ready) this.bellGlowMat.opacity = 0;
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
    this.bellSpring.impulse(-1.4);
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
    const sun = new THREE.Color();
    const fog = new THREE.Color();

    if (this.dayProgress < 0.5) {
      const k = this.dayProgress / 0.5;
      sun.lerpColors(this.sunMorning, this.sunMidday, k);
      fog.copy(this.fogMorning);
      this.skyPlaneMat.map = this.skyMorningTex;
      this.sunLight.intensity = THREE.MathUtils.lerp(1.55, 1.78, k);
      this.sunLight.position.set(
        THREE.MathUtils.lerp(3.5, 1.0, k),
        THREE.MathUtils.lerp(5.0, 6.2, k),
        3.2,
      );
    } else if (this.dayProgress < 0.84) {
      const k = (this.dayProgress - 0.5) / 0.34;
      sun.lerpColors(this.sunMidday, this.sunSunset, k);
      fog.lerpColors(this.fogMorning, this.fogSunset, k);
      this.skyPlaneMat.map = k > 0.35 ? this.skySunsetTex : this.skyMorningTex;
      this.sunLight.intensity = THREE.MathUtils.lerp(1.78, 1.38, k);
      this.sunLight.position.set(
        THREE.MathUtils.lerp(1.0, -3.4, k),
        THREE.MathUtils.lerp(6.2, 3.4, k),
        2.6,
      );
    } else {
      const k = (this.dayProgress - 0.84) / 0.16;
      sun.lerpColors(this.sunSunset, this.sunTwilight, k);
      fog.lerpColors(this.fogSunset, this.fogTwilight, k);
      this.skyPlaneMat.map = this.skyTwilightTex;
      this.sunLight.intensity = THREE.MathUtils.lerp(1.38, 0.9, k);
      this.sunLight.position.set(-3.4, 2.8, 2.4);
    }

    this.sunLight.color.copy(sun);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(fog);
    }

    const duskFactor = THREE.MathUtils.smoothstep(this.dayProgress, 0.55, 0.95);
    this.pendantLight.intensity = THREE.MathUtils.lerp(0.55, 1.75, duskFactor);
    this.fairyLight.intensity = this.decorGroups.fairy_lights.visible
      ? THREE.MathUtils.lerp(0.65, 1.9, duskFactor)
      : 0;
  }

  public update(dt: number): void {
    this.elapsed += dt;

    // Gentle cloud drift
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.position.x += dt * (0.055 + i * 0.02);
      if (c.position.x > 3.6) c.position.x = -3.6;
    }

    // Floating sunlit dust motes
    const posAttr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.dustPhases.length; i++) {
      const ph = this.dustPhases[i];
      let y = posAttr.getY(i) + dt * 0.045;
      if (y > 2.45) y = 0.25;
      const x = posAttr.getX(i) + Math.sin(this.elapsed * 0.65 + ph) * dt * 0.03;
      posAttr.setXY(i, x, y);
    }
    posAttr.needsUpdate = true;

    // Fairy lights twinkle
    if (this.decorGroups.fairy_lights.visible) {
      this.fairyBulbs.forEach((m, i) => {
        m.emissiveIntensity = 0.8 + Math.sin(this.elapsed * 3.4 + i * 1.1) * 0.28;
      });
    }

    // Lucky cat paw wave
    if (this.luckyCatPaw && this.decorGroups.lucky_cat.visible) {
      this.luckyCatPaw.rotation.x = Math.sin(this.elapsed * 3.6) * 0.44;
    }

    // Lo-fi radio gentle vibe
    if (this.radioBody && this.decorGroups.lofi_radio.visible) {
      const b = 1 + Math.sin(this.elapsed * 5.2) * 0.03;
      this.radioBody.scale.set(1, b, 1);
      this.radioNotes.forEach((n, i) => {
        const phase = (this.elapsed * 0.72 + i * 0.5) % 1;
        n.position.y = 0.26 + phase * 0.42;
        n.position.x = (i - 0.5) * 0.12 + Math.sin(phase * 6) * 0.04;
        n.scale.setScalar(1 - phase * 0.6);
      });
    }

    // Brass bell plunger spring + ready glow pulse
    const bDisp = this.bellSpring.update(dt);
    this.bellPlunger.position.y = 0.156 + Math.max(-0.03, bDisp * 0.04);
    this.bellGroup.scale.set(1 - bDisp * 0.08, 1 + bDisp * 0.1, 1 - bDisp * 0.08);
    if (this.bellReadyPulse) {
      this.bellGlowMat.opacity = 0.34 + Math.sin(this.elapsed * 5.2) * 0.22;
    }

    // Smooth plate slide
    if (this.plateGroup.visible) {
      this.plateOffset.lerp(this.plateSlideTarget, Math.min(1, dt * 7));
      this.plateGroup.position.copy(PLATE_HOME).add(this.plateOffset);
    }

    // Smooth camera focus damping
    const damp = 1 - Math.exp(-dt * 4.5);
    this.camera.position.lerp(this.desiredPos, damp);
    this.currentTarget.lerp(this.desiredTarget, damp);

    let sx = Math.sin(this.elapsed * 0.55) * 0.012;
    let sy = Math.cos(this.elapsed * 0.4) * 0.008;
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
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
