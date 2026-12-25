import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, m, type PanInfo, type TargetAndTransition } from 'motion/react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import Modal from '@mui/material/Modal';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import CloseRounded from '@mui/icons-material/CloseRounded';
import ChevronLeftRounded from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import InfoRounded from '@mui/icons-material/InfoRounded';
import ShareRounded from '@mui/icons-material/ShareRounded';
import CropRotateRounded from '@mui/icons-material/CropRotateRounded';
import MoreVertRounded from '@mui/icons-material/MoreVertRounded';
import HistoryRounded from '@mui/icons-material/HistoryRounded';
import ContentCutRounded from '@mui/icons-material/ContentCutRounded';
import SubtitlesOutlined from '@mui/icons-material/SubtitlesOutlined';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import ListItemIcon from '@mui/material/ListItemIcon';
import QrCode2Rounded from '@mui/icons-material/QrCode2Rounded';
import StarRounded from '@mui/icons-material/StarRounded';
import StarBorderRounded from '@mui/icons-material/StarBorderRounded';
import CodeRounded from '@mui/icons-material/CodeRounded';
import ForwardToInboxRounded from '@mui/icons-material/ForwardToInboxRounded';
import WallpaperRounded from '@mui/icons-material/WallpaperRounded';
import AutorenewRounded from '@mui/icons-material/AutorenewRounded';
import DeleteSweepOutlined from '@mui/icons-material/DeleteSweepOutlined';
import DocumentScannerOutlined from '@mui/icons-material/DocumentScannerOutlined';
import KeyRounded from '@mui/icons-material/KeyRounded';
import PublicRounded from '@mui/icons-material/PublicRounded';
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined';
import MovieFilterOutlined from '@mui/icons-material/MovieFilterOutlined';
import ThreeSixtyRounded from '@mui/icons-material/ThreeSixtyRounded';
import MenuItemField from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { PaletteSwatches, audioByline, hasAudioMeta } from '../../components/MediaExtras';
import { Comments } from '../../components/Comments';
import { MediaBridgeProvider, useMediaBridge } from '../../components/mediaBridge';
import { RecognizedPanel } from '../../components/RecognizedPanel';
import { readBoot } from '../../lib/boot';
import { isSealedName } from '../../lib/sealed';
import { QrDialog } from '../../components/QrDialog';
import MenuItem from '@mui/material/MenuItem';
import type { AudioMeta, CameraInfo, DashboardBoot, FileItem, Subtitle } from '../../lib/types';
import { hasCamera, settingsText, takenText } from '../../lib/camera';
import { PeaksWaveform } from '../../components/PeaksWaveform';
import {
  extensionOf,
  formatBytes,
  formatDate,
  formatDateTime,
  formatNumber,
  parseServerDate,
  playTime,
  relativeFromServer,
} from '../../lib/format';
import { shareFormats } from '../../lib/share';
import { meaningfulColor, mix } from '../../lib/color';
import { CopyIconButton, CopyTextButton } from '../../components/CopyButton';
import { SHARE_ICONS, ShareMenuItems } from '../../components/ShareList';
import { fileIcon, typeDescription } from '../../components/FileIcons';
import { VideoPlayer } from '../../components/VideoPlayer';
import { StatsPanel } from '../../components/StatsView';
import { fetchFileStats, fetchSubtitles, fileContentUrl } from '../../lib/api';
import { FontSample, isFontName } from '../../components/FontPreview';
import { stopAudio } from './audioPlayer';
import { canRead, useFileText, type TextAbilities } from './fileText';
import { ViewerPicture, ViewerStage, stageOf } from './viewerStages';
import { c, ease, elevation, fileTypeColor, fonts, radius } from '../../theme/tokens';
import { t, tn } from '../../lib/i18n';

export interface ViewerState {
  index: number;
  origin: DOMRect | null;
  openedWith: string;
}

interface ViewerProps {
  files: FileItem[];
  state: ViewerState | null;
  frameFor: (filename: string) => HTMLElement | null;
  onIndexChange: (index: number) => void;
  onClosed: () => void;
  onDelete: (file: FileItem) => void;
  onHide: (filename: string | null) => void;
  hasMore: boolean;
  onNeedMore: () => void;
  statsEnabled?: boolean;
  canEdit?: (file: FileItem) => boolean;
  onImageEdit?: (file: FileItem) => void;
  onVersions?: (file: FileItem) => void;
  onClip?: (file: FileItem) => void;
  onSubtitles?: (file: FileItem) => void;
  onPoster?: (file: FileItem) => void;
  onWarning?: (file: FileItem) => void;
  onStar?: (file: FileItem) => void;
  onCodes?: (file: FileItem) => void;
  onEmail?: (file: FileItem) => void;
  onShares?: (file: FileItem) => void;
  onPrivate?: (file: FileItem) => void;
  onConvert?: (file: FileItem) => void;
  onChanged?: (file: FileItem) => void;
  reading?: TextAbilities;
  trash?: boolean;
  paused?: boolean;
  tracksVersion?: number;
}

const NO_READING: TextAbilities = { ocr: false, transcribe: false };
const TEXT_ROOM = 232;

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const TOPBAR = 64;
const PANEL = 360;
const TILE_RADIUS = 12;
const MEDIA_RADIUS = 10;

const glassButton = { color: '#fff', '&:hover': { bgcolor: 'rgb(255 255 255 / 0.1)' } };

function fit(width: number, height: number, box: Rect, maxScale: number): Rect {
  const scale = Math.min(box.width / width, box.height / height, maxScale);
  const w = width * scale;
  const h = height * scale;
  return { left: box.left + (box.width - w) / 2, top: box.top + (box.height - h) / 2, width: w, height: h };
}

function flipFrom(origin: DOMRect, target: Rect) {
  const s = Math.max(origin.width / target.width, origin.height / target.height);
  const insetX = Math.max(0, (target.width - origin.width / s) / 2);
  const insetY = Math.max(0, (target.height - origin.height / s) / 2);
  return {
    x: origin.left + origin.width / 2 - (target.left + target.width / 2),
    y: origin.top + origin.height / 2 - (target.top + target.height / 2),
    scale: s,
    opacity: 1,
    clipPath: `inset(${insetY}px ${insetX}px ${insetY}px ${insetX}px round ${TILE_RADIUS / s}px)`,
  };
}

const settled = { x: 0, y: 0, scale: 1, opacity: 1, clipPath: `inset(0px 0px 0px 0px round ${MEDIA_RADIUS}px)` };

function useViewport() {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', gap: 1.5, py: 1 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ color: 'text.primary', minWidth: 0, wordBreak: 'break-word' }}>
        {children}
      </Typography>
    </Box>
  );
}

function CameraRows({ camera }: { camera: CameraInfo }) {
  const settings = settingsText(camera);
  const taken = takenText(camera);
  return (
    <>
      {camera.camera && <DetailRow label={t('Kamera')}>{camera.camera}</DetailRow>}
      {camera.lens && <DetailRow label={t('Objektiv')}>{camera.lens}</DetailRow>}
      {settings && <DetailRow label={t('Aufnahme')}>{settings}</DetailRow>}
      {taken && (
        <DetailRow label={t('Aufgenommen')}>
          {taken}
          <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
            {t('Ob Besucher die Kameradaten sehen, stellst du unter Konto › Einstellungen ein.')}
          </Typography>
        </DetailRow>
      )}
    </>
  );
}

function AudioRows({ meta }: { meta: AudioMeta }) {
  return (
    <>
      {meta.title && <DetailRow label={t('Titel')}>{meta.title}</DetailRow>}
      {(meta.artist || meta.albumArtist) && <DetailRow label={t('Interpret')}>{meta.artist || meta.albumArtist}</DetailRow>}
      {meta.album && (
        <DetailRow label={t('Album')}>
          {meta.album}
          {meta.track ? (
            <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
              {t('Titel {track}', { track: meta.track })}
            </Typography>
          ) : null}
        </DetailRow>
      )}
      {meta.year && <DetailRow label={t('Jahr')}>{meta.year}</DetailRow>}
      {meta.genre && <DetailRow label={t('Genre')}>{meta.genre}</DetailRow>}
    </>
  );
}

const RESIZE_FORMATS = ['', 'webp', 'avif', 'jpeg', 'png'] as const;

function ResizeLink({ file }: { file: FileItem }) {
  const [width, setWidth] = useState('');
  const [format, setFormat] = useState<(typeof RESIZE_FORMATS)[number]>('');
  const size = Math.round(Number(width));
  const query = new URLSearchParams();
  if (width.trim() && Number.isFinite(size) && size >= 1 && size <= 4096) query.set('w', String(size));
  if (format) query.set('format', format);
  const value = query.toString() ? `${file.urls.direct}${file.urls.direct.includes('?') ? '&' : '?'}${query}` : '';
  return (
    <Box sx={{ p: 1.5, borderRadius: `${radius.tile}px`, bgcolor: c.surfaceContainerHigh, display: 'grid', gap: 1.25 }}>
      <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
        {t('Andere Größe oder anderes Format, direkt über die Adresse')}
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
        <TextField
          size="small"
          label={t('Breite')}
          value={width}
          onChange={(event) => setWidth(event.target.value.replace(/[^\d]/g, '').slice(0, 4))}
          placeholder={file.width ? String(Math.min(file.width, 1200)) : '1200'}
          slotProps={{ htmlInput: { inputMode: 'numeric' }, input: { endAdornment: <Typography variant="caption">px</Typography> } }}
        />
        <TextField
          size="small"
          select
          label={t('Format')}
          value={format}
          onChange={(event) => setFormat(event.target.value as typeof format)}
        >
          {RESIZE_FORMATS.map((entry) => (
            <MenuItemField key={entry || 'same'} value={entry}>
              {entry ? entry.toUpperCase() : t('Wie das Original')}
            </MenuItemField>
          ))}
        </TextField>
      </Box>
      {value && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0, fontFamily: fonts.mono, fontSize: '0.75rem' }} title={value}>
            {value}
          </Typography>
          <CopyIconButton value={value} size="small" />
        </Box>
      )}
    </Box>
  );
}

function FileStats({ id }: { id: number }) {
  const load = useCallback((days: number) => fetchFileStats(id, days), [id]);
  return <StatsPanel load={load} compact />;
}

function InfoPanel({ file, stats, onShares }: { file: FileItem; stats: boolean; onShares?: (file: FileItem) => void }) {
  const date = parseServerDate(file.date);
  return (
    <Box sx={{ p: 3, overflowY: 'auto', height: '100%' }}>
      <Typography variant="h6" component="h2">
        {t('Details')}
      </Typography>
      {file.description && (
        <Typography variant="body2" sx={{ mt: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {file.description}
        </Typography>
      )}
      <Box sx={{ mt: 1 }}>
        <DetailRow label={t('Typ')}>{typeDescription(file.filename, file.type, file.isGif)}</DetailRow>
        <DetailRow label={t('Größe')}>{formatBytes(file.sizeBytes)}</DetailRow>
        {file.width > 0 && file.height > 0 && (
          <DetailRow label={t('Auflösung')}>
            {formatNumber(file.width)} × {formatNumber(file.height)} px
          </DetailRow>
        )}
        {file.durationMs ? <DetailRow label={t('Länge')}>{playTime(file.durationMs / 1000)}</DetailRow> : null}
        {file.projection === 'equirect' && <DetailRow label={t('Aufnahme')}>{t('360°, zum Umsehen')}</DetailRow>}
        {file.private && (
          <DetailRow label={t('Sichtbarkeit')}>
            {t('Privat')}
            <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
              {t('Nur du und wer einen Freigabelink hat.')}
            </Typography>
          </DetailRow>
        )}
        <DetailRow label={t('Hochgeladen')}>
          {formatDateTime(date)}
          <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
            {relativeFromServer(file.date)}
          </Typography>
        </DetailRow>
        {file.publishAt ? (
          <DetailRow label={t('Erscheint')}>
            {formatDateTime(new Date(file.publishAt))}
            <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
              {t('Bis dahin siehst nur du die Datei.')}
            </Typography>
          </DetailRow>
        ) : null}
        <DetailRow label={t('Aufrufe')}>{formatNumber(file.views)}</DetailRow>
        {file.reactions ? <DetailRow label={t('Reaktionen')}>{formatNumber(file.reactions)}</DetailRow> : null}
        {(file.version > 1 || (file.versions ?? 0) > 0) && (
          <DetailRow label={t('Version')}>
            {t('Version {version}', { version: file.version })}
            {file.versions ? (
              <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
                {tn(file.versions, '1 ältere Fassung aufbewahrt', '{count} ältere Fassungen aufbewahrt')}
              </Typography>
            ) : null}
          </DetailRow>
        )}
        {!!file.twins && (
          <DetailRow label={t('Duplikate')}>
            {tn(file.twins, 'Diese Datei hast du noch einmal hochgeladen', 'Diese Datei hast du noch {count}-mal hochgeladen')}
          </DetailRow>
        )}
        {file.scan === 'clean' && <DetailRow label={t('Virenscan')}>{t('Geprüft, nichts gefunden')}</DetailRow>}
        {file.retentionAt && file.expiresAt ? (
          <DetailRow label={t('Läuft ab')}>
            {formatDate(new Date(file.expiresAt))}
            <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
              {t('Lange nicht aufgerufen. Mit einem Stern behältst du die Datei.')}
            </Typography>
          </DetailRow>
        ) : null}
        {file.type === 'audio' && hasAudioMeta(file.audio) && <AudioRows meta={file.audio} />}
        {file.type === 'video' && file.poster ? (
          <DetailRow label={t('Vorschaubild')}>{file.poster.custom ? t('Eigenes Bild') : t('Selbst gewählt')}</DetailRow>
        ) : null}
        {hasCamera(file.camera) && <CameraRows camera={file.camera} />}
        {file.palette && file.palette.length > 0 && (
          <DetailRow label={t('Farben')}>
            <PaletteSwatches colors={file.palette} size={24} />
          </DetailRow>
        )}
        {file.alt && <DetailRow label={t('Alternativtext')}>{file.alt}</DetailRow>}
        <DetailRow label={t('Dateiname')}>
          <Box component="span" sx={{ fontFamily: fonts.mono, fontSize: '0.8rem' }}>
            {file.filename}
          </Box>
        </DetailRow>
      </Box>

      <Typography variant="h6" component="h2" sx={{ mt: 3, mb: 1 }}>
        {t('Teilen')}
      </Typography>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {shareFormats(file).map((format) => (
          <Box
            key={format.key}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              pl: 1.5,
              pr: 0.5,
              py: 0.75,
              borderRadius: `${radius.tile}px`,
              bgcolor: c.surfaceContainerHigh,
            }}
          >
            <Box sx={{ color: c.onSurfaceVariant, display: 'flex', '& svg': { fontSize: 20 } }}>{SHARE_ICONS[format.key]}</Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
                {format.label}
              </Typography>
              <Typography variant="body2" noWrap sx={{ fontFamily: fonts.mono, fontSize: '0.75rem' }} title={format.value}>
                {format.value}
              </Typography>
            </Box>
            <CopyIconButton
              value={format.value}
              label={t('{label} kopieren', { label: format.label })}
              message={format.copied}
              size="small"
            />
          </Box>
        ))}
        {file.type === 'image' && !isSealedName(file.filename) && readBoot<DashboardBoot>().options?.transforms && (
          <ResizeLink file={file} />
        )}
        {onShares && (
          <Button variant="tonal" startIcon={<KeyRounded />} onClick={() => onShares(file)} sx={{ justifySelf: 'start', mt: 0.5 }}>
            {t('Freigabelinks')}
          </Button>
        )}
      </Box>

      {readBoot<DashboardBoot>().options?.comments !== 'off' && !isSealedName(file.filename) && !file.deletedAt && (
        <Box sx={{ mt: 3 }}>
          <Comments key={file.id} base={`/view/${encodeURIComponent(file.slug)}`} />
        </Box>
      )}

      {stats && (
        <>
          <Typography variant="h6" component="h2" sx={{ mt: 3, mb: 1.5 }}>
            {t('Statistik')}
          </Typography>
          <FileStats key={file.id} id={file.id} />
        </>
      )}
    </Box>
  );
}

function AudioWithPeaks({ file }: { file: FileItem }) {
  const ref = useRef<HTMLAudioElement>(null);
  const attach = useMediaBridge()?.register;
  useEffect(() => attach?.(ref.current) || undefined, [attach]);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  return (
    <Box sx={{ mt: 3 }}>
      {file.waveform && file.waveform.length > 0 && (
        <Box sx={{ mb: 1.5 }}>
          <PeaksWaveform
            peaks={file.waveform}
            progress={duration ? time / duration : 0}
            duration={duration}
            color={fileTypeColor.audio}
            height={56}
            onSeek={(fraction) => {
              const el = ref.current;
              if (!el || !duration) return;
              el.currentTime = fraction * duration;
              setTime(fraction * duration);
            }}
          />
        </Box>
      )}
      <audio
        ref={ref}
        src={file.urls.direct}
        controls
        autoPlay
        style={{ width: '100%', display: 'block' }}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
      />
    </Box>
  );
}

function MediaCard({ file }: { file: FileItem }) {
  const isAudio = file.type === 'audio';
  const font = isFontName(file.filename) && !file.blocked;
  const meta = isAudio && hasAudioMeta(file.audio) ? file.audio : null;
  const cover = isAudio && file.audio && file.audio.cover ? file.urls.preview : null;
  return (
    <Box
      sx={{
        width: 'min(440px, calc(100vw - 32px))',
        borderRadius: `${radius.xl}px`,
        p: { xs: 3, sm: 4 },
        bgcolor: c.surfaceContainerHigh,
        color: c.onSurface,
        textAlign: 'center',
        boxShadow: elevation[4],
      }}
    >
      {font ? (
        <FontSample url={fileContentUrl(file.id)} name={file.originalName || file.filename} />
      ) : cover ? (
        <Box
          component="img"
          src={cover}
          alt={t('Cover')}
          sx={{
            width: 'min(240px, 60vw)',
            aspectRatio: '1',
            objectFit: 'cover',
            mx: 'auto',
            display: 'block',
            borderRadius: `${radius.lg}px`,
            boxShadow: elevation[3],
          }}
        />
      ) : (
        <Box
          sx={{
            width: 112,
            height: 112,
            mx: 'auto',
            borderRadius: '32px',
            display: 'grid',
            placeItems: 'center',
            bgcolor: isAudio ? c.tertiaryContainer : c.secondaryContainer,
            color: isAudio ? c.onTertiaryContainer : c.onSecondaryContainer,
            '& svg': { fontSize: 52 },
          }}
        >
          {fileIcon(file.filename, file.type)}
        </Box>
      )}
      {meta && meta.title ? (
        <>
          <Typography variant="h5" component="p" sx={{ mt: 2.5, fontWeight: 800, overflowWrap: 'anywhere' }}>
            {meta.title}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5, overflowWrap: 'anywhere' }}>
            {[audioByline(meta), formatBytes(file.sizeBytes)].filter(Boolean).join(' · ')}
          </Typography>
        </>
      ) : (
        <>
          <Typography variant="h5" component="p" sx={{ mt: 2.5, fontWeight: 800 }}>
            .{extensionOf(file.filename) || 'datei'}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
            {formatBytes(file.sizeBytes)}
          </Typography>
        </>
      )}
      {isAudio ? (
        <AudioWithPeaks file={file} />
      ) : (
        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', mt: 3, flexWrap: 'wrap' }}>
          {file.sealedKey !== undefined ? (
            <Button
              variant="contained"
              startIcon={<OpenInNewRounded />}
              href={file.urls.view}
              target="_blank"
              rel="noopener"
              disabled={!file.sealedKey}
            >
              {file.sealedKey ? t('Entschlüsselt ansehen') : t('Schlüssel nicht in diesem Browser')}
            </Button>
          ) : (
            <>
              <Button variant="contained" startIcon={<DownloadRounded />} href={file.urls.download}>
                {t('Herunterladen')}
              </Button>
              <Button variant="tonal" startIcon={<OpenInNewRounded />} href={file.urls.view} target="_blank" rel="noopener">
                {t('Ansichtsseite')}
              </Button>
            </>
          )}
        </Box>
      )}
    </Box>
  );
}

export function Viewer(props: ViewerProps) {
  return (
    <MediaBridgeProvider>
      <ViewerScreen {...props} />
    </MediaBridgeProvider>
  );
}

function ViewerScreen({
  files,
  state,
  frameFor,
  onIndexChange,
  onClosed,
  onDelete,
  onHide,
  hasMore,
  onNeedMore,
  statsEnabled = false,
  canEdit,
  onImageEdit,
  onVersions,
  onClip,
  onSubtitles,
  onPoster,
  onWarning,
  onStar,
  onCodes,
  onEmail,
  onShares,
  onPrivate,
  onConvert,
  onChanged,
  reading = NO_READING,
  trash = false,
  paused = false,
  tracksVersion = 0,
}: ViewerProps) {
  const bridge = useMediaBridge();
  const open = state !== null;
  const index = state ? state.index : null;
  const file = open ? (files[index!] ?? null) : null;
  const viewport = useViewport();
  const wide = useMediaQuery('(min-width:1200px)', { noSsr: true });
  const phone = useMediaQuery('(max-width:599.95px)', { noSsr: true });
  const [panelOpen, setPanelOpen] = useState(false);
  const [phase, setPhase] = useState<'opening' | 'open' | 'closing'>('opening');
  const [direction, setDirection] = useState(0);
  const [natural, setNatural] = useState<Record<string, { w: number; h: number }>>({});
  const [flat, setFlat] = useState<Record<number, boolean>>({});
  const recognized = useFileText(file, onChanged);
  const [shareAnchor, setShareAnchor] = useState<HTMLElement | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [tracks, setTracks] = useState<Record<number, Subtitle[]>>({});
  const videoId = file && file.type === 'video' ? file.id : null;

  useEffect(() => {
    if (videoId === null) return undefined;
    let cancelled = false;
    fetchSubtitles(videoId)
      .then((result) => {
        if (!cancelled) setTracks((prev) => ({ ...prev, [videoId]: result.subtitles }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [videoId, tracksVersion]);
  const [closeTarget, setCloseTarget] = useState<TargetAndTransition | null>(null);

  const openKey = state ? `${state.openedWith}:${state.origin?.top ?? 0}:${state.origin?.left ?? 0}` : '';
  useLayoutEffect(() => {
    if (!openKey) return;
    setPhase('opening');
    setCloseTarget(null);
    setDirection(0);
  }, [openKey]);

  useEffect(() => {
    if (!open) setPhase('opening');
  }, [open]);

  useEffect(() => {
    if (open && file && phase !== 'opening') onHide(file.filename);
  }, [open, file, phase, onHide]);

  useEffect(() => {
    if (open && hasMore && index! >= files.length - 3) onNeedMore();
  }, [open, index, files.length, hasMore, onNeedMore]);

  useEffect(() => {
    if (!open) return;
    [files[index! + 1], files[index! - 1]].forEach((neighbour) => {
      if (neighbour && neighbour.type === 'image') {
        const img = new Image();
        img.src = neighbour.isGif ? neighbour.urls.direct : neighbour.urls.preview;
      }
    });
  }, [open, index, files]);

  const panelVisible = panelOpen && !phone;
  const textOpen = recognized.open;
  const stage: Rect = useMemo(() => {
    const pad = phone ? 8 : 24;
    const right = panelVisible && wide ? PANEL : 0;
    return {
      left: pad,
      top: TOPBAR + pad / 2,
      width: Math.max(80, viewport.w - right - pad * 2),
      height: Math.max(80, viewport.h - TOPBAR - pad * (phone ? 1 : 1.5) - (phone ? 56 : 0) - (textOpen ? TEXT_ROOM : 0)),
    };
  }, [viewport, panelVisible, wide, phone, textOpen]);

  const targetFor = useCallback(
    (item: FileItem): Rect => {
      const known = natural[item.filename];
      const w = known?.w || item.width || 16;
      const h = known?.h || item.height || 10;
      return fit(w, h, stage, item.type === 'video' ? 8 : 2);
    },
    [natural, stage]
  );

  const go = useCallback(
    (delta: number) => {
      if (index === null) return;
      const next = index + delta;
      if (next < 0 || next >= files.length) return;
      stopAudio();
      setDirection(delta);
      setPhase('open');
      onIndexChange(next);
    },
    [index, files.length, onIndexChange]
  );

  const requestClose = useCallback(() => {
    if (!file || phase === 'closing') return;
    const el = frameFor(file.filename);
    const rect = el?.getBoundingClientRect();
    const visual = (file.type === 'image' || file.type === 'video') && !stageOf(file, Boolean(flat[file.id]));
    const onScreen = rect && rect.width > 0 && rect.bottom > TOPBAR && rect.top < window.innerHeight;
    setCloseTarget(visual && rect && onScreen ? flipFrom(rect, targetFor(file)) : { opacity: 0, scale: 0.92, x: 0, y: 0 });
    setPhase('closing');
  }, [file, phase, frameFor, targetFor, flat]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || shareAnchor || moreAnchor || paused) return;
      if (
        (event.target as HTMLElement).closest?.(
          'input, textarea, select, [contenteditable], [role="slider"], [role="dialog"] [role="dialog"]'
        )
      )
        return;
      if (event.key === 'ArrowRight') go(1);
      else if (event.key === 'ArrowLeft') go(-1);
      else if (event.key === 'i') setPanelOpen((v) => !v);
      else if (event.key === 'Delete' && file) onDelete(file);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, go, file, onDelete, shareAnchor, moreAnchor, paused]);

  if (!open || !file) return null;

  const target = targetFor(file);
  const pictured = file.type === 'image' || file.type === 'video';
  const stageKind = stageOf(file, Boolean(flat[file.id]));
  const visual = pictured && !stageKind;
  const readable = canRead(file, reading) && !stageKind;
  const spoken = file.type !== 'image';
  const textLabel = file.recognized
    ? spoken
      ? t('Mitschrift')
      : t('Text im Bild')
    : spoken
      ? t('Mitschrift erstellen')
      : t('Text erkennen');
  const textIcon = spoken ? <SubtitlesOutlined /> : <DocumentScannerOutlined />;
  const color = meaningfulColor(file.color);
  const isOpening = phase === 'opening' && file.filename === state!.openedWith && !!state!.origin && visual;
  const thumb = file.isGif ? file.urls.direct : file.urls.preview;
  const fullSrc = file.urls.display || file.urls.direct;

  const finishClose = () => {
    onHide(null);
    setPhase('opening');
    onClosed();
  };

  const variants = {
    enter: (dir: number) => ({ ...settled, x: dir * 90, opacity: 0, scale: 0.98 }),
    center: settled,
    exit: (dir: number) => ({
      ...settled,
      x: dir * -90,
      opacity: 0,
      scale: 0.98,
      transition: { duration: 0.2, ease: ease.emphasizedAccelerate },
    }),
  };

  const onDragEnd = (_event: unknown, info: PanInfo) => {
    if (info.offset.x < -70 || info.velocity.x < -500) go(1);
    else if (info.offset.x > 70 || info.velocity.x > 500) go(-1);
  };

  return (
    <Modal
      open
      onClose={requestClose}
      hideBackdrop
      sx={{ zIndex: 1400 }}
      aria-label={t('Vorschau: {filename}', { filename: file.filename })}
    >
      <Box sx={{ position: 'fixed', inset: 0, outline: 'none', color: '#fff' }} tabIndex={-1}>
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: phase === 'closing' ? 0 : 1 }}
          transition={{ duration: phase === 'closing' ? 0.3 : 0.35, ease: ease.standard }}
          onClick={requestClose}
          style={{ position: 'absolute', inset: 0, background: '#09070d', overflow: 'hidden' }}
        >
          <AnimatePresence initial={false}>
            {pictured && (
              <m.img
                key={file.filename}
                src={thumb}
                alt=""
                aria-hidden
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.34 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.6 }}
                style={{
                  position: 'absolute',
                  inset: '-20%',
                  width: '140%',
                  height: '140%',
                  objectFit: 'cover',
                  filter: 'blur(90px) saturate(1.6)',
                  pointerEvents: 'none',
                }}
              />
            )}
          </AnimatePresence>
          {!pictured && color && (
            <Box
              sx={{ position: 'absolute', inset: 0, background: `radial-gradient(60% 50% at 50% 40%, ${mix(color, 30)}, transparent)` }}
            />
          )}
        </m.div>

        <m.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: phase === 'closing' ? 0 : 1, y: 0 }}
          transition={{ duration: 0.3, delay: phase === 'opening' ? 0.08 : 0 }}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: panelVisible && wide ? PANEL : 0,
            height: TOPBAR,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: phone ? '0 4px' : '0 12px',
            zIndex: 3,
            background: 'linear-gradient(to bottom, rgb(0 0 0 / 0.5), transparent)',
          }}
        >
          <Tooltip title={t('Schließen (Esc)')}>
            <IconButton aria-label={t('Schließen')} onClick={requestClose} sx={glassButton}>
              <CloseRounded />
            </IconButton>
          </Tooltip>
          <Box sx={{ flex: 1, minWidth: 0, ml: 0.5 }}>
            <Typography variant="subtitle2" noWrap sx={{ color: '#fff' }} title={file.filename}>
              {file.filename}
            </Typography>
            <Typography
              variant="caption"
              sx={{ color: 'rgb(255 255 255 / 0.7)', display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}
            >
              <span>
                {t('{current} von {total}', { current: index! + 1, total: files.length })}
                {hasMore ? '+' : ''}
              </span>
              {typeof file.warning === 'string' && (
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0, color: '#ffd58a' }}>
                  <WarningAmberRounded sx={{ fontSize: 14 }} />
                  <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {file.warning || t('Inhaltswarnung')}
                  </Box>
                </Box>
              )}
              {file.private && (
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: '#b9d2ff' }}>
                  <VisibilityOffOutlined sx={{ fontSize: 14 }} />
                  {t('Privat')}
                </Box>
              )}
            </Typography>
          </Box>
          {!phone && (
            <CopyTextButton
              value={file.urls.view}
              variant="tonal"
              size="small"
              message={t('Link kopiert')}
              sx={{ mr: 0.5, bgcolor: 'rgb(255 255 255 / 0.14)', color: '#fff', '&:hover': { bgcolor: 'rgb(255 255 255 / 0.22)' } }}
            >
              {t('Link kopieren')}
            </CopyTextButton>
          )}
          {readable && !phone && (
            <Tooltip title={textLabel}>
              <IconButton aria-label={textLabel} aria-pressed={textOpen} onClick={recognized.toggle} sx={glassButton}>
                {textIcon}
              </IconButton>
            </Tooltip>
          )}
          {onStar && !phone && (
            <Tooltip title={file.starred ? t('Aus Favoriten entfernen') : t('Zu Favoriten')}>
              <IconButton aria-label={t('Favorit')} aria-pressed={Boolean(file.starred)} onClick={() => onStar(file)} sx={glassButton}>
                {file.starred ? <StarRounded sx={{ color: '#ffd58a' }} /> : <StarBorderRounded />}
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title={t('Teilen')}>
            <IconButton
              aria-label={t('Teilen')}
              aria-haspopup="menu"
              onClick={(event) => setShareAnchor(event.currentTarget)}
              sx={glassButton}
            >
              <ShareRounded />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('Herunterladen')}>
            <IconButton aria-label={t('Herunterladen')} href={file.urls.download} sx={glassButton}>
              <DownloadRounded />
            </IconButton>
          </Tooltip>
          {!phone && (
            <Tooltip title={t('Ansichtsseite öffnen')}>
              <IconButton aria-label={t('Ansichtsseite öffnen')} href={file.urls.view} target="_blank" rel="noopener" sx={glassButton}>
                <OpenInNewRounded />
              </IconButton>
            </Tooltip>
          )}
          {onImageEdit && canEdit?.(file) && (
            <Tooltip title={t('Bild bearbeiten')}>
              <IconButton aria-label={t('Bild bearbeiten')} onClick={() => onImageEdit(file)} sx={glassButton}>
                <CropRotateRounded />
              </IconButton>
            </Tooltip>
          )}
          {!phone && (
            <Tooltip title={trash ? t('In den Papierkorb (Entf)') : t('Löschen')}>
              <IconButton aria-label={trash ? t('In den Papierkorb') : t('Löschen')} onClick={() => onDelete(file)} sx={glassButton}>
                <DeleteOutlineRounded />
              </IconButton>
            </Tooltip>
          )}
          {(phone ||
            onVersions ||
            onWarning ||
            onPrivate ||
            ((onClip || onSubtitles || onPoster || onConvert) && file.type === 'video')) && (
            <Tooltip title={t('Mehr')}>
              <IconButton
                aria-label={t('Weitere Aktionen')}
                aria-haspopup="menu"
                onClick={(event) => setMoreAnchor(event.currentTarget)}
                sx={glassButton}
              >
                <MoreVertRounded />
              </IconButton>
            </Tooltip>
          )}
          {!phone && (
            <Tooltip title={panelOpen ? t('Details ausblenden (i)') : t('Details zeigen (i)')}>
              <IconButton aria-label={t('Details')} aria-pressed={panelOpen} onClick={() => setPanelOpen((v) => !v)} sx={glassButton}>
                {panelOpen ? <InfoRounded /> : <InfoOutlined />}
              </IconButton>
            </Tooltip>
          )}
        </m.div>

        <Menu
          anchorEl={shareAnchor}
          open={!!shareAnchor}
          onClose={() => setShareAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          slotProps={{ root: { sx: { zIndex: 1500 } } }}
        >
          <ShareMenuItems file={file} onDone={() => setShareAnchor(null)} />
          <MenuItem
            onClick={() => {
              setShareAnchor(null);
              setQrOpen(true);
            }}
          >
            <ListItemIcon>
              <QrCode2Rounded />
            </ListItemIcon>
            {t('QR-Code')}
          </MenuItem>
          {onCodes && (
            <MenuItem
              onClick={() => {
                setShareAnchor(null);
                onCodes(file);
              }}
            >
              <ListItemIcon>
                <CodeRounded />
              </ListItemIcon>
              {t('Einbetten und Codes')}
            </MenuItem>
          )}
          {onEmail && !isSealedName(file.filename) && !file.blocked && (
            <MenuItem
              onClick={() => {
                setShareAnchor(null);
                onEmail(file);
              }}
            >
              <ListItemIcon>
                <ForwardToInboxRounded />
              </ListItemIcon>
              {t('Per E-Mail senden')}
            </MenuItem>
          )}
          {onShares && !file.blocked && (
            <MenuItem
              onClick={() => {
                setShareAnchor(null);
                onShares(file);
              }}
            >
              <ListItemIcon>
                <KeyRounded />
              </ListItemIcon>
              {t('Freigabelinks')}
            </MenuItem>
          )}
        </Menu>
        <QrDialog
          url={qrOpen ? file.urls.view : null}
          title={file.title || file.originalName || file.filename}
          zIndex={1600}
          onClose={() => setQrOpen(false)}
        />

        <Menu
          anchorEl={moreAnchor}
          open={!!moreAnchor}
          onClose={() => setMoreAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          slotProps={{ root: { sx: { zIndex: 1500 } } }}
        >
          {readable && phone && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                recognized.toggle();
              }}
            >
              <ListItemIcon>{textIcon}</ListItemIcon>
              {textLabel}
            </MenuItem>
          )}
          {pictured && file.projection === 'equirect' && flat[file.id] && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                setFlat((current) => ({ ...current, [file.id]: false }));
              }}
            >
              <ListItemIcon>
                <ThreeSixtyRounded />
              </ListItemIcon>
              {t('Als 360°-Aufnahme ansehen')}
            </MenuItem>
          )}
          {onClip && file.type === 'video' && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                onClip(file);
              }}
            >
              <ListItemIcon>
                <ContentCutRounded />
              </ListItemIcon>
              {t('Kürzen oder GIF machen')}
            </MenuItem>
          )}
          {onConvert && file.type === 'video' && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                onConvert(file);
              }}
            >
              <ListItemIcon>
                <MovieFilterOutlined />
              </ListItemIcon>
              {t('Verkleinern oder umwandeln')}
            </MenuItem>
          )}
          {onSubtitles && file.type === 'video' && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                onSubtitles(file);
              }}
            >
              <ListItemIcon>
                <SubtitlesOutlined />
              </ListItemIcon>
              {t('Untertitel')}
            </MenuItem>
          )}
          {onPoster && file.type === 'video' && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                onPoster(file);
              }}
            >
              <ListItemIcon>
                <WallpaperRounded />
              </ListItemIcon>
              {t('Vorschaubild wählen')}
            </MenuItem>
          )}
          {onVersions && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                onVersions(file);
              }}
            >
              <ListItemIcon>
                <HistoryRounded />
              </ListItemIcon>
              {file.versions ? t('Versionen ({count})', { count: file.versions + 1 }) : t('Versionen')}
            </MenuItem>
          )}
          {onStar && phone && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                onStar(file);
              }}
            >
              <ListItemIcon>{file.starred ? <StarRounded /> : <StarBorderRounded />}</ListItemIcon>
              {file.starred ? t('Aus Favoriten entfernen') : t('Zu Favoriten')}
            </MenuItem>
          )}
          {onWarning && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                onWarning(file);
              }}
            >
              <ListItemIcon>
                <WarningAmberRounded />
              </ListItemIcon>
              {typeof file.warning === 'string' ? t('Inhaltswarnung entfernen') : t('Inhaltswarnung setzen')}
            </MenuItem>
          )}
          {onPrivate && !file.blocked && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                onPrivate(file);
              }}
            >
              <ListItemIcon>{file.private ? <PublicRounded /> : <VisibilityOffOutlined />}</ListItemIcon>
              {file.private ? t('Öffentlich machen') : t('Privat schalten')}
            </MenuItem>
          )}
          {phone && (
            <MenuItem
              onClick={() => {
                setMoreAnchor(null);
                onDelete(file);
              }}
            >
              <ListItemIcon>
                <DeleteOutlineRounded />
              </ListItemIcon>
              {trash ? t('In den Papierkorb') : t('Löschen')}
            </MenuItem>
          )}
        </Menu>

        <AnimatePresence custom={direction} mode="popLayout">
          {visual ? (
            <m.div
              key={file.filename}
              custom={direction}
              variants={variants}
              initial={isOpening ? flipFrom(state!.origin!, target) : 'enter'}
              animate={phase === 'closing' && closeTarget ? closeTarget : 'center'}
              exit="exit"
              transition={{
                duration: phase === 'closing' ? 0.34 : isOpening ? 0.46 : 0.32,
                ease: phase === 'closing' ? ease.standard : ease.emphasizedDecelerate,
              }}
              onAnimationComplete={() => {
                if (phase === 'closing') finishClose();
                else if (phase === 'opening') setPhase('open');
              }}
              drag={file.type === 'image' && phase === 'open' && !textOpen && !bridge?.picking ? 'x' : false}
              dragSnapToOrigin
              dragElastic={0.35}
              onDragEnd={onDragEnd}
              style={{
                position: 'absolute',
                left: target.left,
                top: target.top,
                width: target.width,
                height: target.height,
                zIndex: 2,
                transformOrigin: '50% 50%',
                boxShadow: elevation[5],
                background: color ? mix(color, 24) : 'rgb(255 255 255 / 0.04)',
                touchAction: 'pan-y',
                transition:
                  'left 320ms cubic-bezier(0.2,0,0,1), top 320ms cubic-bezier(0.2,0,0,1), width 320ms cubic-bezier(0.2,0,0,1), height 320ms cubic-bezier(0.2,0,0,1)',
              }}
            >
              {file.type === 'image' ? (
                <ViewerPicture
                  file={file}
                  thumb={thumb}
                  full={fullSrc}
                  text={textOpen ? recognized.text : null}
                  active={phase === 'open'}
                  onNatural={(w, h) => setNatural((prev) => ({ ...prev, [file.filename]: { w, h } }))}
                />
              ) : (
                <VideoPlayer
                  ref={bridge?.register}
                  src={file.urls.playback || file.urls.direct}
                  poster={file.urls.preview}
                  autoPlay={phase !== 'closing'}
                  tracks={tracks[file.id]}
                  onLoadedMetadata={(video) => {
                    if (!video.videoWidth || !video.videoHeight) return;
                    const stored = file.width && file.height ? file.width / file.height : 0;
                    const actual = video.videoWidth / video.videoHeight;
                    if (!stored || Math.abs(actual - stored) / stored > 0.01) {
                      setNatural((prev) => ({ ...prev, [file.filename]: { w: video.videoWidth, h: video.videoHeight } }));
                    }
                  }}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', background: '#000' }}
                />
              )}
            </m.div>
          ) : (
            <m.div
              key={file.filename}
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={phase === 'closing' ? { opacity: 0, scale: 0.94, y: 16 } : { opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.32, ease: ease.emphasizedDecelerate }}
              onAnimationComplete={() => {
                if (phase === 'closing') finishClose();
                else if (phase === 'opening') setPhase('open');
              }}
              style={{
                position: 'absolute',
                left: stage.left,
                top: stage.top,
                width: stage.width,
                height: stage.height,
                display: 'grid',
                placeItems: 'center',
                zIndex: 2,
                pointerEvents: 'none',
              }}
            >
              {stageKind ? (
                <ViewerStage
                  file={file}
                  kind={stageKind}
                  width={stage.width}
                  height={stage.height}
                  onFlat={() => setFlat((current) => ({ ...current, [file.id]: true }))}
                />
              ) : (
                <Box sx={{ pointerEvents: 'auto' }}>
                  <MediaCard file={file} />
                </Box>
              )}
            </m.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {textOpen && phase !== 'closing' && (
            <m.div
              key="text"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24, transition: { duration: 0.18 } }}
              transition={{ duration: 0.32, ease: ease.emphasizedDecelerate }}
              style={{ position: 'absolute', left: stage.left, width: stage.width, bottom: phone ? 60 : 16, zIndex: 3 }}
            >
              <RecognizedPanel
                text={recognized.text}
                error={recognized.error}
                busy={recognized.busy}
                spoken={spoken}
                room={TEXT_ROOM - 110}
                onClose={recognized.toggle}
                actions={
                  recognized.text && (reading.ocr || spoken) ? (
                    <>
                      {canRead({ ...file, recognized: false }, reading) && (
                        <Tooltip title={t('Neu erkennen')} slotProps={{ popper: { sx: { zIndex: 1500 } } }}>
                          <IconButton size="small" aria-label={t('Neu erkennen')} onClick={recognized.again}>
                            <AutorenewRounded fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                      {recognized.text.text && (
                        <Tooltip title={t('Text verwerfen')} slotProps={{ popper: { sx: { zIndex: 1500 } } }}>
                          <IconButton size="small" aria-label={t('Text verwerfen')} onClick={() => void recognized.forget()}>
                            <DeleteSweepOutlined fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </>
                  ) : null
                }
              />
            </m.div>
          )}
        </AnimatePresence>

        {!phone && index! > 0 && phase !== 'closing' && (
          <IconButton
            aria-label={t('Vorherige Datei')}
            onClick={() => go(-1)}
            sx={{
              position: 'absolute',
              left: 16,
              top: '50%',
              zIndex: 3,
              transform: 'translateY(-50%)',
              width: 48,
              height: 48,
              bgcolor: 'rgb(255 255 255 / 0.12)',
              color: '#fff',
              backdropFilter: 'blur(8px)',
              '&:hover': { bgcolor: 'rgb(255 255 255 / 0.22)' },
            }}
          >
            <ChevronLeftRounded />
          </IconButton>
        )}
        {!phone && index! < files.length - 1 && phase !== 'closing' && (
          <IconButton
            aria-label={t('Nächste Datei')}
            onClick={() => go(1)}
            sx={{
              position: 'absolute',
              right: (panelVisible && wide ? PANEL : 0) + 16,
              top: '50%',
              zIndex: 3,
              transform: 'translateY(-50%)',
              width: 48,
              height: 48,
              bgcolor: 'rgb(255 255 255 / 0.12)',
              color: '#fff',
              backdropFilter: 'blur(8px)',
              '&:hover': { bgcolor: 'rgb(255 255 255 / 0.22)' },
            }}
          >
            <ChevronRightRounded />
          </IconButton>
        )}
        {phone && phase !== 'closing' && (
          <Box
            sx={{
              position: 'absolute',
              insetInline: 0,
              bottom: 0,
              height: 56,
              zIndex: 3,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              px: 1,
              pb: 'env(safe-area-inset-bottom)',
            }}
          >
            <IconButton aria-label={t('Vorherige Datei')} disabled={index === 0} onClick={() => go(-1)} sx={glassButton}>
              <ChevronLeftRounded />
            </IconButton>
            <Typography variant="caption" sx={{ color: 'rgb(255 255 255 / 0.75)' }}>
              {formatBytes(file.sizeBytes)}, {relativeFromServer(file.date)}
            </Typography>
            <IconButton aria-label={t('Nächste Datei')} disabled={index === files.length - 1} onClick={() => go(1)} sx={glassButton}>
              <ChevronRightRounded />
            </IconButton>
          </Box>
        )}

        <AnimatePresence>
          {panelVisible && phase !== 'closing' && (
            <m.aside
              key="panel"
              initial={{ x: PANEL, opacity: wide ? 1 : 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: PANEL, opacity: wide ? 1 : 0, transition: { duration: 0.22, ease: ease.emphasizedAccelerate } }}
              transition={{ duration: 0.38, ease: ease.emphasizedDecelerate }}
              style={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: PANEL, zIndex: 4 }}
            >
              <Box
                sx={{
                  height: '100%',
                  bgcolor: c.surfaceContainerLow,
                  color: c.onSurface,
                  borderTopLeftRadius: wide ? 0 : `${radius.xl}px`,
                  borderBottomLeftRadius: wide ? 0 : `${radius.xl}px`,
                  boxShadow: wide ? 'none' : elevation[4],
                }}
              >
                <InfoPanel file={file} stats={statsEnabled} onShares={isSealedName(file.filename) || file.blocked ? undefined : onShares} />
              </Box>
            </m.aside>
          )}
        </AnimatePresence>
      </Box>
    </Modal>
  );
}
