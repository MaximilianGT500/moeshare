import {
  AnimationMixer,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  Euler,
  GridHelper,
  Group,
  HemisphereLight,
  Loader,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PMREMGenerator,
  Points,
  PointsMaterial,
  Scene,
  Texture,
  Timer,
  Vector3,
  WebGLRenderer,
  type AnimationClip,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { ModelFormat } from '../../lib/types';

export interface ModelInfo {
  triangles: number;
  points: number;
  size: [number, number, number];
  animated: boolean;
}

export interface ModelHandle {
  info: ModelInfo;
  reset: () => void;
  setWireframe: (on: boolean) => void;
  setSpin: (on: boolean) => void;
  setColor: (color: string) => void;
  dispose: () => void;
}

interface Loaded {
  object: Object3D;
  tinted: MeshStandardMaterial[];
  upright: boolean;
  animations: AnimationClip[];
}

async function download(url: string, onProgress: (fraction: number) => void, signal: AbortSignal) {
  const response = await fetch(url, { credentials: 'same-origin', signal });
  if (!response.ok) throw new Error(String(response.status));
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || !total) return response.arrayBuffer();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(Math.min(1, loaded / total));
  }
  const data = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data.buffer;
}

const plain = (color: string) => new MeshStandardMaterial({ color: new Color(color), roughness: 0.62, metalness: 0.06, side: 2 });

function fromGeometry(geometry: BufferGeometry, color: string, faces: boolean): Loaded {
  const colored = geometry.hasAttribute('color');
  if (!faces) {
    geometry.computeBoundingSphere();
    const material = new PointsMaterial({
      size: (geometry.boundingSphere?.radius || 1) / 300,
      vertexColors: colored,
      color: colored ? '#ffffff' : color,
    });
    return { object: new Points(geometry, material), tinted: [], upright: false, animations: [] };
  }
  if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
  const material = plain(colored ? '#ffffff' : color);
  material.vertexColors = colored;
  return { object: new Mesh(geometry, material), tinted: colored ? [] : [material], upright: false, animations: [] };
}

async function parse(format: ModelFormat, data: ArrayBuffer, color: string): Promise<Loaded> {
  if (format === 'stl') {
    const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
    const geometry = new STLLoader().parse(data);
    geometry.deleteAttribute('normal');
    return { ...fromGeometry(geometry, color, true), upright: true };
  }
  if (format === 'ply') {
    const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js');
    const geometry = new PLYLoader().parse(data);
    return fromGeometry(geometry, color, Boolean(geometry.index));
  }
  if (format === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    const object = new OBJLoader().parse(new TextDecoder().decode(data));
    const material = plain(color);
    object.traverse((node) => {
      if (node instanceof Mesh) {
        node.material = material;
        if (!node.geometry.hasAttribute('normal')) node.geometry.computeVertexNormals();
      }
    });
    return { object, tinted: [material], upright: false, animations: [] };
  }
  if (format === '3mf') {
    const { ThreeMFLoader } = await import('three/addons/loaders/3MFLoader.js');
    const object = new ThreeMFLoader().parse(data);
    const material = plain(color);
    let tinted = false;
    object.traverse((node) => {
      if (!(node instanceof Mesh) || (node.material as Material).name !== Loader.DEFAULT_MATERIAL_NAME) return;
      (node.material as Material).dispose();
      node.material = material;
      if (!node.geometry.hasAttribute('normal')) node.geometry.computeVertexNormals();
      tinted = true;
    });
    return { object, tinted: tinted ? [material] : [], upright: true, animations: [] };
  }
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().parseAsync(data, '');
  return { object: gltf.scene, tinted: [], upright: false, animations: gltf.animations };
}

const materialsOf = (node: Object3D): Material[] => {
  const material = (node as Mesh).material;
  return material ? (Array.isArray(material) ? material : [material]) : [];
};

function release(root: Object3D) {
  root.traverse((node) => {
    const geometry = (node as Mesh).geometry;
    if (geometry) geometry.dispose();
    for (const material of materialsOf(node)) {
      for (const value of Object.values(material)) if (value instanceof Texture) value.dispose();
      material.dispose();
    }
  });
}

function measure(root: Object3D): Pick<ModelInfo, 'triangles' | 'points'> {
  let triangles = 0;
  let points = 0;
  root.traverse((node) => {
    const geometry = (node as Mesh).geometry as BufferGeometry | undefined;
    if (!geometry || !geometry.attributes.position) return;
    const count = geometry.index ? geometry.index.count : geometry.attributes.position.count;
    if (node instanceof Points) points += geometry.attributes.position.count;
    else if ((node as Mesh).isMesh) triangles += Math.round(count / 3);
  });
  return { triangles, points };
}

export async function openModel(
  host: HTMLElement,
  url: string,
  format: ModelFormat,
  { color, line, onProgress, signal }: { color: string; line: string; onProgress: (fraction: number) => void; signal: AbortSignal }
): Promise<ModelHandle> {
  const data = await download(url, onProgress, signal);
  const loaded = await parse(format, data, color);
  if (signal.aborted) {
    release(loaded.object);
    throw new DOMException('Abgebrochen', 'AbortError');
  }

  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' });
  host.appendChild(canvas);

  const scene = new Scene();
  const environment = new PMREMGenerator(renderer);
  const room = environment.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = room.texture;
  scene.environmentIntensity = 0.55;
  scene.add(new HemisphereLight('#ffffff', '#6b6375', 0.8));
  const sun = new DirectionalLight('#ffffff', 1.6);
  sun.position.set(3, 5, 4);
  scene.add(sun);

  const holder = new Group();
  const raw = new Box3().setFromObject(loaded.object);
  const size = raw.getSize(new Vector3());
  if (loaded.upright) loaded.object.setRotationFromEuler(new Euler(-Math.PI / 2, 0, 0));
  holder.add(loaded.object);
  scene.add(holder);
  holder.updateMatrixWorld(true);
  const box = new Box3().setFromObject(holder);
  const center = box.getCenter(new Vector3());
  const span = box.getSize(new Vector3());
  const reach = Math.max(span.length() / 2, 0.0001);
  holder.position.sub(center);

  const grid = new GridHelper(reach * 4, 20, line, line);
  grid.position.y = -span.y / 2;
  for (const material of materialsOf(grid)) {
    material.transparent = true;
    material.opacity = 0.35;
  }
  scene.add(grid);

  const camera = new PerspectiveCamera(38, 1, reach / 100, reach * 100);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = reach * 0.4;
  controls.maxDistance = reach * 12;
  controls.autoRotateSpeed = 1.6;
  let dirty = true;
  controls.addEventListener('change', () => {
    dirty = true;
  });
  controls.addEventListener('start', () => {
    canvas.style.cursor = 'grabbing';
  });
  controls.addEventListener('end', () => {
    canvas.style.cursor = 'grab';
  });

  const reset = () => {
    const portrait = Math.max(1, 1 / camera.aspect);
    const distance = (reach / Math.sin(((camera.fov / 2) * Math.PI) / 180)) * 1.02 * portrait;
    camera.position.copy(new Vector3(0.62, 0.42, 0.86).normalize().multiplyScalar(distance));
    controls.target.set(0, 0, 0);
    controls.update();
    dirty = true;
  };

  let first = true;
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    if (first) {
      first = false;
      reset();
    }
    dirty = true;
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  const mixer = loaded.animations.length ? new AnimationMixer(loaded.object) : null;
  if (mixer) mixer.clipAction(loaded.animations[0]).play();
  const timer = new Timer();
  renderer.setAnimationLoop((time) => {
    timer.update(time);
    const moved = controls.update();
    if (mixer) mixer.update(timer.getDelta());
    if (!dirty && !moved && !mixer) return;
    dirty = false;
    renderer.render(scene, camera);
  });

  return {
    info: { ...measure(loaded.object), size: [size.x, size.y, size.z], animated: Boolean(mixer) },
    reset,
    setWireframe: (on) => {
      loaded.object.traverse((node) => {
        for (const material of materialsOf(node)) if ('wireframe' in material) (material as MeshStandardMaterial).wireframe = on;
      });
      dirty = true;
    },
    setSpin: (on) => {
      controls.autoRotate = on;
      dirty = true;
    },
    setColor: (next) => {
      for (const material of loaded.tinted) material.color.set(next);
      dirty = true;
    },
    dispose: () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      release(scene);
      room.dispose();
      environment.dispose();
      timer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
