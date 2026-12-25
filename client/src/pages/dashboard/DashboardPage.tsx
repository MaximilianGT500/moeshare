import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import Fab from '@mui/material/Fab';
import GlobalStyles from '@mui/material/GlobalStyles';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import Tab from '@mui/material/Tab';
import useScrollTrigger from '@mui/material/useScrollTrigger';
import CloudUploadRounded from '@mui/icons-material/CloudUploadRounded';
import DriveFolderUploadRounded from '@mui/icons-material/DriveFolderUploadRounded';
import NoteAddRounded from '@mui/icons-material/NoteAddRounded';
import AddLinkRounded from '@mui/icons-material/AddLinkRounded';
import CloudDownloadRounded from '@mui/icons-material/CloudDownloadRounded';
import ScreenshotMonitorRounded from '@mui/icons-material/ScreenshotMonitorRounded';
import TuneRounded from '@mui/icons-material/TuneRounded';
import StarRounded from '@mui/icons-material/StarRounded';
import ScheduleRounded from '@mui/icons-material/ScheduleRounded';
import SellOutlined from '@mui/icons-material/SellOutlined';
import AccessibilityNewRounded from '@mui/icons-material/AccessibilityNewRounded';
import InsightsRounded from '@mui/icons-material/InsightsRounded';
import QrCode2Rounded from '@mui/icons-material/QrCode2Rounded';
import MicRounded from '@mui/icons-material/MicRounded';
import { readBoot, siteName } from '../../lib/boot';
import { RequestsView } from './requests';
import { SubtitlesDialog } from './subtitles';
import type { Album, DashboardBoot, FileItem, TagCount, UserStats } from '../../lib/types';
import {
  ApiError,
  bulkFiles,
  describeFiles,
  errorMessage,
  fetchTags,
  fetchUserStats,
  listAlbums,
  listFiles,
  updateFile,
  waitForJob,
  zipUrl,
  type ClipResult,
  type ConvertResult,
  type SortKey,
  type TypeFilter,
  type UploadResponse,
} from '../../lib/api';
import type { DropContents } from '../../lib/folders';
import { extensionOf, formatBytes, formatDate, formatNumber, relativeFromServer } from '../../lib/format';
import { t, tn } from '../../lib/i18n';
import { copyText } from '../../lib/clipboard';
import { withSavedKey } from '../../lib/sealedKeys';
import { usePaletteCommands, type PaletteCommand } from '../../lib/palette';
import { sharedUrl, takeSharedItems } from '../../lib/shareTarget';
import { ScrollTabs } from '../../components/ScrollTabs';
import { ShareCodesDialog, type ShareTarget } from '../../components/ShareCodesDialog';
import { EditFileDialog } from './EditFileDialog';
import { TextDialog } from './TextDialog';
import { AlbumPickerDialog, AlbumsView } from './albums';
import { LinkDialog } from './links';
import { LinksSection, SharesDialog, type LinksPart } from './shares';
import { ConvertDialog } from './convert';
import { CollageDialog, PdfDialog } from './compose';
import { EMPTY_PREFS, UploadOptionsDialog, describePrefs, prefsActive, toUploadOptions, type UploadPrefs } from './options';
import { useDebouncedValue, useHotkey, useInView, useNow } from '../../lib/hooks';
import { mix } from '../../lib/color';
import { AppShell } from '../../components/AppShell';
import { SearchField } from '../../components/SearchField';
import { StorageMeter } from '../../components/StorageMeter';
import { ConfirmProvider, useConfirm } from '../../components/ConfirmDialog';
import { useToast } from '../../components/Toaster';
import { Gallery } from './Gallery';
import { Viewer, type ViewerState } from './Viewer';
import { FilterBar, type TypeCounts } from './FilterBar';
import { BulkDialog, EmptyState, FileMenu, SelectionBar, UrlUploadDialog, type BulkAction, type QuickAction } from './parts';
import { ResumeNotice, UploadProvider, useUploads } from './uploads';
import { ScreenCapture, canCapture } from './capture';
import { PhoneDialog } from './phone';
import { PosterDialog } from './poster';
import { VoiceMemoDialog, canRecordVoice } from './voice';
import { FolderImportDialog, type FolderSource } from './folders';
import { VersionsDialog } from './versions';
import { ClipDialog } from './clip';
import { DuplicatesDialog } from './duplicates';
import { TrashView } from './trash';
import { CleanupView } from './cleanup';
import { dayRange, type DateRange } from './filters';
import { InsightsView } from './insights';
import { AltTextDialog } from './altText';
import { TagManagerDialog } from './tagManager';
import { EmailShareDialog, type EmailTarget } from '../../components/EmailShareDialog';
import { MemoriesCard } from './memories';
import { ImageEditor } from './editor/ImageEditor';
import { StatsDialog, type StatsTarget } from '../../components/StatsView';
import { displayName, hasWarning } from './MediaTile';
import { c, ease } from '../../theme/tokens';

const keyframes = (
  <GlobalStyles
    styles={{
      '@keyframes moeshare-eq': { from: { transform: 'scaleY(0.35)' }, to: { transform: 'scaleY(1)' } },
      '@keyframes moeshare-fresh': {
        '0%': { boxShadow: `0 0 0 0 ${mix(c.primary, 0)}` },
        '18%': { boxShadow: `0 0 0 4px ${c.primary}` },
        '100%': { boxShadow: `0 0 0 0 ${mix(c.primary, 0)}` },
      },
    }}
  />
);

function originOf(url: string) {
  try {
    return new URL(url).origin;
  } catch {
    return readBoot().site.baseUrl;
  }
}

function totalBytes(stats: UserStats) {
  const b = stats.storageBreakdown;
  return stats.storageBytes ?? b.images + b.videos + b.audio + b.other;
}

function summaryText(stats: UserStats, quotaBytes: number | null) {
  if (!stats.files)
    return quotaBytes
      ? t('Dein Speicher ist noch leer. Dir stehen {size} zur Verfügung.', { size: formatBytes(quotaBytes) })
      : t('Dein Speicher ist noch leer.');
  const parts = [
    tn(stats.files, '1 Datei mit zusammen {size}', '{count} Dateien mit zusammen {size}', { size: formatBytes(totalBytes(stats)) }),
  ];
  if (stats.views) parts.push(tn(stats.views, '1 Aufruf', '{count} Aufrufe'));
  const latest = stats.latestUpload ? ` ${t('Zuletzt hochgeladen {when}.', { when: relativeFromServer(stats.latestUpload) })}` : '';
  return `${parts.join(', ')}.${latest}`;
}

type Section = 'files' | 'albums' | 'links' | 'requests' | 'stats' | 'trash' | 'cleanup';

const SECTION_HASH: Record<Section, string> = {
  files: '',
  albums: '#alben',
  links: '#links',
  requests: '#anfragen',
  stats: '#statistik',
  trash: '#papierkorb',
  cleanup: '#aufraeumen',
};

const SHARES_HASH = '#freigaben';

function sectionFromHash(boot: DashboardBoot): { section: Section; album: number | null } {
  const hash = window.location.hash;
  const album = /^#album=(\d+)$/.exec(hash);
  if (album && boot.options.albums) return { section: 'albums', album: Number(album[1]) };
  if (hash === '#alben' && boot.options.albums) return { section: 'albums', album: null };
  if (hash === '#links' && boot.options.links) return { section: 'links', album: null };
  if (hash === SHARES_HASH && boot.options.shareLinks) return { section: 'links', album: null };
  if (hash === '#anfragen' && boot.options.requests) return { section: 'requests', album: null };
  if (hash === '#statistik' && boot.options.stats) return { section: 'stats', album: null };
  if (hash === '#papierkorb' && boot.options.trash) return { section: 'trash', album: null };
  if (hash === '#aufraeumen') return { section: 'cleanup', album: null };
  return { section: 'files', album: null };
}

function UploadFab({ compact }: { compact: boolean }) {
  const { pick, active } = useUploads();
  return (
    <Fab variant="extended" onClick={pick} aria-label={t('Dateien hochladen')} sx={{ pl: compact ? 2 : 2.5, pr: compact ? 2 : 3 }}>
      <CloudUploadRounded />
      <Collapse orientation="horizontal" in={!compact} timeout={220}>
        <Box component="span" sx={{ whiteSpace: 'nowrap', display: 'inline-block', pl: 1 }}>
          {active ? t('{count} läuft', { count: active }) : t('Hochladen')}
        </Box>
      </Collapse>
    </Fab>
  );
}

function RailUpload() {
  const { pick, active } = useUploads();
  return (
    <Tooltip title={t('Hochladen (U)')} placement="right">
      <Fab onClick={pick} aria-label={t('Dateien hochladen')} sx={{ width: 56, height: 56 }}>
        <Box sx={{ position: 'relative', display: 'grid', placeItems: 'center' }}>
          <CloudUploadRounded />
          {active > 0 && (
            <Box
              component="span"
              sx={{
                position: 'absolute',
                top: -14,
                right: -16,
                minWidth: 18,
                height: 18,
                px: 0.5,
                borderRadius: 9,
                bgcolor: c.primary,
                color: c.onPrimary,
                fontSize: '0.6875rem',
                fontWeight: 700,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              {active}
            </Box>
          )}
        </Box>
      </Fab>
    </Tooltip>
  );
}

interface UploadRoutes {
  uploaded: (names: string[], results: UploadResponse[]) => void;
  folders: (contents: DropContents) => void;
  archive: (file: File) => void;
}

interface DashboardProps {
  boot: DashboardBoot;
  registerRoutes: (routes: UploadRoutes) => void;
}

function Dashboard({ boot, registerRoutes }: DashboardProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const { pick, pickFolder, enqueue, setOptions } = useUploads();
  const pageSize = boot.files.limit || 40;
  useNow(60000);

  const initial = useMemo(() => sectionFromHash(boot), [boot]);
  const [section, setSection] = useState<Section>(initial.section);
  const [albumOpen, setAlbumOpen] = useState<number | null>(initial.album);
  const [prefs, setPrefs] = useState<UploadPrefs>(EMPTY_PREFS);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const capture = useMemo(() => canCapture(), []);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const voice = useMemo(() => canRecordVoice(), []);
  const phoneOn = Boolean(boot.options.phone);
  const [textInitial, setTextInitial] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkInitial, setLinkInitial] = useState('');
  const [linksVersion, setLinksVersion] = useState(0);
  const [editing, setEditing] = useState<FileItem | null>(null);
  const [albumPicker, setAlbumPicker] = useState<number[] | null>(null);
  const [bulk, setBulk] = useState<BulkAction | null>(null);
  const [tags, setTags] = useState<TagCount[]>(boot.tags || []);
  const [tag, setTag] = useState('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [scheduledOnly, setScheduledOnly] = useState(false);
  const [altOnly, setAltOnly] = useState(false);
  const [color, setColor] = useState('');
  const [range, setRange] = useState<DateRange | null>(null);
  const [altOpen, setAltOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [emailTarget, setEmailTarget] = useState<EmailTarget | null>(null);
  const [codesFor, setCodesFor] = useState<ShareTarget | null>(null);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [statsTarget, setStatsTarget] = useState<StatsTarget | null>(null);
  const [imageEdit, setImageEdit] = useState<FileItem | null>(null);
  const [trashVersion, setTrashVersion] = useState(0);
  const [folderSource, setFolderSource] = useState<FolderSource | null>(null);
  const [versionsFile, setVersionsFile] = useState<FileItem | null>(null);
  const [clipFile, setClipFile] = useState<FileItem | null>(null);
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [uploadRound, setUploadRound] = useState(0);
  const [linksPart, setLinksPart] = useState<LinksPart>(window.location.hash === SHARES_HASH ? 'shares' : 'short');
  const [sharesFile, setSharesFile] = useState<FileItem | null>(null);
  const [sharesVersion, setSharesVersion] = useState(0);
  const [convertFile, setConvertFile] = useState<FileItem | null>(null);
  const [collage, setCollage] = useState<FileItem[] | null>(null);
  const [pdf, setPdf] = useState<FileItem[] | null>(null);
  const [describing, setDescribing] = useState(false);

  useEffect(
    () => setOptions({ ...toUploadOptions(prefs), ...(section === 'albums' && albumOpen ? { album: albumOpen } : {}) }),
    [prefs, section, albumOpen, setOptions]
  );

  useEffect(() => {
    const onHash = () => {
      const next = sectionFromHash(boot);
      setSection(next.section);
      setAlbumOpen(next.album);
      if (next.section === 'links') setLinksPart(window.location.hash === SHARES_HASH ? 'shares' : 'short');
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [boot]);

  const goSection = useCallback((next: Section, album: number | null = null) => {
    setSection(next);
    setAlbumOpen(album);
    const hash = next === 'albums' && album ? `#album=${album}` : SECTION_HASH[next];
    window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
  }, []);

  const refreshTags = useCallback(() => {
    fetchTags()
      .then((res) => setTags(res.tags))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if ((!optionsOpen && !phoneOpen) || !boot.options.albums) return;
    listAlbums()
      .then((res) => setAlbums(res.albums))
      .catch(() => {});
  }, [optionsOpen, phoneOpen, boot.options.albums]);

  const [files, setFiles] = useState<FileItem[]>(() => boot.files.files.map(withSavedKey));
  const [page, setPage] = useState(boot.files.page || 1);
  const [hasMore, setHasMore] = useState(boot.files.hasNext);
  const [total, setTotal] = useState(boot.files.total);
  const [status, setStatus] = useState<'idle' | 'reload' | 'more'>('idle');
  const [stats, setStats] = useState<UserStats>(boot.stats);
  const [quotaBytes, setQuotaBytes] = useState<number | null>(boot.quota?.quotaBytes ?? null);
  const [query, setQuery] = useState('');
  const search = useDebouncedValue(query.trim(), 280);
  const [type, setType] = useState<TypeFilter>('');
  const [sort, setSort] = useState<SortKey>('newest');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const [subtitlesFile, setSubtitlesFile] = useState<FileItem | null>(null);
  const [posterFile, setPosterFile] = useState<FileItem | null>(null);
  const [tracksVersion, setTracksVersion] = useState(0);
  const viewerIndex = viewer ? viewer.index : null;
  const [hidden, setHidden] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [menu, setMenu] = useState<{ file: FileItem; anchor: HTMLElement | { x: number; y: number } } | null>(null);
  const [urlOpen, setUrlOpen] = useState(false);
  const [cascade, setCascade] = useState(true);
  const searchRef = useRef<HTMLInputElement>(null);
  const frames = useRef(new Map<string, HTMLElement>());
  const requestId = useRef(0);
  const anchorIndex = useRef<number | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  const filesRef = useRef(files);
  filesRef.current = files;

  const selecting = selectMode || selected.size > 0;
  const filtered = !!search || type !== '' || !!tag || starredOnly || scheduledOnly || altOnly || !!color || !!range;
  const overlay =
    viewerIndex !== null || !!imageEdit || !!versionsFile || !!clipFile || !!convertFile || !!sharesFile || !!collage || !!pdf;
  const trashOn = boot.options.trash;
  const reading = useMemo(
    () => ({ ocr: Boolean(boot.options.ocr), transcribe: Boolean(boot.options.transcribe) }),
    [boot.options.ocr, boot.options.transcribe]
  );
  const canEditImage = useCallback(
    (file: FileItem) => file.type === 'image' && !file.isGif && boot.options.editable.includes(`.${extensionOf(file.filename)}`),
    [boot.options.editable]
  );
  const openStats = useCallback((file: FileItem) => setStatsTarget({ kind: 'file', id: file.id, title: displayName(file) }), []);

  useEffect(() => {
    const timer = window.setTimeout(() => setCascade(false), 1600);
    return () => window.clearTimeout(timer);
  }, []);

  const fail = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.sessionExpired) {
        toast(error.message, {
          variant: 'error',
          duration: 10000,
          action: { label: t('Anmelden'), onClick: () => window.location.assign('/login') },
        });
      } else {
        toast(error instanceof Error ? error.message : t('Etwas ist schiefgelaufen.'), { variant: 'error' });
      }
    },
    [toast]
  );

  const refreshStats = useCallback(() => {
    fetchUserStats()
      .then((next) => {
        setStats(next);
        if (next.quota) setQuotaBytes(next.quota.quotaBytes);
      })
      .catch(() => {});
  }, []);

  const reload = useCallback(
    async (freshNames: string[] = []) => {
      const id = ++requestId.current;
      setStatus('reload');
      try {
        const res = await listFiles({
          page: 1,
          limit: pageSize,
          search,
          type,
          sort,
          tag,
          starred: starredOnly,
          scheduled: scheduledOnly,
          missingAlt: altOnly,
          color,
          from: range?.from ?? null,
          to: range?.to ?? null,
        });
        if (id !== requestId.current) return;
        const before = filesRef.current;
        setFiles(res.files);
        setPage(res.page);
        setHasMore(res.hasNext);
        setTotal(res.total);
        setViewer((current) => {
          const shown = current ? before[current.index] : null;
          if (!current || !shown) return current;
          const index = res.files.findIndex((file) => file.id === shown.id);
          return index >= 0 ? { ...current, index } : null;
        });
        if (freshNames.length) {
          setFresh(new Set(freshNames));
          window.setTimeout(() => setFresh(new Set()), 2600);
        }
      } catch (error) {
        if (id === requestId.current) fail(error);
      } finally {
        if (id === requestId.current) setStatus('idle');
      }
    },
    [pageSize, search, type, sort, tag, starredOnly, scheduledOnly, altOnly, color, range, fail]
  );

  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    reload();
  }, [search, type, sort, tag, starredOnly, scheduledOnly, altOnly, color, range]);

  const loadMore = useCallback(async () => {
    if (statusRef.current !== 'idle' || !hasMore) return;
    const id = requestId.current;
    setStatus('more');
    try {
      const res = await listFiles({
        page: page + 1,
        limit: pageSize,
        search,
        type,
        sort,
        tag,
        starred: starredOnly,
        scheduled: scheduledOnly,
        missingAlt: altOnly,
        color,
        from: range?.from ?? null,
        to: range?.to ?? null,
      });
      if (id !== requestId.current) return;
      setFiles((prev) => {
        const known = new Set(prev.map((f) => f.filename));
        return [...prev, ...res.files.filter((f) => !known.has(f.filename))];
      });
      setPage(res.page);
      setHasMore(res.hasNext);
      setTotal(res.total);
    } catch (error) {
      fail(error);
    } finally {
      if (id === requestId.current) setStatus('idle');
    }
  }, [hasMore, page, pageSize, search, type, sort, tag, starredOnly, scheduledOnly, altOnly, color, range, fail]);

  const sentinel = useInView(loadMore, hasMore && status === 'idle');

  useEffect(() => {
    registerRoutes({
      uploaded: (names, results) => {
        reload(names);
        refreshStats();
        setUploadRound((value) => value + 1);
        if (prefs.tags.length) refreshTags();
        const sealed = results.filter((result) => result.sealed);
        if (sealed.length) {
          toast(
            sealed.length === 1
              ? t('Verschlüsselt hochgeladen. Den Schlüssel kennt nur dieser Browser, kopier dir den Link.')
              : t('{count} Dateien verschlüsselt hochgeladen. Die Links mit Schlüssel findest du an den Dateien.', {
                  count: sealed.length,
                }),
            {
              variant: 'success',
              duration: 9000,
              action: sealed.length === 1 ? { label: t('Link kopieren'), onClick: () => void copyText(sealed[0].view) } : undefined,
            }
          );
          return;
        }
        const twins = results.filter((result) => result.duplicateOf).length;
        const sorted = results.filter((result) => result.rules && result.rules.length);
        if (!twins && sorted.length) {
          const ruleNames = [...new Set(sorted.flatMap((result) => (result.rules || []).map((rule) => `„${rule.name}“`)))];
          toast(
            names.length === 1
              ? t('Datei hochgeladen und nach {rules} einsortiert', { rules: ruleNames.join(', ') })
              : tn(
                  sorted.length,
                  '{total} Dateien hochgeladen, eine davon nach deinen Regeln einsortiert',
                  '{total} Dateien hochgeladen, {count} davon nach deinen Regeln einsortiert',
                  { total: names.length }
                ),
            {
              variant: 'success',
              duration: 5000,
              action: { label: t('Regeln'), onClick: () => window.location.assign('/account#sortieren') },
            }
          );
          return;
        }
        if (!twins) {
          toast(tn(names.length, 'Datei hochgeladen', '{count} Dateien hochgeladen'), { variant: 'success', duration: 2600 });
          return;
        }
        toast(
          names.length === 1
            ? t('Datei hochgeladen. Die gleiche Datei hattest du schon einmal hochgeladen.')
            : tn(
                twins,
                '{total} Dateien hochgeladen, eine davon hattest du schon.',
                '{total} Dateien hochgeladen, {count} davon hattest du schon.',
                {
                  total: names.length,
                }
              ),
          { variant: 'info', duration: 7000, action: { label: t('Duplikate'), onClick: () => setDuplicatesOpen(true) } }
        );
      },
      folders: (contents) => setFolderSource({ kind: 'folders', contents }),
      archive: (file) => setFolderSource({ kind: 'zip', file }),
    });
  }, [registerRoutes, reload, refreshStats, refreshTags, prefs.tags.length, toast]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const action = params.get('aktion');
    const shared = params.get('teilen');
    if (!action && !shared) return;
    params.delete('aktion');
    params.delete('teilen');
    params.delete('quelle');
    const rest = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
    if (action === 'hochladen') pick();
    if (action === 'text' && boot.options.texts) setTextOpen(true);
    if (action === 'link' && boot.options.links) {
      setLinkInitial('');
      setLinkOpen(true);
    }
    if (shared === 'fehler')
      toast(t('Das Teilen hat nicht geklappt. Öffne {name} einmal im Browser und versuche es erneut.', { name: siteName() }), {
        variant: 'error',
      });
    if (shared === '1') {
      takeSharedItems().then(({ files: sharedFiles, text }) => {
        if (sharedFiles.length) {
          enqueue(sharedFiles);
          return;
        }
        const url = sharedUrl(text);
        if (url && boot.options.links && text.trim() === url) {
          setLinkInitial(url);
          setLinkOpen(true);
        } else if (text && boot.options.texts) {
          setTextInitial(text);
          setTextOpen(true);
        } else if (url && boot.options.links) {
          setLinkInitial(url);
          setLinkOpen(true);
        } else {
          toast(t('Es wurde nichts geteilt, das sich hochladen lässt.'), { variant: 'info' });
        }
      });
    }
  }, []);

  const clearSelection = useCallback(() => {
    setSelected(new Set());
    setSelectMode(false);
    anchorIndex.current = null;
  }, []);

  const toggleSelect = useCallback(
    (file: FileItem, shiftKey: boolean) => {
      const index = files.findIndex((f) => f.filename === file.filename);
      setSelected((prev) => {
        const next = new Set(prev);
        if (shiftKey && anchorIndex.current !== null && index >= 0) {
          const [from, to] = [Math.min(anchorIndex.current, index), Math.max(anchorIndex.current, index)];
          for (let i = from; i <= to; i++) next.add(files[i].filename);
        } else if (next.has(file.filename)) {
          next.delete(file.filename);
        } else {
          next.add(file.filename);
        }
        return next;
      });
      anchorIndex.current = index;
    },
    [files]
  );

  const allSelected = files.length > 0 && files.every((f) => selected.has(f.filename));
  const selectedFiles = useMemo(() => files.filter((f) => selected.has(f.filename)), [files, selected]);
  const selectedPictures = useMemo(
    () => selectedFiles.filter((file) => file.type === 'image' && !file.blocked && file.sealedKey === undefined),
    [selectedFiles]
  );

  const restoreFiles = useCallback(
    async (ids: number[]) => {
      try {
        const res = await bulkFiles({ action: 'restore', ids });
        toast(tn(res.count, 'Datei wiederhergestellt', '{count} Dateien wiederhergestellt'), { variant: 'success' });
        reload();
        refreshStats();
        setTrashVersion((value) => value + 1);
      } catch (error) {
        fail(error);
      }
    },
    [toast, reload, refreshStats, fail]
  );

  const deleteFiles = useCallback(
    async (list: FileItem[]) => {
      if (!list.length) return false;
      const single = list.length === 1;
      if (!trashOn) {
        const ok = await confirm({
          title: single ? t('Datei löschen?') : t('{count} Dateien löschen?', { count: formatNumber(list.length) }),
          message: single
            ? t('„{name}“ wird endgültig gelöscht. Geteilte Links funktionieren danach nicht mehr.', { name: displayName(list[0]) })
            : t('Die {count} Dateien werden endgültig gelöscht. Geteilte Links funktionieren danach nicht mehr.', {
                count: formatNumber(list.length),
              }),
          confirmLabel: t('Löschen'),
        });
        if (!ok) return false;
      }

      const names = new Set(list.map((f) => f.filename));
      setFiles((prev) => prev.filter((f) => !names.has(f.filename)));
      setTotal((n) => Math.max(0, n - list.length));
      setSelected((prev) => {
        const next = new Set(prev);
        names.forEach((name) => next.delete(name));
        return next;
      });

      const ids = list.map((file) => file.id);
      try {
        let count = 0;
        let trashed = false;
        for (let index = 0; index < ids.length; index += 500) {
          const res = await bulkFiles({ action: 'delete', ids: ids.slice(index, index + 500) });
          count += res.count;
          trashed = trashed || res.trashed;
        }
        if (count < list.length) reload();
        if (trashed) {
          toast(
            single
              ? t('„{name}“ liegt jetzt im Papierkorb', { name: displayName(list[0]) })
              : tn(count, '1 Datei in den Papierkorb gelegt', '{count} Dateien in den Papierkorb gelegt'),
            { variant: 'success', duration: 8000, action: { label: t('Rückgängig'), onClick: () => restoreFiles(ids) } }
          );
          setTrashVersion((value) => value + 1);
        } else if (count) {
          toast(tn(count, 'Datei gelöscht', '{count} Dateien gelöscht'), { variant: 'success' });
        }
      } catch (error) {
        fail(error);
        reload();
      }
      refreshStats();
      if (!single) clearSelection();
      return true;
    },
    [confirm, toast, fail, reload, refreshStats, clearSelection, restoreFiles, trashOn]
  );

  useEffect(() => {
    const match = /^#loeschen=(.+)$/.exec(window.location.hash);
    if (!match) return;
    const filename = decodeURIComponent(match[1]);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    (async () => {
      let file = files.find((f) => f.filename === filename);
      if (!file) {
        try {
          const res = await listFiles({ page: 1, limit: 5, search: filename, type: '', sort: 'newest' });
          file = res.files.find((f) => f.filename === filename);
        } catch {}
      }
      if (file) deleteFiles([file]);
      else toast(t('Diese Datei gibt es nicht (mehr) oder sie gehört einem anderen Konto.'), { variant: 'error' });
    })();
  }, []);

  const openViewer = useCallback(
    (file: FileItem, frame?: HTMLElement | null) => {
      const index = files.findIndex((f) => f.filename === file.filename);
      if (index < 0) return;
      const el = frame ?? frames.current.get(file.filename) ?? null;
      const rect = el?.getBoundingClientRect() ?? null;
      const onScreen = rect && rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
      setHidden(file.filename);
      setViewer({ index, origin: onScreen ? rect : null, openedWith: file.filename });
    },
    [files]
  );

  useEffect(() => {
    if (viewerIndex === null) return;
    if (!files.length) {
      setViewer(null);
      setHidden(null);
    } else if (viewerIndex >= files.length) {
      setViewer((v) => (v ? { ...v, index: files.length - 1 } : v));
    }
  }, [files.length, viewerIndex]);

  const tileHandlers = useMemo(
    () => ({
      onOpen: (file: FileItem, frame: HTMLElement | null) => openViewer(file, frame),
      onToggleSelect: toggleSelect,
      onMenu: (file: FileItem, anchor: HTMLElement | { x: number; y: number }) => setMenu({ file, anchor }),
      register: (filename: string, el: HTMLElement | null) => {
        if (el) frames.current.set(filename, el);
        else frames.current.delete(filename);
      },
    }),
    [openViewer, toggleSelect]
  );

  const frameFor = useCallback((filename: string) => frames.current.get(filename) ?? null, []);
  const onHide = useCallback((filename: string | null) => setHidden(filename), []);
  const onViewerClosed = useCallback(() => setViewer(null), []);
  const onViewerIndex = useCallback((index: number) => setViewer((v) => (v ? { ...v, index } : v)), []);

  useHotkey('/', (event) => {
    if (overlay) return;
    event.preventDefault();
    searchRef.current?.focus();
  });
  useHotkey('u', () => !overlay && section === 'files' && pick());

  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const list: Array<PaletteCommand | false> = [
      {
        id: 'upload',
        group: 'actions',
        label: t('Dateien hochladen'),
        icon: <CloudUploadRounded />,
        keywords: 'upload',
        hint: 'U',
        run: pick,
      },
      {
        id: 'upload-folder',
        group: 'actions',
        label: t('Ordner hochladen'),
        icon: <DriveFolderUploadRounded />,
        keywords: 'upload verzeichnis',
        run: pickFolder,
      },
      boot.options.texts && {
        id: 'text',
        group: 'actions',
        label: t('Neuer Text'),
        icon: <NoteAddRounded />,
        keywords: 'paste code notiz',
        run: () => setTextOpen(true),
      },
      boot.options.links && {
        id: 'link',
        group: 'actions',
        label: t('Link kürzen'),
        icon: <AddLinkRounded />,
        keywords: 'kurzlink url',
        run: () => {
          setLinkInitial('');
          setLinkOpen(true);
        },
      },
      boot.urlFetch && {
        id: 'url',
        group: 'actions',
        label: t('Von URL hochladen'),
        icon: <CloudDownloadRounded />,
        keywords: 'internet adresse',
        run: () => setUrlOpen(true),
      },
      capture && {
        id: 'capture',
        group: 'actions',
        label: t('Bildschirm aufnehmen'),
        icon: <ScreenshotMonitorRounded />,
        keywords: 'screenshot video aufnahme',
        run: () => setCaptureOpen(true),
      },
      phoneOn && {
        id: 'phone',
        group: 'actions',
        label: t('Vom Handy hochladen'),
        icon: <QrCode2Rounded />,
        keywords: 'qr code smartphone telefon kamera foto',
        run: () => setPhoneOpen(true),
      },
      voice && {
        id: 'voice',
        group: 'actions',
        label: t('Sprachnotiz aufnehmen'),
        icon: <MicRounded />,
        keywords: 'audio mikrofon memo stimme diktat',
        run: () => setVoiceOpen(true),
      },
      {
        id: 'starred',
        group: 'actions',
        label: t('Favoriten zeigen'),
        icon: <StarRounded />,
        keywords: 'stern favorit markiert',
        run: () => {
          setStarredOnly(true);
          setSection('files');
        },
      },
      {
        id: 'scheduled',
        group: 'actions',
        label: t('Geplante Uploads zeigen'),
        icon: <ScheduleRounded />,
        keywords: 'später veröffentlichen zeitplan termin',
        run: () => {
          setScheduledOnly(true);
          goSection('files');
        },
      },
      {
        id: 'tags',
        group: 'actions',
        label: t('Tags verwalten'),
        icon: <SellOutlined />,
        keywords: 'umbenennen zusammenführen löschen schlagwort',
        run: () => setTagsOpen(true),
      },
      {
        id: 'alt',
        group: 'actions',
        label: t('Alternativtexte nachtragen'),
        icon: <AccessibilityNewRounded />,
        keywords: 'barrierefrei screenreader bildbeschreibung',
        run: () => setAltOpen(true),
      },
      boot.options.stats && {
        id: 'year',
        group: 'actions',
        label: t('Jahresrückblick'),
        icon: <InsightsRounded />,
        keywords: 'jahr rückblick statistik',
        run: () => {
          goSection('stats');
          window.setTimeout(
            () => document.getElementById('year-review-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
            350
          );
        },
      },
      {
        id: 'options',
        group: 'actions',
        label: t('Upload-Optionen'),
        icon: <TuneRounded />,
        keywords: 'ablauf passwort verschlüsseln',
        run: () => setOptionsOpen(true),
      },
    ];
    return list.filter(Boolean) as PaletteCommand[];
  }, [pick, pickFolder, boot.options.texts, boot.options.links, boot.options.stats, boot.urlFetch, capture, phoneOn, voice, goSection]);
  usePaletteCommands(paletteCommands);
  useHotkey('Escape', () => !overlay && selecting && clearSelection(), { enabled: selecting });
  useEffect(() => {
    if (!selecting) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && !overlay) {
        const el = event.target as HTMLElement;
        if (['INPUT', 'TEXTAREA'].includes(el.tagName)) return;
        event.preventDefault();
        setSelected(new Set(files.map((f) => f.filename)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting, files, overlay]);

  const counts: TypeCounts = {
    all: stats.files,
    image: stats.images,
    video: stats.videos,
    audio: stats.audio,
    text: stats.texts || 0,
    file: Math.max(0, stats.files - stats.images - stats.videos - stats.audio - (stats.texts || 0)),
  };

  const replaceFile = useCallback((updated: FileItem) => {
    const next = withSavedKey(updated);
    setFiles((prev) => prev.map((file) => (file.id === next.id ? next : file)));
  }, []);

  const toggleStar = useCallback(
    async (file: FileItem): Promise<FileItem | null> => {
      try {
        const { file: updated } = await updateFile(file.id, { starred: !file.starred });
        if (starredOnly && !updated.starred) setFiles((list) => list.filter((item) => item.id !== updated.id));
        else replaceFile(updated);
        refreshStats();
        toast(updated.starred ? t('Zu den Favoriten gelegt') : t('Aus den Favoriten entfernt'), { variant: 'success' });
        return updated;
      } catch (error) {
        fail(error);
        return null;
      }
    },
    [starredOnly, replaceFile, refreshStats, toast, fail]
  );

  const shareTargetOf = useCallback(
    (file: FileItem): ShareTarget => ({
      kind: 'file',
      name: file.title || file.originalName || file.filename,
      alt: file.alt || null,
      view: file.urls.view,
      direct: file.urls.direct,
      frame:
        file.password || file.maxViews || /\.mse$/i.test(file.filename)
          ? null
          : `${originOf(file.urls.view)}/frame/${encodeURIComponent(file.slug)}`,
      type: file.type,
      width: file.width || 0,
      height: file.height || 0,
    }),
    []
  );

  const togglePrivate = useCallback(
    async (file: FileItem) => {
      try {
        const { file: updated } = await updateFile(file.id, { private: !file.private });
        replaceFile(updated);
        toast(updated.private ? t('Jetzt privat, die alte Adresse geht nur noch für dich') : t('Jetzt öffentlich'), {
          variant: 'success',
          action:
            updated.private && boot.options.shareLinks ? { label: t('Freigabelink'), onClick: () => setSharesFile(updated) } : undefined,
        });
      } catch (error) {
        fail(error);
      }
    },
    [replaceFile, toast, fail, boot.options.shareLinks]
  );

  const toggleWarning = useCallback(
    async (file: FileItem) => {
      try {
        const { file: updated } = await updateFile(file.id, { warning: hasWarning(file) ? null : '' });
        replaceFile(updated);
        toast(hasWarning(updated) ? t('Inhaltswarnung gesetzt') : t('Inhaltswarnung entfernt'), { variant: 'success' });
      } catch (error) {
        fail(error);
      }
    },
    [replaceFile, toast, fail]
  );

  const clipDone = useCallback(
    (result: ClipResult) => {
      if (result.kind === 'version') {
        replaceFile(result.file);
        toast(t('Video ersetzt'), { variant: 'success' });
      } else {
        reload([result.file.filename]);
        toast(result.file.isGif ? t('GIF gespeichert') : t('Ausschnitt gespeichert'), {
          variant: 'success',
          action: { label: t('Öffnen'), onClick: () => window.open(result.file.urls.view, '_blank', 'noopener') },
        });
      }
      refreshStats();
    },
    [replaceFile, reload, refreshStats, toast]
  );

  const convertDone = useCallback(
    (result: ConvertResult) => {
      const text =
        result.file.type === 'audio'
          ? t('Ton als MP3 gespeichert, {size}', { size: formatBytes(result.after) })
          : t('Umgewandelt: {after} statt {before}', { after: formatBytes(result.after), before: formatBytes(result.before) });
      if (result.kind === 'version') replaceFile(result.file);
      else reload([result.file.filename]);
      toast(text, {
        variant: 'success',
        duration: 9000,
        action: { label: t('Link kopieren'), onClick: () => void copyText(result.file.urls.view) },
      });
      refreshStats();
    },
    [replaceFile, reload, refreshStats, toast]
  );

  const describeSelected = useCallback(async () => {
    const ids = selectedFiles.filter((file) => file.type === 'image').map((file) => file.id);
    if (!ids.length || describing) return;
    setDescribing(true);
    toast(tn(ids.length, 'Ein Bild wird beschrieben', '{count} Bilder werden beschrieben'), { variant: 'info' });
    try {
      const { job } = await describeFiles(ids);
      const finished = await waitForJob<{ described: number; skipped: number; failed: number }>(job.id, () => {}, { interval: 1500 });
      if (finished.state === 'error' || !finished.result) throw new Error(finished.error?.message);
      const { described, failed } = finished.result;
      toast(
        failed
          ? t('{described} beschrieben, {failed} nicht gelungen', { described: formatNumber(described), failed: formatNumber(failed) })
          : described
            ? tn(described, 'Ein Bild beschrieben', '{count} Bilder beschrieben')
            : t('Alle Bilder hatten schon einen Alternativtext.'),
        { variant: failed ? 'error' : 'success' }
      );
      reload();
      refreshStats();
      refreshTags();
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error' });
    } finally {
      setDescribing(false);
    }
  }, [selectedFiles, describing, toast, reload, refreshStats, refreshTags]);

  const runBulk = useCallback(
    async (action: string, extra: { tags?: string[]; expires?: string; password?: string; warning?: string } = {}) => {
      const ids = selectedFiles.map((file) => file.id);
      if (!ids.length) return;
      try {
        const res = await bulkFiles({ action, ids, ...extra });
        toast(
          action === 'list'
            ? tn(res.count, '1 Datei erscheint jetzt im Profil', '{count} Dateien erscheinen jetzt im Profil')
            : action === 'unlist'
              ? tn(res.count, '1 Datei aus dem Profil genommen', '{count} Dateien aus dem Profil genommen')
              : action === 'star'
                ? tn(res.count, '1 Datei bei den Favoriten', '{count} Dateien bei den Favoriten')
                : action === 'unstar'
                  ? tn(res.count, '1 Datei aus den Favoriten entfernt', '{count} Dateien aus den Favoriten entfernt')
                  : action === 'warn'
                    ? tn(res.count, '1 Datei hat jetzt eine Inhaltswarnung', '{count} Dateien haben jetzt eine Inhaltswarnung')
                    : action === 'unwarn'
                      ? tn(res.count, 'Inhaltswarnung bei 1 Datei entfernt', 'Inhaltswarnung bei {count} Dateien entfernt')
                      : action === 'private'
                        ? tn(res.count, '1 Datei ist jetzt privat', '{count} Dateien sind jetzt privat')
                        : action === 'public'
                          ? tn(res.count, '1 Datei ist jetzt öffentlich', '{count} Dateien sind jetzt öffentlich')
                          : tn(res.count, '1 Datei geändert', '{count} Dateien geändert'),
          { variant: 'success' }
        );
        reload();
        if (action === 'star' || action === 'unstar') refreshStats();
        if (action === 'tag' || action === 'untag') refreshTags();
      } catch (error) {
        fail(error);
      }
    },
    [selectedFiles, toast, reload, refreshTags, refreshStats, fail]
  );

  const scrolledDown = useScrollTrigger({ threshold: 120 });
  const showEmpty = status !== 'reload' && files.length === 0;

  const topBar = (
    <AnimatePresence mode="wait" initial={false}>
      {selecting ? (
        <m.div
          key="selection"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2, ease: ease.emphasizedDecelerate }}
          style={{ width: '100%', maxWidth: 860 }}
        >
          <SelectionBar
            count={selected.size}
            allSelected={allSelected}
            links={selectedFiles.map((f) => f.urls.view).join('\n')}
            onClear={clearSelection}
            onSelectAll={() => (allSelected ? setSelected(new Set()) : setSelected(new Set(files.map((f) => f.filename))))}
            onDelete={() => deleteFiles(selectedFiles)}
            onAlbum={boot.options.albums ? () => setAlbumPicker(selectedFiles.map((f) => f.id)) : undefined}
            onBulk={setBulk}
            onQuick={(action: QuickAction) => runBulk(action)}
            onCollage={selectedPictures.length > 1 ? () => setCollage(selectedPictures) : undefined}
            onPdf={selectedPictures.length ? () => setPdf(selectedPictures) : undefined}
            onDescribe={boot.options.describe && selectedPictures.length && !describing ? () => void describeSelected() : undefined}
            zipHref={boot.options.zip ? zipUrl(selectedFiles.map((f) => f.id)) : undefined}
            trash={trashOn}
            profiles={boot.options.profiles}
          />
        </m.div>
      ) : (
        <m.div
          key="search"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
          transition={{ duration: 0.2, ease: ease.emphasizedDecelerate }}
          style={{ width: '100%', maxWidth: 720 }}
        >
          <SearchField
            ref={searchRef}
            value={query}
            onChange={(value) => {
              setQuery(value);
              if (section !== 'files') goSection('files');
            }}
            placeholder={boot.options.contentSearch ? t('Dateien und Texte durchsuchen') : t('Dateien durchsuchen')}
            shortcut="/"
            busy={status === 'reload' && !!query}
          />
        </m.div>
      )}
    </AnimatePresence>
  );

  return (
    <AppShell
      site={boot.site}
      user={boot.user}
      active="dashboard"
      topBar={topBar}
      railAction={<RailUpload />}
      mobileAction={<UploadFab compact={scrolledDown} />}
      accountSummary={tn(stats.files, '1 Datei, {size} belegt', '{count} Dateien, {size} belegt', { size: formatBytes(totalBytes(stats)) })}
      contextual={selecting}
    >
      {keyframes}
      <Box component="section" aria-labelledby="greeting" sx={{ pt: { xs: 1, md: 1.5 }, pb: { xs: 2.5, md: 3.5 }, maxWidth: 880 }}>
        <m.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: ease.emphasizedDecelerate }}
        >
          <Typography id="greeting" variant="h1" sx={{ fontSize: { xs: '1.875rem', sm: '2.25rem', md: '2.5rem' } }}>
            {boot.greeting}, {boot.user.username}
          </Typography>
          <Typography variant="body1" sx={{ color: 'text.secondary', mt: 0.75 }}>
            {summaryText(stats, quotaBytes)}
          </Typography>
        </m.div>
        {(stats.files > 0 || (stats.trash?.bytes ?? 0) > 0) && (
          <Box sx={{ mt: 2.5 }}>
            <StorageMeter
              breakdown={stats.storageBreakdown}
              capacity={quotaBytes}
              trash={stats.trash?.bytes ?? 0}
              saved={stats.savedBytes ?? 0}
            />
          </Box>
        )}
      </Box>

      {(boot.domainNotices || []).length > 0 && (
        <Box sx={{ display: 'grid', gap: 1.25, mb: 3, maxWidth: 880 }}>
          {(boot.domainNotices || []).map((notice) => (
            <Alert
              key={notice.id}
              severity={notice.active ? 'warning' : 'error'}
              action={
                <Button color="inherit" size="small" href={`/account?rechtliches=${notice.id}#domains`} sx={{ whiteSpace: 'nowrap' }}>
                  {t('Jetzt eintragen')}
                </Button>
              }
            >
              {notice.active && notice.graceUntil
                ? t('Für {domain} fehlen noch Impressum und Datenschutzerklärung. Ab {date} ist die Domain sonst pausiert.', {
                    domain: notice.domain,
                    date: formatDate(new Date(notice.graceUntil)),
                  })
                : t(
                    '{domain} ist pausiert, weil Impressum und Datenschutzerklärung fehlen. Links darüber leiten solange auf die Hauptadresse um.',
                    {
                      domain: notice.domain,
                    }
                  )}
            </Alert>
          ))}
        </Box>
      )}

      <Box sx={{ mb: 2.5, mt: -1 }}>
        <ScrollTabs value={section} onChange={(next) => goSection(next)} label={t('Bereiche')}>
          <Tab value="files" label={t('Dateien')} />
          {boot.options.albums && <Tab value="albums" label={t('Alben')} />}
          {(boot.options.links || boot.options.shareLinks) && <Tab value="links" label={t('Links')} />}
          {boot.options.requests && <Tab value="requests" label={t('Anfragen')} />}
          {boot.options.stats && <Tab value="stats" label={t('Statistik')} />}
          <Tab value="cleanup" label={t('Aufräumen')} />
          {trashOn && (
            <Tab
              value="trash"
              label={
                stats.trash?.files ? (
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                    {t('Papierkorb')}
                    <Box
                      component="span"
                      aria-label={tn(stats.trash.files, '1 Datei', '{count} Dateien')}
                      sx={{
                        minWidth: 20,
                        px: 0.75,
                        borderRadius: '10px',
                        bgcolor: c.surfaceContainerHighest,
                        fontSize: '0.75rem',
                        lineHeight: '20px',
                      }}
                    >
                      {formatNumber(stats.trash.files)}
                    </Box>
                  </Box>
                ) : (
                  t('Papierkorb')
                )
              }
            />
          )}
        </ScrollTabs>
      </Box>

      {section === 'albums' && (
        <AlbumsView openId={albumOpen} onOpen={(id) => goSection('albums', id)} info={boot.options} refreshKey={uploadRound} />
      )}
      {section === 'links' && (
        <LinksSection
          info={boot.options}
          version={linksVersion}
          sharesVersion={sharesVersion}
          part={linksPart}
          onPart={(part) => {
            setLinksPart(part);
            window.history.replaceState(
              null,
              '',
              window.location.pathname + window.location.search + (part === 'shares' ? SHARES_HASH : SECTION_HASH.links)
            );
          }}
          onOpen={setSharesFile}
        />
      )}
      {section === 'requests' && <RequestsView />}
      {section === 'stats' && (
        <InsightsView
          onOpen={openStats}
          onDay={(day) => {
            setRange(dayRange(day));
            goSection('files');
          }}
          missingAlt={stats.missingAlt || 0}
          onAltFix={() => setAltOpen(true)}
          onAltShow={() => {
            setAltOnly(true);
            goSection('files');
          }}
        />
      )}
      {section === 'cleanup' && (
        <CleanupView
          onChanged={() => {
            reload();
            refreshStats();
            setTrashVersion((value) => value + 1);
          }}
        />
      )}
      {section === 'trash' && (
        <TrashView
          key={trashVersion}
          onChanged={() => {
            reload();
            refreshStats();
          }}
        />
      )}

      {section === 'files' && (
        <>
          <ResumeNotice />
          <MemoriesCard
            visible={!filtered}
            statsEnabled={boot.options.stats}
            onDelete={(file) => deleteFiles([file])}
            onStar={toggleStar}
          />
          {(stats.files > 0 || filtered || files.length > 0) && (
            <FilterBar
              type={type}
              onType={setType}
              sort={sort}
              onSort={setSort}
              counts={counts}
              onUrl={boot.urlFetch ? () => setUrlOpen(true) : undefined}
              onText={boot.options.texts ? () => setTextOpen(true) : undefined}
              onCapture={capture ? () => setCaptureOpen(true) : undefined}
              onPhone={phoneOn ? () => setPhoneOpen(true) : undefined}
              onVoice={voice ? () => setVoiceOpen(true) : undefined}
              onFolder={pickFolder}
              duplicates={stats.duplicates || 0}
              onDuplicates={() => setDuplicatesOpen(true)}
              onOptions={() => setOptionsOpen(true)}
              optionsActive={prefsActive(prefs)}
              tags={tags}
              tag={tag}
              onTag={setTag}
              starred={starredOnly}
              starredCount={stats.starred || 0}
              onStarred={setStarredOnly}
              scheduled={scheduledOnly}
              scheduledCount={stats.scheduled || 0}
              onScheduled={setScheduledOnly}
              missingAlt={altOnly}
              onMissingAlt={setAltOnly}
              onManageTags={() => setTagsOpen(true)}
              reactionsSort={Boolean(boot.site.reactions)}
              color={color}
              onColor={setColor}
              range={range}
              onRange={setRange}
              selecting={selecting}
              onSelectMode={() => (selecting ? clearSelection() : setSelectMode(true))}
            />
          )}

          {prefsActive(prefs) && (
            <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5, mt: -1 }}>
              {t('Für neue Uploads: {options}', { options: describePrefs(prefs, albums) })}
            </Typography>
          )}

          {search && status !== 'reload' && (
            <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }} aria-live="polite">
              {total === 0 ? t('Keine Treffer') : tn(total, '1 Treffer für „{query}“', '{count} Treffer für „{query}“', { query: search })}
            </Typography>
          )}

          {showEmpty ? (
            <EmptyState
              filtered={filtered}
              query={search}
              onReset={() => {
                setQuery('');
                setType('');
                setTag('');
                setStarredOnly(false);
                setScheduledOnly(false);
                setAltOnly(false);
              }}
              onPick={pick}
              onUrl={boot.urlFetch ? () => setUrlOpen(true) : undefined}
              onText={boot.options.texts ? () => setTextOpen(true) : undefined}
              onCapture={capture ? () => setCaptureOpen(true) : undefined}
              onPhone={phoneOn ? () => setPhoneOpen(true) : undefined}
              onVoice={voice ? () => setVoiceOpen(true) : undefined}
              onOptions={() => setOptionsOpen(true)}
            />
          ) : (
            <Gallery
              files={files}
              selected={selected}
              selecting={selecting}
              hiddenFilename={hidden}
              fresh={fresh}
              cascade={cascade}
              dimmed={status === 'reload'}
              loadingMore={status === 'more'}
              {...tileHandlers}
            />
          )}
          <Box ref={sentinel} sx={{ height: '1px' }} />
        </>
      )}

      <FileMenu
        file={menu?.file ?? null}
        anchor={menu?.anchor ?? null}
        onClose={() => setMenu(null)}
        onPreview={(file) => openViewer(file)}
        onSelect={(file) => toggleSelect(file, false)}
        onDelete={(file) => deleteFiles([file])}
        onEdit={(file) => setEditing(file)}
        onAlbum={boot.options.albums ? (file) => setAlbumPicker([file.id]) : undefined}
        onStats={boot.options.stats ? openStats : undefined}
        onImageEdit={menu && canEditImage(menu.file) ? (file) => setImageEdit(file) : undefined}
        onClip={menu && boot.options.clips && menu.file.type === 'video' ? (file) => setClipFile(file) : undefined}
        onSubtitles={(file) => setSubtitlesFile(file)}
        onPoster={(file) => setPosterFile(file)}
        onVersions={(file) => setVersionsFile(file)}
        onWarning={toggleWarning}
        onStar={toggleStar}
        onFrame={(file) => setCodesFor(shareTargetOf(file))}
        onEmail={boot.site.mailShare ? (file) => setEmailTarget({ kind: 'file', id: file.id, name: displayName(file) }) : undefined}
        onShares={boot.options.shareLinks ? setSharesFile : undefined}
        onPrivate={togglePrivate}
        onConvert={boot.options.clips ? setConvertFile : undefined}
        trash={trashOn}
      />

      <ShareCodesDialog target={codesFor} onClose={() => setCodesFor(null)} zIndex={1550} />
      <EmailShareDialog target={emailTarget} onClose={() => setEmailTarget(null)} zIndex={1550} />
      <TagManagerDialog
        open={tagsOpen}
        onClose={() => setTagsOpen(false)}
        onChanged={(next, change) => {
          setTags(next);
          if (tag === change.from) setTag(change.to || '');
          else reload();
        }}
      />
      <AltTextDialog
        open={altOpen}
        total={stats.missingAlt || 0}
        onClose={(saved) => {
          setAltOpen(false);
          if (!saved) return;
          refreshStats();
          if (altOnly) reload();
        }}
        onSaved={replaceFile}
      />

      <Viewer
        files={files}
        state={viewer}
        frameFor={frameFor}
        onIndexChange={onViewerIndex}
        onClosed={onViewerClosed}
        onDelete={(file) => deleteFiles([file])}
        onHide={onHide}
        hasMore={hasMore}
        onNeedMore={loadMore}
        statsEnabled={boot.options.stats}
        canEdit={canEditImage}
        onImageEdit={(file) => setImageEdit(file)}
        onVersions={(file) => setVersionsFile(file)}
        onClip={boot.options.clips ? (file) => setClipFile(file) : undefined}
        onSubtitles={(file) => setSubtitlesFile(file)}
        onPoster={(file) => setPosterFile(file)}
        onWarning={toggleWarning}
        onStar={toggleStar}
        onCodes={(file) => setCodesFor(shareTargetOf(file))}
        onEmail={boot.site.mailShare ? (file) => setEmailTarget({ kind: 'file', id: file.id, name: displayName(file) }) : undefined}
        onShares={boot.options.shareLinks ? setSharesFile : undefined}
        onPrivate={togglePrivate}
        onConvert={boot.options.clips ? setConvertFile : undefined}
        onChanged={replaceFile}
        reading={reading}
        trash={trashOn}
        paused={
          !!imageEdit ||
          !!versionsFile ||
          !!clipFile ||
          !!subtitlesFile ||
          !!posterFile ||
          !!codesFor ||
          !!emailTarget ||
          !!sharesFile ||
          !!convertFile
        }
        tracksVersion={tracksVersion}
      />

      <PosterDialog file={posterFile} onClose={() => setPosterFile(null)} onSaved={replaceFile} />

      <SharesDialog
        file={sharesFile}
        info={boot.options}
        onClose={() => setSharesFile(null)}
        onChanged={(updated) => {
          replaceFile(updated);
          setSharesFile((current) => (current && current.id === updated.id ? updated : current));
        }}
        onCount={() => setSharesVersion((value) => value + 1)}
      />

      <ConvertDialog file={convertFile} versions={boot.options.versions} onClose={() => setConvertFile(null)} onDone={convertDone} />

      <CollageDialog
        files={collage}
        resized={Boolean(boot.options.transforms)}
        onClose={() => setCollage(null)}
        onFile={(file) => {
          clearSelection();
          enqueue([file]);
        }}
      />

      <PdfDialog
        files={pdf}
        ocr={Boolean(boot.options.ocr)}
        onClose={() => setPdf(null)}
        onDone={(result) => {
          clearSelection();
          reload([result.file.filename]);
          refreshStats();
          toast(t('PDF gespeichert'), {
            variant: 'success',
            action: { label: t('Öffnen'), onClick: () => window.open(result.file.urls.view, '_blank', 'noopener') },
          });
        }}
      />

      <SubtitlesDialog
        file={subtitlesFile}
        onClose={() => {
          setSubtitlesFile(null);
          setTracksVersion((value) => value + 1);
        }}
      />

      <VersionsDialog
        file={versionsFile}
        info={boot.options}
        onClose={() => setVersionsFile(null)}
        onChanged={(updated) => {
          replaceFile(updated);
          refreshStats();
        }}
      />

      <ClipDialog file={clipFile} versions={boot.options.versions} onClose={() => setClipFile(null)} onDone={clipDone} />

      <DuplicatesDialog open={duplicatesOpen} onClose={() => setDuplicatesOpen(false)} onDelete={deleteFiles} />

      <FolderImportDialog
        source={folderSource}
        onClose={() => setFolderSource(null)}
        onDone={(created, failed) => {
          if (failed)
            toast(tn(failed, '1 Datei ließ sich nicht entpacken.', '{count} Dateien ließen sich nicht entpacken.'), { variant: 'error' });
          if (!created.length) return;
          toast(
            created.length === 1
              ? t('Album „{album}“ angelegt, die Dateien werden hochgeladen', { album: created[0].title })
              : tn(
                  created.length,
                  '1 Album angelegt, die Dateien werden hochgeladen',
                  '{count} Alben angelegt, die Dateien werden hochgeladen'
                ),
            {
              variant: 'success',
              duration: 8000,
              action: {
                label: created.length === 1 ? t('Öffnen') : t('Alben'),
                onClick: () => goSection('albums', created.length === 1 ? created[0].id : null),
              },
            }
          );
        }}
      />

      <ImageEditor
        file={imageEdit}
        onClose={() => setImageEdit(null)}
        onSaveCopy={(file) => enqueue([file])}
        onReplaced={(updated) => {
          replaceFile(updated);
          refreshStats();
          toast(t('Bild gespeichert'), { variant: 'success' });
        }}
      />

      <StatsDialog target={statsTarget} onClose={() => setStatsTarget(null)} />

      <UploadOptionsDialog
        open={optionsOpen}
        value={prefs}
        info={boot.options}
        tags={tags}
        albums={albums}
        onClose={() => setOptionsOpen(false)}
        onChange={setPrefs}
      />

      {capture && <ScreenCapture open={captureOpen} onClose={() => setCaptureOpen(false)} onFile={(file) => enqueue([file])} />}
      {voice && <VoiceMemoDialog open={voiceOpen} onClose={() => setVoiceOpen(false)} onFile={(file) => enqueue([file])} />}
      {phoneOn && (
        <PhoneDialog
          open={phoneOpen}
          onClose={() => setPhoneOpen(false)}
          albums={albums}
          initialAlbum={prefs.album}
          onReceived={(names) => {
            reload(names);
            refreshStats();
            toast(tn(names.length, 'Vom Handy angekommen', '{count} Dateien vom Handy angekommen'), { variant: 'success', duration: 2600 });
          }}
        />
      )}

      <TextDialog
        open={textOpen}
        info={boot.options}
        tags={tags}
        initialText={textInitial}
        onClose={() => {
          setTextOpen(false);
          setTextInitial('');
        }}
        onDone={(result) => {
          toast(
            result.sealed
              ? t('Text verschlüsselt gespeichert. Den Schlüssel kennt nur dieser Browser, kopier dir den Link.')
              : t('Text gespeichert'),
            {
              variant: 'success',
              duration: result.sealed ? 9000 : undefined,
              action: result.sealed
                ? { label: t('Link kopieren'), onClick: () => void copyText(result.view) }
                : { label: t('Öffnen'), onClick: () => window.open(result.view, '_blank', 'noopener') },
            }
          );
          reload([result.filename]);
          refreshStats();
          refreshTags();
        }}
      />

      <LinkDialog
        open={linkOpen}
        info={boot.options}
        initialUrl={linkInitial}
        onClose={() => setLinkOpen(false)}
        onCreated={() => setLinksVersion((value) => value + 1)}
      />

      <EditFileDialog
        file={editing}
        info={boot.options}
        tags={tags}
        onClose={() => setEditing(null)}
        onSaved={(updated) => {
          const next = withSavedKey(updated);
          const gone = (scheduledOnly && !next.publishAt) || (altOnly && Boolean(next.alt));
          setFiles((prev) => (gone ? prev.filter((file) => file.id !== next.id) : prev.map((file) => (file.id === next.id ? next : file))));
          refreshTags();
          refreshStats();
          toast(t('Änderungen gespeichert'), { variant: 'success' });
        }}
      />

      <AlbumPickerDialog
        open={!!albumPicker}
        fileIds={albumPicker || []}
        onClose={() => setAlbumPicker(null)}
        onDone={() => {
          if (selecting) clearSelection();
        }}
      />

      <BulkDialog
        action={bulk}
        count={selectedFiles.length}
        tags={tags}
        maxExpiry={boot.options.maxExpiry}
        onClose={() => setBulk(null)}
        onSubmit={(action, extra) => runBulk(action, extra)}
      />

      <UrlUploadDialog
        open={urlOpen}
        onClose={() => setUrlOpen(false)}
        options={toUploadOptions(prefs)}
        onDone={() => {
          toast(t('Datei von der URL hochgeladen'), { variant: 'success' });
          reload();
          refreshStats();
        }}
      />
    </AppShell>
  );
}

export function DashboardPage() {
  const boot = readBoot<DashboardBoot>();
  const routes = useRef<UploadRoutes>({ uploaded: () => {}, folders: () => {}, archive: () => {} });
  const registerRoutes = useCallback((next: UploadRoutes) => {
    routes.current = next;
  }, []);
  return (
    <ConfirmProvider>
      <UploadProvider
        maxBytes={boot.maxUploadBytes}
        rules={boot.uploadRules}
        chunked={boot.options.chunked}
        chunkSize={boot.options.chunkSize}
        albums={boot.options.albums}
        onUploaded={(names, results) => routes.current.uploaded(names, results)}
        onFolders={(contents) => routes.current.folders(contents)}
        onArchive={(file) => routes.current.archive(file)}
      >
        <Dashboard boot={boot} registerRoutes={registerRoutes} />
      </UploadProvider>
    </ConfirmProvider>
  );
}
