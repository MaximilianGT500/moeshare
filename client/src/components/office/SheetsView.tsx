import { useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { formatNumber } from '../../lib/format';
import { t, tn } from '../../lib/i18n';
import { c } from '../../theme/tokens';
import { DOCUMENT_FONT, INK, hex, readable } from './runs';
import type { OfficeSheet, OfficeSheets, SheetCell } from './types';

const PAGE = 300;
const GAP = 40;
const LINE = '#d9d5de';

function columnName(index: number) {
  let name = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
  return name;
}

interface Line {
  index: number;
  cells: Map<number, SheetCell>;
  skipped: number;
}

function linesOf(sheet: OfficeSheet): Line[] {
  const lines: Line[] = [];
  let next = 0;
  for (const [index, cells] of sheet.rows) {
    const missing = index - next;
    if (missing > GAP) lines.push({ index: next, cells: new Map(), skipped: missing });
    else for (let row = next; row < index; row += 1) lines.push({ index: row, cells: new Map(), skipped: 0 });
    lines.push({ index, cells: new Map(cells.map((cell) => [cell[0], cell])), skipped: 0 });
    next = index + 1;
  }
  return lines;
}

function mergesOf(sheet: OfficeSheet) {
  const spans = new Map<string, { cs: number; rs: number }>();
  const covered = new Set<string>();
  for (const [r1, c1, r2, c2] of sheet.merges) {
    const right = Math.min(c2, sheet.cols - 1);
    if (r2 - r1 > 2000 || (r2 === r1 && right === c1)) continue;
    const width = sheet.widths.slice(c1, right + 1).filter((value) => value > 0).length;
    spans.set(`${r1}:${c1}`, { cs: Math.max(1, width), rs: r2 - r1 + 1 });
    for (let row = r1; row <= r2; row += 1)
      for (let column = c1; column <= right; column += 1) if (row !== r1 || column !== c1) covered.add(`${row}:${column}`);
  }
  return { spans, covered };
}

function Grid({ sheet, maxHeight }: { sheet: OfficeSheet; maxHeight: string | Record<string, string> }) {
  const [limit, setLimit] = useState(PAGE);
  const lines = useMemo(() => linesOf(sheet), [sheet]);
  const { spans, covered } = useMemo(() => mergesOf(sheet), [sheet]);
  const columns = useMemo(
    () => Array.from({ length: sheet.cols }, (_, index) => index).filter((index) => sheet.widths[index] !== 0),
    [sheet]
  );
  if (!lines.length) {
    return (
      <Box sx={{ py: 8, textAlign: 'center', bgcolor: '#fff', color: '#5b5563' }}>
        <Typography variant="body2">{t('Diese Tabelle ist leer.')}</Typography>
      </Box>
    );
  }
  return (
    <Box sx={{ maxHeight, overflow: 'auto', bgcolor: '#ffffff', colorScheme: 'light' }}>
      <Box
        component="table"
        sx={{
          borderCollapse: 'separate',
          borderSpacing: 0,
          tableLayout: 'fixed',
          width: 'max-content',
          fontFamily: DOCUMENT_FONT,
          fontSize: '0.875rem',
          lineHeight: 1.35,
          color: INK,
          '& td, & th': { borderRight: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}`, px: 0.75, py: 0.375 },
          '& td': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left', verticalAlign: 'bottom' },
          '& th': {
            bgcolor: '#f3f1f6',
            color: '#5b5563',
            fontWeight: 600,
            fontSize: '0.75rem',
            textAlign: 'center',
            position: 'sticky',
            userSelect: 'none',
          },
          '& thead th': { top: 0, zIndex: 2 },
          '& tbody th': { left: 0, zIndex: 1 },
          '& thead th:first-of-type': { left: 0, zIndex: 3 },
          '& .gap td': { bgcolor: '#faf9fb', color: '#5b5563', textAlign: 'center', fontSize: '0.75rem' },
        }}
      >
        <colgroup>
          <col style={{ width: 46 }} />
          {columns.map((column) => (
            <col key={column} style={{ width: Math.min(640, Math.max(28, sheet.widths[column] || 72)) }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th aria-label={t('Zeile')} />
            {columns.map((column) => (
              <th key={column} scope="col">
                {columnName(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.slice(0, limit).map((line) =>
            line.skipped ? (
              <tr key={`gap-${line.index}`} className="gap">
                <th aria-hidden>⋮</th>
                <td colSpan={columns.length}>{tn(line.skipped, 'Eine leere Zeile', '{count} leere Zeilen')}</td>
              </tr>
            ) : (
              <tr key={line.index}>
                <th scope="row">{line.index + 1}</th>
                {columns.map((column) => {
                  const key = `${line.index}:${column}`;
                  if (covered.has(key)) return null;
                  const cell = line.cells.get(column);
                  const span = spans.get(key);
                  const style = cell?.[2];
                  const decoration = [style?.u ? 'underline' : '', style?.s ? 'line-through' : ''].filter(Boolean).join(' ');
                  return (
                    <td
                      key={column}
                      colSpan={span?.cs}
                      rowSpan={span?.rs}
                      title={cell && cell[1].length > 24 ? cell[1] : undefined}
                      style={
                        style
                          ? {
                              fontWeight: style.b ? 700 : undefined,
                              fontStyle: style.i ? 'italic' : undefined,
                              textDecoration: decoration || undefined,
                              color: hex(style.c) || (style.bg ? readable(style.bg) : undefined),
                              backgroundColor: hex(style.bg),
                              textAlign: style.al || (style.n ? 'right' : undefined),
                              whiteSpace: style.wrap ? 'pre-wrap' : undefined,
                              overflowWrap: style.wrap ? 'anywhere' : undefined,
                              fontSize: style.sz ? `${Math.min(28, Math.max(7, style.sz)) * (4 / 3)}px` : undefined,
                              fontVariantNumeric: style.n ? 'tabular-nums' : undefined,
                            }
                          : undefined
                      }
                    >
                      {cell ? cell[1] : ''}
                    </td>
                  );
                })}
              </tr>
            )
          )}
        </tbody>
      </Box>
      {lines.length > limit && (
        <Box sx={{ position: 'sticky', left: 0, display: 'flex', justifyContent: 'center', py: 1.5 }}>
          <Button
            variant="outlined"
            onClick={() => setLimit((current) => current + PAGE)}
            sx={{ color: '#4a4458', borderColor: '#79747e' }}
          >
            {t('{count} weitere zeigen', { count: formatNumber(Math.min(PAGE, lines.length - limit)) })}
          </Button>
        </Box>
      )}
      {sheet.truncated && (
        <Typography variant="caption" component="p" sx={{ position: 'sticky', left: 0, color: '#5b5563', textAlign: 'center', py: 1.5 }}>
          {t('Die Tabelle ist sehr groß, die Vorschau zeigt nur den Anfang.')}
        </Typography>
      )}
    </Box>
  );
}

export function SheetsView({ data, maxHeight }: { data: OfficeSheets; maxHeight: string | Record<string, string> }) {
  const [active, setActive] = useState(0);
  const sheet = data.sheets[Math.min(active, data.sheets.length - 1)];
  if (!sheet) return null;
  return (
    <Box>
      <Grid key={active} sheet={sheet} maxHeight={maxHeight} />
      {data.sheets.length > 1 && (
        <Tabs
          value={active}
          onChange={(_event, next: number) => setActive(next)}
          variant="scrollable"
          scrollButtons="auto"
          aria-label={t('Tabellenblätter')}
          sx={{ borderTop: `1px solid ${c.outlineVariant}`, minHeight: 44, '& .MuiTab-root': { minHeight: 44, textTransform: 'none' } }}
        >
          {data.sheets.map((entry, index) => (
            <Tab key={`${entry.name}-${index}`} label={entry.name} />
          ))}
        </Tabs>
      )}
    </Box>
  );
}

export const sheetsSummary = (data: OfficeSheets) => tn(data.sheets.length, 'Ein Tabellenblatt', '{count} Tabellenblätter');
