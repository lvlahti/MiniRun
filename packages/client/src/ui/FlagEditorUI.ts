import {
  FlagMountSide,
  FlagShape,
  FlagSize,
  VehicleFlagConfig,
  createDefaultFlagConfig,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';

type DrawTool = 'pencil' | 'brush' | 'eraser' | 'fill' | 'picker' | 'line' | 'rect' | 'circle' | 'triangle' | 'star';

const PRESET_COLORS = [
  '#ef4444', '#f97316', '#facc15', '#22c55e', '#14b8a6', '#38bdf8',
  '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff', '#0f172a', '#64748b',
];

export function openFlagEditorModal(
  currentFlag: VehicleFlagConfig | undefined,
  audio: AudioManager,
  onSave: (flag: VehicleFlagConfig) => void
): void {
  const cfg: VehicleFlagConfig = currentFlag
    ? { ...createDefaultFlagConfig(), ...currentFlag }
    : createDefaultFlagConfig();
  cfg.enabled = true;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.style.zIndex = '500';
  overlay.innerHTML = `
    <div class="cartoon-panel modal-card" style="width:min(820px,96vw);max-height:92vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">🚩 Custom Vehicle Flag Studio</h2>
        <button class="btn btn-dark btn-sm" id="fe-close">✕</button>
      </div>

      <div style="display:grid;grid-template-columns:1fr 240px;gap:14px;align-items:start;">
        <div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">
            ${(
              [
                ['pencil', '✏️ Pencil'],
                ['brush', '🖌️ Brush'],
                ['eraser', '🧽 Eraser'],
                ['fill', '🪣 Fill'],
                ['picker', '💉 Picker'],
                ['line', '╱ Line'],
                ['rect', '▭ Rect'],
                ['circle', '◯ Circle'],
                ['triangle', '△ Triangle'],
                ['star', '★ Star'],
              ] as Array<[DrawTool, string]>
            )
              .map(([k, lbl]) => `<button class="btn btn-xs ${k === 'brush' ? 'btn-cyan' : 'btn-dark'} fe-tool" data-tool="${k}">${lbl}</button>`)
              .join('')}
          </div>

          <div style="background:#020617;padding:10px;border-radius:14px;border:2px solid #334155;display:flex;justify-content:center;">
            <canvas id="fe-canvas" width="256" height="128" style="width:512px;max-width:100%;height:auto;aspect-ratio:2/1;image-rendering:pixelated;border:2px dashed #475569;border-radius:8px;background:repeating-conic-gradient(#1e293b 0% 25%,#0f172a 0% 50%) 50% / 16px 16px;cursor:crosshair;"></canvas>
          </div>

          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px;">
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              ${PRESET_COLORS.map((c) => `<button class="swatch fe-col" data-col="${c}" style="width:24px;height:24px;background:${c};"></button>`).join('')}
            </div>
            <input type="color" id="fe-color-pick" value="#ef4444" style="width:32px;height:28px;border:none;background:transparent;cursor:pointer;"/>
            <label style="font-size:12px;">Size: <input type="range" id="fe-size" min="1" max="16" value="5" style="width:78px;"/></label>
            <button class="btn btn-dark btn-xs" id="fe-undo">↩ Undo</button>
            <button class="btn btn-dark btn-xs" id="fe-redo">↪ Redo</button>
            <button class="btn btn-dark btn-xs" id="fe-fillbg">🎨 Fill BG</button>
            <button class="btn btn-red btn-xs" id="fe-clear">🗑 Clear</button>
          </div>

          <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-top:8px;font-size:12px;">
            <b>Templates:</b>
            <button class="btn btn-dark btn-xs fe-tpl" data-tpl="checker">🏁 Checkered</button>
            <button class="btn btn-dark btn-xs fe-tpl" data-tpl="tricolor">🇮🇷 Tricolor Wave</button>
            <button class="btn btn-dark btn-xs fe-tpl" data-tpl="stripes">⚡ Racing Stripes</button>
            <button class="btn btn-dark btn-xs fe-tpl" data-tpl="star">⭐ Champion Star</button>
            <button class="btn btn-dark btn-xs fe-tpl" data-tpl="flame">🔥 Neon Bolt</button>
          </div>
        </div>

        <div style="display:grid;gap:10px;font-size:12.5px;">
          <label>Flag Shape
            <select class="field-select" id="fe-shape">
              <option value="rect" ${cfg.shape === 'rect' ? 'selected' : ''}>Rectangle (Classic)</option>
              <option value="pennant" ${cfg.shape === 'pennant' ? 'selected' : ''}>Triangle Pennant</option>
              <option value="swallowtail" ${cfg.shape === 'swallowtail' ? 'selected' : ''}>Swallowtail Banner</option>
            </select>
          </label>
          <label>Flag Size
            <select class="field-select" id="fe-fsize">
              <option value="sm" ${cfg.size === 'sm' ? 'selected' : ''}>Small</option>
              <option value="md" ${cfg.size === 'md' ? 'selected' : ''}>Medium</option>
              <option value="lg" ${cfg.size === 'lg' ? 'selected' : ''}>Large</option>
            </select>
          </label>
          <label>Mount Side
            <select class="field-select" id="fe-side">
              <option value="center" ${cfg.mountSide === 'center' ? 'selected' : ''}>Center Rear</option>
              <option value="left" ${cfg.mountSide === 'left' ? 'selected' : ''}>Left Rear</option>
              <option value="right" ${cfg.mountSide === 'right' ? 'selected' : ''}>Right Rear</option>
            </select>
          </label>
          <label>Pole Color
            <input type="color" id="fe-polecol" value="${cfg.poleColor}" style="width:100%;height:32px;border-radius:8px;"/>
          </label>
          <div style="background:rgba(15,23,42,0.7);border-radius:12px;padding:8px;text-align:center;">
            <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px;">Live Wind Wave Preview</div>
            <canvas id="fe-wind-prev" width="160" height="90" style="width:160px;height:90px;border-radius:8px;background:#0f172a;"></canvas>
            <input type="range" id="fe-wind-spd" min="0" max="3" step="0.2" value="1.2" style="width:100%;"/>
          </div>
          <button class="btn btn-green" id="fe-save" style="font-size:16px;">✓ Save Custom Flag</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  const canvas = overlay.querySelector('#fe-canvas') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const prevCanvas = overlay.querySelector('#fe-wind-prev') as HTMLCanvasElement;
  const prevCtx = prevCanvas.getContext('2d')!;

  let tool: DrawTool = 'brush';
  let activeColor = '#ef4444';
  let brushSize = 5;
  let drawing = false;
  let startPt = { x: 0, y: 0 };
  let lastPt = { x: 0, y: 0 };
  let preShapeSnapshot: ImageData | null = null;
  const undoStack: ImageData[] = [];
  const redoStack: ImageData[] = [];
  let windStrength = 1.2;
  let animHandle = 0;

  const pushHistory = () => {
    undoStack.push(ctx.getImageData(0, 0, 256, 128));
    if (undoStack.length > 30) undoStack.shift();
    redoStack.length = 0;
  };

  if (cfg.imageDataUrl) {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, 256, 128);
      pushHistory();
    };
    img.src = cfg.imageDataUrl;
  } else {
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#facc15';
    drawStar(ctx, 128, 64, 5, 36, 16);
    pushHistory();
  }

  const getCoords = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(255, Math.floor(((e.clientX - rect.left) / rect.width) * 256))),
      y: Math.max(0, Math.min(127, Math.floor(((e.clientY - rect.top) / rect.height) * 128))),
    };
  };

  const applyFloodFill = (sx: number, sy: number, fillHex: string) => {
    const img = ctx.getImageData(0, 0, 256, 128);
    const d = img.data;
    const idx0 = (sy * 256 + sx) * 4;
    const tr = d[idx0], tg = d[idx0 + 1], tb = d[idx0 + 2], ta = d[idx0 + 3];
    const tmp = document.createElement('canvas').getContext('2d')!;
    tmp.fillStyle = fillHex;
    tmp.fillRect(0, 0, 1, 1);
    const fc = tmp.getImageData(0, 0, 1, 1).data;
    if (tr === fc[0] && tg === fc[1] && tb === fc[2] && ta === fc[3]) return;
    const stack = [sx + sy * 256];
    const seen = new Uint8Array(256 * 128);
    while (stack.length > 0) {
      const p = stack.pop()!;
      if (seen[p]) continue;
      seen[p] = 1;
      const i = p * 4;
      if (
        Math.abs(d[i] - tr) > 12 ||
        Math.abs(d[i + 1] - tg) > 12 ||
        Math.abs(d[i + 2] - tb) > 12 ||
        Math.abs(d[i + 3] - ta) > 12
      ) {
        continue;
      }
      d[i] = fc[0];
      d[i + 1] = fc[1];
      d[i + 2] = fc[2];
      d[i + 3] = 255;
      const x = p % 256;
      const y = (p / 256) | 0;
      if (x > 0) stack.push(p - 1);
      if (x < 255) stack.push(p + 1);
      if (y > 0) stack.push(p - 256);
      if (y < 127) stack.push(p + 256);
    }
    ctx.putImageData(img, 0, 0);
  };

  canvas.addEventListener('pointerdown', (e) => {
    const pt = getCoords(e);
    if (tool === 'picker') {
      const px = ctx.getImageData(pt.x, pt.y, 1, 1).data;
      activeColor = `#${[px[0], px[1], px[2]].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
      (overlay.querySelector('#fe-color-pick') as HTMLInputElement).value = activeColor;
      return;
    }
    if (tool === 'fill') {
      pushHistory();
      applyFloodFill(pt.x, pt.y, activeColor);
      return;
    }
    drawing = true;
    startPt = pt;
    lastPt = pt;
    pushHistory();
    if (['line', 'rect', 'circle', 'triangle', 'star'].includes(tool)) {
      preShapeSnapshot = ctx.getImageData(0, 0, 256, 128);
    } else {
      drawStroke(pt, pt);
    }
  });

  const drawStroke = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    ctx.save();
    if (tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
    } else {
      ctx.strokeStyle = activeColor;
      ctx.fillStyle = activeColor;
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = tool === 'pencil' ? Math.max(1, Math.round(brushSize * 0.45)) : brushSize;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  };

  window.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const pt = getCoords(e);
    if (preShapeSnapshot) {
      ctx.putImageData(preShapeSnapshot, 0, 0);
      ctx.save();
      ctx.fillStyle = activeColor;
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = Math.max(2, brushSize * 0.5);
      if (tool === 'line') {
        ctx.beginPath();
        ctx.moveTo(startPt.x, startPt.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      } else if (tool === 'rect') {
        ctx.fillRect(Math.min(startPt.x, pt.x), Math.min(startPt.y, pt.y), Math.abs(pt.x - startPt.x), Math.abs(pt.y - startPt.y));
      } else if (tool === 'circle') {
        const rx = Math.abs(pt.x - startPt.x);
        const ry = Math.abs(pt.y - startPt.y);
        ctx.beginPath();
        ctx.ellipse(startPt.x, startPt.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (tool === 'triangle') {
        ctx.beginPath();
        ctx.moveTo((startPt.x + pt.x) * 0.5, Math.min(startPt.y, pt.y));
        ctx.lineTo(Math.max(startPt.x, pt.x), Math.max(startPt.y, pt.y));
        ctx.lineTo(Math.min(startPt.x, pt.x), Math.max(startPt.y, pt.y));
        ctx.closePath();
        ctx.fill();
      } else if (tool === 'star') {
        const r = Math.hypot(pt.x - startPt.x, pt.y - startPt.y);
        drawStar(ctx, startPt.x, startPt.y, 5, r, r * 0.45);
      }
      ctx.restore();
    } else {
      drawStroke(lastPt, pt);
      lastPt = pt;
    }
  });

  window.addEventListener('pointerup', () => {
    drawing = false;
    preShapeSnapshot = null;
  });

  // Animate simple 2D wave preview using actual canvas pixels
  const renderWindLoop = (ms: number) => {
    if (!overlay.isConnected) return;
    prevCtx.clearRect(0, 0, 160, 90);
    // Pole
    prevCtx.fillStyle = (overlay.querySelector('#fe-polecol') as HTMLInputElement).value;
    prevCtx.fillRect(16, 10, 4, 72);
    const cols = 32;
    const sw = 120 / cols;
    const t = ms * 0.006 * Math.max(0.2, windStrength);
    for (let c = 0; c < cols; c++) {
      const waveY = Math.sin(t - c * 0.28) * (c / cols) * 6.5 * windStrength;
      prevCtx.drawImage(canvas, (c / cols) * 256, 0, 256 / cols, 128, 20 + c * sw, 14 + waveY, sw + 0.5, 58);
    }
    animHandle = requestAnimationFrame(renderWindLoop);
  };
  animHandle = requestAnimationFrame(renderWindLoop);

  overlay.querySelectorAll('.fe-tool').forEach((btn) =>
    btn.addEventListener('click', () => {
      tool = (btn as HTMLElement).dataset.tool as DrawTool;
      overlay.querySelectorAll('.fe-tool').forEach((b) => b.classList.remove('btn-cyan'));
      overlay.querySelectorAll('.fe-tool').forEach((b) => b.classList.add('btn-dark'));
      btn.classList.remove('btn-dark');
      btn.classList.add('btn-cyan');
    })
  );
  overlay.querySelectorAll('.fe-col').forEach((btn) =>
    btn.addEventListener('click', () => {
      activeColor = (btn as HTMLElement).dataset.col!;
      (overlay.querySelector('#fe-color-pick') as HTMLInputElement).value = activeColor;
    })
  );
  overlay.querySelector('#fe-color-pick')?.addEventListener('input', (e) => {
    activeColor = (e.target as HTMLInputElement).value;
  });
  overlay.querySelector('#fe-size')?.addEventListener('input', (e) => {
    brushSize = Number((e.target as HTMLInputElement).value);
  });
  overlay.querySelector('#fe-wind-spd')?.addEventListener('input', (e) => {
    windStrength = Number((e.target as HTMLInputElement).value);
  });
  overlay.querySelector('#fe-undo')?.addEventListener('click', () => {
    const snap = undoStack.pop();
    if (!snap) return;
    redoStack.push(ctx.getImageData(0, 0, 256, 128));
    ctx.putImageData(snap, 0, 0);
  });
  overlay.querySelector('#fe-redo')?.addEventListener('click', () => {
    const snap = redoStack.pop();
    if (!snap) return;
    undoStack.push(ctx.getImageData(0, 0, 256, 128));
    ctx.putImageData(snap, 0, 0);
  });
  overlay.querySelector('#fe-fillbg')?.addEventListener('click', () => {
    pushHistory();
    ctx.fillStyle = activeColor;
    ctx.fillRect(0, 0, 256, 128);
  });
  overlay.querySelector('#fe-clear')?.addEventListener('click', () => {
    pushHistory();
    ctx.clearRect(0, 0, 256, 128);
  });
  overlay.querySelectorAll('.fe-tpl').forEach((btn) =>
    btn.addEventListener('click', () => {
      pushHistory();
      const tpl = (btn as HTMLElement).dataset.tpl!;
      ctx.clearRect(0, 0, 256, 128);
      if (tpl === 'checker') {
        for (let y = 0; y < 128; y += 16) {
          for (let x = 0; x < 256; x += 16) {
            ctx.fillStyle = ((x / 16 + y / 16) & 1) === 0 ? '#0f172a' : '#f8fafc';
            ctx.fillRect(x, y, 16, 16);
          }
        }
      } else if (tpl === 'tricolor') {
        ctx.fillStyle = '#16a34a';
        ctx.fillRect(0, 0, 256, 43);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 43, 256, 42);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(0, 85, 256, 43);
        ctx.fillStyle = '#dc2626';
        drawStar(ctx, 128, 64, 4, 12, 6);
      } else if (tpl === 'stripes') {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 256, 128);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(0, 28, 256, 20);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(0, 80, 256, 20);
      } else if (tpl === 'star') {
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(0, 0, 256, 128);
        ctx.fillStyle = '#facc15';
        drawStar(ctx, 128, 64, 5, 44, 18);
      } else {
        ctx.fillStyle = '#7c3aed';
        ctx.fillRect(0, 0, 256, 128);
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(40, 128);
        ctx.lineTo(140, 0);
        ctx.lineTo(220, 0);
        ctx.lineTo(120, 128);
        ctx.fill();
      }
    })
  );

  const cleanup = () => {
    cancelAnimationFrame(animHandle);
    overlay.remove();
  };
  overlay.querySelector('#fe-close')?.addEventListener('click', () => {
    audio.playClick();
    cleanup();
  });
  overlay.querySelector('#fe-save')?.addEventListener('click', () => {
    audio.playClick();
    onSave({
      enabled: true,
      imageDataUrl: canvas.toDataURL('image/png'),
      shape: (overlay.querySelector('#fe-shape') as HTMLSelectElement).value as FlagShape,
      size: (overlay.querySelector('#fe-fsize') as HTMLSelectElement).value as FlagSize,
      poleColor: (overlay.querySelector('#fe-polecol') as HTMLInputElement).value,
      mountSide: (overlay.querySelector('#fe-side') as HTMLSelectElement).value as FlagMountSide,
    });
    cleanup();
  });
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spikes: number,
  outerR: number,
  innerR: number
): void {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
  ctx.fill();
}
