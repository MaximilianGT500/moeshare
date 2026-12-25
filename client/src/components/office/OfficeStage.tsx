import { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import SlideshowRounded from '@mui/icons-material/SlideshowRounded';
import TableChartOutlined from '@mui/icons-material/TableChartOutlined';
import type { OfficeKind } from '../../lib/types';
import { useDesign } from '../../lib/design';
import { extensionOf, formatBytes } from '../../lib/format';
import { mix } from '../../lib/color';
import { t } from '../../lib/i18n';
import { c, elevation, radius } from '../../theme/tokens';
import { DocumentView, documentSummary } from './DocumentView';
import { SheetsView, sheetsSummary } from './SheetsView';
import { SlidesView, slidesSummary } from './SlidesView';
import type { OfficeFile } from './types';

const ICONS = { document: <DescriptionOutlined />, sheets: <TableChartOutlined />, slides: <SlideshowRounded /> };
const LABELS = { document: () => t('Dokument'), sheets: () => t('Tabelle'), slides: () => t('Präsentation') };

const summaryOf = (data: OfficeFile) =>
  data.kind === 'document' ? documentSummary(data) : data.kind === 'sheets' ? sheetsSummary(data) : slidesSummary(data);

export function OfficeStage({ slug, kind, filename, size }: { slug: string; kind: OfficeKind; filename: string; size: number }) {
  const { r } = useDesign();
  const base = `/view/${encodeURIComponent(slug)}/office`;
  const [data, setData] = useState<OfficeFile | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setData(null);
    setError('');
    fetch(base, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error((body && body.error) || t('Das Dokument ließ sich nicht lesen.'));
        return body as OfficeFile;
      })
      .then((result) => alive && setData(result))
      .catch((failure: Error) => alive && setError(failure.message));
    return () => {
      alive = false;
    };
  }, [base]);

  const media = useCallback((name: string) => `${base}/media?name=${encodeURIComponent(name)}`, [base]);
  const height = { xs: '70vh', md: 'min(78vh, calc(100dvh - 260px))' };

  return (
    <Box
      sx={{
        width: 'min(1100px, 100%)',
        mx: 'auto',
        borderRadius: `${r(radius.xl)}px`,
        bgcolor: mix(c.surfaceContainerLow, 94),
        backdropFilter: 'blur(20px)',
        boxShadow: elevation[3],
        overflow: 'hidden',
        textAlign: 'left',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.25, borderBottom: `1px solid ${c.outlineVariant}` }}>
        <Box sx={{ display: 'flex', color: c.primary, '& svg': { fontSize: 22 } }} aria-hidden>
          {ICONS[kind]}
        </Box>
        <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>
          {LABELS[kind]()}
        </Typography>
        <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
          {[extensionOf(filename).toUpperCase(), formatBytes(size), data ? summaryOf(data) : ''].filter(Boolean).join(' · ')}
        </Typography>
      </Box>
      {error ? (
        <Box sx={{ px: 3, py: 7, textAlign: 'center' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            {t('Der Inhalt lässt sich nicht anzeigen')}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
            {error}
          </Typography>
        </Box>
      ) : !data ? (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 9 }}>
          <CircularProgress size={28} />
        </Box>
      ) : data.kind === 'document' ? (
        <Box sx={{ maxHeight: height, overflow: 'auto', p: { xs: 1.5, sm: 3 }, bgcolor: mix(c.surfaceContainerHighest, 60) }}>
          <DocumentView data={data} media={media} />
        </Box>
      ) : data.kind === 'sheets' ? (
        <SheetsView data={data} maxHeight={height} />
      ) : (
        <SlidesView data={data} media={media} maxHeight="min(66vh, 100dvh - 330px)" />
      )}
    </Box>
  );
}
