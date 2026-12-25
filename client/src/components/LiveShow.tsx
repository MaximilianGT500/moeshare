import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Modal from '@mui/material/Modal';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CloseRounded from '@mui/icons-material/CloseRounded';
import FullscreenRounded from '@mui/icons-material/FullscreenRounded';
import FullscreenExitRounded from '@mui/icons-material/FullscreenExitRounded';
import PauseRounded from '@mui/icons-material/PauseRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import QrCode2Rounded from '@mui/icons-material/QrCode2Rounded';
import SensorsRounded from '@mui/icons-material/SensorsRounded';
import type { AlbumItem } from '../lib/types';
import { fetchLiveAlbum } from '../lib/api';
import { PLAIN_LOOK, qrMarkup, svgUrl } from '../lib/qrArt';
import { t, tn } from '../lib/i18n';
import { enterFullscreen, viewable } from './PublicGallery';
import { ease } from '../theme/tokens';

const POLL_MS = 4000;
const PACES = [4, 7, 12];
const VIDEO_LIMIT_MS = 60 * 1000;

const showable = (item: AlbumItem) => viewable(item) && typeof item.warning !== 'string';

function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    let alive = true;
    const request = () => {
      const { wakeLock } = navigator as Navigator & {
        wakeLock?: { request: (kind: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (!wakeLock || document.visibilityState !== 'visible') return;
      wakeLock
        .request('screen')
        .then((next) => {
          if (alive) lock = next;
          else void next.release();
        })
        .catch(() => {});
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', request);
      lock?.release().catch(() => {});
    };
  }, []);
}

export function LiveShow({
  code,
  title,
  initial,
  contribute,
  onItems,
  onClose,
}: {
  code: string;
  title: string;
  initial: AlbumItem[];
  contribute: string | null;
  onItems: (items: AlbumItem[]) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState(() => initial.filter(showable));
  const [current, setCurrent] = useState<AlbumItem | null>(() => initial.filter(showable)[0] || null);
  const [pace, setPace] = useState(7);
  const [playing, setPlaying] = useState(true);
  const [invite, setInvite] = useState(Boolean(contribute));
  const [idle, setIdle] = useState(false);
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement));
  const [offline, setOffline] = useState(false);
  const queue = useRef<number[]>([]);
  const known = useRef(new Set(initial.map((item) => item.id)));
  const version = useRef('');
  const list = useRef(items);
  list.current = items;
  const idleTimer = useRef(0);
  useWakeLock();

  useEffect(() => {
    let alive = true;
    let timer = 0;
    const poll = async () => {
      try {
        const result = await fetchLiveAlbum<AlbumItem>(code, version.current);
        if (!alive) return;
        version.current = result.v;
        setOffline(false);
        if (result.changed && result.items) {
          const next = result.items.filter(showable);
          for (const item of next) if (!known.current.has(item.id)) queue.current.push(item.id);
          for (const item of result.items) known.current.add(item.id);
          setItems(next);
          onItems(result.items);
          setCurrent((shown) => {
            if (!shown) return next.find((item) => item.id === queue.current[0]) || next[0] || null;
            return next.find((item) => item.id === shown.id) || next[0] || null;
          });
        }
      } catch {
        if (alive) setOffline(true);
      }
      if (alive) timer = window.setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [code, onItems]);

  const advance = useCallback(() => {
    setCurrent((shown) => {
      const all = list.current;
      if (!all.length) return null;
      while (queue.current.length) {
        const fresh = all.find((item) => item.id === queue.current[0]);
        queue.current.shift();
        if (fresh && fresh.id !== shown?.id) return fresh;
      }
      const index = shown ? all.findIndex((item) => item.id === shown.id) : -1;
      return all[(index + 1) % all.length];
    });
  }, []);

  useEffect(() => {
    if (!playing || !current) return undefined;
    const wait = current.type === 'video' ? VIDEO_LIMIT_MS : pace * 1000;
    const timer = window.setTimeout(advance, wait);
    return () => window.clearTimeout(timer);
  }, [playing, current, pace, advance]);

  useEffect(() => {
    if (!current) return;
    const index = items.findIndex((item) => item.id === current.id);
    const next = items.find((item) => item.id === queue.current[0]) || items[(index + 1) % items.length];
    if (next && next.type === 'image' && next.direct) {
      const image = new Image();
      image.src = next.direct;
    }
  }, [current, items]);

  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), 3000);
  }, []);

  useEffect(() => {
    wake();
    const onChange = () => setFull(Boolean(document.fullscreenElement));
    const onKey = (event: KeyboardEvent) => {
      wake();
      if (event.key === ' ') {
        event.preventDefault();
        setPlaying((value) => !value);
      } else if (event.key === 'ArrowRight') advance();
      else if (event.key.toLowerCase() === 'q' && contribute) setInvite((value) => !value);
      else if (event.key.toLowerCase() === 'f') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else enterFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(idleTimer.current);
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [wake, advance, contribute]);

  const qr = useMemo(() => (contribute ? svgUrl(qrMarkup(contribute, PLAIN_LOOK, { quiet: 2 })) : ''), [contribute]);
  const close = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    onClose();
  };
  const tool = { color: '#fff', '&:hover': { bgcolor: 'rgb(255 255 255 / 0.14)' } };

  return (
    <Modal open onClose={close} hideBackdrop sx={{ zIndex: 1400 }} aria-label={t('Live-Diashow: {title}', { title })}>
      <Box
        onPointerMove={wake}
        sx={{
          position: 'fixed',
          inset: 0,
          bgcolor: '#000',
          color: '#fff',
          outline: 'none',
          cursor: idle ? 'none' : 'default',
          overflow: 'hidden',
        }}
      >
        <AnimatePresence>
          {current && (
            <m.div
              key={current.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.9, ease: ease.standard }}
              style={{ position: 'absolute', inset: 0 }}
            >
              {current.preview && (
                <Box
                  aria-hidden
                  sx={{
                    position: 'absolute',
                    inset: -40,
                    backgroundImage: `url("${current.preview}")`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    filter: 'blur(48px) brightness(0.45)',
                  }}
                />
              )}
              {current.type === 'video' ? (
                <video
                  src={current.playback || current.direct || undefined}
                  autoPlay
                  muted
                  playsInline
                  onEnded={advance}
                  onError={advance}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
                />
              ) : (
                <img
                  src={current.direct || undefined}
                  alt={current.alt || current.name || ''}
                  onError={advance}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
                />
              )}
            </m.div>
          )}
        </AnimatePresence>

        {!current && (
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              alignContent: 'center',
              gap: 3,
              px: 3,
              textAlign: 'center',
            }}
          >
            {qr && (
              <Box
                component="img"
                src={qr}
                alt={t('QR-Code zum Mitmachen')}
                sx={{ width: 'min(46vh, 70vw)', borderRadius: '24px', bgcolor: '#fff' }}
              />
            )}
            <Typography component="h1" sx={{ fontSize: { xs: '1.75rem', md: '3rem' }, fontWeight: 800, lineHeight: 1.1 }}>
              {title}
            </Typography>
            <Typography sx={{ fontSize: { xs: '1rem', md: '1.4rem' }, opacity: 0.8 }}>
              {contribute ? t('Scan den Code und schick das erste Bild.') : t('Sobald Bilder im Album liegen, erscheinen sie hier.')}
            </Typography>
          </Box>
        )}

        {qr && invite && current && (
          <Box
            sx={{
              position: 'absolute',
              right: { xs: 16, md: 32 },
              bottom: { xs: 16, md: 32 },
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              p: 1.5,
              pr: { xs: 1.5, sm: 3 },
              borderRadius: '20px',
              bgcolor: 'rgb(255 255 255 / 0.95)',
              color: '#1c1b1f',
              boxShadow: '0 12px 40px rgb(0 0 0 / 0.45)',
            }}
          >
            <Box
              component="img"
              src={qr}
              alt={t('QR-Code zum Mitmachen')}
              sx={{ width: { xs: 84, md: 'clamp(110px, 14vh, 180px)' }, borderRadius: '10px' }}
            />
            <Box sx={{ display: { xs: 'none', sm: 'block' }, maxWidth: 220 }}>
              <Typography sx={{ fontWeight: 800, fontSize: '1.25rem', lineHeight: 1.2 }}>{t('Mach mit!')}</Typography>
              <Typography variant="body2" sx={{ mt: 0.5, color: '#4a4458' }}>
                {t('Code scannen, Fotos auswählen, gleich hier sehen.')}
              </Typography>
            </Box>
          </Box>
        )}

        <Box
          sx={{
            position: 'absolute',
            insetInline: 0,
            top: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            px: { xs: 1.5, md: 3 },
            py: 1.5,
            background: 'linear-gradient(to bottom, rgb(0 0 0 / 0.6), transparent)',
            opacity: idle && current ? 0 : 1,
            transition: 'opacity 300ms',
          }}
        >
          <Box
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.75,
              px: 1.25,
              py: 0.5,
              borderRadius: 999,
              bgcolor: offline ? 'rgb(255 255 255 / 0.18)' : '#c62828',
            }}
          >
            <SensorsRounded sx={{ fontSize: 18 }} />
            <Typography variant="body2" sx={{ fontWeight: 800 }}>
              {offline ? t('Keine Verbindung') : t('Live')}
            </Typography>
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography noWrap sx={{ fontWeight: 700 }}>
              {title}
            </Typography>
            <Typography variant="caption" sx={{ opacity: 0.75 }}>
              {tn(items.length, 'Ein Bild', '{count} Bilder')}
            </Typography>
          </Box>
          {contribute && (
            <Tooltip title={t('QR-Code zeigen (Q)')}>
              <IconButton aria-label={t('QR-Code zeigen')} aria-pressed={invite} onClick={() => setInvite((value) => !value)} sx={tool}>
                <QrCode2Rounded />
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title={t('Tempo: {seconds} Sekunden pro Bild', { seconds: pace })}>
            <Button
              onClick={() => setPace(PACES[(PACES.indexOf(pace) + 1) % PACES.length])}
              aria-label={t('Tempo ändern')}
              sx={{ color: '#fff', minWidth: 0, px: 1.25, fontVariantNumeric: 'tabular-nums' }}
            >
              {t('{seconds} s', { seconds: pace })}
            </Button>
          </Tooltip>
          <Tooltip title={playing ? t('Anhalten (Leertaste)') : t('Weiter (Leertaste)')}>
            <IconButton aria-label={playing ? t('Anhalten') : t('Weiter')} onClick={() => setPlaying((value) => !value)} sx={tool}>
              {playing ? <PauseRounded /> : <PlayArrowRounded />}
            </IconButton>
          </Tooltip>
          {document.fullscreenEnabled && (
            <Tooltip title={full ? t('Vollbild verlassen (F)') : t('Vollbild (F)')}>
              <IconButton
                aria-label={full ? t('Vollbild verlassen') : t('Vollbild')}
                onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : enterFullscreen())}
                sx={tool}
              >
                {full ? <FullscreenExitRounded /> : <FullscreenRounded />}
              </IconButton>
            </Tooltip>
          )}
          <IconButton aria-label={t('Schließen')} onClick={close} sx={tool}>
            <CloseRounded />
          </IconButton>
        </Box>
      </Box>
    </Modal>
  );
}
