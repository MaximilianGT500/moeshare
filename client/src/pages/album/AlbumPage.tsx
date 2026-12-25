import { useCallback, useState, type ReactNode } from 'react';
import { m } from 'motion/react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import AddPhotoAlternateOutlined from '@mui/icons-material/AddPhotoAlternateOutlined';
import ArrowDropDownRounded from '@mui/icons-material/ArrowDropDownRounded';
import RssFeedRounded from '@mui/icons-material/RssFeedRounded';
import SensorsRounded from '@mui/icons-material/SensorsRounded';
import SlideshowRounded from '@mui/icons-material/SlideshowRounded';
import Typography from '@mui/material/Typography';
import CollectionsOutlined from '@mui/icons-material/CollectionsOutlined';
import EditRounded from '@mui/icons-material/EditRounded';
import FolderZipOutlined from '@mui/icons-material/FolderZipOutlined';
import UpdateRounded from '@mui/icons-material/UpdateRounded';
import { readBoot } from '../../lib/boot';
import type { AlbumBoot, AlbumItem, ReactionKey } from '../../lib/types';
import { formatBytes, formatDateTime, relativeMs } from '../../lib/format';
import { meaningfulColor } from '../../lib/color';
import { accentOf, useDesign, withDefaults } from '../../lib/design';
import { t, tn } from '../../lib/i18n';
import { CopyTextButton } from '../../components/CopyButton';
import { Reactions } from '../../components/Reactions';
import { Comments, CommentsCard } from '../../components/Comments';
import { reactAlbum } from '../../lib/api';
import { LockedScreen } from '../../components/LockedScreen';
import { OwnerPage } from '../../components/OwnerPage';
import { PublicGallery, enterFullscreen, viewable } from '../../components/PublicGallery';
import { LiveShow } from '../../components/LiveShow';
import { SubscribeButton, SubscriptionPage } from './Subscribe';
import { UserAvatar } from '../../components/UserAvatar';
import { c, ease, radius } from '../../theme/tokens';

type AlbumData = NonNullable<AlbumBoot['album']>;

export function AlbumPage() {
  const boot = readBoot<AlbumBoot>();
  const [items, setItems] = useState<AlbumItem[]>(boot.items || []);
  const update = useCallback((next: AlbumItem[]) => setItems(next), []);
  if (boot.subscription) return <SubscriptionPage site={boot.site} subscription={boot.subscription} />;
  if (boot.locked || !boot.album) {
    return <LockedScreen site={boot.site} locked={boot.locked ?? { kind: 'album', state: 'locked', slug: '', password: true }} />;
  }
  const design = withDefaults(boot.design);
  const cover = items.find((item) => item.type === 'image' && item.preview)?.preview ?? null;
  const accent = accentOf(design, meaningfulColor(items.find((item) => item.color)?.color), boot.site.seedColor);
  return (
    <OwnerPage site={boot.site} design={design} css={boot.css} accent={accent} cover={cover} page="album" report={boot.report}>
      <AlbumView
        album={boot.album}
        items={items}
        onItems={update}
        subscribe={boot.subscribe || null}
        subscribed={Boolean(boot.subscribed)}
        owner={!!boot.owner}
        dashboard={boot.dashboard || null}
        feed={boot.feed || null}
        reactions={boot.reactions || null}
        comments={Boolean(boot.comments)}
      />
    </OwnerPage>
  );
}

function Meta({ icon, children, title }: { icon: ReactNode; children: ReactNode; title?: string }) {
  return (
    <Box
      component="li"
      title={title}
      sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary', '& svg': { fontSize: 18 } }}
    >
      {icon}
      <Typography variant="body2" component="span" sx={{ color: 'text.primary' }}>
        {children}
      </Typography>
    </Box>
  );
}

function contributorText(names: string[]) {
  if (names.length === 1) return t('mit {name}', { name: names[0] });
  if (names.length === 2) return t('mit {first} und {second}', { first: names[0], second: names[1] });
  return tn(names.length - 2, 'mit {first}, {second} und einer weiteren Person', 'mit {first}, {second} und {count} weiteren', {
    first: names[0],
    second: names[1],
  });
}

function AlbumView({
  album,
  items,
  onItems,
  subscribe,
  subscribed,
  owner,
  dashboard,
  feed,
  reactions,
  comments,
}: {
  album: AlbumData;
  items: AlbumItem[];
  onItems: (items: AlbumItem[]) => void;
  subscribe: { account: boolean; email: boolean } | null;
  subscribed: boolean;
  owner: boolean;
  dashboard: string | null;
  feed: string | null;
  reactions: Record<ReactionKey, number> | null;
  comments: boolean;
}) {
  const { shows, r } = useDesign();
  const [play, setPlay] = useState(0);
  const [live, setLive] = useState(() => new URLSearchParams(window.location.search).get('live') === '1');
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const slides = items.filter(viewable).length;
  const totalBytes = items.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
  const link = album.url || `${window.location.origin}${window.location.pathname}`;

  return (
    <>
      <m.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: ease.emphasizedDecelerate }}
        style={{ padding: '24px 0 28px' }}
      >
        {shows('title') && (
          <Typography
            variant="h3"
            component="h1"
            className="ms-title"
            sx={{
              fontWeight: 800,
              letterSpacing: '-0.02em',
              fontSize: { xs: '2rem', sm: '2.75rem', md: '3.25rem' },
              lineHeight: 1.08,
              maxWidth: '22ch',
            }}
          >
            {album.title}
          </Typography>
        )}
        {album.description && (
          <Typography variant="body1" sx={{ color: 'text.secondary', mt: 1.5, maxWidth: '68ch', whiteSpace: 'pre-line' }}>
            {album.description}
          </Typography>
        )}
        <Box
          component="ul"
          className="ms-meta"
          sx={{ listStyle: 'none', p: 0, m: 0, mt: 2.5, display: 'flex', flexWrap: 'wrap', columnGap: 3, rowGap: 1.25 }}
        >
          {album.owner && shows('owner') && (
            <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <UserAvatar name={album.owner} src={album.avatars?.[album.owner]} size={24} />
              <Typography variant="body2">{album.owner}</Typography>
            </Box>
          )}
          {!!album.contributors?.length && shows('owner') && (
            <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ display: 'flex', '& > *:not(:first-of-type)': { ml: -0.75 }, '& > *': { boxShadow: `0 0 0 2px ${c.surface}` } }}>
                {album.contributors.slice(0, 3).map((name) => (
                  <UserAvatar key={name} name={name} src={album.avatars?.[name]} size={24} />
                ))}
              </Box>
              <Typography variant="body2">{contributorText(album.contributors)}</Typography>
            </Box>
          )}
          <Meta icon={<CollectionsOutlined />}>
            {tn(items.length, '1 Datei', '{count} Dateien')}
            {totalBytes > 0 && shows('size') ? `, ${formatBytes(totalBytes)}` : ''}
          </Meta>
          {shows('date') && (
            <Meta icon={<UpdateRounded />} title={formatDateTime(new Date(album.updatedAt))}>
              {t('aktualisiert {when}', { when: relativeMs(album.updatedAt) })}
            </Meta>
          )}
        </Box>
        <Box className="ms-actions" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 2.5 }}>
          {shows('copy') && (
            <CopyTextButton value={link} variant="contained" message={t('Link kopiert')} sx={{ borderRadius: `${r(radius.full)}px` }}>
              {t('Link kopieren')}
            </CopyTextButton>
          )}
          {album.contribute && (
            <Button
              variant="contained"
              color="secondary"
              startIcon={<AddPhotoAlternateOutlined />}
              href={album.contribute}
              sx={{ borderRadius: `${r(radius.full)}px` }}
            >
              {t('Dateien hinzufügen')}
            </Button>
          )}
          {(slides > 1 || album.contribute || owner) && (
            <>
              <Button
                variant="tonal"
                startIcon={<SlideshowRounded />}
                endIcon={<ArrowDropDownRounded />}
                aria-haspopup="menu"
                aria-expanded={Boolean(anchor)}
                onClick={(event) => setAnchor(event.currentTarget)}
                sx={{ borderRadius: `${r(radius.full)}px` }}
              >
                {t('Diashow')}
              </Button>
              <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
                <MenuItem
                  disabled={slides < 2}
                  onClick={() => {
                    setAnchor(null);
                    enterFullscreen();
                    setPlay((count) => count + 1);
                  }}
                >
                  <ListItemIcon>
                    <SlideshowRounded />
                  </ListItemIcon>
                  <ListItemText primary={t('Abspielen')} secondary={t('Alle Bilder der Reihe nach')} />
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    setAnchor(null);
                    enterFullscreen();
                    setLive(true);
                  }}
                >
                  <ListItemIcon>
                    <SensorsRounded />
                  </ListItemIcon>
                  <ListItemText primary={t('Live')} secondary={t('Neue Bilder erscheinen sofort, ideal für Feiern')} />
                </MenuItem>
              </Menu>
            </>
          )}
          {subscribe && (
            <SubscribeButton code={album.code} title={album.title} ways={subscribe} initial={subscribed} rounded={`${r(radius.full)}px`} />
          )}
          {album.zip && shows('download') && (
            <Button
              variant="tonal"
              startIcon={<FolderZipOutlined />}
              href={`/a/${encodeURIComponent(album.code)}/zip`}
              sx={{ borderRadius: `${r(radius.full)}px` }}
            >
              {t('Alle als ZIP')}
            </Button>
          )}
          {(owner || dashboard) && (
            <Button
              variant="outlined"
              startIcon={<EditRounded />}
              href={dashboard || '/dashboard#alben'}
              sx={{ borderRadius: `${r(radius.full)}px` }}
            >
              {t('Im Dashboard bearbeiten')}
            </Button>
          )}
          {feed && (
            <Tooltip title={t('RSS-Feed abonnieren')}>
              <IconButton component="a" href={feed} aria-label={t('RSS-Feed')} sx={{ color: 'text.secondary' }}>
                <RssFeedRounded />
              </IconButton>
            </Tooltip>
          )}
        </Box>
        {reactions && shows('reactions') && (
          <Box sx={{ mt: 2.5 }}>
            <Reactions id={`a:${album.code}`} counts={reactions} send={(key) => reactAlbum(album.code, key)} />
          </Box>
        )}
      </m.section>

      <PublicGallery items={items} play={play} layout={album.layout || 'rows'} />
      {live && (
        <LiveShow
          code={album.code}
          title={album.title}
          initial={items}
          contribute={album.contribute || null}
          onItems={onItems}
          onClose={() => setLive(false)}
        />
      )}

      {!items.length && (
        <Box sx={{ textAlign: 'center', py: 10, color: 'text.secondary' }}>
          <CollectionsOutlined sx={{ fontSize: 48, opacity: 0.6 }} />
          <Typography variant="h6" sx={{ mt: 1.5, color: 'text.primary' }}>
            {t('Dieses Album ist noch leer.')}
          </Typography>
          {owner && (
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              {t('Füge im Dashboard Dateien hinzu, dann erscheinen sie hier.')}
            </Typography>
          )}
        </Box>
      )}

      {comments && shows('comments') && (
        <Box sx={{ maxWidth: 760, mx: 'auto', mt: { xs: 5, md: 7 } }}>
          <CommentsCard sx={{ borderRadius: `${r(radius.xl)}px` }}>
            <Comments base={`/a/${encodeURIComponent(album.code)}`} />
          </CommentsCard>
        </Box>
      )}
    </>
  );
}
