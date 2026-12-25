export type Corner = 'bottom-right' | 'bottom-left' | 'top-left' | 'top-right';

export const CORNERS: Corner[] = ['bottom-right', 'bottom-left', 'top-left', 'top-right'];

const FPS = 30;
const SHARE = 0.24;
const INSET = 0.12;

export interface CameraMix {
  stream: MediaStream;
  setCorner: (corner: Corner) => void;
  stop: () => void;
}

function startTicker(every: number, onTick: () => void) {
  const source = 'let id=0;onmessage=(e)=>{clearInterval(id);if(e.data)id=setInterval(()=>postMessage(0),e.data)}';
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);
  worker.onmessage = onTick;
  worker.postMessage(every);
  return () => {
    worker.postMessage(0);
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}

async function playing(stream: MediaStream) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  await video.play();
  if (!video.videoWidth) await new Promise((resolve) => video.addEventListener('loadeddata', resolve, { once: true }));
  return video;
}

export async function mixCamera(display: MediaStream, camera: MediaStream, start: Corner): Promise<CameraMix> {
  const [screen, face] = await Promise.all([playing(display), playing(camera)]);
  const canvas = document.createElement('canvas');
  canvas.width = screen.videoWidth;
  canvas.height = screen.videoHeight;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('canvas');
  let corner = start;
  const place = { x: 0, y: 0, ready: false };

  const draw = () => {
    const { width, height } = canvas;
    const scale = Math.min(width / (screen.videoWidth || width), height / (screen.videoHeight || height));
    const drawnWidth = (screen.videoWidth || width) * scale;
    const drawnHeight = (screen.videoHeight || height) * scale;
    if (drawnWidth < width - 1 || drawnHeight < height - 1) {
      context.fillStyle = '#000';
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(screen, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);

    const size = Math.round(Math.min(width, height) * SHARE);
    const inset = Math.round(size * INSET);
    const aim = {
      x: corner.endsWith('right') ? width - inset - size : inset,
      y: corner.startsWith('bottom') ? height - inset - size : inset,
    };
    place.x = place.ready ? place.x + (aim.x - place.x) * 0.22 : aim.x;
    place.y = place.ready ? place.y + (aim.y - place.y) * 0.22 : aim.y;
    place.ready = true;

    const middleX = place.x + size / 2;
    const middleY = place.y + size / 2;
    context.save();
    context.shadowColor = 'rgb(0 0 0 / 0.4)';
    context.shadowBlur = size * 0.1;
    context.shadowOffsetY = size * 0.03;
    context.fillStyle = '#fff';
    context.beginPath();
    context.arc(middleX, middleY, size / 2, 0, Math.PI * 2);
    context.fill();
    context.restore();
    context.save();
    context.beginPath();
    context.arc(middleX, middleY, size / 2 - Math.max(2, size * 0.02), 0, Math.PI * 2);
    context.clip();
    const side = Math.min(face.videoWidth, face.videoHeight);
    if (side) {
      context.drawImage(face, (face.videoWidth - side) / 2, (face.videoHeight - side) / 2, side, side, place.x, place.y, size, size);
    }
    context.restore();
  };

  draw();
  const stream = canvas.captureStream(FPS);
  const halt = startTicker(1000 / FPS, draw);
  return {
    stream,
    setCorner: (next) => {
      corner = next;
    },
    stop: () => {
      halt();
      stream.getTracks().forEach((track) => track.stop());
      for (const video of [screen, face]) {
        video.pause();
        video.srcObject = null;
      }
    },
  };
}
