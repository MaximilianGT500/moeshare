export interface OfficeRun {
  x?: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  c?: string;
  hl?: string;
  sz?: number;
  h?: string;
  va?: 'sup' | 'sub';
  mono?: boolean;
  img?: string;
  w?: number;
  alt?: string;
}

export type OfficeImageRun = OfficeRun & { img: string; h?: never };

export interface OfficeCell {
  c: OfficeBlock[];
  cs?: number;
  rs?: number;
  bg?: string;
}

export type OfficeBlock =
  | {
      t: 'p' | 'h';
      r: Array<OfficeRun & { h?: string | number }>;
      l?: number;
      al?: 'center' | 'right' | 'justify';
      li?: { d: number; n?: string };
      ind?: number;
      bg?: string;
      code?: boolean;
      title?: boolean;
      note?: number;
    }
  | { t: 'table'; rows: OfficeCell[][]; w?: number[] }
  | { t: 'page' }
  | { t: 'hr' };

export interface OfficeDocument {
  kind: 'document';
  size: number;
  width: number;
  blocks: OfficeBlock[];
  truncated: boolean;
}

export interface SheetStyle {
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  c?: string;
  bg?: string;
  al?: 'left' | 'center' | 'right';
  wrap?: boolean;
  sz?: number;
  n?: number;
}

export type SheetCell = [number, string, SheetStyle?];

export interface OfficeSheet {
  name: string;
  cols: number;
  widths: number[];
  rows: Array<[number, SheetCell[]]>;
  merges: Array<[number, number, number, number]>;
  truncated: boolean;
}

export interface OfficeSheets {
  kind: 'sheets';
  sheets: OfficeSheet[];
  truncated: boolean;
}

export type SlideFill = string | { g: Array<[number, string]>; a: number } | { img: string } | null;

export interface SlideParagraph {
  r: OfficeRun[];
  al?: 'center' | 'right' | 'justify';
  bu?: string;
  ml?: number;
  in?: number;
  ls?: number;
  sb?: number;
  sz?: number;
}

export interface SlideShape {
  t: 'box' | 'img' | 'table';
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  fill?: SlideFill;
  line?: [string, number];
  geo?: string;
  p?: SlideParagraph[];
  va?: 'top' | 'center' | 'bottom';
  pad?: [number, number, number, number];
  fs?: number;
  crop?: [number, number, number, number];
  src?: string;
  alt?: string;
  note?: string;
  w2?: number[];
  head?: string;
  band?: string;
  rows?: Array<Array<{ p: SlideParagraph[]; cs?: number; rs?: number; bg?: string }>>;
}

export interface OfficeSlide {
  title: string;
  bg: SlideFill;
  shapes: SlideShape[];
  notes?: string;
  hidden?: boolean;
}

export interface OfficeSlides {
  kind: 'slides';
  ratio: number;
  slides: OfficeSlide[];
  truncated: boolean;
}

export type OfficeFile = OfficeDocument | OfficeSheets | OfficeSlides;
