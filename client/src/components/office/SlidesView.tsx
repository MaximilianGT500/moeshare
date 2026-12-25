import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import ChevronLeftRounded from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import FullscreenRounded from '@mui/icons-material/FullscreenRounded';
import FullscreenExitRounded from '@mui/icons-material/FullscreenExitRounded';
import InsertChartOutlinedRounded from '@mui/icons-material/InsertChartOutlinedRounded';
import StickyNote2Outlined from '@mui/icons-material/StickyNote2Outlined';
import { t, tn } from '../../lib/i18n';
import { mix } from '../../lib/color';
import { c, elevation } from '../../theme/tokens';
import { DOCUMENT_FONT, INK, Runs, hex, readable } from './runs';
import type { OfficeSlide, OfficeSlides, SlideFill, SlideParagraph, SlideShape } from './types';

const CLIPS: Record<string, string> = {
  triangle: 'polygon(50% 0, 100% 100%, 0 100%)',
  rtTriangle: 'polygon(0 0, 100% 100%, 0 100%)',
  diamond: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)',
  parallelogram: 'polygon(20% 0, 100% 0, 80% 100%, 0 100%)',
  trapezoid: 'polygon(20% 0, 80% 0, 100% 100%, 0 100%)',
  pentagon: 'polygon(50% 0, 100% 38%, 81% 100%, 19% 100%, 0 38%)',
  hexagon: 'polygon(22% 0, 78% 0, 100% 50%, 78% 100%, 22% 100%, 0 50%)',
  octagon: 'polygon(29% 0, 71% 0, 100% 29%, 100% 71%, 71% 100%, 29% 100%, 0 71%, 0 29%)',
  chevron: 'polygon(0 0, 70% 0, 100% 50%, 70% 100%, 0 100%, 30% 50%)',
  homePlate: 'polygon(0 0, 75% 0, 100% 50%, 75% 100%, 0 100%)',
  rightArrow: 'polygon(0 25%, 65% 25%, 65% 0, 100% 50%, 65% 100%, 65% 75%, 0 75%)',
  leftArrow: 'polygon(100% 25%, 35% 25%, 35% 0, 0 50%, 35% 100%, 35% 75%, 100% 75%)',
  upArrow: 'polygon(25% 100%, 25% 35%, 0 35%, 50% 0, 100% 35%, 75% 35%, 75% 100%)',
  downArrow: 'polygon(25% 0, 25% 65%, 0 65%, 50% 100%, 100% 65%, 75% 65%, 75% 0)',
  star5: 'polygon(50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)',
};

const ROUND = new Set(['roundRect', 'round2SameRect', 'flowChartAlternateProcess', 'snipRoundRect', 'wedgeRoundRectCallout']);
const CIRCLES = new Set(['ellipse', 'flowChartConnector', 'donut', 'pie', 'wedgeEllipseCallout']);

function backgroundOf(fill: SlideFill | undefined, media: (name: string) => string): CSSProperties {
  if (!fill) return {};
  if (typeof fill === 'string') return { backgroundColor: hex(fill) };
  if ('img' in fill) return { backgroundImage: `url("${media(fill.img)}")`, backgroundSize: 'cover', backgroundPosition: 'center' };
  const stops = fill.g.filter((stop) => hex(stop[1])).map(([at, color]) => `${hex(color)} ${Math.max(0, Math.min(100, Number(at) || 0))}%`);
  return stops.length > 1 ? { backgroundImage: `linear-gradient(${Number(fill.a) || 90}deg, ${stops.join(', ')})` } : {};
}

function Paragraphs({ list, scale = 1 }: { list: SlideParagraph[]; scale?: number }) {
  const size = (value: number) => `${Math.round(value * scale * 100) / 100}cqh`;
  return (
    <>
      {list.map((entry, index) => {
        const biggest = Math.max(...entry.r.map((run) => run.sz || 0), entry.sz || 0) || 3.4;
        return (
          <div
            key={index}
            style={{
              fontSize: size(biggest),
              textAlign: entry.al || 'left',
              marginLeft: entry.ml ? `${entry.ml}cqw` : undefined,
              textIndent: entry.in ? `${entry.in}cqw` : undefined,
              marginTop: entry.sb && index > 0 ? `${entry.sb}cqh` : undefined,
              lineHeight: Math.max(0.8, Math.min(2.4, (entry.ls || 1) * 1.18)),
              overflowWrap: 'anywhere',
              whiteSpace: 'pre-wrap',
            }}
          >
            {entry.bu && entry.r.length > 0 && (
              <span
                style={{
                  display: 'inline-block',
                  textIndent: 0,
                  minWidth: entry.in && entry.in < 0 ? `${-entry.in}cqw` : '0.9em',
                  color: hex(entry.r[0].c),
                  fontSize: entry.r[0].sz ? size(entry.r[0].sz) : undefined,
                }}
              >
                {entry.bu}
              </span>
            )}
            {entry.r.length ? <Runs runs={entry.r} size={size} /> : '\u200b'}
          </div>
        );
      })}
    </>
  );
}

function Shape({ shape, media }: { shape: SlideShape; media: (name: string) => string }) {
  const place: CSSProperties = {
    position: 'absolute',
    left: `${shape.x}%`,
    top: `${shape.y}%`,
    width: `${shape.w}%`,
    height: `${shape.h}%`,
    transform: shape.rot ? `rotate(${shape.rot}deg)` : undefined,
  };
  if (shape.t === 'img') {
    const [left, top, right, bottom] = shape.crop || [0, 0, 0, 0];
    const wide = 100 / Math.max(0.05, 1 - (left + right) / 100);
    const tall = 100 / Math.max(0.05, 1 - (top + bottom) / 100);
    return (
      <div
        style={{
          ...place,
          overflow: 'hidden',
          borderRadius: CIRCLES.has(shape.geo || '') ? '50%' : ROUND.has(shape.geo || '') ? '2cqh' : undefined,
        }}
      >
        {shape.src && (
          <img
            src={media(shape.src)}
            alt={shape.alt || ''}
            loading="lazy"
            draggable={false}
            style={{
              position: 'absolute',
              width: `${wide}%`,
              height: `${tall}%`,
              left: `${(-left * wide) / 100}%`,
              top: `${(-top * tall) / 100}%`,
              objectFit: 'fill',
              maxWidth: 'none',
            }}
          />
        )}
      </div>
    );
  }
  if (shape.t === 'table') {
    return (
      <div style={{ ...place, height: 'auto', minHeight: place.height }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
          {shape.w2 && (
            <colgroup>
              {shape.w2.map((width, index) => (
                <col key={index} style={{ width: `${width}%` }} />
              ))}
            </colgroup>
          )}
          <tbody>
            {(shape.rows || []).map((row, line) => {
              const stripe = line === 0 && shape.head ? shape.head : shape.band && line % 2 === 1 ? shape.band : undefined;
              return (
                <tr key={line} style={{ height: shape.rows ? `${shape.h / shape.rows.length}cqh` : undefined }}>
                  {row.map((cell, index) => {
                    const fill = cell.bg || stripe;
                    return (
                      <td
                        key={index}
                        colSpan={cell.cs}
                        rowSpan={cell.rs}
                        style={{
                          backgroundColor: hex(fill),
                          color: line === 0 && shape.head ? readable(fill) : undefined,
                          border: '0.12cqh solid rgb(120 120 130 / 0.45)',
                          padding: '0.5cqh 0.7cqw',
                          verticalAlign: 'middle',
                        }}
                      >
                        <Paragraphs
                          list={
                            line === 0 && shape.head
                              ? cell.p.map((entry) => ({ ...entry, r: entry.r.map((run) => ({ ...run, b: true, c: undefined })) }))
                              : cell.p
                          }
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }
  const geometry = shape.geo || '';
  const line = shape.line ? `${Math.max(0.12, shape.line[1])}cqh solid ${hex(shape.line[0]) || '#79747e'}` : undefined;
  if (/^(?:line|.*Connector\d?)$/.test(geometry) || (line && (shape.h < 0.4 || shape.w < 0.3))) {
    const flat = shape.h < 0.4;
    const upright = shape.w < 0.3;
    if (!flat && !upright) {
      return (
        <svg style={{ ...place, overflow: 'visible' }} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <line
            x1="0"
            y1="0"
            x2="100"
            y2="100"
            stroke={(shape.line && hex(shape.line[0])) || '#79747e'}
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      );
    }
    return <div style={{ ...place, borderTop: flat ? line : undefined, borderLeft: upright ? line : undefined }} />;
  }
  const [left, top, right, bottom] = shape.pad || [0.75, 0.38, 0.75, 0.38];
  const clip = CLIPS[geometry];
  return (
    <div style={place}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          boxSizing: 'border-box',
          ...backgroundOf(shape.fill, media),
          border: clip ? undefined : line,
          clipPath: clip,
          borderRadius: CIRCLES.has(geometry) ? '50%' : ROUND.has(geometry) ? 'min(3cqh, 50%)' : undefined,
        }}
      />
      {shape.note === 'chart' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            alignContent: 'center',
            color: '#79747e',
            border: '0.2cqh dashed #b7b2bf',
            borderRadius: '1.5cqh',
            fontSize: '3cqh',
          }}
        >
          <InsertChartOutlinedRounded style={{ fontSize: '9cqh' }} />
          {t('Diagramm')}
        </div>
      )}
      {shape.p && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            boxSizing: 'border-box',
            padding: `${top}cqw ${right}cqw ${bottom}cqw ${left}cqw`,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: shape.va === 'center' ? 'center' : shape.va === 'bottom' ? 'flex-end' : 'flex-start',
          }}
        >
          <Paragraphs list={shape.p} scale={shape.fs || 1} />
        </div>
      )}
    </div>
  );
}

export function SlideCanvas({
  slide,
  ratio,
  media,
  style,
}: {
  slide: OfficeSlide;
  ratio: number;
  media: (name: string) => string;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        position: 'relative',
        aspectRatio: String(ratio || 16 / 9),
        width: '100%',
        containerType: 'size',
        overflow: 'hidden',
        backgroundColor: '#ffffff',
        color: INK,
        colorScheme: 'light',
        fontFamily: DOCUMENT_FONT,
        textAlign: 'left',
        ...backgroundOf(slide.bg, media),
        ...style,
      }}
    >
      {slide.shapes.map((shape, index) => (
        <Shape key={index} shape={shape} media={media} />
      ))}
    </div>
  );
}

export function SlidesView({ data, media, maxHeight }: { data: OfficeSlides; media: (name: string) => string; maxHeight: string }) {
  const [active, setActive] = useState(0);
  const [notes, setNotes] = useState(false);
  const [full, setFull] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const total = data.slides.length;
  const slide = data.slides[active];
  const hasNotes = data.slides.some((entry) => entry.notes);

  const go = useCallback((step: number) => setActive((current) => Math.max(0, Math.min(total - 1, current + step))), [total]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    if (!full) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(event.key)) go(1);
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(event.key)) go(-1);
      else if (event.key === 'Home') setActive(0);
      else if (event.key === 'End') setActive(total - 1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [full, go, total]);

  useEffect(() => {
    const box = strip.current;
    const thumb = box?.children[active] as HTMLElement | undefined;
    if (!box || !thumb) return;
    box.scrollTo({ left: thumb.offsetLeft - box.clientWidth / 2 + thumb.clientWidth / 2, behavior: 'smooth' });
  }, [active]);

  if (!slide) return null;
  const ratio = data.ratio || 16 / 9;
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <Box sx={{ p: { xs: 1, sm: 2 }, display: 'grid', gap: 1.5 }}>
      <Box
        ref={stage}
        role="group"
        aria-roledescription={t('Folie')}
        aria-label={t('Folie {current} von {total}', { current: active + 1, total })}
        tabIndex={0}
        onKeyDown={(event) => {
          if (full) return;
          if (event.key === 'ArrowRight') go(1);
          else if (event.key === 'ArrowLeft') go(-1);
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
        sx={{
          position: 'relative',
          display: 'grid',
          placeItems: 'center',
          outlineOffset: 3,
          bgcolor: full ? '#000' : 'transparent',
          '&:focus-visible': { outline: `2px solid ${c.primary}` },
        }}
      >
        <Box
          onClick={full ? () => go(1) : undefined}
          sx={{
            width: full ? `min(100vw, calc(100vh * ${ratio}))` : `min(100%, calc(${maxHeight} * ${ratio}))`,
            borderRadius: full ? 0 : '6px',
            overflow: 'hidden',
            boxShadow: full ? 'none' : elevation[2],
          }}
        >
          <SlideCanvas slide={slide} ratio={ratio} media={media} />
        </Box>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
        <Tooltip title={t('Vorherige Folie')}>
          <span>
            <IconButton aria-label={t('Vorherige Folie')} onClick={() => go(-1)} disabled={active === 0}>
              <ChevronLeftRounded />
            </IconButton>
          </span>
        </Tooltip>
        <Typography variant="body2" sx={{ minWidth: 64, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }} aria-live="polite">
          {t('{current} von {total}', { current: active + 1, total })}
        </Typography>
        <Tooltip title={t('Nächste Folie')}>
          <span>
            <IconButton aria-label={t('Nächste Folie')} onClick={() => go(1)} disabled={active === total - 1}>
              <ChevronRightRounded />
            </IconButton>
          </span>
        </Tooltip>
        <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0, color: 'text.secondary', px: 1 }}>
          {slide.title}
        </Typography>
        {hasNotes && (
          <Button size="small" startIcon={<StickyNote2Outlined />} onClick={() => setNotes((current) => !current)} aria-pressed={notes}>
            {t('Notizen')}
          </Button>
        )}
        <Tooltip title={full ? t('Vollbild beenden') : t('Vollbild')}>
          <IconButton aria-label={full ? t('Vollbild beenden') : t('Vollbild')} onClick={toggleFull}>
            {full ? <FullscreenExitRounded /> : <FullscreenRounded />}
          </IconButton>
        </Tooltip>
      </Box>
      {notes && (
        <Box sx={{ px: 2, py: 1.5, borderRadius: '12px', bgcolor: mix(c.primary, 8) }}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: slide.notes ? 'text.primary' : 'text.secondary' }}>
            {slide.notes || t('Zu dieser Folie gibt es keine Notizen.')}
          </Typography>
        </Box>
      )}
      {total > 1 && (
        <Box ref={strip} sx={{ position: 'relative', display: 'flex', gap: 1, overflowX: 'auto', pb: 0.75, scrollbarWidth: 'thin' }}>
          {data.slides.map((entry, index) => (
            <ButtonBase
              key={index}
              onClick={() => setActive(index)}
              aria-label={t('Folie {current}: {title}', { current: index + 1, title: entry.title || t('ohne Titel') })}
              aria-current={index === active}
              sx={{
                width: 132,
                flexShrink: 0,
                borderRadius: '6px',
                overflow: 'hidden',
                opacity: entry.hidden ? 0.5 : 1,
                border: `2px solid ${index === active ? c.primary : 'transparent'}`,
                boxShadow: elevation[1],
              }}
            >
              <SlideCanvas slide={entry} ratio={ratio} media={media} style={{ pointerEvents: 'none' }} />
            </ButtonBase>
          ))}
        </Box>
      )}
      {data.truncated && (
        <Typography variant="caption" sx={{ color: 'text.secondary', textAlign: 'center' }}>
          {t('Die Präsentation ist sehr lang, die Vorschau zeigt nur den Anfang.')}
        </Typography>
      )}
    </Box>
  );
}

export const slidesSummary = (data: OfficeSlides) => tn(data.slides.length, 'Eine Folie', '{count} Folien');
