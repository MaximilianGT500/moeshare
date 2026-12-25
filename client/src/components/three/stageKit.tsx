import { useCallback, useEffect, useState, type ReactNode, type RefObject } from 'react';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import FullscreenRounded from '@mui/icons-material/FullscreenRounded';
import FullscreenExitRounded from '@mui/icons-material/FullscreenExitRounded';
import { t } from '../../lib/i18n';
import { mix } from '../../lib/color';
import { c, elevation, radius } from '../../theme/tokens';

export const tokenColor = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(`--mui-palette-m3-${name}`).trim() || fallback;

export function useFullscreen(target: RefObject<HTMLElement | null>) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const onChange = () => setFull(Boolean(target.current) && document.fullscreenElement === target.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [target]);
  const toggle = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void target.current?.requestFullscreen?.().catch(() => {});
  }, [target]);
  return { full, toggle, available: typeof document.documentElement.requestFullscreen === 'function' };
}

export function ToolButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip title={label}>
      <IconButton
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        sx={{
          color: active ? c.onSecondaryContainer : c.onSurface,
          bgcolor: active ? c.secondaryContainer : 'transparent',
          '&:hover': { bgcolor: active ? c.secondaryContainer : mix(c.onSurface, 10) },
        }}
      >
        {children}
      </IconButton>
    </Tooltip>
  );
}

export function FullscreenTool({ full, toggle }: { full: boolean; toggle: () => void }) {
  return (
    <ToolButton label={full ? t('Vollbild beenden') : t('Vollbild')} onClick={toggle}>
      {full ? <FullscreenExitRounded /> : <FullscreenRounded />}
    </ToolButton>
  );
}

export function ToolBar({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        position: 'absolute',
        left: '50%',
        bottom: 14,
        transform: 'translateX(-50%)',
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        p: 0.5,
        maxWidth: 'calc(100% - 24px)',
        borderRadius: `${radius.full}px`,
        bgcolor: mix(c.surfaceContainerHigh, 90),
        backdropFilter: 'blur(14px)',
        boxShadow: elevation[2],
      }}
    >
      {children}
    </Box>
  );
}

export function StageNote({ progress, error }: { progress?: number | null; error?: string }) {
  return (
    <Box
      sx={{
        position: 'absolute',
        inset: 0,
        display: 'grid',
        placeItems: 'center',
        alignContent: 'center',
        gap: 1.5,
        px: 3,
        textAlign: 'center',
      }}
    >
      {error ? (
        <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 420 }}>
          {error}
        </Typography>
      ) : (
        <>
          <CircularProgress size={36} {...(progress ? { variant: 'determinate' as const, value: progress * 100 } : {})} />
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {progress ? t('{percent} % geladen', { percent: Math.round(progress * 100) }) : t('Wird geladen …')}
          </Typography>
        </>
      )}
    </Box>
  );
}

export function webglError() {
  try {
    const canvas = document.createElement('canvas');
    if (canvas.getContext('webgl2')) return '';
  } catch {}
  return t('Dieser Browser zeigt hier keine 3D-Inhalte. Meist hilft es, die Hardwarebeschleunigung einzuschalten.');
}
