import {
  LinearFilter,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  SphereGeometry,
  SRGBColorSpace,
  Scene,
  Texture,
  Vector3,
  VideoTexture,
  WebGLRenderer,
} from 'three';

const MIN_FOV = 30;
const MAX_FOV = 95;
const START_FOV = 75;
const CENTER = 180;

export interface PanoramaHandle {
  reset: () => void;
  zoom: (step: number) => void;
  turn: (lon: number, lat: number) => void;
  setTilt: (on: boolean) => void;
  dispose: () => void;
}

function fitted(image: HTMLImageElement, limit: number): TexImageSource {
  if (image.naturalWidth <= limit && image.naturalHeight <= limit) return image;
  const scale = Math.min(limit / image.naturalWidth, limit / image.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(image.naturalWidth * scale);
  canvas.height = Math.floor(image.naturalHeight * scale);
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function openPanorama(host: HTMLElement, source: HTMLImageElement | HTMLVideoElement): PanoramaHandle {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' });
  host.appendChild(canvas);

  const video = source instanceof HTMLVideoElement ? source : null;
  const texture = video ? new VideoTexture(video) : new Texture(fitted(source as HTMLImageElement, renderer.capabilities.maxTextureSize));
  texture.colorSpace = SRGBColorSpace;
  if (!video) {
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
  }
  const geometry = new SphereGeometry(500, 72, 48);
  geometry.scale(-1, 1, 1);
  const material = new MeshBasicMaterial({ map: texture });
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const camera = new PerspectiveCamera(START_FOV, 1, 1, 1100);

  let lon = CENTER;
  let lat = 0;
  let speedLon = 0;
  let speedLat = 0;
  let dirty = true;
  let tilt = false;
  let tiltBase: { alpha: number; beta: number; lon: number; lat: number } | null = null;
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;

  const setFov = (value: number) => {
    camera.fov = MathUtils.clamp(value, MIN_FOV, MAX_FOV);
    camera.updateProjectionMatrix();
    dirty = true;
  };

  const down = (event: PointerEvent) => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    speedLon = 0;
    speedLat = 0;
    canvas.style.cursor = 'grabbing';
  };
  const move = (event: PointerEvent) => {
    const before = pointers.get(event.pointerId);
    if (!before) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) setFov(camera.fov * (pinch / distance));
      pinch = distance;
      return;
    }
    const factor = camera.fov / (host.clientHeight || 1);
    speedLon = -(event.clientX - before.x) * factor;
    speedLat = (event.clientY - before.y) * factor;
    lon += speedLon;
    lat += speedLat;
    dirty = true;
  };
  const up = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    pinch = 0;
    if (!pointers.size) canvas.style.cursor = 'grab';
  };
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    setFov(camera.fov + Math.sign(event.deltaY) * 4);
  };
  const orient = (event: DeviceOrientationEvent) => {
    if (!tilt || event.alpha === null || event.beta === null) return;
    if (!tiltBase) tiltBase = { alpha: event.alpha, beta: event.beta, lon, lat };
    let turned = event.alpha - tiltBase.alpha;
    if (turned > 180) turned -= 360;
    if (turned < -180) turned += 360;
    lon = tiltBase.lon - turned;
    lat = tiltBase.lat + (event.beta - tiltBase.beta);
    dirty = true;
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    dirty = true;
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  const target = new Vector3();
  renderer.setAnimationLoop(() => {
    if (!pointers.size && (Math.abs(speedLon) > 0.01 || Math.abs(speedLat) > 0.01)) {
      lon += speedLon;
      lat += speedLat;
      speedLon *= 0.92;
      speedLat *= 0.92;
      dirty = true;
    }
    if (!dirty && !(video && !video.paused)) return;
    dirty = false;
    lat = MathUtils.clamp(lat, -88, 88);
    const polar = MathUtils.degToRad(90 - lat);
    const around = MathUtils.degToRad(lon);
    target.set(Math.sin(polar) * Math.cos(around), Math.cos(polar), Math.sin(polar) * Math.sin(around)).multiplyScalar(500);
    camera.lookAt(target);
    renderer.render(scene, camera);
  });
  const refresh = () => {
    dirty = true;
  };
  video?.addEventListener('seeked', refresh);
  video?.addEventListener('loadeddata', refresh);

  return {
    reset: () => {
      lon = CENTER;
      lat = 0;
      speedLon = 0;
      speedLat = 0;
      setFov(START_FOV);
    },
    zoom: (step) => setFov(camera.fov + step),
    turn: (byLon, byLat) => {
      lon += byLon;
      lat += byLat;
      dirty = true;
    },
    setTilt: (on) => {
      tilt = on;
      tiltBase = null;
      if (on) window.addEventListener('deviceorientation', orient);
      else window.removeEventListener('deviceorientation', orient);
    },
    dispose: () => {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      window.removeEventListener('deviceorientation', orient);
      video?.removeEventListener('seeked', refresh);
      video?.removeEventListener('loadeddata', refresh);
      geometry.dispose();
      material.dispose();
      texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
