import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Slider from '@mui/material/Slider';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import AutoAwesomeMosaicOutlined from '@mui/icons-material/AutoAwesomeMosaicOutlined';
import ChevronLeftRounded from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import GridViewRounded from '@mui/icons-material/GridViewRounded';
import PictureAsPdfOutlined from '@mui/icons-material/PictureAsPdfOutlined';
import ShuffleRounded from '@mui/icons-material/ShuffleRounded';
import TableRowsOutlined from '@mui/icons-material/TableRowsOutlined';
import ViewColumnOutlined from '@mui/icons-material/ViewColumnOutlined';
import ViewQuiltOutlined from '@mui/icons-material/ViewQuiltOutlined';
import { errorMessage, startPdf, waitForJob, type ClipResult, type PdfRequest } from '../../lib/api';
import { collageBlob, loadPicture, paint, plan, type CollageLayout, type CollageOptions } from '../../lib/collage';
import type { FileItem } from '../../lib/types';
import { localPath } from '../../lib/share';
import { t, tn } from '../../lib/i18n';
import { GrowTransition } from '../../components/transitions';
import { displayName } from './MediaTile';
import { c, radius } from '../../theme/tokens';

export const COLLAGE_MAX = 30;
export const PDF_MAX = 200;

const LAYOUTS: Array<{ value: CollageLayout; label: string; icon: React.ReactNode }> = [
  { value: 'grid', label: t('Raster'), icon: <GridViewRounded /> },
  { value: 'rows', label: t('Ganze Bilder in Zeilen'), icon: <ViewQuiltOutlined /> },
  { value: 'feature', label: t('Eins groß, der Rest klein'), icon: <AutoAwesomeMosaicOutlined /> },
  { value: 'row', label: t('Nebeneinander'), icon: <ViewColumnOutlined /> },
  { value: 'column', label: t('Untereinander'), icon: <TableRowsOutlined /> },
];

const RATIOS = [
  { value: '1', label: t('Quadrat (1:1)') },
  { value: '0.8', label: t('Hochkant (4:5)') },
  { value: '0.5625', label: t('Story (9:16)') },
  { value: '1.5', label: t('Foto (3:2)') },
  { value: '1.7777777778', label: t('Breitbild (16:9)') },
];

const BACKGROUNDS = [
  { value: '#ffffff', label: t('Weiß') },
  { value: '#101014', label: t('Schwarz') },
  { value: 'transparent', label: t('Durchsichtig') },
];

const pictureOf = (file: FileItem, resized: boolean) => {
  const source = localPath(file.urls.display || file.urls.direct);
  const plainImage = (file.urls.display || file.urls.direct) === file.urls.direct;
  return resized && plainImage && !file.isGif && file.width > 1800 ? `${source}${source.includes('?') ? '&' : '?'}w=1600` : source;
};

export function CollageDialog({
  files,
  resized,
  onClose,
  onFile,
}: {
  files: FileItem[] | null;
  resized: boolean;
  onClose: () => void;
  onFile: (file: File) => void;
}) {
  const phone = useMediaQuery('(max-width:599.95px)', { noSsr: true });
  const canvas = useRef<HTMLCanvasElement>(null);
  const [images, setImages] = useState<HTMLImageElement[] | null>(null);
  const [options, setOptions] = useState<CollageOptions>({ layout: 'grid', ratio: 1, gap: 10, round: 0, background: '#ffffff' });
  const [own, setOwn] = useState('#6750a4');
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!files) return undefined;
    let alive = true;
    setImages(null);
    setPicked(null);
    setError('');
    Promise.allSettled(files.slice(0, COLLAGE_MAX).map((file) => loadPicture(pictureOf(file, resized)))).then((results) => {
      if (!alive) return;
      const loaded = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
      setImages(loaded);
      if (loaded.length < 2) setError(t('Die Bilder ließen sich nicht laden.'));
      else if (loaded.length < results.length)
        setError(
          tn(
            results.length - loaded.length,
            'Ein Bild ließ sich nicht laden und fehlt in der Collage.',
            '{count} Bilder ließen sich nicht laden und fehlen in der Collage.'
          )
        );
    });
    return () => {
      alive = false;
    };
  }, [files, resized]);

  useEffect(() => {
    if (canvas.current && images && images.length > 1) paint(canvas.current, images, options, 1100);
  }, [images, options]);

  const layout = useMemo(
    () =>
      images && images.length > 1
        ? plan(
            images.map((image) => image.naturalWidth / Math.max(1, image.naturalHeight)),
            options,
            1000
          )
        : null,
    [images, options]
  );

  if (!files) return null;

  const swap = (index: number) => {
    if (!images) return;
    if (picked === null) {
      setPicked(index);
      return;
    }
    if (picked !== index) {
      const next = [...images];
      [next[picked], next[index]] = [next[index], next[picked]];
      setImages(next);
    }
    setPicked(null);
  };

  const shuffle = () => {
    if (!images) return;
    const next = [...images];
    for (let index = next.length - 1; index > 0; index -= 1) {
      const other = Math.floor(Math.random() * (index + 1));
      [next[index], next[other]] = [next[other], next[index]];
    }
    setImages(next);
    setPicked(null);
  };

  const save = async () => {
    if (!images) return;
    setBusy(true);
    try {
      const { blob, extension } = await collageBlob(images, options);
      onFile(new File([blob], `${t('Collage')} ${new Date().toISOString().slice(0, 10)}.${extension}`, { type: blob.type }));
      onClose();
    } catch {
      setError(t('Die Collage ließ sich nicht speichern.'));
    } finally {
      setBusy(false);
    }
  };

  const custom = !BACKGROUNDS.some((entry) => entry.value === options.background);

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      maxWidth="md"
      fullWidth
      fullScreen={phone}
      slots={{ transition: GrowTransition }}
      aria-labelledby="collage-title"
    >
      <DialogTitle id="collage-title">{t('Collage')}</DialogTitle>
      <DialogContent>
        <Box
          sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 280px' }, alignItems: 'start' }}
        >
          <Box sx={{ display: 'grid', placeItems: 'center', minHeight: 280 }}>
            {!images ? (
              <CircularProgress />
            ) : layout ? (
              <Box
                sx={{
                  position: 'relative',
                  lineHeight: 0,
                  width: `min(100%, calc(56vh * ${layout.width / layout.height}))`,
                  borderRadius: `${radius.sm}px`,
                  overflow: 'hidden',
                  background:
                    options.background === 'transparent'
                      ? `repeating-conic-gradient(${c.surfaceContainerHighest} 0 25%, ${c.surfaceContainerLow} 0 50%) 0 0 / 20px 20px`
                      : 'none',
                  outline: `1px solid ${c.outlineVariant}`,
                }}
              >
                <canvas
                  ref={canvas}
                  role="img"
                  aria-label={t('Vorschau der Collage')}
                  style={{ width: '100%', height: 'auto', display: 'block' }}
                />
                {layout.tiles.map((tile, index) => (
                  <ButtonBase
                    key={index}
                    aria-label={t('Bild {number} tauschen', { number: index + 1 })}
                    aria-pressed={picked === index}
                    onClick={() => swap(index)}
                    sx={{
                      position: 'absolute',
                      left: `${(tile.x / layout.width) * 100}%`,
                      top: `${(tile.y / layout.height) * 100}%`,
                      width: `${(tile.width / layout.width) * 100}%`,
                      height: `${(tile.height / layout.height) * 100}%`,
                      boxShadow: picked === index ? `inset 0 0 0 4px ${c.primary}` : 'none',
                      '&:hover, &:focus-visible': { boxShadow: `inset 0 0 0 ${picked === index ? 4 : 2}px ${c.primary}` },
                    }}
                  />
                ))}
              </Box>
            ) : null}
            {layout && (
              <Typography variant="caption" sx={{ color: 'text.secondary', mt: 1.5 }}>
                {picked === null ? t('Tippe zwei Bilder nacheinander an, um sie zu tauschen.') : t('Und jetzt das zweite Bild.')}
              </Typography>
            )}
          </Box>
          <Box sx={{ display: 'grid', gap: 2.5 }}>
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                {t('Anordnung')}
              </Typography>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={options.layout}
                onChange={(_event, value: CollageLayout | null) => value && setOptions({ ...options, layout: value })}
                aria-label={t('Anordnung')}
              >
                {LAYOUTS.map((entry) => (
                  <ToggleButton key={entry.value} value={entry.value} aria-label={entry.label} title={entry.label}>
                    {entry.icon}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
              <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: 0.75 }}>
                {LAYOUTS.find((entry) => entry.value === options.layout)?.label}
              </Typography>
            </Box>
            {options.layout !== 'rows' && (
              <TextField
                select
                size="small"
                label={t('Format')}
                value={String(options.ratio)}
                onChange={(event) => setOptions({ ...options, ratio: Number(event.target.value) })}
              >
                {RATIOS.map((entry) => (
                  <MenuItem key={entry.value} value={String(Number(entry.value))}>
                    {entry.label}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <Box>
              <Typography variant="subtitle2" id="collage-gap">
                {t('Abstand')}
              </Typography>
              <Slider
                size="small"
                aria-labelledby="collage-gap"
                min={0}
                max={50}
                value={options.gap}
                onChange={(_event, value) => setOptions({ ...options, gap: value as number })}
              />
              <Typography variant="subtitle2" id="collage-round">
                {t('Runde Ecken')}
              </Typography>
              <Slider
                size="small"
                aria-labelledby="collage-round"
                min={0}
                max={60}
                value={options.round}
                onChange={(_event, value) => setOptions({ ...options, round: value as number })}
              />
            </Box>
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                {t('Hintergrund')}
              </Typography>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                {BACKGROUNDS.map((entry) => (
                  <Tooltip key={entry.value} title={entry.label}>
                    <ButtonBase
                      aria-label={entry.label}
                      aria-pressed={options.background === entry.value}
                      onClick={() => setOptions({ ...options, background: entry.value })}
                      sx={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        border: `1px solid ${c.outline}`,
                        background:
                          entry.value === 'transparent'
                            ? `repeating-conic-gradient(${c.outlineVariant} 0 25%, transparent 0 50%) 0 0 / 12px 12px`
                            : entry.value,
                        outline: options.background === entry.value ? `3px solid ${c.primary}` : 'none',
                        outlineOffset: 2,
                      }}
                    />
                  </Tooltip>
                ))}
                <Tooltip title={t('Eigene Farbe')}>
                  <Box
                    component="input"
                    type="color"
                    aria-label={t('Eigene Farbe')}
                    value={own}
                    onChange={(event) => {
                      const value = (event.target as HTMLInputElement).value;
                      setOwn(value);
                      setOptions({ ...options, background: value });
                    }}
                    onClick={() => setOptions({ ...options, background: own })}
                    sx={{
                      width: 40,
                      height: 40,
                      p: 0.25,
                      border: 'none',
                      bgcolor: 'transparent',
                      cursor: 'pointer',
                      borderRadius: '50%',
                      outline: custom ? `3px solid ${c.primary}` : 'none',
                    }}
                  />
                </Tooltip>
              </Box>
            </Box>
            <Button startIcon={<ShuffleRounded />} onClick={shuffle} disabled={!layout} sx={{ justifySelf: 'start' }}>
              {t('Neu mischen')}
            </Button>
          </Box>
        </Box>
        {error && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
        {files.length > COLLAGE_MAX && (
          <Alert severity="info" sx={{ mt: 2 }}>
            {t('In eine Collage passen {max} Bilder. Die übrigen bleiben außen vor.', { max: COLLAGE_MAX })}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {t('Abbrechen')}
        </Button>
        <Button
          variant="contained"
          onClick={() => void save()}
          disabled={busy || !layout}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {t('Speichern')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

type Order = 'selected' | 'oldest' | 'newest' | 'name';

const ORDERS: Array<{ value: Order; label: string }> = [
  { value: 'selected', label: t('Wie sortiert') },
  { value: 'oldest', label: t('Älteste zuerst') },
  { value: 'newest', label: t('Neueste zuerst') },
  { value: 'name', label: t('Nach Name') },
];

const arrange = (files: FileItem[], order: Order) => {
  if (order === 'selected') return files;
  const list = [...files];
  if (order === 'name') return list.sort((a, b) => displayName(a).localeCompare(displayName(b), undefined, { numeric: true }));
  return list.sort((a, b) => ((a.createdAt || 0) - (b.createdAt || 0) || a.id - b.id) * (order === 'oldest' ? 1 : -1));
};

export function PdfDialog({
  files,
  ocr,
  onClose,
  onDone,
}: {
  files: FileItem[] | null;
  ocr: boolean;
  onClose: () => void;
  onDone: (result: ClipResult) => void;
}) {
  const phone = useMediaQuery('(max-width:599.95px)', { noSsr: true });
  const [pages, setPages] = useState<FileItem[]>([]);
  const [order, setOrder] = useState<Order>('oldest');
  const [title, setTitle] = useState('');
  const [page, setPage] = useState<PdfRequest['page']>('a4');
  const [margin, setMargin] = useState<PdfRequest['margin']>('small');
  const [quality, setQuality] = useState<PdfRequest['quality']>('normal');
  const [searchable, setSearchable] = useState(true);
  const [job, setJob] = useState<{ progress: number } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!files) return;
    setPages(arrange(files.slice(0, PDF_MAX), 'oldest'));
    setOrder('oldest');
    setTitle('');
    setJob(null);
    setError('');
  }, [files]);

  if (!files) return null;

  const move = (index: number, by: number) => {
    const next = [...pages];
    const [entry] = next.splice(index, 1);
    next.splice(index + by, 0, entry);
    setPages(next);
    setOrder('selected');
  };

  const submit = async () => {
    setError('');
    setJob({ progress: 0 });
    try {
      const { job: started } = await startPdf({
        ids: pages.map((entry) => entry.id),
        title: title.trim() || undefined,
        page,
        margin,
        quality,
        searchable: ocr && searchable,
      });
      const finished = await waitForJob<ClipResult>(started.id, (state) => setJob({ progress: state.progress }));
      setJob(null);
      if (finished.state === 'error' || !finished.result) {
        setError(finished.error?.message || t('Das PDF ließ sich nicht erstellen.'));
        return;
      }
      onDone(finished.result);
      onClose();
    } catch (failure) {
      setJob(null);
      setError(errorMessage(failure, t('Das PDF ließ sich nicht erstellen.')));
    }
  };

  const running = Boolean(job);

  return (
    <Dialog
      open
      onClose={running ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={phone}
      slots={{ transition: GrowTransition }}
      aria-labelledby="pdf-title"
    >
      <DialogTitle id="pdf-title">{t('Bilder als PDF')}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gap: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', pt: 1 }}>
            <Typography variant="body2" sx={{ color: 'text.secondary', flex: 1 }}>
              {tn(pages.length, 'Eine Seite', '{count} Seiten')}
            </Typography>
            <TextField
              select
              size="small"
              label={t('Reihenfolge')}
              value={order}
              disabled={running}
              onChange={(event) => {
                const value = event.target.value as Order;
                setOrder(value);
                if (value !== 'selected') setPages(arrange(pages, value));
              }}
              sx={{ minWidth: 180 }}
            >
              {ORDERS.map((entry) => (
                <MenuItem key={entry.value} value={entry.value}>
                  {entry.label}
                </MenuItem>
              ))}
            </TextField>
          </Box>
          <Box
            component="ol"
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))',
              gap: 1.25,
              m: 0,
              p: 0.5,
              listStyle: 'none',
              maxHeight: 280,
              overflow: 'auto',
            }}
          >
            {pages.map((entry, index) => (
              <Box
                component="li"
                key={entry.id}
                sx={{
                  position: 'relative',
                  borderRadius: `${radius.sm}px`,
                  overflow: 'hidden',
                  bgcolor: c.surfaceContainerHighest,
                  aspectRatio: '3 / 4',
                }}
              >
                <Box
                  component="img"
                  src={entry.urls.preview}
                  alt={displayName(entry)}
                  loading="lazy"
                  sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <Box
                  aria-hidden
                  sx={{
                    position: 'absolute',
                    left: 4,
                    top: 4,
                    minWidth: 20,
                    px: 0.5,
                    borderRadius: '10px',
                    bgcolor: 'rgb(0 0 0 / 0.62)',
                    color: '#fff',
                    fontSize: '0.6875rem',
                    fontWeight: 700,
                    lineHeight: '20px',
                    textAlign: 'center',
                  }}
                >
                  {index + 1}
                </Box>
                <Box
                  sx={{
                    position: 'absolute',
                    insetInline: 0,
                    bottom: 0,
                    display: 'flex',
                    justifyContent: 'space-between',
                    background: 'linear-gradient(transparent, rgb(0 0 0 / 0.6))',
                  }}
                >
                  <IconButton
                    size="small"
                    aria-label={t('Seite {number} nach vorn', { number: index + 1 })}
                    disabled={index === 0 || running}
                    onClick={() => move(index, -1)}
                    sx={{ color: '#fff', '&.Mui-disabled': { color: 'rgb(255 255 255 / 0.3)' } }}
                  >
                    <ChevronLeftRounded fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    aria-label={t('Seite {number} nach hinten', { number: index + 1 })}
                    disabled={index === pages.length - 1 || running}
                    onClick={() => move(index, 1)}
                    sx={{ color: '#fff', '&.Mui-disabled': { color: 'rgb(255 255 255 / 0.3)' } }}
                  >
                    <ChevronRightRounded fontSize="small" />
                  </IconButton>
                </Box>
              </Box>
            ))}
          </Box>
          <TextField
            size="small"
            label={t('Titel (optional)')}
            value={title}
            disabled={running}
            onChange={(event) => setTitle(event.target.value)}
            slotProps={{ htmlInput: { maxLength: 120 } }}
          />
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' } }}>
            <TextField
              select
              size="small"
              label={t('Seitengröße')}
              value={page}
              disabled={running}
              onChange={(event) => setPage(event.target.value as typeof page)}
            >
              <MenuItem value="a4">{t('A4')}</MenuItem>
              <MenuItem value="letter">{t('US-Letter')}</MenuItem>
              <MenuItem value="fit">{t('Wie das Bild')}</MenuItem>
            </TextField>
            <TextField
              select
              size="small"
              label={t('Rand')}
              value={margin}
              disabled={running}
              onChange={(event) => setMargin(event.target.value as typeof margin)}
            >
              <MenuItem value="none">{t('Keiner')}</MenuItem>
              <MenuItem value="small">{t('Schmal')}</MenuItem>
              <MenuItem value="large">{t('Breit')}</MenuItem>
            </TextField>
            <TextField
              select
              size="small"
              label={t('Qualität')}
              value={quality}
              disabled={running}
              onChange={(event) => setQuality(event.target.value as typeof quality)}
            >
              <MenuItem value="small">{t('Kleine Datei')}</MenuItem>
              <MenuItem value="normal">{t('Normal')}</MenuItem>
              <MenuItem value="best">{t('Beste')}</MenuItem>
            </TextField>
          </Box>
          {ocr && (
            <FormControlLabel
              control={<Switch checked={searchable} onChange={(event) => setSearchable(event.target.checked)} disabled={running} />}
              label={
                <Box>
                  {t('Text durchsuchbar machen')}
                  <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                    {t('Erkannter Text liegt unsichtbar über den Seiten und lässt sich im PDF suchen und markieren.')}
                  </Typography>
                </Box>
              }
              sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
            />
          )}
          {files.length > PDF_MAX && (
            <Alert severity="info">
              {t('Ein PDF hat höchstens {max} Seiten. Die übrigen Bilder bleiben außen vor.', { max: PDF_MAX })}
            </Alert>
          )}
          {job && (
            <Box aria-live="polite">
              <LinearProgress variant={job.progress > 0 ? 'determinate' : 'indeterminate'} value={job.progress * 100} />
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.75 }}>
                {t('PDF wird erstellt: {percent} %', { percent: Math.round(job.progress * 100) })}
              </Typography>
            </Box>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={running}>
          {t('Abbrechen')}
        </Button>
        <Button
          variant="contained"
          onClick={() => void submit()}
          disabled={running || !pages.length}
          startIcon={running ? <CircularProgress size={16} color="inherit" /> : <PictureAsPdfOutlined />}
        >
          {t('PDF erstellen')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
