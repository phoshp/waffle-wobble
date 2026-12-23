import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export function createWoodCounterTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#CFA170';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle plank bands
  const planks = 6;
  const ph = 512 / planks;
  for (let p = 0; p < planks; p++) {
    const shade = (p % 2 === 0 ? 1 : -1) * 6 + ((p * 17) % 9) - 4;
    ctx.fillStyle = `rgb(${208 + shade}, ${160 + shade}, ${109 + shade})`;
    ctx.fillRect(0, p * ph, 512, ph - 2);

    // Fine wood grain lines
    for (let g = 0; g < 18; g++) {
      const y = p * ph + (g / 18) * ph + (Math.random() - 0.5) * 3;
      ctx.strokeStyle = g % 3 === 0 ? 'rgba(130, 82, 42, 0.14)' : 'rgba(255, 232, 198, 0.12)';
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 64; x <= 512; x += 64) {
        ctx.lineTo(x, y + Math.sin(x * 0.015 + p * 2 + g) * 2.5);
      }
      ctx.stroke();
    }

    // Seam line
    ctx.fillStyle = 'rgba(92, 58, 30, 0.22)';
    ctx.fillRect(0, (p + 1) * ph - 2, 512, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

export function createTileWallTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#EFE3CF';
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const cols = 4;
  const rw = 256 / cols;
  const rh = 256 / rows;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : rw * 0.5;
    for (let col = -1; col <= cols; col++) {
      const x = col * rw + offset;
      const y = r * rh;
      const tone = ((r * 7 + col * 13) & 3) * 3;
      ctx.fillStyle = `rgb(${248 - tone}, ${240 - tone}, ${225 - tone})`;
      ctx.beginPath();
      ctx.roundRect(x + 2, y + 2, rw - 4, rh - 4, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(182, 158, 130, 0.26)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

export function createAwningTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  const stripes = 8;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#D47353' : '#FAF3E6';
    ctx.fillRect(i * sw, 0, sw, 128);
  }
  ctx.fillStyle = 'rgba(59, 43, 33, 0.08)';
  ctx.fillRect(0, 108, 256, 20);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createWaffleGridBump(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, 256, 256);

  const cells = 4;
  const step = 256 / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const grad = ctx.createRadialGradient(
        x * step + step / 2,
        y * step + step / 2,
        6,
        x * step + step / 2,
        y * step + step / 2,
        step * 0.44,
      );
      grad.addColorStop(0, '#282828');
      grad.addColorStop(0.75, '#4A4A4A');
      grad.addColorStop(1, '#EFEFEF');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x * step + 7, y * step + 7, step - 14, step - 14, 8);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createPlatePatternTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#FFFDF8';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle sage rim ring
  ctx.strokeStyle = '#7E9979';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#D99E4E';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createScrapsSignTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(160, 64);
  ctx.fillStyle = '#735139';
  ctx.fillRect(0, 0, 160, 64);
  ctx.strokeStyle = '#D5C3A8';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 152, 56);
  ctx.fillStyle = '#FAF3E6';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SCRAPS', 80, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
