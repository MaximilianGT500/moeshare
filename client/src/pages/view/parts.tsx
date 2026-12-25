import { useEffect, useRef, useState, type ReactNode } from 'react';
import { m } from 'motion/react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Menu from '@mui/material/Menu';
import Modal from '@mui/material/Modal';
import Slider from '@mui/material/Slider';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useColorScheme } from '@mui/material/styles';
import DocumentScannerOutlined from '@mui/icons-material/DocumentScannerOutlined';
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import ImageOutlined from '@mui/icons-material/ImageOutlined';
import LockOpenOutlined from '@mui/icons-material/LockOpenOutlined';
import SubtitlesOutlined from '@mui/icons-material/SubtitlesOutlined';
import ThreeSixtyRounded from '@mui/icons-material/ThreeSixtyRounded';
import ShareRounded from '@mui/icons-material/ShareRounded';
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import CloseRounded from '@mui/icons-material/CloseRounded';
import CalendarTodayRounded from '@mui/icons-material/CalendarTodayRounded';
import SaveRounded from '@mui/icons-material/SaveRounded';
import AspectRatioRounded from '@mui/icons-material/AspectRatioRounded';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import PauseRounded from '@mui/icons-material/PauseRounded';
import TimerOutlined from '@mui/icons-material/TimerOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import ArrowOutwardRounded from '@mui/icons-material/ArrowOutwardRounded';
import CodeRounded from '@mui/icons-material/CodeRounded';
import PhotoCameraOutlined from '@mui/icons-material/PhotoCameraOutlined';
import CameraOutlined from '@mui/icons-material/CameraOutlined';
import type { RecognizedText, SiteInfo, ViewBoot, ViewFile, ViewUrls } from '../../lib/types';
import { t, tn } from '../../lib/i18n';
import { useDesign } from '../../lib/design';
import { extensionOf, formatBytes, formatDateTime, formatNumber, parseServerDate, relativeFromServer, relativeMs } from '../../lib/format';
import { mix } from '../../lib/color';
import { react } from '../../lib/api';
import { DesignBackdrop } from '../../components/OwnerPage';
import { Reactions, SAMPLE_REACTIONS } from '../../components/Reactions';
import { BrandMark } from '../../components/BrandMark';
import { ThemeToggleButton } from '../../components/ThemeToggle';
import { CopyIconButton, CopyTextButton, CopyTextLink } from '../../components/CopyButton';
import { ShareMenuItems } from '../../components/ShareList';
import { UserAvatar } from '../../components/UserAvatar';
import { VideoFrame } from '../../components/VideoPlayer';
import { Waveform } from '../../components/Waveform';
import { PeaksWaveform } from '../../components/PeaksWaveform';
import { hasCamera, settingsText, takenText } from '../../lib/camera';
import { PaletteSwatches, audioByline } from '../../components/MediaExtras';
import { Comments, CommentsCard } from '../../components/Comments';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import ChatBubbleOutlineRounded from '@mui/icons-material/ChatBubbleOutlineRounded';
import { fileIcon, typeDescription } from '../../components/FileIcons';
import { FooterLinks, SiteFooter } from '../../components/SiteFooter';
import { ReportButton } from '../../components/ReportDialog';
import { ShareCodesDialog, type ShareTarget } from '../../components/ShareCodesDialog';
import { ImageOverlay, MarkTimeline, useMediaBridge } from '../../components/mediaBridge';
import { RecognizedPanel } from '../../components/RecognizedPanel';
import { OfficeStage } from '../../components/office/OfficeStage';
import { ModelStage } from '../../components/three/ModelStage';
import { PanoramaStage } from '../../components/three/PanoramaStage';
import { TextStage } from './TextStage';
import { PdfStage } from './PdfStage';
import { FONT_EXTENSIONS, FontStage } from '../../components/FontPreview';
import { SealedStage } from './SealedStage';
import type { SealedMeta } from '../../lib/sealed';
import { ZipStage } from './ZipStage';
import { c, ease, elevation, radius } from '../../theme/tokens';

export interface UnsealedView {
  meta: SealedMeta;
  url: string;
  key: string;
}

export interface ViewModel {
  site: SiteInfo;
  file: ViewFile;
  urls: ViewUrls;
  label: string;
  accent: string;
  boot: ViewBoot;
  downloadName?: string;
  onUnseal?: (opened: UnsealedView) => void;
  recognized?: { open: boolean; toggle: () => void; text: RecognizedText | null; error: string };
}

export const labelOf = (file: ViewFile) => file.title || (file.audio && file.audio.title) || file.originalName || file.filename;

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function AudioStage({
  src,
  seed,
  peaks = null,
  color,
  cover = null,
  byline = '',
  onElement,
}: {
  src: string;
  seed: string;
  peaks?: number[] | null;
  color?: string;
  cover?: string | null;
  byline?: string;
  onElement?: (element: HTMLMediaElement | null) => void | (() => void);
}) {
  const { r } = useDesign();
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => onElement?.(audio.current) || undefined, [onElement]);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  };
  return (
    <Box
      sx={{
        width: 'min(860px, 100%)',
        mx: 'auto',
        p: { xs: 2.5, sm: 4 },
        borderRadius: `${r(radius.xl)}px`,
        bgcolor: mix(c.surfaceContainerHigh, 88),
        backdropFilter: 'blur(20px)',
        boxShadow: elevation[3],
      }}
    >
      {(cover || byline) && (
        <Box
          className="ms-audio-meta"
          sx={{
            display: 'flex',
            flexDirection: { xs: 'column', sm: 'row' },
            alignItems: { xs: 'center', sm: 'flex-end' },
            gap: { xs: 1.5, sm: 3 },
            mb: { xs: 2.5, sm: 3 },
            textAlign: { xs: 'center', sm: 'left' },
          }}
        >
          {cover && (
            <Box
              component="img"
              src={cover}
              alt={t('Cover')}
              className="ms-cover"
              sx={{
                width: { xs: 'min(220px, 64vw)', sm: 168 },
                aspectRatio: '1',
                objectFit: 'cover',
                borderRadius: `${r(radius.lg)}px`,
                boxShadow: elevation[3],
                flexShrink: 0,
              }}
            />
          )}
          {byline && (
            <Typography
              variant="subtitle1"
              className="ms-byline"
              sx={{ color: 'text.secondary', fontWeight: 600, overflowWrap: 'anywhere' }}
            >
              {byline}
            </Typography>
          )}
        </Box>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 2, sm: 3 } }}>
        <IconButton
          aria-label={playing ? t('Pausieren') : t('Abspielen')}
          onClick={toggle}
          sx={{
            width: { xs: 64, sm: 80 },
            height: { xs: 64, sm: 80 },
            flexShrink: 0,
            borderRadius: `${r(40)}px`,
            bgcolor: c.primaryContainer,
            color: c.onPrimaryContainer,
            boxShadow: elevation[2],
            transition: 'transform 200ms cubic-bezier(0.2, 0, 0, 1), background-color 200ms',
            '&:hover': { bgcolor: `color-mix(in srgb, ${c.onPrimaryContainer} 8%, ${c.primaryContainer})` },
            '&:active': { transform: 'scale(0.94)' },
            '& svg': { fontSize: { xs: 34, sm: 42 } },
          }}
        >
          {playing ? <PauseRounded /> : <PlayArrowRounded />}
        </IconButton>
        <Box sx={{ flex: 1, minWidth: 0, height: { xs: 64, sm: 80 }, display: 'flex', alignItems: 'center' }}>
          {peaks && peaks.length ? (
            <PeaksWaveform
              peaks={peaks}
              progress={duration ? time / duration : 0}
              duration={duration}
              color={color || c.primary}
              height="100%"
              onSeek={(fraction) => {
                const el = audio.current;
                if (!el || !duration) return;
                el.currentTime = fraction * duration;
                setTime(fraction * duration);
              }}
            />
          ) : (
            <Waveform seed={seed} playing={playing} bars={44} height="100%" />
          )}
        </Box>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mt: 2.5 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary', minWidth: 40, fontVariantNumeric: 'tabular-nums' }}>
          {formatTime(time)}
        </Typography>
        {peaks && peaks.length ? <Box sx={{ flex: 1 }} /> : null}
        <Slider
          aria-label={t('Position')}
          size="small"
          min={0}
          max={duration || 1}
          step={0.1}
          value={Math.min(time, duration || 1)}
          onChange={(_event, value) => {
            const el = audio.current;
            if (el && typeof value === 'number') {
              el.currentTime = value;
              setTime(value);
            }
          }}
          getAriaValueText={(value) => formatTime(value)}
          sx={{ flex: 1, display: peaks && peaks.length ? 'none' : undefined }}
        />
        <Typography variant="body2" sx={{ color: 'text.secondary', minWidth: 40, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
          {formatTime(duration)}
        </Typography>
      </Box>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
      />
    </Box>
  );
}

export function FileStage({ filename, size }: { filename: string; size: number }) {
  const { r } = useDesign();
  return (
    <Box
      sx={{
        width: 'min(860px, 100%)',
        mx: 'auto',
        py: { xs: 5, sm: 7 },
        px: 3,
        borderRadius: `${r(radius.xl)}px`,
        textAlign: 'center',
        bgcolor: mix(c.surfaceContainerHigh, 88),
        backdropFilter: 'blur(20px)',
        boxShadow: elevation[3],
      }}
    >
      <Box
        sx={{
          width: 128,
          height: 128,
          mx: 'auto',
          borderRadius: `${r(40)}px`,
          display: 'grid',
          placeItems: 'center',
          bgcolor: c.secondaryContainer,
          color: c.onSecondaryContainer,
          '& svg': { fontSize: 60 },
        }}
      >
        {fileIcon(filename, 'file')}
      </Box>
      <Typography sx={{ mt: 3, fontSize: { xs: '2.5rem', sm: '3.25rem' }, fontWeight: 800, lineHeight: 1, letterSpacing: '-0.03em' }}>
        .{extensionOf(filename) || 'datei'}
      </Typography>
      <Typography variant="body1" sx={{ color: 'text.secondary', mt: 1.5 }}>
        {formatBytes(size)}
      </Typography>
    </Box>
  );
}

export function ImageZoom({
  src,
  origin,
  width,
  height,
  onClose,
}: {
  src: string;
  origin: DOMRect;
  width: number;
  height: number;
  onClose: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const pad = 24;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w0 = width || origin.width;
  const h0 = height || origin.height;
  const scale = Math.min((vw - pad * 2) / w0, (vh - pad * 2) / h0, Math.max(1, origin.width / w0));
  const target = { width: w0 * scale, height: h0 * scale };
  const left = (vw - target.width) / 2;
  const top = (vh - target.height) / 2;
  const from = {
    x: origin.left + origin.width / 2 - (left + target.width / 2),
    y: origin.top + origin.height / 2 - (top + target.height / 2),
    scale: origin.width / target.width,
  };
  return (
    <Modal open onClose={() => setClosing(true)} hideBackdrop sx={{ zIndex: 1400 }} aria-label={t('Bild in voller Größe')}>
      <Box sx={{ position: 'fixed', inset: 0, outline: 'none' }} tabIndex={-1} onClick={() => setClosing(true)}>
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: closing ? 0 : 1 }}
          transition={{ duration: 0.3 }}
          style={{ position: 'absolute', inset: 0, background: 'rgb(8 6 12 / 0.92)', backdropFilter: 'blur(6px)' }}
        />
        <m.img
          src={src}
          alt=""
          initial={from}
          animate={closing ? from : { x: 0, y: 0, scale: 1 }}
          transition={{ duration: closing ? 0.32 : 0.45, ease: closing ? ease.standard : ease.emphasizedDecelerate }}
          onAnimationComplete={() => closing && onClose()}
          style={{
            position: 'absolute',
            left,
            top,
            width: target.width,
            height: target.height,
            borderRadius: 12,
            boxShadow: elevation[5],
            cursor: 'zoom-out',
          }}
        />
        <IconButton
          aria-label={t('Schließen')}
          onClick={() => setClosing(true)}
          sx={{
            position: 'absolute',
            top: 12,
            right: 12,
            color: '#fff',
            bgcolor: 'rgb(255 255 255 / 0.12)',
            '&:hover': { bgcolor: 'rgb(255 255 255 / 0.22)' },
          }}
        >
          <CloseRounded />
        </IconButton>
      </Box>
    </Modal>
  );
}

export type MediaFit = 'framed' | 'stage' | 'flat';

export function MediaStage({
  model,
  fit = 'framed',
  maxHeight,
  onZoom,
  onLoaded,
  hidden = false,
}: {
  model: ViewModel;
  fit?: MediaFit;
  maxHeight?: string | Record<string, string>;
  onZoom?: (rect: DOMRect) => void;
  onLoaded?: () => void;
  hidden?: boolean;
}) {
  const { r } = useDesign();
  const { file, urls, label, accent, recognized } = model;
  const frame = fit === 'framed';
  const imageRef = useRef<HTMLImageElement>(null);
  const bridge = useMediaBridge();
  const [flat, setFlat] = useState(false);
  const around = file.projection === 'equirect' && !file.sealed;
  useEffect(() => {
    if (imageRef.current?.complete) onLoaded?.();
  }, []);
  const height = maxHeight ?? { xs: '58vh', md: 'max(360px, min(72vh, calc(100dvh - 300px)))' };
  const panel = recognized?.open && (
    <RecognizedPanel text={recognized.text} error={recognized.error} onClose={recognized.toggle} spoken={file.type !== 'image'} />
  );
  if (around && !flat && (file.type === 'image' || file.type === 'video')) {
    return (
      <Box className="ms-media">
        <PanoramaStage
          src={file.type === 'image' ? urls.raw : urls.playback || urls.direct}
          kind={file.type}
          label={label}
          height={maxHeight}
          flush={fit === 'stage'}
          onFlat={() => setFlat(true)}
          onLoaded={onLoaded}
        />
        {panel}
      </Box>
    );
  }
  const turnBack = around && (
    <Box sx={{ display: 'flex', justifyContent: 'center', mt: 1.5 }}>
      <Button size="small" startIcon={<ThreeSixtyRounded />} onClick={() => setFlat(false)}>
        {t('Als 360°-Aufnahme ansehen')}
      </Button>
    </Box>
  );
  if (file.type === 'image') {
    const picture = (
      <Box
        component="img"
        className="ms-media"
        src={urls.display}
        alt={file.alt || label}
        width={file.width || undefined}
        height={file.height || undefined}
        onLoad={onLoaded}
        ref={imageRef}
        onClick={(event) => onZoom?.((event.currentTarget as HTMLImageElement).getBoundingClientRect())}
        title={t('In voller Größe ansehen')}
        sx={{
          display: 'block',
          maxWidth: '100%',
          maxHeight: height,
          width: 'auto',
          height: 'auto',
          mx: 'auto',
          objectFit: 'contain',
          borderRadius: fit === 'stage' ? 0 : `${r(radius.lg)}px`,
          cursor: 'zoom-in',
          visibility: hidden ? 'hidden' : 'visible',
          boxShadow: frame ? `0 30px 80px -24px ${mix(accent, 70)}, ${elevation[3]}` : 'none',
        }}
      />
    );
    return (
      <>
        <Box sx={{ position: 'relative' }}>
          {picture}
          {!hidden && <ImageOverlay image={imageRef} text={recognized?.open ? recognized.text : null} />}
        </Box>
        {turnBack}
        {panel}
      </>
    );
  }
  if (file.type === 'video') {
    const limit = typeof height === 'string' ? height : 'max(360px, min(72vh, 100dvh - 300px))';
    return (
      <>
        <VideoFrame
          className="ms-media"
          src={urls.playback || urls.direct}
          hls={urls.hls}
          poster={urls.poster}
          width={file.width}
          height={file.height}
          maxHeight={limit}
          tracks={model.boot.subtitles}
          videoRef={bridge?.register}
          sx={{ borderRadius: fit === 'stage' ? 0 : `${r(radius.lg)}px`, boxShadow: frame ? elevation[4] : 'none' }}
        />
        <MarkTimeline durationMs={file.durationMs} />
        {turnBack}
        {panel}
      </>
    );
  }
  if (file.type === 'audio') {
    return (
      <Box className="ms-media">
        <AudioStage
          src={urls.direct}
          seed={file.filename}
          peaks={file.waveform}
          color={model.accent}
          cover={file.audio && file.audio.cover ? urls.poster : null}
          byline={audioByline(file.audio)}
          onElement={bridge?.register}
        />
        <Box sx={{ width: 'min(860px, 100%)', mx: 'auto' }}>
          <MarkTimeline durationMs={file.durationMs} />
        </Box>
        {panel}
      </Box>
    );
  }
  const ext = extensionOf(file.filename);
  if (file.sealed && model.onUnseal) {
    return (
      <Box className="ms-media">
        <SealedStage model={model} />
      </Box>
    );
  }
  if (file.type === 'text') {
    return (
      <Box className="ms-media">
        <TextStage
          rawUrl={urls.raw}
          syntax={file.syntax || 'auto'}
          preview={file.textPreview}
          sizeBytes={file.sizeBytes}
          downloadUrl={urls.download}
          format={
            file.syntax === 'markdown'
              ? 'markdown'
              : ext === 'csv' || ext === 'tsv'
                ? 'csv'
                : ext === 'ipynb'
                  ? 'notebook'
                  : file.syntax === 'json' || ext === 'json'
                    ? 'json'
                    : file.syntax === 'diff' || ext === 'diff' || ext === 'patch'
                      ? 'diff'
                      : null
          }
          filename={file.filename}
        />
      </Box>
    );
  }
  if (file.office && !file.blocked && !file.sealed) {
    return (
      <Box className="ms-media">
        <OfficeStage slug={file.slug} kind={file.office} filename={file.filename} size={file.sizeBytes} />
      </Box>
    );
  }
  if (file.model && !file.blocked && !file.sealed) {
    return (
      <Box className="ms-media">
        <ModelStage src={urls.raw} format={file.model} size={file.sizeBytes} label={label} accent={accent} />
      </Box>
    );
  }
  if (FONT_EXTENSIONS.includes(ext) && !file.blocked && !file.sealed) {
    return (
      <Box className="ms-media">
        <FontStage src={urls.raw} />
      </Box>
    );
  }
  if (ext === 'pdf' && !file.blocked) {
    return (
      <Box className="ms-media">
        <PdfStage src={urls.raw} name={label} size={file.sizeBytes} />
      </Box>
    );
  }
  if (ext === 'zip' && !file.blocked && !file.sealed) {
    return (
      <Box className="ms-media">
        <ZipStage listUrl={`/view/${encodeURIComponent(file.slug)}/zip`} size={file.sizeBytes} />
      </Box>
    );
  }
  return (
    <Box className="ms-media">
      <FileStage filename={file.filename} size={file.sizeBytes} />
    </Box>
  );
}

export type ActionStyle = 'buttons' | 'compact' | 'links' | 'glass';

export function Actions({ model, style = 'buttons' }: { model: ViewModel; style?: ActionStyle }) {
  const { shows, r } = useDesign();
  const { file, urls, label } = model;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const shareable = {
    filename: label,
    alt: file.alt || null,
    type: file.type,
    urls: { view: urls.view, direct: file.protected || file.once || file.sealed ? urls.view : urls.direct },
  };
  const allowed = file.downloadable !== false;
  const original = (file.type === 'image' || file.type === 'file') && !file.once && !file.sealed && allowed && shows('original');
  const downloadable = shows('download') && allowed && (!file.sealed || Boolean(model.downloadName));
  const { recognized } = model;
  const textLabel = file.type === 'image' ? t('Text im Bild') : t('Mitschrift');
  const textIcon = file.type === 'image' ? <DocumentScannerOutlined /> : <SubtitlesOutlined />;
  const saveAs = model.downloadName ? { download: model.downloadName } : {};
  const glass = style === 'glass';
  const iconSx = glass ? { color: '#fff', '&:hover': { bgcolor: 'rgb(255 255 255 / 0.14)' } } : {};
  const [codes, setCodes] = useState<ShareTarget | null>(null);
  const embeddable = shows('frame') && Boolean(model.site.frames && (model.boot.frame || model.boot.sample)) && !file.sealed;
  const openCodes = () =>
    model.boot.frame &&
    setCodes({
      kind: 'file',
      name: label,
      alt: file.alt || null,
      view: urls.view,
      direct: file.protected || file.once ? null : urls.direct,
      frame: model.boot.frame || null,
      type: file.type,
      width: file.width,
      height: file.height,
    });

  const menu = (
    <>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} slotProps={{ root: { sx: { zIndex: 1500 } } }}>
        <ShareMenuItems file={shareable} onDone={() => setAnchor(null)} />
      </Menu>
      {embeddable && <ShareCodesDialog target={codes} onClose={() => setCodes(null)} zIndex={1550} />}
    </>
  );

  if (style === 'compact' || glass) {
    return (
      <Box className="ms-actions" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        {shows('copy') && <CopyIconButton value={urls.view} message={t('Link kopiert')} sx={iconSx} />}
        {shows('share') && (
          <Tooltip title={t('Teilen')}>
            <IconButton aria-label={t('Teilen')} aria-haspopup="menu" onClick={(event) => setAnchor(event.currentTarget)} sx={iconSx}>
              <ShareRounded />
            </IconButton>
          </Tooltip>
        )}
        {embeddable && (
          <Tooltip title={t('Einbetten')}>
            <IconButton aria-label={t('Einbetten')} aria-haspopup="dialog" onClick={openCodes} sx={iconSx}>
              <CodeRounded />
            </IconButton>
          </Tooltip>
        )}
        {recognized && (
          <Tooltip title={textLabel}>
            <IconButton aria-label={textLabel} aria-pressed={recognized.open} onClick={recognized.toggle} sx={iconSx}>
              {textIcon}
            </IconButton>
          </Tooltip>
        )}
        {original && (
          <Tooltip title={t('Original in neuem Tab öffnen')}>
            <IconButton aria-label={t('Original')} href={urls.direct} target="_blank" rel="noopener" sx={iconSx}>
              <OpenInNewRounded />
            </IconButton>
          </Tooltip>
        )}
        {downloadable && (
          <Button
            variant="contained"
            href={urls.download}
            {...saveAs}
            startIcon={<DownloadRounded />}
            sx={{
              ml: 0.5,
              borderRadius: `${r(radius.full)}px`,
              ...(glass ? { bgcolor: '#fff', color: '#111', '&:hover': { bgcolor: '#f1f1f1' } } : {}),
            }}
          >
            {t('Herunterladen')}
          </Button>
        )}
        {menu}
      </Box>
    );
  }

  if (style === 'links') {
    const link = { color: 'text.primary', fontWeight: 700, textUnderlineOffset: '4px' };
    return (
      <Box className="ms-actions" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 3, rowGap: 1 }}>
        {downloadable && (
          <Link href={urls.download} {...saveAs} underline="always" sx={link}>
            {t('Herunterladen')}
          </Link>
        )}
        {shows('copy') && (
          <CopyTextLink value={urls.view} message={t('Link kopiert')} sx={link}>
            {t('Link kopieren')}
          </CopyTextLink>
        )}
        {shows('share') && (
          <Link component="button" type="button" underline="always" sx={link} onClick={(event) => setAnchor(event.currentTarget)}>
            {t('Teilen')}
          </Link>
        )}
        {embeddable && (
          <Link component="button" type="button" underline="always" sx={link} onClick={openCodes}>
            {t('Einbetten')}
          </Link>
        )}
        {recognized && (
          <Link component="button" type="button" underline="always" sx={link} onClick={recognized.toggle}>
            {textLabel}
          </Link>
        )}
        {original && (
          <Link href={urls.direct} target="_blank" rel="noopener" underline="always" sx={link}>
            {t('Original')}
          </Link>
        )}
        {menu}
      </Box>
    );
  }

  return (
    <Box className="ms-actions" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
      {downloadable && (
        <Button
          variant="contained"
          startIcon={<DownloadRounded />}
          href={urls.download}
          {...saveAs}
          sx={{ borderRadius: `${r(radius.full)}px` }}
        >
          {t('Herunterladen')}
        </Button>
      )}
      {shows('copy') && (
        <CopyTextButton value={urls.view} variant="tonal" message={t('Link kopiert')} sx={{ borderRadius: `${r(radius.full)}px` }}>
          {t('Link kopieren')}
        </CopyTextButton>
      )}
      {shows('share') && (
        <Button
          variant="outlined"
          startIcon={<ShareRounded />}
          onClick={(event) => setAnchor(event.currentTarget)}
          aria-haspopup="menu"
          sx={{ borderRadius: `${r(radius.full)}px` }}
        >
          {t('Teilen')}
        </Button>
      )}
      {embeddable && (
        <Button startIcon={<CodeRounded />} onClick={openCodes} aria-haspopup="dialog" sx={{ borderRadius: `${r(radius.full)}px` }}>
          {t('Einbetten')}
        </Button>
      )}
      {recognized && (
        <Button
          startIcon={textIcon}
          onClick={recognized.toggle}
          aria-pressed={recognized.open}
          sx={{ borderRadius: `${r(radius.full)}px` }}
        >
          {textLabel}
        </Button>
      )}
      {original && (
        <Tooltip title={t('Original in neuem Tab öffnen')}>
          <Button
            startIcon={<OpenInNewRounded />}
            href={urls.direct}
            target="_blank"
            rel="noopener"
            sx={{ borderRadius: `${r(radius.full)}px` }}
          >
            {t('Original')}
          </Button>
        </Tooltip>
      )}
      {menu}
    </Box>
  );
}

function MetaItem({ icon, children, title }: { icon: ReactNode; children: ReactNode; title?: string }) {
  return (
    <Box
      component="li"
      title={title}
      sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary', '& svg': { fontSize: 18 } }}
    >
      {icon}
      <Typography variant="body2" component="span" sx={{ color: 'inherit' }}>
        {children}
      </Typography>
    </Box>
  );
}

export function Owner({ model, size = 24 }: { model: ViewModel; size?: number }) {
  const profile = model.boot.profile;
  const name = profile?.name || model.file.username;
  const content = (
    <>
      <UserAvatar name={model.file.username} src={model.file.avatar} size={size} />
      <Typography variant="body2" component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>
        {name}
      </Typography>
    </>
  );
  if (profile) {
    return (
      <Link
        href={profile.url}
        underline="hover"
        className="ms-owner"
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, color: 'inherit' }}
      >
        {content}
      </Link>
    );
  }
  return (
    <Box className="ms-owner" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
      {content}
    </Box>
  );
}

export function MetaList({ model, owner = true, dense = false }: { model: ViewModel; owner?: boolean; dense?: boolean }) {
  const { shows } = useDesign();
  const { file } = model;
  const date = parseServerDate(file.date);
  return (
    <Box
      component="ul"
      className="ms-meta"
      sx={{ listStyle: 'none', p: 0, m: 0, display: 'flex', flexWrap: 'wrap', columnGap: dense ? 2 : 3, rowGap: dense ? 0.75 : 1.25 }}
    >
      {owner && shows('owner') && (
        <Box component="li" sx={{ display: 'flex', alignItems: 'center' }}>
          <Owner model={model} />
        </Box>
      )}
      {shows('date') && date && (
        <MetaItem icon={<CalendarTodayRounded />} title={formatDateTime(date)}>
          {relativeFromServer(file.date)}
        </MetaItem>
      )}
      {shows('size') && <MetaItem icon={<SaveRounded />}>{formatBytes(file.sizeBytes)}</MetaItem>}
      {shows('resolution') && file.width > 0 && file.height > 0 && (
        <MetaItem icon={<AspectRatioRounded />}>
          {formatNumber(file.width)} × {formatNumber(file.height)}
        </MetaItem>
      )}
      {shows('views') && <MetaItem icon={<VisibilityOutlined />}>{tn(file.views, '1 Aufruf', '{count} Aufrufe')}</MetaItem>}
      {file.expiresAt && (
        <MetaItem icon={<TimerOutlined />} title={formatDateTime(new Date(file.expiresAt))}>
          {t('wird gelöscht {when}', { when: relativeMs(file.expiresAt) })}
        </MetaItem>
      )}
      {file.protected && <MetaItem icon={<LockOutlined />}>{t('Mit Passwort geschützt')}</MetaItem>}
      {file.converted && (
        <MetaItem icon={<ImageOutlined />} title={t('Browser zeigen dieses Format nicht. Zum Herunterladen gibt es das Original.')}>
          {t('Vorschau aus {format}', { format: file.converted })}
        </MetaItem>
      )}
      <CameraItems model={model} />
      {shows('palette') && file.palette && file.palette.length > 0 && (
        <Box component="li" className="ms-palette" sx={{ display: 'flex', alignItems: 'center' }}>
          <PaletteSwatches colors={file.palette} size={20} />
        </Box>
      )}
    </Box>
  );
}

function CameraItems({ model }: { model: ViewModel }) {
  const camera = model.file.camera;
  if (!hasCamera(camera)) return null;
  const settings = settingsText(camera);
  const taken = takenText(camera);
  const hint = model.file.owner && !model.file.cameraPublic ? t('Nur du siehst die Kameradaten.') : undefined;
  return (
    <>
      {(camera.camera || camera.lens) && (
        <MetaItem
          icon={<PhotoCameraOutlined />}
          title={[camera.lens, taken ? t('Aufgenommen {date}', { date: taken }) : null, hint].filter(Boolean).join('\n')}
        >
          {camera.camera || camera.lens}
        </MetaItem>
      )}
      {settings && (
        <MetaItem icon={<CameraOutlined />} title={hint}>
          {settings}
        </MetaItem>
      )}
    </>
  );
}

export function TitleBlock({ model, size = 'normal' }: { model: ViewModel; size?: 'normal' | 'large' | 'display' }) {
  const { shows, r } = useDesign();
  const { file, label } = model;
  if (!shows('title')) return null;
  if (size === 'display') {
    return (
      <Typography
        component="h1"
        className="ms-title"
        sx={{
          fontSize: { xs: '2.25rem', sm: '3.25rem', md: '4.25rem' },
          lineHeight: 1.02,
          fontWeight: 800,
          letterSpacing: '-0.035em',
          overflowWrap: 'anywhere',
          maxWidth: '18ch',
        }}
      >
        {label}
      </Typography>
    );
  }
  if (size === 'large') {
    return (
      <Box className="ms-title">
        <Typography
          component="h1"
          sx={{ fontSize: { xs: '1.6rem', md: '2.1rem' }, fontWeight: 800, lineHeight: 1.12, overflowWrap: 'anywhere' }}
        >
          {label}
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.75 }}>
          {typeDescription(file.filename, file.type, file.isGif)}
        </Typography>
      </Box>
    );
  }
  return (
    <Box className="ms-title" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
      <Box
        sx={{
          width: 40,
          height: 40,
          flexShrink: 0,
          borderRadius: `${r(radius.tile)}px`,
          display: 'grid',
          placeItems: 'center',
          bgcolor: c.primaryContainer,
          color: c.onPrimaryContainer,
          '& svg': { fontSize: 22 },
        }}
      >
        {fileIcon(file.filename, file.type)}
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="subtitle1" component="h1" noWrap sx={{ fontWeight: 700 }} title={label}>
          {label}
        </Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {typeDescription(file.filename, file.type, file.isGif)}
        </Typography>
      </Box>
    </Box>
  );
}

export function DescriptionBlock({
  model,
  align = 'left',
  size = 'normal',
  tone = 'normal',
}: {
  model: ViewModel;
  align?: 'left' | 'center';
  size?: 'normal' | 'lede';
  tone?: 'normal' | 'glass';
}) {
  const { shows } = useDesign();
  const text = model.file.description;
  if (!text || !shows('description')) return null;
  return (
    <Typography
      component="p"
      className="ms-description"
      sx={{
        m: 0,
        maxWidth: '68ch',
        mx: align === 'center' ? 'auto' : undefined,
        textAlign: align,
        whiteSpace: 'pre-line',
        overflowWrap: 'anywhere',
        fontSize: size === 'lede' ? { xs: '1.1rem', md: '1.3rem' } : '1rem',
        lineHeight: size === 'lede' ? 1.5 : 1.6,
        color: tone === 'glass' ? 'rgb(255 255 255 / 0.86)' : 'text.primary',
      }}
    >
      {text}
    </Typography>
  );
}

export function ReactionBar({
  model,
  align = 'left',
  tone = 'normal',
}: {
  model: ViewModel;
  align?: 'left' | 'center';
  tone?: 'normal' | 'glass';
}) {
  const { shows } = useDesign();
  const { boot, file } = model;
  const sample = Boolean(boot.sample || boot.preview);
  const initial = sample ? (model.site.reactions ? (boot.reactions ?? SAMPLE_REACTIONS) : null) : boot.reactions;
  if (!initial || !shows('reactions') || (file.sealed && !sample)) return null;
  return <Reactions id={file.slug} counts={initial} send={(key) => react(file.slug, key)} sample={sample} align={align} tone={tone} />;
}

function commentsOf(model: ViewModel) {
  const { boot, file, site } = model;
  const sample = Boolean(boot.sample || boot.preview);
  if (file.sealed && !sample) return null;
  if (sample) return site.comments ? { sample, total: 2 } : null;
  return boot.comments ? { sample, total: boot.comments.total } : null;
}

export function CommentsSection({ model, plain = false, sx }: { model: ViewModel; plain?: boolean; sx?: object }) {
  const { shows, r } = useDesign();
  const info = commentsOf(model);
  if (!info || !shows('comments')) return null;
  const content = <Comments base={`/view/${encodeURIComponent(model.file.slug)}`} sample={info.sample} />;
  return (
    <Box className="ms-comments-section" sx={{ width: '100%', ...sx }}>
      {plain ? content : <CommentsCard sx={{ borderRadius: `${r(radius.xl)}px` }}>{content}</CommentsCard>}
    </Box>
  );
}

export function CommentsButton({ model, tone = 'normal' }: { model: ViewModel; tone?: 'normal' | 'glass' }) {
  const { shows } = useDesign();
  const info = commentsOf(model);
  const [open, setOpen] = useState(false);
  const [total, setTotal] = useState(info ? info.total : 0);
  const picking = Boolean(useMediaBridge()?.picking);
  if (!info || !shows('comments')) return null;
  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        startIcon={<ChatBubbleOutlineRounded />}
        sx={{
          justifySelf: 'start',
          color: tone === 'glass' ? '#fff' : undefined,
          '&:hover': tone === 'glass' ? { bgcolor: 'rgb(255 255 255 / 0.12)' } : undefined,
        }}
      >
        {total ? tn(total, '1 Kommentar', '{count} Kommentare') : t('Kommentieren')}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        fullWidth
        maxWidth="sm"
        aria-labelledby="comments-dialog-title"
        disableEnforceFocus={picking}
        sx={{ display: picking ? 'none' : undefined }}
      >
        <DialogTitle id="comments-dialog-title">{t('Kommentare')}</DialogTitle>
        <DialogContent>
          <Comments base={`/view/${encodeURIComponent(model.file.slug)}`} sample={info.sample} title={false} onTotal={setTotal} />
        </DialogContent>
      </Dialog>
    </>
  );
}

export function NoteBlock({ align = 'left' }: { align?: 'left' | 'center' }) {
  const { design, r } = useDesign();
  if (!design.note && !design.button.url) return null;
  return (
    <Box
      className="ms-note"
      sx={{
        textAlign: align,
        display: 'flex',
        flexDirection: 'column',
        alignItems: align === 'center' ? 'center' : 'flex-start',
        gap: 1.5,
      }}
    >
      {design.note && (
        <Typography variant="body1" sx={{ whiteSpace: 'pre-line', color: 'text.secondary', maxWidth: '62ch' }}>
          {design.note}
        </Typography>
      )}
      {design.button.url && (
        <Button
          className="ms-cta"
          variant="tonal"
          href={design.button.url}
          target="_blank"
          rel="noopener"
          endIcon={<ArrowOutwardRounded />}
          sx={{ borderRadius: `${r(radius.full)}px` }}
        >
          {design.button.label}
        </Button>
      )}
    </Box>
  );
}

export function Notices({ model, sx }: { model: ViewModel; sx?: object }) {
  const { boot, file } = model;
  const preparing = Boolean(boot.webConverting) && !boot.urls.playback;
  const personal = file.private || file.shared;
  if (!boot.hlsConverting && !preparing && !(file.once && !file.owner) && !file.blocked && !personal) return null;
  return (
    <Box sx={{ display: 'grid', gap: 1.5, ...sx }}>
      {file.private && !file.shared && (
        <Alert severity="info" icon={<LockOutlined />}>
          {file.owner
            ? t('Diese Datei ist privat, nur du siehst sie. Für andere legst du im Dashboard einen Freigabelink an.')
            : t('Diese Datei ist privat. Du siehst sie, weil du Admin bist.')}
        </Alert>
      )}
      {file.shared && (
        <Alert severity="info" icon={<LockOpenOutlined />}>
          {t('Diese Datei wurde für dich freigegeben. Gib den Link nur weiter, wenn das in Ordnung ist.')}
        </Alert>
      )}
      {file.blocked && (
        <Alert severity="error">
          {t('Diese Datei ist von der Moderation gesperrt. Nur du und die Admins sehen sie noch.')}
          {file.blocked.reason ? ` ${t('Grund: {reason}', { reason: file.blocked.reason })}` : ''}
        </Alert>
      )}
      {boot.hlsConverting && (
        <Alert severity="info">{t('Das Video wird gerade fürs Streaming aufbereitet. Bis dahin läuft die Originaldatei.')}</Alert>
      )}
      {preparing && !boot.hlsConverting && (
        <Alert severity="info">
          {t('Das Video wird gerade für alle Browser aufbereitet. Bleibt es schwarz, lade die Seite in ein paar Minuten neu.')}
        </Alert>
      )}
      {file.once && !file.owner && (
        <Alert severity="warning">
          {t('Diese Datei ist nur einmal abrufbar. Lade sie jetzt herunter, wenn du sie behalten möchtest.')}
        </Alert>
      )}
    </Box>
  );
}

export function PageHeader({ model, tone = 'normal' }: { model: ViewModel; tone?: 'normal' | 'glass' }) {
  const { shows, design } = useDesign();
  const { site } = model;
  if (!shows('header')) return null;
  const glass = tone === 'glass';
  return (
    <Box
      component="header"
      className="ms-header"
      sx={{
        position: 'relative',
        zIndex: 3,
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        px: { xs: 2, md: 3 },
        height: 64,
        color: glass ? '#fff' : 'inherit',
      }}
    >
      <Box
        component="a"
        href={site.custom ? '/' : site.baseUrl}
        sx={{ display: 'flex', alignItems: 'center', gap: 1.5, color: 'inherit', textDecoration: 'none', minWidth: 0, flex: 1 }}
      >
        <BrandMark src={site.favicon} title={site.title} size={34} />
        <Typography variant="subtitle1" sx={{ fontWeight: 800 }} noWrap>
          {site.title}
        </Typography>
      </Box>
      {design.scheme === 'visitor' && <ThemeToggleButton />}
    </Box>
  );
}

export function PageFooter({ model, sx }: { model: ViewModel; sx?: object }) {
  const { shows } = useDesign();
  const { site, boot, file, urls } = model;
  const target = boot.report && file.sealed && model.downloadName ? { ...boot.report, link: urls.view } : boot.report;
  const report = site.report && target ? <ReportButton target={target} /> : null;
  if (!shows('footer')) {
    const legal = site.legal || [];
    if (!report && !legal.length) return null;
    return (
      <Box
        sx={{ display: 'grid', justifyItems: 'center', gap: 0.75, pb: 2, position: 'relative', zIndex: 1, color: 'text.secondary', ...sx }}
      >
        {report}
        <FooterLinks links={legal} />
      </Box>
    );
  }
  return (
    <Box
      className="ms-footer"
      sx={{ position: 'relative', zIndex: 1, px: 2, pb: 3, display: 'grid', justifyItems: 'center', gap: 1, ...sx }}
    >
      {report}
      <SiteFooter site={site} />
    </Box>
  );
}

export function Backdrop({ model }: { model: ViewModel }) {
  const { design } = useDesign();
  const { file, urls, accent } = model;
  const src = file.type === 'image' ? urls.display : file.type === 'video' ? urls.poster : null;
  return <DesignBackdrop background={design.background} src={src} accent={accent} />;
}

export function useSchemeSync() {
  const { setMode } = useColorScheme();
  return (scheme: 'visitor' | 'dark' | 'light') => setMode(scheme === 'visitor' ? 'system' : scheme);
}
