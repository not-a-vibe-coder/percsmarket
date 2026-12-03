import * as THREE from "three";
import { drawCoinEdge, drawCoinFace, type CoinFaceSpec } from "./coinFaces";

/** Coin is 1 unit across; thickness as a fraction of the diameter. */
export const COIN_THICKNESS = 0.085;

export interface CoinSkin {
  front: THREE.Texture;
  back: THREE.Texture;
  edge: THREE.Texture;
}

export interface Coin {
  group: THREE.Group;
  front: THREE.MeshPhysicalMaterial;
  back: THREE.MeshPhysicalMaterial;
  edge: THREE.MeshPhysicalMaterial;
  setSkin(skin: CoinSkin): void;
  setOpacity(o: number): void;
  dispose(): void;
}

const tex = (canvas: HTMLCanvasElement, anisotropy: number) => {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
};

export function buildSkin(
  spec: Omit<CoinFaceSpec, "side" | "price"> & { yesPrice: string; noPrice: string },
  anisotropy = 8,
): CoinSkin {
  const edge = tex(drawCoinEdge(spec), anisotropy);
  edge.wrapS = THREE.RepeatWrapping;
  edge.repeat.set(3, 1);
  return {
    front: tex(drawCoinFace({ ...spec, side: "YES", price: spec.yesPrice }), anisotropy),
    back: tex(drawCoinFace({ ...spec, side: "NO", price: spec.noPrice }), anisotropy),
    edge,
  };
}

export function disposeSkin(skin: CoinSkin) {
  skin.front.dispose();
  skin.back.dispose();
  skin.edge.dispose();
}

const faceMaterial = () =>
  new THREE.MeshPhysicalMaterial({
    roughness: 0.34,
    metalness: 0.18,
    clearcoat: 1,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.55,
    transparent: true,
  });

/**
 * Two circle faces (front at +z, back at −z rotated π about Y so its art reads
 * the right way round after a half flip), a reeded open cylinder for the edge,
 * and a thin torus bevel on each face.
 */
export function createCoin(segments = 128): Coin {
  const group = new THREE.Group();
  const half = COIN_THICKNESS / 2;

  const front = faceMaterial();
  const back = faceMaterial();
  const edge = new THREE.MeshPhysicalMaterial({
    roughness: 0.3,
    metalness: 0.55,
    clearcoat: 0.6,
    envMapIntensity: 0.8,
    transparent: true,
  });

  const faceGeo = new THREE.CircleGeometry(0.5, segments);
  const frontMesh = new THREE.Mesh(faceGeo, front);
  frontMesh.position.z = half;
  const backMesh = new THREE.Mesh(faceGeo, back);
  backMesh.position.z = -half;
  backMesh.rotation.y = Math.PI;

  const edgeGeo = new THREE.CylinderGeometry(0.5, 0.5, COIN_THICKNESS, segments, 1, true);
  edgeGeo.rotateX(Math.PI / 2);
  const edgeMesh = new THREE.Mesh(edgeGeo, edge);

  const bevelGeo = new THREE.TorusGeometry(0.5 - 0.006, 0.012, 12, segments);
  const bevelFront = new THREE.Mesh(bevelGeo, edge);
  bevelFront.position.z = half - 0.004;
  const bevelBack = new THREE.Mesh(bevelGeo, edge);
  bevelBack.position.z = -half + 0.004;

  group.add(frontMesh, backMesh, edgeMesh, bevelFront, bevelBack);

  return {
    group,
    front,
    back,
    edge,
    setSkin(skin) {
      front.map = skin.front;
      back.map = skin.back;
      edge.map = skin.edge;
      front.needsUpdate = back.needsUpdate = edge.needsUpdate = true;
    },
    setOpacity(o) {
      front.opacity = back.opacity = edge.opacity = o;
      group.visible = o > 0.01;
    },
    dispose() {
      faceGeo.dispose();
      edgeGeo.dispose();
      bevelGeo.dispose();
      front.dispose();
      back.dispose();
      edge.dispose();
    },
  };
}

/**
 * Perspective camera where one world unit equals one CSS pixel at z = 0, so
 * DOM rectangles can be used directly as 3D anchors.
 */
export function fitPixelCamera(camera: THREE.PerspectiveCamera, vw: number, vh: number) {
  const D = Math.min(2200, Math.max(1000, 1500 * Math.min(vw / 1440, vh / 900)));
  camera.position.set(0, 0, D);
  camera.fov = (2 * Math.atan(vh / 2 / D) * 180) / Math.PI;
  camera.aspect = vw / vh;
  camera.near = 10;
  camera.far = D * 4;
  camera.updateProjectionMatrix();
}

export interface ScreenPose {
  /** Centre in viewport px. */
  x: number;
  y: number;
  /** Diameter in px. */
  size: number;
  /** Degrees. rz = CSS rotateZ, ry = spin about the vertical axis. */
  rz: number;
  ry: number;
  rx: number;
  z: number;
  opacity: number;
}

export function placeCoin(coin: Coin, p: ScreenPose, vw: number, vh: number) {
  const d = Math.PI / 180;
  coin.group.position.set(p.x - vw / 2, vh / 2 - p.y, p.z);
  coin.group.scale.setScalar(Math.max(0.0001, p.size));
  coin.group.rotation.set(p.rx * d, p.ry * d, -p.rz * d, "ZYX");
  coin.setOpacity(p.opacity);
}

export function lerpPose(a: ScreenPose, b: ScreenPose, t: number): ScreenPose {
  const l = (x: number, y: number) => x + (y - x) * t;
  return {
    x: l(a.x, b.x),
    y: l(a.y, b.y),
    size: l(a.size, b.size),
    rz: l(a.rz, b.rz),
    ry: l(a.ry, b.ry),
    rx: l(a.rx, b.rx),
    z: l(a.z, b.z),
    opacity: l(a.opacity, b.opacity),
  };
}
