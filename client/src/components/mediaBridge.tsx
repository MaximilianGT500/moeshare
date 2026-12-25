import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Tooltip from '@mui/material/Tooltip';
import type { RecognizedText } from '../lib/types';
import { t } from '../lib/i18n';
import { mix } from '../lib/color';
import { playTime } from '../lib/format';
import { c, elevation, radius } from '../theme/tokens';

export interface Point {
  x: number;
  y: number;
}

export interface MediaPin {
  id: number;
  number: number;
  name: string;
  body: string;
  point?: Point;
  at?: number;
}

type PickDone = (point: Point | null) => void;

interface Bridge {
  media: RefObject<HTMLMediaElement | null>;
  register: (element: HTMLMediaElement | null) => void | (() => void);
  mounted: boolean;
  seek: (seconds: number) => void;
  now: () => number;
  pins: MediaPin[];
  setPins: (pins: MediaPin[]) => void;
  focus: number | null;
  setFocus: (id: number | null) => void;
  picking: boolean;
  pick: (done: PickDone) => void;
  finishPick: (point: Point | null) => void;
}

const MediaBridgeContext = createContext<Bridge | null>(null);

export function MediaBridgeProvider({ children }: { children: ReactNode }) {
  const media = useRef<HTMLMediaElement | null>(null);
  const done = useRef<PickDone | null>(null);
  const [mounted, setMounted] = useState(false);
  const [pins, setPins] = useState<MediaPin[]>([]);
  const [focus, setFocus] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);

  const register = useCallback((element: HTMLMediaElement | null) => {
    if (!element) return undefined;
    media.current = element;
    setMounted(true);
    return () => {
      if (media.current !== element) return;
      media.current = null;
      setMounted(false);
    };
  }, []);
  const seek = useCallback((seconds: number) => {
    const element = media.current;
    if (!element) return;
    element.currentTime = seconds;
    void element.play().catch(() => {});
    element.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);
  const now = useCallback(() => media.current?.currentTime || 0, []);
  const pick = useCallback((finish: PickDone) => {
    done.current?.(null);
    done.current = finish;
    setPicking(true);
  }, []);
  const finishPick = useCallback((point: Point | null) => {
    const finish = done.current;
    done.current = null;
    setPicking(false);
    finish?.(point);
  }, []);

  const value = useMemo(
    () => ({ media, register, mounted, seek, now, pins, setPins, focus, setFocus, picking, pick, finishPick }),
    [register, mounted, seek, now, pins, focus, picking, pick, finishPick]
  );
  return <MediaBridgeContext.Provider value={value}>{children}</MediaBridgeContext.Provider>;
}

export const useMediaBridge = () => useContext(MediaBridgeContext);

function useImageBox(image: RefObject<HTMLImageElement | null>) {
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useEffect(() => {
    const node = image.current;
    if (!node) return undefined;
    const measure = () => {
      const next = { left: node.offsetLeft, top: node.offsetTop, width: node.offsetWidth, height: node.offsetHeight };
      setBox((current) =>
        current && current.left === next.left && current.top === next.top && current.width === next.width && current.height === next.height
          ? current
          : next
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (node.parentElement) observer.observe(node.parentElement);
    return () => observer.disconnect();
  }, [image]);
  return box;
}

function Words({ text, height }: { text: RecognizedText; height: number }) {
  const lines = useMemo(() => {
    const grouped = new Map<number, NonNullable<RecognizedText['words']>>();
    for (const word of text.words || []) grouped.set(word[5], [...(grouped.get(word[5]) || []), word]);
    return [...grouped.values()];
  }, [text]);
  return (
    <Box
      sx={{
        position: 'absolute',
        inset: 0,
        userSelect: 'text',
        cursor: 'text',
        lineHeight: 1,
        '& span': {
          position: 'absolute',
          color: 'transparent',
          whiteSpace: 'pre',
          borderRadius: '2px',
          bgcolor: mix(c.primary, 22),
          transformOrigin: '0 0',
          overflow: 'hidden',
        },
        '& span::selection': { backgroundColor: 'rgb(60 130 255 / 0.45)', color: 'transparent' },
      }}
    >
      {lines.map((line, index) => (
        <Box key={index} component="div">
          {line.map(([x, y, w, h, word], position) => (
            <span
              key={position}
              style={{
                left: `${x / 10}%`,
                top: `${y / 10}%`,
                width: `${w / 10}%`,
                height: `${h / 10}%`,
                fontSize: Math.max(6, (h / 1000) * height * 0.92),
                textAlignLast: 'justify',
              }}
            >
              {`${word} `}
            </span>
          ))}
        </Box>
      ))}
    </Box>
  );
}

export function ImageOverlay({ image, text }: { image: RefObject<HTMLImageElement | null>; text?: RecognizedText | null }) {
  const bridge = useMediaBridge();
  const box = useImageBox(image);
  const pins = bridge ? bridge.pins.filter((pin) => pin.point) : [];
  const picking = Boolean(bridge && bridge.picking);

  useEffect(() => {
    if (!picking || !bridge) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      bridge.finishPick(null);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [picking, bridge]);

  useEffect(() => {
    if (picking) image.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [picking, image]);

  if (!box || (!pins.length && !picking && !(text && text.words && text.words.length))) return null;
  return (
    <Box
      className="ms-overlay"
      sx={{ position: 'absolute', pointerEvents: 'none', '& > *': { pointerEvents: 'auto' } }}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    >
      {text && text.words && !picking && <Words text={text} height={box.height} />}
      {!picking &&
        pins.map((pin) => (
          <Tooltip key={pin.id} title={`${pin.name}: ${pin.body.slice(0, 160)}`}>
            <ButtonBase
              aria-label={t('Kommentar {number} von {name} an dieser Stelle', { number: pin.number, name: pin.name })}
              onClick={() => bridge?.setFocus(pin.id)}
              sx={{
                position: 'absolute',
                width: 28,
                height: 28,
                ml: '-14px',
                mt: '-14px',
                borderRadius: '50% 50% 50% 4px',
                bgcolor: bridge?.focus === pin.id ? c.tertiaryContainer : c.primaryContainer,
                color: bridge?.focus === pin.id ? c.onTertiaryContainer : c.onPrimaryContainer,
                border: '2px solid #fff',
                boxShadow: elevation[3],
                fontSize: '0.75rem',
                fontWeight: 800,
                transform: bridge?.focus === pin.id ? 'scale(1.2)' : 'none',
                transition: 'transform 180ms',
              }}
              style={{ left: `${pin.point?.x}%`, top: `${pin.point?.y}%` }}
            >
              {pin.number}
            </ButtonBase>
          </Tooltip>
        ))}
      {picking && (
        <>
          <Box
            role="button"
            tabIndex={0}
            aria-label={t('Stelle im Bild wählen')}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              bridge?.finishPick({
                x: Math.round(Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)) * 10) / 10,
                y: Math.round(Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100)) * 10) / 10,
              });
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') bridge?.finishPick({ x: 50, y: 50 });
            }}
            sx={{ position: 'absolute', inset: 0, cursor: 'crosshair', bgcolor: 'rgb(0 0 0 / 0.28)', borderRadius: 'inherit' }}
          />
          <Box
            sx={{
              position: 'absolute',
              top: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              pl: 2,
              pr: 0.75,
              py: 0.5,
              borderRadius: `${radius.full}px`,
              bgcolor: c.inverseSurface,
              color: c.inverseOnSurface,
              fontSize: '0.875rem',
              lineHeight: 1.4,
              whiteSpace: 'nowrap',
              boxShadow: elevation[3],
            }}
          >
            {t('Klicke auf die Stelle')}
            <Button size="small" onClick={() => bridge?.finishPick(null)} sx={{ color: 'inherit' }}>
              {t('Abbrechen')}
            </Button>
          </Box>
        </>
      )}
    </Box>
  );
}

export function MarkTimeline({ durationMs }: { durationMs?: number | null }) {
  const bridge = useMediaBridge();
  const [measured, setMeasured] = useState(0);
  const [width, setWidth] = useState(0);
  const element = bridge?.media.current || null;
  useEffect(() => {
    if (!element) return undefined;
    const update = () => setMeasured(Number.isFinite(element.duration) ? element.duration : 0);
    update();
    element.addEventListener('durationchange', update);
    return () => element.removeEventListener('durationchange', update);
  }, [element, bridge?.mounted]);
  useEffect(() => {
    if (!(element instanceof HTMLVideoElement)) return undefined;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  const duration = measured || (durationMs ? durationMs / 1000 : 0);
  const pins = bridge ? bridge.pins.filter((pin) => pin.at !== undefined) : [];
  if (!bridge || !pins.length || !duration) return null;
  return (
    <Box
      role="group"
      aria-label={t('Kommentare auf der Zeitleiste')}
      sx={{
        position: 'relative',
        height: 26,
        mt: 1,
        mx: width ? 'auto' : 1.5,
        width: width ? width - 24 : 'auto',
        '&::before': {
          content: '""',
          position: 'absolute',
          left: 0,
          right: 0,
          top: 12,
          height: 2,
          borderRadius: 1,
          bgcolor: c.outlineVariant,
        },
      }}
    >
      {pins.map((pin) => (
        <Tooltip key={pin.id} title={`${playTime(pin.at || 0)} ${pin.name}: ${pin.body.slice(0, 160)}`}>
          <ButtonBase
            aria-label={t('Zu {time}, Kommentar von {name}', { time: playTime(pin.at || 0), name: pin.name })}
            onClick={() => {
              bridge.seek(pin.at || 0);
              bridge.setFocus(pin.id);
            }}
            sx={{
              position: 'absolute',
              top: 4,
              width: 18,
              height: 18,
              ml: '-9px',
              borderRadius: '50%',
              bgcolor: bridge.focus === pin.id ? c.tertiary : c.primary,
              border: `3px solid ${c.surface}`,
              '&:hover': { transform: 'scale(1.25)' },
              transition: 'transform 160ms',
            }}
            style={{ left: `${Math.min(100, ((pin.at || 0) / duration) * 100)}%` }}
          />
        </Tooltip>
      ))}
    </Box>
  );
}
