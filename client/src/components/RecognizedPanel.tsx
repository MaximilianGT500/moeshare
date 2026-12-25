import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CloseRounded from '@mui/icons-material/CloseRounded';
import DocumentScannerOutlined from '@mui/icons-material/DocumentScannerOutlined';
import SubtitlesOutlined from '@mui/icons-material/SubtitlesOutlined';
import type { RecognizedText } from '../lib/types';
import { errorMessage } from '../lib/api';
import { t } from '../lib/i18n';
import { mix } from '../lib/color';
import { playTime } from '../lib/format';
import { CopyTextButton } from './CopyButton';
import { useMediaBridge } from './mediaBridge';
import { c, radius } from '../theme/tokens';

export function useRecognized(load: (() => Promise<RecognizedText>) | null) {
  const [text, setText] = useState<RecognizedText | null>(null);
  const [error, setError] = useState('');
  const loader = useRef(load);
  loader.current = load;
  const active = Boolean(load);
  useEffect(() => {
    if (!active || !loader.current) return undefined;
    let alive = true;
    setError('');
    loader
      .current()
      .then((result) => alive && setText(result))
      .catch((failure) => alive && setError(errorMessage(failure)));
    return () => {
      alive = false;
    };
  }, [active]);
  return { text, error };
}

function Transcript({ segments, maxHeight }: { segments: Array<[number, number, string]>; maxHeight: number }) {
  const bridge = useMediaBridge();
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const element = bridge?.media.current || null;

  useEffect(() => {
    if (!element) return undefined;
    const update = () => {
      const at = element.currentTime * 1000;
      setActive(segments.findIndex(([start, end]) => at >= start && at < end));
    };
    element.addEventListener('timeupdate', update);
    return () => element.removeEventListener('timeupdate', update);
  }, [element, segments, bridge?.mounted]);

  useEffect(() => {
    const box = list.current;
    const row = active >= 0 ? (box?.children[active] as HTMLElement | undefined) : undefined;
    if (!box || !row || !element || element.paused) return;
    box.scrollTo({ top: row.offsetTop - box.clientHeight / 2 + row.clientHeight / 2, behavior: 'smooth' });
  }, [active, element]);

  return (
    <Box ref={list} sx={{ position: 'relative', maxHeight, overflow: 'auto', display: 'grid', gap: 0.25 }}>
      {segments.map(([start, , line], index) => (
        <ButtonBase
          key={`${start}-${index}`}
          onClick={() => bridge?.seek(start / 1000)}
          aria-current={index === active}
          sx={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'flex-start',
            gap: 1.5,
            px: 1,
            py: 0.5,
            borderRadius: `${radius.sm}px`,
            textAlign: 'left',
            bgcolor: index === active ? mix(c.primary, 14) : 'transparent',
            '&:hover, &:focus-visible': { bgcolor: mix(c.primary, 9) },
          }}
        >
          <Typography variant="caption" sx={{ color: c.primary, fontVariantNumeric: 'tabular-nums', minWidth: 40, flexShrink: 0 }}>
            {playTime(start / 1000)}
          </Typography>
          <Typography variant="body2">{line}</Typography>
        </ButtonBase>
      ))}
    </Box>
  );
}

export function RecognizedPanel({
  text,
  error,
  onClose,
  spoken,
  busy = '',
  actions = null,
  room = 0,
}: {
  text: RecognizedText | null;
  error: string;
  onClose: () => void;
  spoken: boolean;
  busy?: string;
  actions?: ReactNode;
  room?: number;
}) {
  const segments = useMemo(() => (text && text.segments ? text.segments : []), [text]);
  return (
    <Box
      className="ms-recognized"
      sx={{
        width: 'min(860px, 100%)',
        mx: 'auto',
        mt: 2,
        p: 2,
        borderRadius: `${radius.lg}px`,
        bgcolor: mix(c.surfaceContainerLow, 92),
        border: `1px solid ${mix(c.outlineVariant, 60)}`,
        color: c.onSurface,
        textAlign: 'left',
        lineHeight: 1.5,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <Box sx={{ display: 'flex', color: c.primary }} aria-hidden>
          {spoken ? <SubtitlesOutlined /> : <DocumentScannerOutlined />}
        </Box>
        <Typography variant="subtitle2" sx={{ flex: 1, minWidth: 0 }}>
          {spoken ? t('Mitschrift') : t('Text im Bild')}
        </Typography>
        {text && text.text && (
          <CopyTextButton value={text.text} message={t('Text kopiert')} size="small">
            {t('Kopieren')}
          </CopyTextButton>
        )}
        {actions}
        <Tooltip title={t('Schließen')}>
          <IconButton size="small" aria-label={t('Schließen')} onClick={onClose}>
            <CloseRounded fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      {error ? (
        <Alert severity="warning">{error}</Alert>
      ) : !text ? (
        <Box sx={{ display: 'grid', placeItems: 'center', justifyContent: 'center', gap: 1.5, py: 3 }}>
          <CircularProgress size={24} />
          {busy && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }} aria-live="polite">
              {busy}
            </Typography>
          )}
        </Box>
      ) : spoken && segments.length > 0 ? (
        <Transcript segments={segments} maxHeight={room || 280} />
      ) : (
        <>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: room || 240, overflow: 'auto' }}>
            {text.text || t('Hier wurde kein Text gefunden.')}
          </Typography>
          {!spoken && text.words && text.words.length > 0 && (
            <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: 1 }}>
              {t('Im Bild lassen sich die Wörter jetzt auch direkt markieren.')}
            </Typography>
          )}
        </>
      )}
    </Box>
  );
}
