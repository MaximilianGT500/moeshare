import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import GridOnRounded from '@mui/icons-material/GridOnRounded';
import RestartAltRounded from '@mui/icons-material/RestartAltRounded';
import ThreeSixtyRounded from '@mui/icons-material/ThreeSixtyRounded';
import ViewInArRounded from '@mui/icons-material/ViewInArRounded';
import type { ModelFormat } from '../../lib/types';
import { useDesign } from '../../lib/design';
import { formatBytes } from '../../lib/format';
import { mix } from '../../lib/color';
import { locale, t, tn } from '../../lib/i18n';
import { c, elevation, radius } from '../../theme/tokens';
import type { ModelHandle, ModelInfo } from './model';
import { FullscreenTool, StageNote, ToolBar, ToolButton, tokenColor, useFullscreen, webglError } from './stageKit';

const MILLIMETRES: ModelFormat[] = ['stl', '3mf'];
const measure = new Intl.NumberFormat(locale, { maximumSignificantDigits: 4 });

export function ModelStage({
  src,
  format,
  size,
  label,
  accent,
  height = { xs: '62vh', md: 'min(74vh, calc(100dvh - 260px))' },
}: {
  src: string;
  format: ModelFormat;
  size: number;
  label: string;
  accent?: string;
  height?: string | Record<string, string>;
}) {
  const { r } = useDesign();
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<ModelHandle | null>(null);
  const [info, setInfo] = useState<ModelInfo | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [spin, setSpin] = useState(false);
  const [wire, setWire] = useState(false);
  const fullscreen = useFullscreen(frame);

  useEffect(() => {
    const node = host.current;
    if (!node) return undefined;
    const problem = webglError();
    if (problem) {
      setError(problem);
      return undefined;
    }
    const abort = new AbortController();
    setInfo(null);
    setError('');
    setProgress(0);
    import('./model')
      .then(({ openModel }) =>
        openModel(node, src, format, {
          color: accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : tokenColor('primary', '#6750a4'),
          line: tokenColor('outline', '#79747e'),
          onProgress: setProgress,
          signal: abort.signal,
        })
      )
      .then((opened) => {
        if (abort.signal.aborted) return opened.dispose();
        handle.current = opened;
        return setInfo(opened.info);
      })
      .catch((failure: Error) => {
        if (abort.signal.aborted || failure.name === 'AbortError') return;
        setError(t('Dieses Modell lässt sich hier nicht anzeigen. Lade es herunter, um es zu öffnen.'));
      });
    return () => {
      abort.abort();
      handle.current?.dispose();
      handle.current = null;
    };
  }, [src, format, accent]);

  useEffect(() => handle.current?.setSpin(spin), [spin, info]);
  useEffect(() => handle.current?.setWireframe(wire), [wire, info]);

  const details = info
    ? [
        info.points > 0 ? tn(info.points, 'Ein Punkt', '{count} Punkte') : tn(info.triangles, 'Ein Dreieck', '{count} Dreiecke'),
        info.size.map((value) => measure.format(value)).join(' × ') + (MILLIMETRES.includes(format) ? ' mm' : ''),
      ]
    : [];

  return (
    <Box
      ref={frame}
      sx={{
        width: 'min(1100px, 100%)',
        mx: 'auto',
        borderRadius: `${r(radius.xl)}px`,
        bgcolor: c.surfaceContainerLow,
        boxShadow: elevation[3],
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        textAlign: 'left',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.25, borderBottom: `1px solid ${c.outlineVariant}` }}>
        <Box sx={{ display: 'flex', color: c.primary, '& svg': { fontSize: 22 } }} aria-hidden>
          <ViewInArRounded />
        </Box>
        <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>
          {t('3D-Modell')}
        </Typography>
        <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
          {[format.toUpperCase(), formatBytes(size), ...details].join(' · ')}
        </Typography>
      </Box>
      <Box
        sx={{
          position: 'relative',
          height: fullscreen.full ? 'auto' : height,
          flex: fullscreen.full ? 1 : 'none',
          minHeight: 260,
          background: `radial-gradient(120% 90% at 50% 20%, ${mix(c.primary, 12)}, transparent 70%)`,
        }}
      >
        <Box
          ref={host}
          role="img"
          aria-label={t('3D-Modell {name}, mit der Maus drehbar', { name: label })}
          sx={{ position: 'absolute', inset: 0 }}
        />
        {!info && <StageNote progress={progress} error={error} />}
        {info && (
          <ToolBar>
            <ToolButton label={t('Langsam drehen')} active={spin} onClick={() => setSpin((current) => !current)}>
              <ThreeSixtyRounded />
            </ToolButton>
            {info.triangles > 0 && (
              <ToolButton label={t('Gitternetz zeigen')} active={wire} onClick={() => setWire((current) => !current)}>
                <GridOnRounded />
              </ToolButton>
            )}
            <ToolButton label={t('Ansicht zurücksetzen')} onClick={() => handle.current?.reset()}>
              <RestartAltRounded />
            </ToolButton>
            {fullscreen.available && <FullscreenTool full={fullscreen.full} toggle={fullscreen.toggle} />}
          </ToolBar>
        )}
      </Box>
    </Box>
  );
}
