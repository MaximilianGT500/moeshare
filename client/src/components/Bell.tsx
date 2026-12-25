import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { m, useAnimationControls, useReducedMotion } from 'motion/react';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Popover from '@mui/material/Popover';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import NotificationsNoneRounded from '@mui/icons-material/NotificationsNoneRounded';
import NotificationsRounded from '@mui/icons-material/NotificationsRounded';
import AddReactionOutlined from '@mui/icons-material/AddReactionOutlined';
import ChatBubbleOutlineRounded from '@mui/icons-material/ChatBubbleOutlineRounded';
import CloseRounded from '@mui/icons-material/CloseRounded';
import DataUsageRounded from '@mui/icons-material/DataUsageRounded';
import DnsOutlined from '@mui/icons-material/DnsOutlined';
import FlagOutlined from '@mui/icons-material/FlagOutlined';
import HistoryRounded from '@mui/icons-material/HistoryRounded';
import MoveToInboxRounded from '@mui/icons-material/MoveToInboxRounded';
import PersonAddAlt1Outlined from '@mui/icons-material/PersonAddAlt1Outlined';
import PhotoAlbumOutlined from '@mui/icons-material/PhotoAlbumOutlined';
import ShieldOutlined from '@mui/icons-material/ShieldOutlined';
import TaskAltRounded from '@mui/icons-material/TaskAltRounded';
import TimerOutlined from '@mui/icons-material/TimerOutlined';
import type { BellItem } from '../lib/types';
import { errorMessage, fetchNotifications, fetchUnread, markNotifications, removeNotifications } from '../lib/api';
import { formatDateTime, relativeMs } from '../lib/format';
import { mix } from '../lib/color';
import { t, tn } from '../lib/i18n';
import { useToast } from './Toaster';
import { c, radius } from '../theme/tokens';

const POLL_MS = 60 * 1000;

const ICONS: Record<string, ReactNode> = {
  requests: <MoveToInboxRounded />,
  reactions: <AddReactionOutlined />,
  comments: <ChatBubbleOutlineRounded />,
  jobs: <TaskAltRounded />,
  albums: <PhotoAlbumOutlined />,
  security: <ShieldOutlined />,
  system: <DnsOutlined />,
  quota: <DataUsageRounded />,
  reports: <FlagOutlined />,
  users: <PersonAddAlt1Outlined />,
  expiring: <TimerOutlined />,
  retention: <TimerOutlined />,
  memories: <HistoryRounded />,
};

export interface BellState {
  unread: number;
  anchor: HTMLElement | null;
  open: (anchor: HTMLElement) => void;
  close: () => void;
  setUnread: (count: number) => void;
}

export function useBell(): BellState {
  const [unread, setUnread] = useState(0);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      fetchUnread()
        .then((result) => alive && setUnread(result.unread))
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  const open = useCallback((target: HTMLElement) => setAnchor(target), []);
  const close = useCallback(() => setAnchor(null), []);
  return { unread, anchor, open, close, setUnread };
}

export function BellButton({ bell, size = 'medium' }: { bell: BellState; size?: 'small' | 'medium' }) {
  const controls = useAnimationControls();
  const still = useReducedMotion();
  const before = useRef(0);
  useEffect(() => {
    if (bell.unread > before.current && !still) {
      void controls.start({ rotate: [0, -14, 12, -8, 6, 0], transition: { duration: 0.7 } });
    }
    before.current = bell.unread;
  }, [bell.unread, controls, still]);

  const label = bell.unread ? tn(bell.unread, 'Neuigkeiten, eine ungelesen', 'Neuigkeiten, {count} ungelesen') : t('Neuigkeiten');
  return (
    <Tooltip title={t('Neuigkeiten')} placement={size === 'small' ? 'bottom' : 'right'}>
      <IconButton aria-label={label} aria-haspopup="dialog" onClick={(event) => bell.open(event.currentTarget)}>
        <Badge badgeContent={bell.unread} max={99} color="primary" overlap="circular">
          <m.span animate={controls} style={{ display: 'flex', transformOrigin: '50% 10%' }}>
            {bell.unread ? <NotificationsRounded /> : <NotificationsNoneRounded />}
          </m.span>
        </Badge>
      </IconButton>
    </Tooltip>
  );
}

function Entry({ item, onRemove }: { item: BellItem; onRemove: () => void }) {
  const body = (
    <>
      <Box
        aria-hidden
        sx={{
          width: 40,
          height: 40,
          flexShrink: 0,
          borderRadius: `${radius.tile}px`,
          display: 'grid',
          placeItems: 'center',
          bgcolor: item.read ? c.surfaceContainerHighest : c.primaryContainer,
          color: item.read ? c.onSurfaceVariant : c.onPrimaryContainer,
          '& svg': { fontSize: 21 },
        }}
      >
        {ICONS[item.category] || <NotificationsNoneRounded />}
      </Box>
      <Box sx={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
        <Typography variant="body2" sx={{ fontWeight: item.read ? 600 : 800, overflowWrap: 'anywhere' }}>
          {item.title}
        </Typography>
        {item.body && (
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              overflowWrap: 'anywhere',
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {item.body}
          </Typography>
        )}
        <Typography variant="caption" sx={{ color: 'text.secondary' }} title={formatDateTime(new Date(item.createdAt))}>
          {relativeMs(item.createdAt)}
        </Typography>
      </Box>
    </>
  );
  const row = { display: 'flex', alignItems: 'flex-start', gap: 1.5, width: '100%', p: 1.25, pr: 5, borderRadius: `${radius.md}px` };
  return (
    <Box component="li" sx={{ position: 'relative', listStyle: 'none' }}>
      {item.url ? (
        <ButtonBase
          component="a"
          href={item.url}
          nativeButton={false}
          sx={{ ...row, '&:hover, &:focus-visible': { bgcolor: mix(c.primary, 8) } }}
        >
          {body}
        </ButtonBase>
      ) : (
        <Box sx={row}>{body}</Box>
      )}
      <IconButton
        size="small"
        aria-label={t('„{title}“ entfernen', { title: item.title })}
        onClick={onRemove}
        sx={{ position: 'absolute', top: 8, right: 6 }}
      >
        <CloseRounded sx={{ fontSize: 18 }} />
      </IconButton>
    </Box>
  );
}

export function BellPanel({ bell }: { bell: BellState }) {
  const toast = useToast();
  const [items, setItems] = useState<BellItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const open = Boolean(bell.anchor);
  const beside = Boolean(bell.anchor && bell.anchor.getBoundingClientRect().left < 120);
  const { setUnread } = bell;

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setItems(null);
    fetchNotifications()
      .then((result) => {
        if (!alive) return;
        setItems(result.items);
        setMore(result.more);
        const fresh = result.items.filter((item) => !item.read).map((item) => item.id);
        if (!fresh.length) return setUnread(result.unread);
        return markNotifications(fresh).then((answer) => alive && setUnread(answer.unread));
      })
      .catch((failure) => {
        if (!alive) return;
        setItems([]);
        toast(errorMessage(failure), { variant: 'error' });
      });
    return () => {
      alive = false;
    };
  }, [open, setUnread, toast]);

  const older = async () => {
    const last = items && items[items.length - 1];
    if (!last) return;
    setBusy(true);
    try {
      const result = await fetchNotifications(last.id);
      setItems((current) => [...(current || []), ...result.items]);
      setMore(result.more);
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id?: number) => {
    const before = items;
    setItems((current) => (id ? (current || []).filter((item) => item.id !== id) : []));
    if (!id) setMore(false);
    try {
      const result = await removeNotifications(id);
      setUnread(result.unread);
    } catch (failure) {
      setItems(before);
      toast(errorMessage(failure), { variant: 'error' });
    }
  };

  return (
    <Popover
      open={open}
      anchorEl={bell.anchor}
      onClose={bell.close}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={beside ? { vertical: 'bottom', horizontal: -8 } : { vertical: 'top', horizontal: 'right' }}
      slotProps={{
        paper: {
          role: 'dialog',
          'aria-label': t('Neuigkeiten'),
          sx: {
            width: 'min(400px, calc(100vw - 24px))',
            maxHeight: 'min(620px, calc(100dvh - 32px))',
            display: 'flex',
            flexDirection: 'column',
            borderRadius: `${radius.lg}px`,
          },
        },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 2.5, pr: 1.5, pt: 1.5, pb: 1 }}>
        <Typography variant="h6" component="h2" sx={{ flex: 1 }}>
          {t('Neuigkeiten')}
        </Typography>
        {items && items.length > 0 && (
          <Button size="small" onClick={() => void remove()}>
            {t('Alle entfernen')}
          </Button>
        )}
      </Box>
      <Box sx={{ overflow: 'auto', px: 1, pb: 1 }}>
        {!items ? (
          <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
            <CircularProgress size={26} />
          </Box>
        ) : items.length === 0 ? (
          <Box sx={{ px: 3, pt: 3, pb: 5, textAlign: 'center' }}>
            <NotificationsNoneRounded sx={{ fontSize: 44, color: c.onSurfaceVariant }} />
            <Typography variant="subtitle1" sx={{ mt: 1, fontWeight: 700 }}>
              {t('Nichts Neues')}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
              {t('Hier erscheinen Kommentare, eingegangene Dateien, fertige Aufgaben und neue Bilder in abonnierten Alben.')}
            </Typography>
          </Box>
        ) : (
          <Box component="ul" sx={{ m: 0, p: 0, display: 'grid', gap: 0.25 }}>
            {items.map((item) => (
              <Entry key={item.id} item={item} onRemove={() => void remove(item.id)} />
            ))}
          </Box>
        )}
        {more && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 1 }}>
            <Button size="small" onClick={older} disabled={busy}>
              {t('Ältere zeigen')}
            </Button>
          </Box>
        )}
      </Box>
      <Box sx={{ borderTop: `1px solid ${c.outlineVariant}`, px: 2, py: 1 }}>
        <Button size="small" href="/account#einstellungen">
          {t('Benachrichtigungen einstellen')}
        </Button>
      </Box>
    </Popover>
  );
}
