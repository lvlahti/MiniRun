import * as THREE from 'three';
import { GadgetId, GADGET_REGISTRY, TRAP_REGISTRY, TrapId } from '@rouzrun/shared';
import { createGadgetVisual } from './GadgetMeshFactory.js';
import { createTrapVisual } from './TrapMeshFactory.js';

const thumbCache = new Map<string, string>();

let sharedRenderer: THREE.WebGLRenderer | null = null;
let sharedScene: THREE.Scene | null = null;
let sharedCamera: THREE.PerspectiveCamera | null = null;
let pedestalMesh: THREE.Mesh | null = null;

function ensureOffscreenRenderer(): boolean {
  if (sharedRenderer && sharedScene && sharedCamera) return true;
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 224;
    canvas.height = 224;
    sharedRenderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    sharedRenderer.setSize(224, 224, false);
    sharedRenderer.setPixelRatio(1);
    sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
    sharedRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    sharedRenderer.toneMappingExposure = 1.15;

    sharedScene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight('#f8fafc', '#1e293b', 1.35);
    sharedScene.add(hemi);
    const key = new THREE.DirectionalLight('#fffbeb', 1.9);
    key.position.set(5, 8, 6);
    sharedScene.add(key);
    const rim = new THREE.DirectionalLight('#38bdf8', 0.85);
    rim.position.set(-5, 3, -5);
    sharedScene.add(rim);

    pedestalMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(2.3, 2.55, 0.3, 24),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65, metalness: 0.12 })
    );
    pedestalMesh.position.y = -0.18;
    sharedScene.add(pedestalMesh);

    sharedCamera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
    return true;
  } catch {
    sharedRenderer = null;
    return false;
  }
}

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const m = child as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    if (m.material) {
      if (Array.isArray(m.material)) {
        m.material.forEach((mat) => mat.dispose());
      } else {
        m.material.dispose();
      }
    }
  });
}

function renderFallbackCanvas(emoji: string, color: string): string {
  const c = document.createElement('canvas');
  c.width = 224;
  c.height = 224;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(112, 98, 16, 112, 112, 108);
  grad.addColorStop(0, `${color}55`);
  grad.addColorStop(1, 'rgba(15, 23, 42, 0.25)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 224, 224);
  ctx.font = '88px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, 112, 112);
  return c.toDataURL('image/png');
}

function createEraser3DMesh(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 1.15, 1.35),
    new THREE.MeshStandardMaterial({ color: '#a855f7', roughness: 0.35 })
  );
  body.position.y = 0.75;
  const sleeve = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 1.22, 1.4),
    new THREE.MeshStandardMaterial({ color: '#ec4899', roughness: 0.4 })
  );
  sleeve.position.set(0.55, 0.75, 0);
  const sparkle = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.45, 0),
    new THREE.MeshStandardMaterial({ color: '#facc15', emissive: '#f59e0b', emissiveIntensity: 0.5 })
  );
  sparkle.position.set(-0.9, 1.8, 0.4);
  g.rotation.set(0.25, -0.55, 0.15);
  g.add(body, sleeve, sparkle);
  return g;
}

/**
 * Generates crisp cached 3D thumbnails for Draft & Builder cards using a single
 * shared offscreen WebGLRenderer (prevents WebGL context exhaustion).
 */
export function renderItemThumbnail(
  kind: 'trap' | 'gadget' | 'eraser',
  itemId: string
): string {
  const key = `${kind}:${itemId}`;
  const existing = thumbCache.get(key);
  if (existing) return existing;

  const fallbackEmoji = kind === 'eraser' ? '🧹' : kind === 'gadget' ? '🛠️' : '💣';
  const accent =
    kind === 'eraser'
      ? '#c084fc'
      : kind === 'gadget'
      ? GADGET_REGISTRY[itemId as GadgetId]?.accentColor ?? '#14b8a6'
      : TRAP_REGISTRY[itemId as TrapId]?.accentColor ?? '#ef4444';

  if (!ensureOffscreenRenderer() || !sharedRenderer || !sharedScene || !sharedCamera) {
    const url = renderFallbackCanvas(fallbackEmoji, accent);
    thumbCache.set(key, url);
    return url;
  }

  let targetRoot: THREE.Object3D;
  if (kind === 'eraser') {
    targetRoot = createEraser3DMesh();
  } else if (kind === 'gadget') {
    const rig = createGadgetVisual(itemId as GadgetId, '#14b8a6');
    targetRoot = rig.root;
  } else {
    const rig = createTrapVisual(itemId as TrapId, '#ef4444');
    targetRoot = rig.root;
  }

  targetRoot.rotation.y = 0.65;
  sharedScene.add(targetRoot);
  targetRoot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(targetRoot);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(1.2, size.x, size.y, size.z);
  const dist = Math.max(3.6, maxDim * 1.68);
  sharedCamera.position.set(center.x + dist * 0.72, center.y + dist * 0.56, center.z + dist * 0.85);
  sharedCamera.lookAt(center.x, center.y + 0.1, center.z);

  if (pedestalMesh) {
    pedestalMesh.position.set(center.x, Math.min(0, box.min.y) - 0.18, center.z);
    const pedMat = pedestalMesh.material as THREE.MeshStandardMaterial;
    pedMat.color.set(kind === 'trap' ? '#3f1520' : kind === 'gadget' ? '#0f2f35' : '#2e1645');
  }

  sharedRenderer.clear();
  sharedRenderer.render(sharedScene, sharedCamera);
  const dataUrl = sharedRenderer.domElement.toDataURL('image/png');

  sharedScene.remove(targetRoot);
  disposeObjectTree(targetRoot);

  thumbCache.set(key, dataUrl);
  return dataUrl;
}
