import { useMemo } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { t, tn } from '../../lib/i18n';
import { elevation, fonts } from '../../theme/tokens';
import { DOCUMENT_FONT, INK, Runs, hex, readable } from './runs';
import type { OfficeBlock, OfficeCell, OfficeDocument } from './types';

const PX = 4 / 3;
const HEADING_TAGS = ['h2', 'h3', 'h4', 'h5', 'h6', 'h6'] as const;
const HEADING_SIZES = [16, 14, 13, 12, 11, 11];

const LARGE = 1.4;

const em = (base: number) => (points: number) => {
  const factor = Math.round((points / base) * 1000) / 1000;
  return factor > LARGE ? `min(${factor}em, max(${LARGE}em, ${Math.round(factor * 330) / 100}cqi))` : `${factor}em`;
};

function pagesOf(blocks: OfficeBlock[]) {
  const pages: OfficeBlock[][] = [[]];
  for (const block of blocks) {
    if (block.t === 'page') {
      if (pages[pages.length - 1].length) pages.push([]);
    } else pages[pages.length - 1].push(block);
  }
  return pages.filter((page) => page.length);
}

function Paragraph({
  block,
  base,
  media,
}: {
  block: Extract<OfficeBlock, { t: 'p' | 'h' }>;
  base: number;
  media: (name: string) => string;
}) {
  const heading = block.t === 'h';
  const level = Math.max(1, Math.min(6, block.l || 1)) - 1;
  const plain = block.r.every((run) => !run.sz);
  const pictures = block.r.filter((run) => run.img);
  const tag = heading ? (block.title ? 'h1' : HEADING_TAGS[level]) : 'p';
  const inner = (
    <>
      <Runs runs={block.r.filter((run) => !run.img) as Parameters<typeof Runs>[0]['runs']} size={em(base)} />
      {pictures.map((run, index) => (
        <Box
          key={index}
          component="img"
          src={media(run.img as string)}
          alt={run.alt || ''}
          loading="lazy"
          sx={{ display: 'inline-block', width: run.w || 'auto', maxWidth: '100%', height: 'auto', verticalAlign: 'middle' }}
        />
      ))}
      {!block.r.length && <br />}
    </>
  );
  return (
    <Box
      component={tag}
      sx={{
        m: 0,
        mt: heading ? '0.9em' : 0,
        mb: block.li ? '0.15em' : heading ? '0.35em' : '0.55em',
        fontSize: heading && plain ? em(base)(block.title ? 26 : HEADING_SIZES[level]) : undefined,
        fontWeight: heading && plain ? 700 : 400,
        lineHeight: heading ? 1.25 : 1.45,
        textAlign: block.al || 'left',
        pl: block.li ? `${(block.li.d + 1) * 1.7}em` : block.ind ? `${Math.max(0, block.ind) * PX}px` : 0,
        position: 'relative',
        overflowWrap: 'anywhere',
        whiteSpace: 'pre-wrap',
        tabSize: 4,
        bgcolor: hex(block.bg),
        color: block.bg ? readable(block.bg) : undefined,
        ...(block.bg ? { px: '0.4em', py: '0.15em' } : {}),
        ...(block.code
          ? { fontFamily: fonts.mono, fontSize: '0.88em', bgcolor: hex(block.bg) || '#f3f1f6', px: '0.7em', py: '0.35em', m: 0 }
          : {}),
        ...(block.note ? { fontSize: '0.88em' } : {}),
      }}
    >
      {block.li && (
        <Box
          component="span"
          aria-hidden={!block.li.n}
          sx={{
            position: 'absolute',
            left: `${block.li.d * 1.7}em`,
            width: '1.45em',
            textAlign: 'right',
            pr: '0.35em',
            whiteSpace: 'nowrap',
            direction: block.li.n && block.li.n.length > 3 ? 'rtl' : undefined,
          }}
        >
          {block.li.n || (block.li.d % 2 ? '◦' : '•')}
        </Box>
      )}
      {block.note && <sup>{block.note} </sup>}
      {inner}
    </Box>
  );
}

function Table({ block, base, media }: { block: Extract<OfficeBlock, { t: 'table' }>; base: number; media: (name: string) => string }) {
  const cell = (entry: OfficeCell, index: number) => (
    <td
      key={index}
      colSpan={entry.cs}
      rowSpan={entry.rs}
      style={{ backgroundColor: hex(entry.bg), color: entry.bg ? readable(entry.bg) : undefined }}
    >
      <Blocks blocks={entry.c} base={base} media={media} />
    </td>
  );
  return (
    <Box sx={{ overflowX: 'auto', my: '0.8em' }}>
      <Box
        component="table"
        sx={{
          borderCollapse: 'collapse',
          width: block.w ? '100%' : 'auto',
          '& td': { border: '1px solid #bdb8c4', px: '0.55em', py: '0.3em', verticalAlign: 'top', minWidth: '2em' },
          '& td > :last-child': { mb: 0 },
        }}
      >
        {block.w && (
          <colgroup>
            {block.w.map((width, index) => (
              <col key={index} style={{ width: `${width}%` }} />
            ))}
          </colgroup>
        )}
        <tbody>
          {block.rows.map((row, index) => (
            <tr key={index}>{row.map(cell)}</tr>
          ))}
        </tbody>
      </Box>
    </Box>
  );
}

function Blocks({ blocks, base, media }: { blocks: OfficeBlock[]; base: number; media: (name: string) => string }) {
  return (
    <>
      {blocks.map((block, index) => {
        if (block.t === 'table') return <Table key={index} block={block} base={base} media={media} />;
        if (block.t === 'hr')
          return <Box key={index} component="hr" sx={{ border: 0, borderTop: '1px solid #bdb8c4', width: '30%', ml: 0, my: '1.2em' }} />;
        if (block.t === 'page') return null;
        return <Paragraph key={index} block={block} base={base} media={media} />;
      })}
    </>
  );
}

export function DocumentView({ data, media }: { data: OfficeDocument; media: (name: string) => string }) {
  const pages = useMemo(() => pagesOf(data.blocks), [data.blocks]);
  const base = data.size || 11;
  return (
    <Box sx={{ display: 'grid', gap: { xs: 1.5, sm: 3 }, justifyItems: 'center' }}>
      {pages.length === 0 && (
        <Typography variant="body2" sx={{ color: 'text.secondary', py: 5 }}>
          {t('Das Dokument ist leer.')}
        </Typography>
      )}
      {pages.map((page, index) => (
        <Box
          key={index}
          component="article"
          aria-label={pages.length > 1 ? t('Seite {page}', { page: index + 1 }) : undefined}
          sx={{
            width: `min(${Math.round((data.width || 595) * PX)}px, 100%)`,
            minHeight: { sm: pages.length > 1 ? 320 : 200 },
            px: { xs: 2.5, sm: '10%' },
            py: { xs: 3, sm: 7 },
            bgcolor: '#ffffff',
            color: INK,
            colorScheme: 'light',
            borderRadius: '3px',
            boxShadow: elevation[2],
            fontFamily: DOCUMENT_FONT,
            fontSize: `${Math.round(base * PX * 10) / 10}px`,
            containerType: 'inline-size',
            textAlign: 'left',
            '& > :first-of-type': { mt: 0 },
          }}
        >
          <Blocks blocks={page} base={base} media={media} />
        </Box>
      ))}
      {data.truncated && (
        <Typography variant="body2" sx={{ color: 'text.secondary', pb: 2, textAlign: 'center' }}>
          {t('Das Dokument ist sehr lang, die Vorschau zeigt nur den Anfang.')}
        </Typography>
      )}
    </Box>
  );
}

export const documentSummary = (data: OfficeDocument) => {
  const words = data.blocks.reduce((sum, block) => {
    if (block.t !== 'p' && block.t !== 'h') return sum;
    const text = block.r.map((run) => run.x || '').join('');
    return sum + (text.match(/[\p{L}\p{N}]+/gu) || []).length;
  }, 0);
  return tn(words, 'Ein Wort', '{count} Wörter');
};
