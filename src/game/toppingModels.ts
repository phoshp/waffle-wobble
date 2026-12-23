import * as THREE from 'three';
import type { ToppingId } from '../types';
import { createBananaSliceTexture, createStrawberrySeedTexture } from './textures';

let cachedStrawberryTex: THREE.CanvasTexture | null = null;
let cachedBananaTex: THREE.CanvasTexture | null = null;

/**
 * Prototype cache: builds each hero topping's geometry & shared MeshStandardMaterials
 * ONCE, then clones cheaply so having all 9 topping bowls unlocked compiles zero extra
 * shaders and shares 100% of GPU buffers.
 */
const PROTOTYPE_CACHE = new Map<ToppingId, THREE.Group>();

function getStrawberryTex(): THREE.CanvasTexture {
  if (!cachedStrawberryTex) cachedStrawberryTex = createStrawberrySeedTexture();
  return cachedStrawberryTex;
}

function getBananaTex(): THREE.CanvasTexture {
  if (!cachedBananaTex) cachedBananaTex = createBananaSliceTexture();
  return cachedBananaTex;
}

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

function buildPrototype(id: ToppingId): THREE.Group {
  const g = new THREE.Group();

  switch (id) {
    case 'butter': {
      const shape = createRoundedRectShape(0.16, 0.16, 0.025);
      const patGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.055,
        bevelEnabled: true,
        bevelThickness: 0.014,
        bevelSize: 0.012,
        bevelSegments: 2,
      });
      patGeo.rotateX(-Math.PI / 2);
      patGeo.center();

      const patMat = new THREE.MeshStandardMaterial({
        color: '#F8DA70',
        roughness: 0.24,
        metalness: 0.04,
      });
      const pat = new THREE.Mesh(patGeo, patMat);
      pat.position.y = 0.01;
      g.add(pat);

      const melt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.13, 0.014, 14),
        new THREE.MeshStandardMaterial({
          color: '#FCE38A',
          roughness: 0.12,
          metalness: 0.06,
          transparent: true,
          opacity: 0.78,
        }),
      );
      melt.position.y = -0.032;
      g.add(melt);

      const saltGeo = new THREE.BoxGeometry(0.014, 0.008, 0.014);
      const saltMat = new THREE.MeshStandardMaterial({ color: '#FFFDF5', roughness: 0.25 });
      const herbMat = new THREE.MeshStandardMaterial({ color: '#5E8A4A', roughness: 0.65 });
      for (let i = 0; i < 4; i++) {
        const dot = new THREE.Mesh(saltGeo, i === 0 ? herbMat : saltMat);
        dot.position.set(Math.cos(i * 1.7) * 0.042, 0.048, Math.sin(i * 1.7) * 0.042);
        dot.rotation.y = i * 0.8;
        g.add(dot);
      }
      break;
    }

    case 'strawberry': {
      const pts: THREE.Vector2[] = [
        new THREE.Vector2(0.001, -0.09),
        new THREE.Vector2(0.035, -0.082),
        new THREE.Vector2(0.072, -0.045),
        new THREE.Vector2(0.098, 0.008),
        new THREE.Vector2(0.104, 0.052),
        new THREE.Vector2(0.078, 0.082),
        new THREE.Vector2(0.03, 0.092),
        new THREE.Vector2(0.001, 0.092),
      ];
      const berry = new THREE.Mesh(
        new THREE.LatheGeometry(pts, 14),
        new THREE.MeshStandardMaterial({
          map: getStrawberryTex(),
          roughness: 0.22,
          metalness: 0.05,
        }),
      );
      g.add(berry);

      const leafGeo = new THREE.ConeGeometry(0.03, 0.072, 4);
      const leafMat = new THREE.MeshStandardMaterial({ color: '#4F8A42', roughness: 0.6 });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const leaf = new THREE.Mesh(leafGeo, leafMat);
        leaf.scale.set(1.1, 1, 0.35);
        leaf.position.set(Math.cos(a) * 0.046, 0.088, Math.sin(a) * 0.046);
        leaf.rotation.z = -Math.cos(a) * 1.12;
        leaf.rotation.x = Math.sin(a) * 1.12;
        g.add(leaf);
      }

      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.01, 0.014, 0.045, 5),
        new THREE.MeshStandardMaterial({ color: '#3E6E33', roughness: 0.7 }),
      );
      stem.position.y = 0.108;
      stem.rotation.z = 0.18;
      g.add(stem);
      break;
    }

    case 'whipped_cream': {
      const curvePts: THREE.Vector3[] = [];
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const angle = t * Math.PI * 5.2;
        const r = Math.max(0.004, (1 - t * 0.94) * 0.105);
        const y = -0.055 + t * 0.165;
        curvePts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
      }
      const swirlCurve = new THREE.CatmullRomCurve3(curvePts);
      const creamMat = new THREE.MeshStandardMaterial({ color: '#FFFDF7', roughness: 0.38 });
      const swirl = new THREE.Mesh(new THREE.TubeGeometry(swirlCurve, 34, 0.036, 7, false), creamMat);
      g.add(swirl);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.06, 7), creamMat);
      tip.position.set(0.005, 0.13, 0);
      tip.rotation.z = -0.22;
      g.add(tip);
      break;
    }

    case 'blueberry': {
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.082, 12, 10),
        new THREE.MeshStandardMaterial({ color: '#3F5288', roughness: 0.36, metalness: 0.04 }),
      );
      body.scale.set(1.06, 0.86, 1.06);
      g.add(body);

      const crownMat = new THREE.MeshStandardMaterial({ color: '#27345E', roughness: 0.7 });
      const dimple = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.02, 0.012, 7), crownMat);
      dimple.position.y = 0.068;
      g.add(dimple);

      const ptGeo = new THREE.ConeGeometry(0.012, 0.022, 4);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const pt = new THREE.Mesh(ptGeo, crownMat);
        pt.position.set(Math.cos(a) * 0.024, 0.075, Math.sin(a) * 0.024);
        pt.rotation.z = -Math.cos(a) * 0.45;
        pt.rotation.x = Math.sin(a) * 0.45;
        g.add(pt);
      }
      break;
    }

    case 'banana': {
      const peelMat = new THREE.MeshStandardMaterial({ color: '#E3B947', roughness: 0.55 });
      const faceMat = new THREE.MeshStandardMaterial({ map: getBananaTex(), roughness: 0.42 });
      const coin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.118, 0.048, 18),
        [peelMat, faceMat, faceMat],
      );
      g.add(coin);

      const bevelRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.113, 0.008, 6, 18),
        new THREE.MeshStandardMaterial({ color: '#F3DF9A', roughness: 0.45 }),
      );
      bevelRing.rotation.x = Math.PI / 2;
      bevelRing.position.y = 0.022;
      g.add(bevelRing);
      break;
    }

    case 'ice_cream': {
      const scoopMat = new THREE.MeshStandardMaterial({ color: '#FFF2DC', roughness: 0.54 });
      const berrySwirlMat = new THREE.MeshStandardMaterial({ color: '#E2899D', roughness: 0.48 });

      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10), scoopMat);
      dome.position.y = 0.025;
      dome.scale.set(1.02, 0.94, 1.02);
      g.add(dome);

      const ruffleGeo = new THREE.SphereGeometry(0.045, 8, 6);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const ruffle = new THREE.Mesh(ruffleGeo, i % 3 === 0 ? berrySwirlMat : scoopMat);
        ruffle.scale.set(1.15, 0.72, 1.0);
        ruffle.position.set(Math.cos(a) * 0.112, -0.032, Math.sin(a) * 0.112);
        g.add(ruffle);
      }

      const ribbonCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.085, 0.08, 0.04),
        new THREE.Vector3(-0.01, 0.145, -0.02),
        new THREE.Vector3(0.085, 0.085, 0.03),
      ]);
      const ribbon = new THREE.Mesh(
        new THREE.TubeGeometry(ribbonCurve, 12, 0.016, 6, false),
        berrySwirlMat,
      );
      g.add(ribbon);
      break;
    }

    case 'fried_egg': {
      const eggShape = new THREE.Shape();
      const lobes = 7;
      for (let i = 0; i <= 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const r = 0.155 + Math.sin(a * lobes + 0.4) * 0.022 + Math.cos(a * 3) * 0.016;
        const x = Math.cos(a) * r * 1.08;
        const y = Math.sin(a) * r * 0.94;
        if (i === 0) eggShape.moveTo(x, y);
        else eggShape.lineTo(x, y);
      }
      eggShape.closePath();

      const whiteGeo = new THREE.ExtrudeGeometry(eggShape, {
        depth: 0.022,
        bevelEnabled: true,
        bevelThickness: 0.01,
        bevelSize: 0.01,
        bevelSegments: 2,
      });
      whiteGeo.rotateX(-Math.PI / 2);
      whiteGeo.center();

      const white = new THREE.Mesh(
        whiteGeo,
        new THREE.MeshStandardMaterial({ color: '#FFFDF7', roughness: 0.26, metalness: 0.03 }),
      );
      white.position.y = -0.012;
      g.add(white);

      const yolk = new THREE.Mesh(
        new THREE.SphereGeometry(0.068, 12, 10),
        new THREE.MeshStandardMaterial({ color: '#F59F1D', roughness: 0.12, metalness: 0.08 }),
      );
      yolk.scale.set(1.0, 0.62, 1.0);
      yolk.position.set(0.018, 0.022, -0.008);
      g.add(yolk);

      const pepGeo = new THREE.SphereGeometry(0.006, 4, 4);
      const pepMat = new THREE.MeshStandardMaterial({ color: '#3B2B21' });
      for (let i = 0; i < 4; i++) {
        const p = new THREE.Mesh(pepGeo, pepMat);
        p.position.set(-0.04 + i * 0.032, 0.024 + (i === 2 ? 0.036 : 0), -0.03 + (i % 2) * 0.05);
        g.add(p);
      }
      break;
    }

    case 'cheese_wedge': {
      const s = new THREE.Shape();
      s.moveTo(-0.13, -0.085);
      s.lineTo(0.14, -0.02);
      s.lineTo(-0.07, 0.125);
      s.closePath();

      const wedgeGeo = new THREE.ExtrudeGeometry(s, {
        depth: 0.075,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.01,
        bevelSegments: 2,
      });
      wedgeGeo.rotateX(-Math.PI / 2);
      wedgeGeo.center();

      const cheese = new THREE.Mesh(
        wedgeGeo,
        new THREE.MeshStandardMaterial({ color: '#F5C242', roughness: 0.46 }),
      );
      g.add(cheese);

      const holeMat = new THREE.MeshStandardMaterial({ color: '#C68516', roughness: 0.65 });
      const holeGeo = new THREE.SphereGeometry(0.02, 8, 6);
      const holePositions = [
        { x: -0.04, y: 0.047, z: -0.01, s: 1.05 },
        { x: 0.025, y: 0.047, z: 0.025, s: 0.8 },
        { x: -0.055, y: 0.006, z: 0.06, s: 0.95 },
        { x: 0.02, y: -0.008, z: -0.04, s: 0.85 },
      ];
      for (const h of holePositions) {
        const disc = new THREE.Mesh(holeGeo, holeMat);
        disc.scale.set(h.s, 0.35 * h.s, h.s);
        disc.position.set(h.x, h.y, h.z);
        g.add(disc);
      }
      break;
    }

    case 'mystery_sprinkles': {
      const colors = [0xff7eb3, 0x6dd5b4, 0xffcf56, 0x9b8dff, 0xff9f68];
      const jimmyGeo = new THREE.CapsuleGeometry(0.016, 0.058, 4, 6);
      const jimmyMats = colors.map(
        (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.22, metalness: 0.06 }),
      );
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const r = 0.032 + (i % 3) * 0.022;
        const jimmy = new THREE.Mesh(jimmyGeo, jimmyMats[i % jimmyMats.length]);
        jimmy.position.set(Math.cos(a) * r, -0.015 + (i % 2) * 0.022, Math.sin(a) * r);
        jimmy.rotation.set(0.9 + i * 0.5, a, 1.1);
        g.add(jimmy);
      }

      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.036, 0),
        new THREE.MeshStandardMaterial({
          color: '#FFD15C',
          emissive: '#F5A623',
          emissiveIntensity: 0.25,
          metalness: 0.55,
          roughness: 0.22,
        }),
      );
      star.scale.set(1.1, 0.55, 1.1);
      star.position.y = 0.036;
      g.add(star);
      break;
    }
  }

  return g;
}

/**
 * Returns a fast cloned instance sharing all geometries and materials from the prototype cache.
 * Set `castShadows = false` for dense bowl filler pieces to save ~150+ shadow draw calls!
 */
export function createHeroToppingMesh(
  id: ToppingId,
  scale = 1,
  castShadows = true,
): THREE.Group {
  let proto = PROTOTYPE_CACHE.get(id);
  if (!proto) {
    proto = buildPrototype(id);
    PROTOTYPE_CACHE.set(id, proto);
  }
  const clone = proto.clone(true);
  clone.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = castShadows;
      obj.receiveShadow = true;
    }
  });
  if (scale !== 1) {
    clone.scale.setScalar(scale);
  }
  return clone;
}
