import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Slider from '@mui/material/Slider';
import Typography from '@mui/material/Typography';
import CropLandscapeRounded from '@mui/icons-material/CropLandscapeRounded';
import PauseRounded from '@mui/icons-material/PauseRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import RestartAltRounded from '@mui/icons-material/RestartAltRounded';
import ScreenRotationAltRounded from '@mui/icons-material/ScreenRotationAltRounded';
import VolumeOffRounded from '@mui/icons-material/VolumeOffRounded';
import VolumeUpRounded from '@mui/icons-material/VolumeUpRounded';
import { useDesign } from '../../lib/design';
import { t } from '../../lib/i18n';
import { elevation, radius } from '../../theme/tokens';
import type { PanoramaHandle } from './panorama';
import { FullscreenTool, StageNote, ToolBar, ToolButton, useFullscreen, webglError } from './stageKit';

type MotionPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

const canTilt = () => 'DeviceOrientationEvent' in window && window.matchMedia('(pointer: coarse)').matches;

const clock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

export function PanoramaStage({
  src,
  kind,
  label,
  height = { xs: '58vh', md: 'min(76vh, calc(100dvh - 240px))' },
  flush = false,
  onFlat,
  onLoaded,
}: {
  src: string;
  kind: 'image' | 'video';
  label: string;
  height?: string | Record<string, string>;
  flush?: boolean;
  onFlat?: () => void;
  onLoaded?: () => void;
}) {
  const { r } = useDesign();
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const handle = useRef<PanoramaHandle | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [tilt, setTilt] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hint, setHint] = useState(true);
  const fullscreen = useFullscreen(frame);
  const loadedRef = useRef(onLoaded);
  loadedRef.current = onLoaded;

  useEffect(() => {
    const node = host.current;
    if (!node) return undefined;
    const problem = webglError();
    if (problem) {
      setError(problem);
      loadedRef.current?.();
      return undefined;
    }
    let alive = true;
    const failed = () => {
      if (!alive) return;
      setError(t('Die Aufnahme ließ sich nicht laden.'));
      loadedRef.current?.();
    };
    const open = (source: HTMLImageElement | HTMLVideoElement) =>
      import('./panorama')
        .then(({ openPanorama }) => {
          if (!alive) return;
          handle.current = openPanorama(node, source);
          setReady(true);
          loadedRef.current?.();
        })
        .catch(failed);
    let release = () => {};
    if (kind === 'image') {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => void open(image);
      image.onerror = failed;
      image.src = src;
      release = () => {
        image.onload = null;
        image.onerror = null;
      };
    } else if (video.current) {
      const element = video.current;
      const start = () => void open(element);
      if (element.readyState >= 2) start();
      else element.addEventListener('loadeddata', start, { once: true });
      element.addEventListener('error', failed);
      release = () => {
        element.removeEventListener('loadeddata', start);
        element.removeEventListener('error', failed);
      };
    }
    return () => {
      alive = false;
      release();
      handle.current?.dispose();
      handle.current = null;
      setReady(false);
    };
  }, [src, kind]);

  useEffect(() => {
    if (!ready) return undefined;
    const timer = window.setTimeout(() => setHint(false), 4500);
    return () => window.clearTimeout(timer);
  }, [ready]);

  const toggleTilt = async () => {
    if (tilt) {
      handle.current?.setTilt(false);
      setTilt(false);
      return;
    }
    const permission = (window.DeviceOrientationEvent as unknown as MotionPermission).requestPermission;
    if (permission && (await permission().catch(() => 'denied')) !== 'granted') return;
    handle.current?.setTilt(true);
    setTilt(true);
  };

  const togglePlay = () => {
    const element = video.current;
    if (!element) return;
    if (element.paused) void element.play();
    else element.pause();
  };

  return (
    <Box
      ref={frame}
      sx={{
        position: 'relative',
        width: flush ? '100%' : 'min(1400px, 100%)',
        height: fullscreen.full ? '100%' : height,
        minHeight: 240,
        mx: 'auto',
        bgcolor: '#000',
        overflow: 'hidden',
        borderRadius: flush || fullscreen.full ? 0 : `${r(radius.lg)}px`,
        boxShadow: flush ? 'none' : elevation[4],
      }}
    >
      <Box
        ref={host}
        role="img"
        tabIndex={0}
        aria-label={t('360°-Aufnahme {name}. Ziehen oder Pfeiltasten zum Umsehen, Plus und Minus zum Zoomen.', { name: label })}
        onPointerDown={() => setHint(false)}
        onKeyDown={(event) => {
          const steps: Record<string, () => void> = {
            ArrowLeft: () => handle.current?.turn(-6, 0),
            ArrowRight: () => handle.current?.turn(6, 0),
            ArrowUp: () => handle.current?.turn(0, 6),
            ArrowDown: () => handle.current?.turn(0, -6),
            '+': () => handle.current?.zoom(-6),
            '-': () => handle.current?.zoom(6),
            ' ': togglePlay,
          };
          const step = steps[event.key];
          if (!step || (event.key === ' ' && kind !== 'video')) return;
          event.preventDefault();
          event.stopPropagation();
          step();
        }}
        sx={{ position: 'absolute', inset: 0, '&:focus-visible': { outline: '2px solid #fff', outlineOffset: -4 } }}
      />
      {kind === 'video' && (
        <video
          ref={video}
          src={src}
          playsInline
          loop
          muted={muted}
          preload="auto"
          crossOrigin="anonymous"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
        />
      )}
      {!ready && <StageNote error={error} />}
      {ready && hint && (
        <Typography
          variant="body2"
          sx={{
            position: 'absolute',
            top: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            px: 2,
            py: 0.75,
            borderRadius: `${radius.full}px`,
            bgcolor: 'rgb(0 0 0 / 0.55)',
            color: '#fff',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          {t('Ziehen, um dich umzusehen')}
        </Typography>
      )}
      {ready && (
        <ToolBar>
          {kind === 'video' && (
            <>
              <ToolButton label={playing ? t('Pausieren') : t('Abspielen')} onClick={togglePlay}>
                {playing ? <PauseRounded /> : <PlayArrowRounded />}
              </ToolButton>
              <Typography variant="caption" sx={{ fontVariantNumeric: 'tabular-nums', minWidth: 36, textAlign: 'right' }}>
                {clock(time)}
              </Typography>
              <Slider
                size="small"
                aria-label={t('Position')}
                min={0}
                max={duration || 1}
                step={0.1}
                value={Math.min(time, duration || 1)}
                onChange={(_event, value) => {
                  if (video.current && typeof value === 'number') video.current.currentTime = value;
                }}
                sx={{ width: { xs: 70, sm: 180 }, mx: 1 }}
              />
              <ToolButton label={muted ? t('Ton an') : t('Ton aus')} onClick={() => setMuted((current) => !current)}>
                {muted ? <VolumeOffRounded /> : <VolumeUpRounded />}
              </ToolButton>
            </>
          )}
          {canTilt() && (
            <ToolButton label={t('Handy bewegen, um dich umzusehen')} active={tilt} onClick={() => void toggleTilt()}>
              <ScreenRotationAltRounded />
            </ToolButton>
          )}
          <ToolButton label={t('Ansicht zurücksetzen')} onClick={() => handle.current?.reset()}>
            <RestartAltRounded />
          </ToolButton>
          {onFlat && (
            <ToolButton label={t('Flach ansehen')} onClick={onFlat}>
              <CropLandscapeRounded />
            </ToolButton>
          )}
          {fullscreen.available && <FullscreenTool full={fullscreen.full} toggle={fullscreen.toggle} />}
        </ToolBar>
      )}
    </Box>
  );
}
