import * as THREE from 'three';
import type { SyrupId } from '../types';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export function createWoodCounterTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#C99663';
  ctx.fillRect(0, 0, 512, 512);

  // Warm artisan butcher-block strips with subtle end-grain variation
  const strips = 8;
  const sh = 512 / strips;
  for (let i = 0; i < strips; i++) {
    const tone = ((i * 19) % 15) - 7;
    const r = 204 + tone;
    const g = 152 + Math.round(tone * 0.85);
    const b = 100 + Math.round(tone * 0.65);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, i * sh, 512, sh);

    // Organic wood grain waves
    for (let k = 0; k < 22; k++) {
      const y = i * sh + (k / 22) * sh;
      ctx.strokeStyle = k % 3 === 0 ? 'rgba(110,64,30,0.16)' : 'rgba(255,232,196,0.13)';
      ctx.lineWidth = 0.8 + (k % 3) * 0.65;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 32; x <= 512; x += 32) {
        ctx.lineTo(x, y + Math.sin(x * 0.018 + i * 2.1 + k * 0.7) * 2.2);
      }
      ctx.stroke();
    }

    // Subtle knot every couple strips
    if (i % 3 === 1) {
      const kx = 120 + ((i * 137) % 300);
      const ky = i * sh + sh * 0.52;
      const kg = ctx.createRadialGradient(kx, ky, 1, kx, ky, 14);
      kg.addColorStop(0, 'rgba(105,60,28,0.34)');
      kg.addColorStop(0.5, 'rgba(145,92,48,0.14)');
      kg.addColorStop(1, 'rgba(145,92,48,0)');
      ctx.fillStyle = kg;
      ctx.beginPath();
      ctx.ellipse(kx, ky, 18, 7, 0.08, 0, Math.PI * 2);
      ctx.fill();
    }

    // Plank seam
    ctx.fillStyle = 'rgba(84,48,22,0.25)';
    ctx.fillRect(0, (i + 1) * sh - 1.5, 512, 1.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1.4);
  return tex;
}

export function createMarbleSlabTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#FBF6EE';
  ctx.fillRect(0, 0, 512, 512);

  // Soft cloudy warmth
  for (let i = 0; i < 12; i++) {
    const gx = (i * 97) % 512;
    const gy = (i * 151) % 512;
    const grad = ctx.createRadialGradient(gx, gy, 10, gx, gy, 140);
    grad.addColorStop(0, 'rgba(222,208,190,0.22)');
    grad.addColorStop(1, 'rgba(222,208,190,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }

  // Delicate Carrara gold-grey veins
  for (let v = 0; v < 9; v++) {
    ctx.strokeStyle = v % 3 === 0 ? 'rgba(196,174,142,0.28)' : 'rgba(155,148,142,0.22)';
    ctx.lineWidth = v % 3 === 0 ? 2.6 : 1.3;
    ctx.beginPath();
    let x = -20;
    let y = 40 + v * 52;
    ctx.moveTo(x, y);
    while (x < 540) {
      x += 26;
      y += Math.sin(x * 0.02 + v * 1.9) * 14 + Math.cos(x * 0.05 + v) * 5;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTileWallTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#DFD1BC';
  ctx.fillRect(0, 0, 512, 512);

  const rows = 10;
  const cols = 5;
  const rw = 512 / cols;
  const rh = 512 / rows;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : rw * 0.5;
    for (let col = -1; col <= cols; col++) {
      const x = col * rw + offset;
      const y = r * rh;
      const v = ((r * 13 + col * 7) & 7) - 3;
      const grad = ctx.createLinearGradient(x, y, x, y + rh);
      grad.addColorStop(0, `rgb(${252 + v}, ${246 + v}, ${235 + v})`);
      grad.addColorStop(1, `rgb(${242 + v}, ${233 + v}, ${218 + v})`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x + 3, y + 3, rw - 6, rh - 6, 5);
      ctx.fill();

      // Subtle glossy top bevel highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x + 8, y + 5.5);
      ctx.lineTo(x + rw - 8, y + 5.5);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 1.8);
  return tex;
}

export function createAwningTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  const stripes = 10;
  const sw = 512 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#CE6B4B' : '#FAF3E6';
    ctx.fillRect(i * sw, 0, sw, 256);
  }
  // Subtle woven canvas texture lines
  ctx.fillStyle = 'rgba(59,43,33,0.045)';
  for (let y = 0; y < 256; y += 6) {
    ctx.fillRect(0, y, 512, 2);
  }
  // Soft shade gradient toward bottom valance
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255,255,255,0.12)');
  g.addColorStop(0.82, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(59,43,33,0.16)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  g.addColorStop(0, 'rgba(46, 28, 16, 0.44)');
  g.addColorStop(0.55, 'rgba(46, 28, 16, 0.22)');
  g.addColorStop(1, 'rgba(46, 28, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export function createDustMoteTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 251, 232, 0.95)');
  g.addColorStop(0.4, 'rgba(255, 238, 186, 0.48)');
  g.addColorStop(1, 'rgba(255, 238, 186, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createChalkboardTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 320);
  ctx.fillStyle = '#2E3B35';
  ctx.fillRect(0, 0, 256, 320);

  // Subtle chalk smudge background
  const smudge = ctx.createRadialGradient(128, 160, 10, 128, 160, 150);
  smudge.addColorStop(0, 'rgba(255,255,255,0.06)');
  smudge.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = smudge;
  ctx.fillRect(0, 0, 256, 320);

  // Inner chalk border
  ctx.strokeStyle = 'rgba(248, 240, 224, 0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 16, 224, 288);

  ctx.fillStyle = '#FAF2E1';
  ctx.textAlign = 'center';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.fillText('WAFFLE', 128, 66);
  ctx.fillText('WOBBLE', 128, 96);

  ctx.strokeStyle = '#DFAA47';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 114);
  ctx.lineTo(200, 114);
  ctx.stroke();

  ctx.fillStyle = '#F2D28B';
  ctx.font = 'italic 18px Georgia, serif';
  ctx.fillText('Fresh & Cozy', 128, 146);

  ctx.fillStyle = 'rgba(250, 242, 225, 0.86)';
  ctx.font = '16px sans-serif';
  ctx.fillText('• Golden Belgian', 128, 188);
  ctx.fillText('• Warm Maple', 128, 218);
  ctx.fillText('• Wild Berries', 128, 248);

  ctx.fillStyle = '#E89B7C';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('★ No Bonking! ★', 128, 284);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDialFaceTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#FAF3E4';
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();

  const cx = 128;
  const cy = 128;
  const r = 92;

  // Arc zones from bottom-left (140 deg) clockwise to bottom-right (40 deg)
  const start = (Math.PI * 3) / 4; // 135 deg
  const sweep = Math.PI * 1.5; // 270 deg total

  const drawBand = (t0: number, t1: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 24;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(cx, cy, r, start + t0 * sweep, start + t1 * sweep);
    ctx.stroke();
  };

  drawBand(0.0, 0.35, '#E9C878'); // Raw / warming
  drawBand(0.35, 0.72, '#6E9E66'); // Golden sweet spot!
  drawBand(0.72, 0.88, '#E08743'); // Crispy
  drawBand(0.88, 1.0, '#C7403B'); // Burnt!

  // Tick marks
  ctx.strokeStyle = '#3B2B21';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 12; i++) {
    const a = start + (i / 12) * sweep;
    const inner = i % 3 === 0 ? 64 : 72;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * 105, cy + Math.sin(a) * 105);
    ctx.stroke();
  }

  ctx.fillStyle = '#3B2B21';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('HEAT', cx, 206);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSyrupLabelTexture(id: SyrupId): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  const bg = id === 'maple' ? '#FAF1DF' : id === 'chocolate' ? '#F3E5D5' : '#FDF0F2';
  const accent = id === 'maple' ? '#B35D1E' : id === 'chocolate' ? '#4A2817' : '#C64062';
  const title = id === 'maple' ? 'MAPLE' : id === 'chocolate' ? 'FUDGE' : 'GLAZE';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 114, 256, 14);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 22, 216, 84);

  ctx.fillStyle = accent;
  ctx.font = 'bold 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 128, 58);

  ctx.fillStyle = '#6F5949';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('ARTISAN SYRUP', 128, 88);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStonewareSpeckleTexture(baseHex: string, rimHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Hand-thrown wheel glaze band near rim (top of UV)
  ctx.fillStyle = rimHex;
  ctx.fillRect(0, 0, 256, 36);

  // Subtle horizontal wheel rings
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1.5;
  for (let y = 44; y < 256; y += 14) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Artisanal stoneware mineral speckles
  for (let i = 0; i < 190; i++) {
    const sx = (i * 73 + 19) % 256;
    const sy = (i * 131 + 41) % 256;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(92,64,42,0.28)' : 'rgba(130,98,70,0.18)';
    ctx.beginPath();
    ctx.arc(sx, sy, 1 + (i % 2) * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStrawberrySeedTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#E34E58');
  g.addColorStop(0.55, '#D12E3D');
  g.addColorStop(1, '#A91F2E');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // Golden achenes seeds in staggered diagonal rows
  for (let r = 0; r < 10; r++) {
    const y = 22 + r * 22;
    for (let col = 0; col < 10; col++) {
      const x = col * 26 + (r % 2 === 0 ? 8 : 21);
      ctx.fillStyle = 'rgba(85, 16, 20, 0.35)';
      ctx.beginPath();
      ctx.ellipse(x, y + 1.5, 3.2, 4.4, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#F7D279';
      ctx.beginPath();
      ctx.ellipse(x, y, 2.2, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBananaSliceTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
  g.addColorStop(0, '#F6DF9C');
  g.addColorStop(0.76, '#FBF0C7');
  g.addColorStop(0.92, '#E8CE78');
  g.addColorStop(1, '#D9AF3E');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // Delicate 3-lobe banana seed core
  ctx.strokeStyle = 'rgba(176, 134, 62, 0.38)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(a) * 52, 128 + Math.sin(a) * 52);
    ctx.stroke();

    ctx.fillStyle = 'rgba(148, 102, 42, 0.45)';
    ctx.beginPath();
    ctx.arc(128 + Math.cos(a) * 32, 128 + Math.sin(a) * 32, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPlatePatternTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#FCF8F0';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle stoneware speckles on porcelain
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = 'rgba(130, 108, 86, 0.14)';
    ctx.beginPath();
    ctx.arc((i * 89) % 512, (i * 157) % 512, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hand-painted sage & terracotta concentric rim bands
  ctx.strokeStyle = '#6D8768';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(256, 256, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#D48A4B';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(256, 256, 202, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWaffleCrumbBump(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const x = (i * 53) % 256;
    const y = (i * 97) % 256;
    const v = 96 + ((i * 29) % 64);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 3, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

export function createScrapsPlaqueTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 96);
  ctx.fillStyle = '#4A3120';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#E0B25A';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 240, 80);
  ctx.fillStyle = '#FFF6E5';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SCRAPS', 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSkyGradientTexture(
  topHex: string,
  midHex: string,
  bottomHex: string,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, topHex);
  g.addColorStop(0.55, midHex);
  g.addColorStop(1, bottomHex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
