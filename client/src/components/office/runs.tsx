import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { fonts } from '../../theme/tokens';
import type { OfficeRun } from './types';

export const DOCUMENT_FONT = 'Calibri, Carlito, "Segoe UI", system-ui, sans-serif';
export const INK = '#1c1b1f';

export const hex = (value?: string | null) => (value && /^[0-9a-f]{6}$/i.test(value) ? `#${value}` : undefined);

export function readable(background?: string) {
  if (!background) return INK;
  const [r, g, b] = [0, 2, 4].map((start) => Number.parseInt(background.slice(start, start + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? INK : '#ffffff';
}

const safeLink = (href?: string | number) => (typeof href === 'string' && /^(?:https?:\/\/|mailto:)/i.test(href) ? href : null);

function withBreaks(text: string): ReactNode {
  const lines = text.split('\n');
  if (lines.length === 1) return text;
  return lines.map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {line}
    </Fragment>
  ));
}

export function runStyle(run: OfficeRun, size: (points: number) => string): CSSProperties {
  const decoration = [run.u ? 'underline' : '', run.s ? 'line-through' : ''].filter(Boolean).join(' ');
  return {
    fontWeight: run.b ? 700 : undefined,
    fontStyle: run.i ? 'italic' : undefined,
    textDecoration: decoration || undefined,
    color: hex(run.c),
    backgroundColor: hex(run.hl),
    fontSize: run.sz ? size(run.sz) : undefined,
    fontFamily: run.mono ? fonts.mono : undefined,
    verticalAlign: run.va === 'sup' ? 'super' : run.va === 'sub' ? 'sub' : undefined,
  };
}

export function Runs({ runs, size }: { runs: OfficeRun[]; size: (points: number) => string }) {
  return (
    <>
      {runs.map((run, index) => {
        if (run.x === undefined) return null;
        const style = runStyle(run, size);
        const link = safeLink(run.h);
        const content = withBreaks(run.x);
        const small = run.va ? <small>{content}</small> : content;
        return link ? (
          <a key={index} href={link} target="_blank" rel="noopener noreferrer nofollow" style={{ color: '#0b57d0', ...style }}>
            {small}
          </a>
        ) : (
          <span key={index} style={style}>
            {small}
          </span>
        );
      })}
    </>
  );
}
