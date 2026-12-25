import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import NotificationAddOutlined from '@mui/icons-material/NotificationAddOutlined';
import NotificationsActiveRounded from '@mui/icons-material/NotificationsActiveRounded';
import NotificationsOffOutlined from '@mui/icons-material/NotificationsOffOutlined';
import type { AlbumSubscription, SiteInfo } from '../../lib/types';
import { ApiError, answerSubscription, errorMessage, subscribeAlbum, unsubscribeAlbum } from '../../lib/api';
import { rich, t } from '../../lib/i18n';
import { mix } from '../../lib/color';
import { AmbientBackdrop } from '../../components/Ambient';
import { BrandMark } from '../../components/BrandMark';
import { SiteFooter } from '../../components/SiteFooter';
import { ThemeToggleButton } from '../../components/ThemeToggle';
import { useToast } from '../../components/Toaster';
import { GrowTransition } from '../../components/transitions';
import { c, elevation, radius } from '../../theme/tokens';

export function SubscribeButton({
  code,
  title,
  ways,
  initial,
  rounded,
}: {
  code: string;
  title: string;
  ways: { account: boolean; email: boolean };
  initial: boolean;
  rounded: string;
}) {
  const toast = useToast();
  const [subscribed, setSubscribed] = useState(initial);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const signIn = `/login?next=${encodeURIComponent(window.location.pathname)}`;

  const toggle = async () => {
    if (!ways.account) {
      setSent(false);
      setError('');
      setOpen(true);
      return;
    }
    setBusy(true);
    try {
      const result = subscribed ? await unsubscribeAlbum(code) : await subscribeAlbum(code);
      setSubscribed(result.subscribed);
      toast(result.subscribed ? t('Du bekommst Bescheid, wenn etwas Neues dazukommt') : t('Abo beendet'), { variant: 'success' });
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      await subscribeAlbum(code, email.trim());
      setSent(true);
    } catch (failure) {
      if (failure instanceof ApiError && failure.field === 'email') setError(failure.message);
      else toast(errorMessage(failure), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="outlined"
        startIcon={subscribed ? <NotificationsActiveRounded /> : <NotificationAddOutlined />}
        onClick={toggle}
        disabled={busy && !open}
        aria-pressed={ways.account ? subscribed : undefined}
        sx={{ borderRadius: rounded }}
      >
        {subscribed ? t('Abonniert') : t('Abonnieren')}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        maxWidth="xs"
        fullWidth
        slots={{ transition: GrowTransition }}
        aria-labelledby="subscribe-title"
      >
        <DialogTitle id="subscribe-title">{t('Bescheid bekommen')}</DialogTitle>
        <DialogContent>
          {sent ? (
            <Alert severity="success">{t('Schau in dein Postfach. Sobald du den Link darin bestätigst, geht es los.')}</Alert>
          ) : (
            <Box
              component="form"
              id="subscribe-form"
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
              sx={{ display: 'grid', gap: 2 }}
            >
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {ways.email
                  ? t('Wir schreiben dir, wenn im Album „{title}“ neue Dateien liegen. Abbestellen geht mit einem Klick.', { title })
                  : t('Melde dich an, dann sagt dir die Glocke Bescheid, wenn im Album „{title}“ neue Dateien liegen.', { title })}
              </Typography>
              {ways.email && (
                <TextField
                  autoFocus
                  type="email"
                  label={t('E-Mail-Adresse')}
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setError('');
                  }}
                  error={Boolean(error)}
                  helperText={error || ' '}
                  autoComplete="email"
                  fullWidth
                />
              )}
              {ways.email && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {rich('Hast du hier ein Konto? {link}, dann reicht ein Klick.', {
                    link: <Link href={signIn}>{t('Melde dich an')}</Link>,
                  })}
                </Typography>
              )}
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setOpen(false)}>{sent ? t('Schließen') : t('Abbrechen')}</Button>
          {!sent &&
            (ways.email ? (
              <Button
                type="submit"
                form="subscribe-form"
                variant="contained"
                disabled={busy || !email.trim()}
                startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
              >
                {t('Abonnieren')}
              </Button>
            ) : (
              <Button variant="contained" href={signIn}>
                {t('Anmelden')}
              </Button>
            ))}
        </DialogActions>
      </Dialog>
    </>
  );
}

export function SubscriptionPage({ site, subscription }: { site: SiteInfo; subscription: AlbumSubscription }) {
  const toast = useToast();
  const [state, setState] = useState<'open' | 'on' | 'off'>(subscription.confirmed ? 'on' : 'open');
  const [busy, setBusy] = useState(false);

  const answer = async (action: 'confirm' | 'remove') => {
    setBusy(true);
    try {
      await answerSubscription(subscription.code, subscription.token, action);
      setState(action === 'confirm' ? 'on' : 'off');
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const copy = {
    open: {
      title: t('Album abonnieren?'),
      text: t('Bestätige, dann bekommst du eine E-Mail, sobald im Album „{title}“ neue Dateien liegen.', { title: subscription.title }),
    },
    on: {
      title: t('Du bekommst Bescheid'),
      text: t('Wir schreiben dir, wenn im Album „{title}“ neue Dateien liegen.', { title: subscription.title }),
    },
    off: {
      title: t('Abo beendet'),
      text: t('Zum Album „{title}“ kommt keine Post mehr.', { title: subscription.title }),
    },
  }[state];

  return (
    <Box sx={{ position: 'relative', minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <AmbientBackdrop src={null} color={c.primary} />
      <Box
        component="header"
        sx={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 1.5, px: { xs: 2, md: 3 }, height: 64 }}
      >
        <BrandMark src={site.favicon} title={site.title} size={34} />
        <Typography variant="subtitle1" sx={{ fontWeight: 800, flex: 1 }} noWrap>
          {site.title}
        </Typography>
        <ThemeToggleButton />
      </Box>
      <Box component="main" sx={{ position: 'relative', zIndex: 1, flex: 1, display: 'grid', placeItems: 'center', px: 2, py: 4 }}>
        <Box
          sx={{
            width: 'min(460px, 100%)',
            p: { xs: 3, sm: 4 },
            borderRadius: `${radius.xl}px`,
            bgcolor: mix(c.surfaceContainerLow, 88),
            backdropFilter: 'blur(24px) saturate(1.2)',
            boxShadow: elevation[3],
            textAlign: 'center',
          }}
        >
          <Box
            sx={{
              width: 72,
              height: 72,
              mx: 'auto',
              borderRadius: '24px',
              display: 'grid',
              placeItems: 'center',
              bgcolor: c.primaryContainer,
              color: c.onPrimaryContainer,
              '& svg': { fontSize: 36 },
            }}
          >
            {state === 'on' ? <NotificationsActiveRounded /> : state === 'off' ? <NotificationsOffOutlined /> : <NotificationAddOutlined />}
          </Box>
          <Typography variant="h5" component="h1" sx={{ mt: 2.5 }} aria-live="polite">
            {copy.title}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1, mb: 3 }}>
            {copy.text}
          </Typography>
          <Box sx={{ display: 'grid', gap: 1 }}>
            {state === 'open' && (
              <Button variant="contained" size="large" disabled={busy} onClick={() => void answer('confirm')}>
                {t('Abo bestätigen')}
              </Button>
            )}
            {state !== 'off' && (
              <Button disabled={busy} onClick={() => void answer('remove')}>
                {state === 'on' ? t('Abo beenden') : t('Doch nicht')}
              </Button>
            )}
            <Button href={`/a/${encodeURIComponent(subscription.code)}`} variant={state === 'open' ? 'text' : 'tonal'}>
              {t('Zum Album')}
            </Button>
          </Box>
        </Box>
      </Box>
      <SiteFooter site={site} sx={{ position: 'relative', zIndex: 1, px: 2, pb: 3 }} />
    </Box>
  );
}
