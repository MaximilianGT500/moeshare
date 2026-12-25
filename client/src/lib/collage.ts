export type CollageLayout = 'grid' | 'rows' | 'feature' | 'row' | 'column';

export interface CollageOptions {
  layout: CollageLayout;
  ratio: number;
  gap: number;
  round: number;
  background: string;
}

export interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
}

const WIDTH = 2400;

function grid(count: number, width: number, height: number, gap: number): Tile[] {
  const wish = Math.sqrt((count * width) / height);
  const columns = Math.max(1, Math.min(count, Math.round(wish)));
  const rows = Math.ceil(count / columns);
  const tiles: Tile[] = [];
  const cellHeight = (height - gap * (rows + 1)) / rows;
  for (let row = 0; row < rows; row += 1) {
    const inRow = row === rows - 1 ? count - columns * (rows - 1) : columns;
    const cellWidth = (width - gap * (inRow + 1)) / inRow;
    for (let column = 0; column < inRow; column += 1) {
      tiles.push({ x: gap + column * (cellWidth + gap), y: gap + row * (cellHeight + gap), width: cellWidth, height: cellHeight });
    }
  }
  return tiles;
}

function strip(count: number, width: number, height: number, gap: number, vertical: boolean): Tile[] {
  const length = vertical ? height : width;
  const size = (length - gap * (count + 1)) / count;
  return Array.from({ length: count }, (_, index) => {
    const at = gap + index * (size + gap);
    return vertical ? { x: gap, y: at, width: width - gap * 2, height: size } : { x: at, y: gap, width: size, height: height - gap * 2 };
  });
}

function feature(count: number, width: number, height: number, gap: number): Tile[] {
  if (count < 3) return grid(count, width, height, gap);
  const rest = count - 1;
  const upright = height > width;
  const long = upright ? height : width;
  const wide = upright ? width : height;
  const big = (long - gap * 3) * (rest > 4 ? 0.58 : 0.64);
  const small = long - gap * 3 - big;
  const lanes = rest > 4 ? 2 : 1;
  const perLane = Math.ceil(rest / lanes);
  const tiles: Tile[] = [{ x: gap, y: gap, width: big, height: wide - gap * 2 }];
  const laneSize = (small - gap * (lanes - 1)) / lanes;
  for (let index = 0; index < rest; index += 1) {
    const lane = Math.floor(index / perLane);
    const inLane = lane === lanes - 1 ? rest - perLane * (lanes - 1) : perLane;
    const size = (wide - gap * (inLane + 1)) / inLane;
    tiles.push({ x: gap * 2 + big + lane * (laneSize + gap), y: gap + (index % perLane) * (size + gap), width: laneSize, height: size });
  }
  return upright ? tiles.map((tile) => ({ x: tile.y, y: tile.x, width: tile.height, height: tile.width })) : tiles;
}

function justified(ratios: number[], width: number, gap: number): { tiles: Tile[]; height: number } {
  const total = ratios.reduce((sum, ratio) => sum + ratio, 0);
  const rows = Math.max(1, Math.round(Math.sqrt(total / 1.6)));
  const share = total / rows;
  const groups: number[][] = [[]];
  let filled = 0;
  ratios.forEach((ratio, index) => {
    const current = groups[groups.length - 1];
    const left = ratios.length - index;
    if (current.length && groups.length < rows && (filled + ratio / 2 > share * groups.length || left <= rows - groups.length))
      groups.push([]);
    groups[groups.length - 1].push(index);
    filled += ratio;
  });
  const tiles: Tile[] = [];
  let y = gap;
  for (const group of groups) {
    const sum = group.reduce((value, index) => value + ratios[index], 0);
    const height = (width - gap * (group.length + 1)) / sum;
    let x = gap;
    for (const index of group) {
      tiles.push({ x, y, width: ratios[index] * height, height });
      x += ratios[index] * height + gap;
    }
    y += height + gap;
  }
  return { tiles, height: y };
}

export function plan(ratios: number[], options: CollageOptions, width = WIDTH) {
  const gap = (options.gap / 1000) * width;
  if (options.layout === 'rows') {
    const { tiles, height } = justified(ratios, width, gap);
    return { width, height, tiles };
  }
  const height = width / options.ratio;
  const tiles =
    options.layout === 'feature'
      ? feature(ratios.length, width, height, gap)
      : options.layout === 'grid'
        ? grid(ratios.length, width, height, gap)
        : strip(ratios.length, width, height, gap, options.layout === 'column');
  return { width, height, tiles };
}

export function paint(canvas: HTMLCanvasElement, images: HTMLImageElement[], options: CollageOptions, width: number) {
  const layout = plan(
    images.map((image) => image.naturalWidth / Math.max(1, image.naturalHeight)),
    options,
    width
  );
  canvas.width = Math.round(layout.width);
  canvas.height = Math.round(layout.height);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.imageSmoothingQuality = 'high';
  if (options.background === 'transparent') context.clearRect(0, 0, canvas.width, canvas.height);
  else {
    context.fillStyle = options.background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  layout.tiles.forEach((tile, index) => {
    const image = images[index];
    const scale = Math.max(tile.width / image.naturalWidth, tile.height / image.naturalHeight);
    const sourceWidth = tile.width / scale;
    const sourceHeight = tile.height / scale;
    context.save();
    context.beginPath();
    context.roundRect(tile.x, tile.y, tile.width, tile.height, Math.min((options.round / 1000) * width, tile.width / 2, tile.height / 2));
    context.clip();
    context.drawImage(
      image,
      (image.naturalWidth - sourceWidth) / 2,
      (image.naturalHeight - sourceHeight) / 2,
      sourceWidth,
      sourceHeight,
      tile.x,
      tile.y,
      tile.width,
      tile.height
    );
    context.restore();
  });
}

export const loadPicture = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(url));
    image.src = url;
  });

export function collageBlob(images: HTMLImageElement[], options: CollageOptions): Promise<{ blob: Blob; extension: string }> {
  const canvas = document.createElement('canvas');
  paint(canvas, images, options, WIDTH);
  const see = options.background === 'transparent';
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve({ blob, extension: see ? 'png' : 'jpg' }) : reject(new Error('canvas'))),
      see ? 'image/png' : 'image/jpeg',
      0.92
    )
  );
}
