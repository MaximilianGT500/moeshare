import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import MovieFilterOutlined from '@mui/icons-material/MovieFilterOutlined';
import { errorMessage, startConvert, waitForJob, type ConvertResult } from '../../lib/api';
import type { FileItem } from '../../lib/types';
import { formatBytes } from '../../lib/format';
import { locale, t } from '../../lib/i18n';
import { FileThumb } from '../../components/FileThumb';
import { GrowTransition } from '../../components/transitions';
import { displayName } from './MediaTile';

const MB = 1024 * 1024;
const HEIGHTS = [2160, 1440, 1080, 720, 480, 360];
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 8];
const factor = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

const SIZES = [
  { mb: 20, label: t('Discord, 20 MB') },
  { mb: 50, label: t('Nitro Basic, 50 MB') },
  { mb: 10, label: '10 MB' },
  { mb: 100, label: '100 MB' },
];

type SizeMode = 'same' | 'own' | `${number}`;

export function ConvertDialog({
  file,
  versions,
  onClose,
  onDone,
}: {
  file: FileItem | null;
  versions: boolean;
  onClose: () => void;
  onDone: (result: ConvertResult) => void;
}) {
  const phone = useMediaQuery('(max-width:599.95px)', { noSsr: true });
  const [format, setFormat] = useState<'mp4' | 'mp3'>('mp4');
  const [size, setSize] = useState<SizeMode>('20');
  const [own, setOwn] = useState('');
  const [height, setHeight] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [sound, setSound] = useState(true);
  const [target, setTarget] = useState<'new' | 'version'>('new');
  const [job, setJob] = useState<{ progress: number } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file) return;
    setFormat('mp4');
    setSize(file.sizeBytes > 20 * MB ? '20' : 'same');
    setOwn('');
    setHeight(0);
    setSpeed(1);
    setSound(true);
    setTarget('new');
    setJob(null);
    setError('');
  }, [file]);

  if (!file) return null;

  const megabytes = size === 'same' ? 0 : size === 'own' ? Number(own.replace(',', '.')) || 0 : Number(size);
  const wanted = Math.round(megabytes * MB);
  const enough = wanted > 0 && wanted >= file.sizeBytes;
  const changes = (wanted > 0 && !enough) || (height > 0 && height < (file.height || Infinity)) || speed !== 1 || !sound;
  const ownInvalid = size === 'own' && (megabytes < 1 || megabytes > 4096);
  const running = Boolean(job);

  const submit = async () => {
    setError('');
    setJob({ progress: 0 });
    try {
      const { job: started } = await startConvert(
        file.id,
        format === 'mp3'
          ? { format: 'mp3' }
          : { targetBytes: wanted > 0 && !enough ? wanted : null, maxHeight: height, speed, mute: !sound, target }
      );
      const finished = await waitForJob<ConvertResult>(started.id, (state) => setJob({ progress: state.progress }));
      setJob(null);
      if (finished.state === 'error' || !finished.result) {
        setError(finished.error?.message || t('Das Video ließ sich nicht umwandeln.'));
        return;
      }
      onDone(finished.result);
      onClose();
    } catch (failure) {
      setJob(null);
      setError(errorMessage(failure, t('Das Video ließ sich nicht umwandeln.')));
    }
  };

  return (
    <Dialog
      open
      onClose={running ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={phone}
      sx={{ zIndex: 1450 }}
      slots={{ transition: GrowTransition }}
      aria-labelledby="convert-title"
    >
      <DialogTitle id="convert-title" sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <FileThumb file={file} size={44} />
        <Box sx={{ minWidth: 0 }}>
          <Box component="span" sx={{ display: 'block' }}>
            {t('Video umwandeln')}
          </Box>
          <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
            {[displayName(file), formatBytes(file.sizeBytes), file.height ? `${file.width} × ${file.height}` : '']
              .filter(Boolean)
              .join(' · ')}
          </Typography>
        </Box>
      </DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gap: 2.5 }}>
          <ToggleButtonGroup
            exclusive
            fullWidth
            size="small"
            value={format}
            disabled={running}
            onChange={(_event, value: 'mp4' | 'mp3' | null) => value && setFormat(value)}
            aria-label={t('Ergebnis')}
          >
            <ToggleButton value="mp4">{t('Video (MP4)')}</ToggleButton>
            <ToggleButton value="mp3">{t('Nur der Ton (MP3)')}</ToggleButton>
          </ToggleButtonGroup>
          {format === 'mp3' ? (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t('Der Ton wird als neue MP3-Datei gespeichert, das Video bleibt, wie es ist.')}
            </Typography>
          ) : (
            <>
              <Box>
                <Typography variant="subtitle2" id="convert-size" sx={{ mb: 1 }}>
                  {t('Höchstens so groß')}
                </Typography>
                <Box role="radiogroup" aria-labelledby="convert-size" sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  {[
                    ...SIZES.map((entry) => ({ value: String(entry.mb) as SizeMode, label: entry.label })),
                    { value: 'own' as SizeMode, label: t('Eigene Größe') },
                    { value: 'same' as SizeMode, label: t('Egal') },
                  ].map((entry) => (
                    <Chip
                      key={entry.value}
                      role="radio"
                      aria-checked={size === entry.value}
                      label={entry.label}
                      color={size === entry.value ? 'primary' : 'default'}
                      variant={size === entry.value ? 'filled' : 'outlined'}
                      disabled={running}
                      onClick={() => setSize(entry.value)}
                    />
                  ))}
                </Box>
                {size === 'own' && (
                  <TextField
                    size="small"
                    label={t('Größe in MB')}
                    value={own}
                    onChange={(event) => setOwn(event.target.value.replace(/[^\d.,]/g, '').slice(0, 7))}
                    error={Boolean(own) && ownInvalid}
                    helperText={own && ownInvalid ? t('Erlaubt sind 1 bis 4096 MB.') : undefined}
                    disabled={running}
                    slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                    sx={{ mt: 1.5, width: 160 }}
                  />
                )}
                <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: 1 }}>
                  {enough
                    ? t('Das Video ist mit {size} schon klein genug.', { size: formatBytes(file.sizeBytes) })
                    : t(
                        'Discord nimmt ohne Nitro Dateien bis 20 MB, mit Nitro Basic bis 50 MB. Kürzere Videos sehen bei gleicher Größe besser aus.'
                      )}
                </Typography>
              </Box>
              <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } }}>
                <TextField
                  select
                  size="small"
                  label={t('Auflösung')}
                  value={height}
                  disabled={running}
                  onChange={(event) => setHeight(Number(event.target.value))}
                >
                  <MenuItem value={0}>{t('Wie das Original')}</MenuItem>
                  {HEIGHTS.filter((value) => !file.height || value < file.height).map((value) => (
                    <MenuItem key={value} value={value}>
                      {`${value}p`}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  select
                  size="small"
                  label={t('Tempo')}
                  value={speed}
                  disabled={running}
                  onChange={(event) => setSpeed(Number(event.target.value))}
                >
                  {SPEEDS.map((value) => (
                    <MenuItem key={value} value={value}>
                      {value === 1 ? t('Normal') : t('{factor}-fach', { factor: factor.format(value) })}
                    </MenuItem>
                  ))}
                </TextField>
              </Box>
              <FormControlLabel
                control={<Switch checked={sound} onChange={(event) => setSound(event.target.checked)} disabled={running} />}
                label={t('Ton behalten')}
              />
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                  {t('Speichern als')}
                </Typography>
                <RadioGroup row value={target} onChange={(event) => setTarget(event.target.value as 'new' | 'version')}>
                  <FormControlLabel value="new" control={<Radio size="small" />} label={t('Neue Datei')} disabled={running} />
                  <FormControlLabel
                    value="version"
                    control={<Radio size="small" />}
                    disabled={running}
                    label={versions ? t('Neue Fassung dieses Videos') : t('Dieses Video ersetzen')}
                  />
                </RadioGroup>
              </Box>
            </>
          )}
          {job && (
            <Box aria-live="polite">
              <LinearProgress variant={job.progress > 0 ? 'determinate' : 'indeterminate'} value={job.progress * 100} />
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.75 }}>
                {format === 'mp3'
                  ? t('Ton wird herausgezogen: {percent} %', { percent: Math.round(job.progress * 100) })
                  : t('Video wird umgerechnet: {percent} %', { percent: Math.round(job.progress * 100) })}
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
          disabled={running || (format === 'mp4' && (!changes || ownInvalid))}
          startIcon={running ? <CircularProgress size={16} color="inherit" /> : <MovieFilterOutlined />}
        >
          {t('Umwandeln')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
