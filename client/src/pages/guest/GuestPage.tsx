import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, m } from 'motion/react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import CloseRounded from '@mui/icons-material/CloseRounded';
import CloudUploadRounded from '@mui/icons-material/CloudUploadRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import ErrorOutlineRounded from '@mui/icons-material/ErrorOutlineRounded';
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import { readBoot } from '../../lib/boot';
import type { GuestBoot, GuestFile, GuestInfo, SiteInfo } from '../../lib/types';
import { errorMessage, removeGuestFile, uploadAsGuest } from '../../lib/api';
import { formatBytes, formatDateTime, formatNumber, relativeMs } from '../../lib/format';
import { mix } from '../../lib/color';
import { t, tn } from '../../lib/i18n';
import { AmbientBackdrop } from '../../components/Ambient';
import { BrandMark } from '../../components/BrandMark';
import { CopyIconButton } from '../../components/CopyButton';
import { SiteFooter } from '../../components/SiteFooter';
import { ThemeToggleButton } from '../../components/ThemeToggle';
import { expiryAfter } from '../../components/ShareOptions';
import { fileIcon } from '../../components/FileIcons';
import { c, css, ease, elevation, fonts, radius } from '../../theme/tokens';

interface Item {
  id: number;
  file: File;
  state: 'waiting' | 'uploading' | 'done' | 'error' | 'removed';
  progress: number;
  error: string;
  result: GuestFile | null;
}

const STORE = 'ms-guest-files';

interface Kept extends GuestFile {
  at: number;
}

function readKept(): Kept[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(STORE) || '[]') as Kept[];
    return Array.isArray(list)
      ? list.filter((entry) => entry && entry.view && (!entry.expiresAt || entry.expiresAt > Date.now())).slice(0, 30)
      : [];
  } catch {
    return [];
  }
}

function writeKept(list: Kept[]) {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(list.slice(0, 30)));
  } catch {}
}

const tokenOf = (url: string) => decodeURIComponent(url.split('/').pop() || '');
const ACCEPT: Record<GuestInfo['types'], string | undefined> = { images: 'image/*', media: 'image/*,video/*,audio/*', any: undefined };

function Frame({ site, children, narrow = false }: { site: SiteInfo; children: ReactNode; narrow?: boolean }) {
  return (
    <Box sx={{ position: 'relative', minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <AmbientBackdrop src={site.favicon || null} color={c.primary} strength={0.45} />
      <Box
        component="header"
        sx={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 1.5, px: { xs: 2, md: 3 }, height: 64 }}
      >
        <Box
          component="a"
          href="/"
          sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flex: 1, minWidth: 0, color: 'inherit', textDecoration: 'none' }}
        >
          <BrandMark src={site.favicon} title={site.title} size={34} />
          <Typography variant="subtitle1" sx={{ fontWeight: 800 }} noWrap>
            {site.title}
          </Typography>
        </Box>
        <ThemeToggleButton />
      </Box>
      <Box component="main" sx={{ position: 'relative', zIndex: 1, flex: 1, px: 2, pt: { xs: 1, sm: 5 }, pb: 6 }}>
        <Box sx={{ maxWidth: narrow ? 460 : 680, mx: 'auto' }}>{children}</Box>
      </Box>
      <SiteFooter site={site} sx={{ position: 'relative', zIndex: 1, px: 2, pb: 3 }} />
    </Box>
  );
}

const card = {
  p: { xs: 2.5, sm: 3.5 },
  borderRadius: `${radius.xl}px`,
  bgcolor: mix(c.surfaceContainerLow, 90),
  border: `1px solid ${mix(c.outlineVariant, 60)}`,
  boxShadow: elevation[1],
};

function Removal({ site, removal }: { site: SiteInfo; removal: NonNullable<GuestBoot['removal']> }) {
  const [state, setState] = useState<'ask' | 'busy' | 'gone'>('ask');
  const [error, setError] = useState('');
  const remove = async () => {
    setState('busy');
    setError('');
    try {
      await removeGuestFile(removal.token);
      writeKept(readKept().filter((entry) => tokenOf(entry.remove) !== removal.token));
      setState('gone');
    } catch (failure) {
      setError(errorMessage(failure));
      setState('ask');
    }
  };
  return (
    <Frame site={site} narrow>
      <Box sx={{ ...card, textAlign: 'center' }}>
        <Box
          aria-hidden
          sx={{
            width: 68,
            height: 68,
            mx: 'auto',
            borderRadius: '22px',
            display: 'grid',
            placeItems: 'center',
            bgcolor: state === 'gone' ? c.primaryContainer : c.errorContainer,
            color: state === 'gone' ? c.onPrimaryContainer : c.onErrorContainer,
            '& svg': { fontSize: 34 },
          }}
        >
          {state === 'gone' ? <CheckCircleRounded /> : <DeleteOutlineRounded />}
        </Box>
        <Typography variant="h5" component="h1" sx={{ mt: 2 }} aria-live="polite">
          {state === 'gone' ? t('Die Datei ist gelöscht') : t('Datei löschen?')}
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1, mb: 2.5, overflowWrap: 'anywhere' }}>
          {state === 'gone'
            ? t('Der Link führt ab jetzt ins Leere.')
            : t('„{name}“ von {when} ist danach für alle weg.', { name: removal.name, when: formatDateTime(new Date(removal.createdAt)) })}
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mb: 2, textAlign: 'left' }}>
            {error}
          </Alert>
        )}
        {state === 'gone' ? (
          <Button href="/gast" variant="tonal">
            {t('Neue Datei hochladen')}
          </Button>
        ) : (
          <Button
            variant="contained"
            color="error"
            disabled={state === 'busy'}
            onClick={remove}
            startIcon={state === 'busy' ? <CircularProgress size={16} color="inherit" /> : <DeleteOutlineRounded />}
          >
            {t('Endgültig löschen')}
          </Button>
        )}
      </Box>
    </Frame>
  );
}

function ResultRow({ file, onRemove }: { file: GuestFile; onRemove: () => void }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.25 }}>
      <Box
        sx={{
          width: 52,
          height: 52,
          flexShrink: 0,
          borderRadius: `${radius.tile}px`,
          overflow: 'hidden',
          display: 'grid',
          placeItems: 'center',
          bgcolor: c.surfaceContainerHighest,
          color: c.onSurfaceVariant,
        }}
      >
        {file.type === 'image' ? (
          <Box component="img" src={file.preview} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        ) : (
          fileIcon(file.name, file.type)
        )}
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" noWrap sx={{ fontWeight: 700 }}>
          {file.name}
        </Typography>
        <Link
          href={file.view}
          target="_blank"
          rel="noopener"
          noWrap
          sx={{ display: 'block', fontFamily: fonts.mono, fontSize: '0.8125rem' }}
        >
          {file.view.replace(/^https?:\/\//, '')}
        </Link>
        {file.expiresAt && (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {t('wird gelöscht {when}', { when: relativeMs(file.expiresAt) })}
          </Typography>
        )}
      </Box>
      <CopyIconButton value={file.view} message={t('Link kopiert')} label={t('Link kopieren')} />
      <Tooltip title={t('Öffnen')}>
        <IconButton
          href={file.view}
          target="_blank"
          rel="noopener"
          aria-label={t('Öffnen')}
          sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
        >
          <OpenInNewRounded fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title={t('Löschen')}>
        <IconButton aria-label={t('{name} löschen', { name: file.name })} onClick={onRemove}>
          <DeleteOutlineRounded fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}

export function GuestPage() {
  const boot = readBoot<GuestBoot>();
  if (boot.removal) return <Removal site={boot.site} removal={boot.removal} />;
  if (!boot.guest) return null;
  return <Uploader site={boot.site} guest={boot.guest} user={boot.user || null} />;
}

function Uploader({ site, guest, user }: { site: SiteInfo; guest: GuestInfo; user: { username: string } | null }) {
  const [queue, setQueue] = useState<Item[]>([]);
  const [kept, setKept] = useState<Kept[]>(readKept);
  const [over, setOver] = useState(false);
  const queueRef = useRef<Item[]>([]);
  const counter = useRef(0);
  const running = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  queueRef.current = queue;

  const patch = (id: number, next: Partial<Item>) => {
    queueRef.current = queueRef.current.map((item) => (item.id === id ? { ...item, ...next } : item));
    setQueue(queueRef.current);
  };

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (;;) {
        const next = queueRef.current.find((item) => item.state === 'waiting');
        if (!next) break;
        patch(next.id, { state: 'uploading', progress: 0 });
        try {
          const result = await uploadAsGuest(next.file, (progress) => patch(next.id, { progress })).promise;
          queueRef.current = queueRef.current.filter((item) => item.id !== next.id);
          setQueue(queueRef.current);
          setKept((current) => {
            const list = [{ ...result, at: Date.now() }, ...current];
            writeKept(list);
            return list;
          });
        } catch (failure) {
          patch(next.id, { state: 'error', error: errorMessage(failure) });
        }
      }
    } finally {
      running.current = false;
    }
  }, []);

  const add = useCallback(
    (files: FileList | File[]) => {
      const items: Item[] = Array.from(files).map((file) => {
        counter.current += 1;
        const large = file.size > guest.maxFileBytes;
        return {
          id: counter.current,
          file,
          state: large ? 'error' : 'waiting',
          progress: 0,
          error: large ? t('Größer als {size}.', { size: formatBytes(guest.maxFileBytes) }) : '',
          result: null,
        };
      });
      queueRef.current = [...queueRef.current, ...items];
      setQueue(queueRef.current);
      window.setTimeout(run, 0);
    },
    [guest.maxFileBytes, run]
  );

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files || []);
      if (files.length) add(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [add]);

  const remove = async (file: Kept) => {
    try {
      await removeGuestFile(tokenOf(file.remove));
    } catch {}
    setKept((current) => {
      const list = current.filter((entry) => entry.view !== file.view);
      writeKept(list);
      return list;
    });
  };

  const rules = [
    guest.types === 'images' ? t('nur Bilder') : guest.types === 'media' ? t('Bilder, Videos und Audio') : t('alle Dateien'),
    t('bis {size}', { size: formatBytes(guest.maxFileBytes) }),
    t('gelöscht nach {time}', { time: expiryAfter(guest.expiry) }),
  ];

  return (
    <Frame site={site}>
      <Box sx={card}>
        <Typography variant="h4" component="h1" sx={{ fontSize: { xs: '1.75rem', sm: '2.25rem' }, fontWeight: 800 }}>
          {t('Hochladen ohne Konto')}
        </Typography>
        <Typography variant="body1" sx={{ mt: 1, color: 'text.secondary' }}>
          {t('Datei auswählen, Link bekommen, weitergeben. Wer den Link hat, kann die Datei sehen.')}
        </Typography>
        <Box
          component="button"
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            if (event.dataTransfer.files.length) add(event.dataTransfer.files);
          }}
          sx={{
            mt: 3,
            width: '100%',
            minHeight: { xs: 180, sm: 220 },
            display: 'grid',
            placeItems: 'center',
            alignContent: 'center',
            gap: 1,
            p: 3,
            border: `2px dashed ${over ? c.primary : c.outline}`,
            borderRadius: `${radius.lg}px`,
            bgcolor: over ? mix(c.primary, 14) : mix(c.surfaceContainerHighest, 55),
            color: c.onSurface,
            font: 'inherit',
            cursor: 'pointer',
            transition: `background-color 180ms ${css.standard}, border-color 180ms ${css.standard}`,
            '&:hover': { bgcolor: mix(c.primary, 9) },
            '&:focus-visible': { outline: `3px solid ${c.primary}`, outlineOffset: 3 },
          }}
        >
          <CloudUploadRounded sx={{ fontSize: 48, color: c.primary }} />
          <Typography component="span" sx={{ fontWeight: 800, fontSize: '1.125rem' }}>
            {t('Dateien auswählen')}
          </Typography>
          <Typography component="span" variant="body2" sx={{ color: 'text.secondary' }}>
            {t('oder hierher ziehen und einfügen')}
          </Typography>
        </Box>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={ACCEPT[guest.types]}
          onChange={(event) => {
            if (event.target.files?.length) add(event.target.files);
            event.target.value = '';
          }}
        />
        <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: 1.25, textAlign: 'center' }}>
          {rules.join(', ')}
        </Typography>

        {queue.length > 0 && (
          <Box component="ul" sx={{ m: 0, mt: 2, p: 0 }} aria-live="polite">
            <AnimatePresence initial={false}>
              {queue.map((item) => (
                <m.li
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: ease.emphasizedDecelerate }}
                  style={{ listStyle: 'none' }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1 }}>
                    <Box sx={{ display: 'flex', color: item.state === 'error' ? c.error : c.primary }}>
                      {item.state === 'error' ? (
                        <ErrorOutlineRounded />
                      ) : (
                        <CircularProgress size={22} variant="determinate" value={Math.max(4, item.progress * 100)} />
                      )}
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                        {item.file.name}
                      </Typography>
                      {item.state === 'error' ? (
                        <Typography variant="caption" sx={{ color: c.error }}>
                          {item.error}
                        </Typography>
                      ) : (
                        <LinearProgress variant="determinate" value={item.progress * 100} sx={{ mt: 0.75, height: 4, borderRadius: 999 }} />
                      )}
                    </Box>
                    {item.state === 'error' && (
                      <IconButton
                        size="small"
                        aria-label={t('Entfernen')}
                        onClick={() => {
                          queueRef.current = queueRef.current.filter((entry) => entry.id !== item.id);
                          setQueue(queueRef.current);
                        }}
                      >
                        <CloseRounded fontSize="small" />
                      </IconButton>
                    )}
                  </Box>
                </m.li>
              ))}
            </AnimatePresence>
          </Box>
        )}
      </Box>

      {kept.length > 0 && (
        <Box component="section" aria-labelledby="guest-files" sx={{ ...card, mt: 2 }}>
          <Typography id="guest-files" variant="h6" component="h2">
            {tn(kept.length, 'Deine Datei', 'Deine {count} Dateien')}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('Die Liste steht nur in diesem Browser.')}
          </Typography>
          <Box sx={{ mt: 1, '& > * + *': { borderTop: `1px solid ${mix(c.outlineVariant, 60)}` } }}>
            {kept.map((file) => (
              <ResultRow key={file.view} file={file} onRemove={() => void remove(file)} />
            ))}
          </Box>
        </Box>
      )}

      <Typography variant="body2" sx={{ color: 'text.secondary', mt: 3, textAlign: 'center' }}>
        {user
          ? t('Du bist als {name} angemeldet. In deinem Dashboard behältst du Dateien, solange du willst.', { name: user.username })
          : t('Höchstens {count} Dateien am Tag. Mit einem Konto behältst du sie, solange du willst.', {
              count: formatNumber(guest.perDay),
            })}{' '}
        <Link href={user ? '/dashboard' : '/login'}>{user ? t('Zum Dashboard') : t('Anmelden')}</Link>
      </Typography>
    </Frame>
  );
}
