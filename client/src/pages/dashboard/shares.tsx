import { useCallback, useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Skeleton from '@mui/material/Skeleton';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import AddLinkRounded from '@mui/icons-material/AddLinkRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlined from '@mui/icons-material/EditOutlined';
import FileDownloadOffOutlined from '@mui/icons-material/FileDownloadOffOutlined';
import KeyRounded from '@mui/icons-material/KeyRounded';
import LockOutlined from '@mui/icons-material/LockOutlined';
import QrCode2Rounded from '@mui/icons-material/QrCode2Rounded';
import TimerOutlined from '@mui/icons-material/TimerOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import {
  ApiError,
  createShare,
  deleteShare,
  errorMessage,
  fetchAllShares,
  fetchFile,
  fetchShares,
  updateShare,
  type ShareInput,
} from '../../lib/api';
import type { ExpiryChoice, FileItem, ShareLink, UploadOptionsInfo } from '../../lib/types';
import { copyText } from '../../lib/clipboard';
import { formatDateTime, formatNumber, relativeMs } from '../../lib/format';
import { t, tn } from '../../lib/i18n';
import { CopyIconButton } from '../../components/CopyButton';
import { FileThumb } from '../../components/FileThumb';
import { PasswordField } from '../../components/PasswordField';
import { QrDialog } from '../../components/QrDialog';
import { ExpirySelect } from '../../components/ShareOptions';
import { useToast } from '../../components/Toaster';
import { GrowTransition } from '../../components/transitions';
import { c, fonts, radius } from '../../theme/tokens';
import { displayName } from './MediaTile';
import { LinksView } from './links';

const MAX_VIEWS = 10000;

interface Draft {
  name: string;
  expires: ExpiryChoice | '';
  passwordOn: boolean;
  password: string;
  maxViews: string;
  download: boolean;
}

const blank = (): Draft => ({ name: '', expires: '7d', passwordOn: false, password: '', maxViews: '', download: true });

const draftOf = (share: ShareLink): Draft => ({
  name: share.name || '',
  expires: '',
  passwordOn: share.password,
  password: '',
  maxViews: share.maxViews ? String(share.maxViews) : '',
  download: share.download,
});

const stateText = (share: ShareLink) =>
  share.state === 'expired' ? t('Abgelaufen') : share.state === 'used' ? t('Aufrufe verbraucht') : t('Aktiv');

function ShareFacts({ share }: { share: ShareLink }) {
  const facts = [
    {
      key: 'views',
      icon: <VisibilityOutlined />,
      text: share.maxViews
        ? t('{views} von {max} Aufrufen', { views: formatNumber(share.views), max: formatNumber(share.maxViews) })
        : tn(share.views, '1 Aufruf', '{count} Aufrufe'),
    },
    share.expiresAt
      ? {
          key: 'expires',
          icon: <TimerOutlined />,
          text:
            share.state === 'expired'
              ? t('abgelaufen {when}', { when: relativeMs(share.expiresAt) })
              : t('läuft ab {when}', { when: relativeMs(share.expiresAt) }),
        }
      : null,
    share.password ? { key: 'password', icon: <LockOutlined />, text: t('Passwort') } : null,
    share.download ? null : { key: 'download', icon: <FileDownloadOffOutlined />, text: t('nur ansehen') },
  ].filter((fact) => fact !== null);
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25, color: 'text.secondary', fontSize: '0.75rem' }}>
      <Box component="span" sx={{ fontWeight: 700, color: share.state === 'active' ? c.primary : c.error }}>
        {stateText(share)}
      </Box>
      {facts.map((fact) => (
        <Box key={fact.key} component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, '& svg': { fontSize: 14 } }}>
          {fact.icon}
          {fact.text}
        </Box>
      ))}
      {share.lastUsedAt && <span>{t('zuletzt geöffnet {when}', { when: relativeMs(share.lastUsedAt) })}</span>}
    </Box>
  );
}

function ShareForm({
  draft,
  onChange,
  existing,
  maxExpiry,
  errors,
}: {
  draft: Draft;
  onChange: (draft: Draft) => void;
  existing: ShareLink | null;
  maxExpiry: ExpiryChoice;
  errors: Record<string, string>;
}) {
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <TextField
        size="small"
        label={t('Für wen ist der Link? (optional)')}
        placeholder={t('Zum Beispiel Oma oder Kundin Lea')}
        value={draft.name}
        onChange={(event) => onChange({ ...draft, name: event.target.value })}
        helperText={errors.name || t('Den Namen siehst nur du.')}
        error={Boolean(errors.name)}
        slotProps={{ htmlInput: { maxLength: 80 } }}
      />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } }}>
        <ExpirySelect
          value={draft.expires}
          onChange={(expires) => onChange({ ...draft, expires })}
          max={maxExpiry}
          label={t('Gültig für')}
          includeDefault={
            existing
              ? existing.expiresAt
                ? t('Unverändert ({when})', { when: formatDateTime(new Date(existing.expiresAt)) })
                : t('Unverändert (läuft nie ab)')
              : undefined
          }
        />
        <TextField
          size="small"
          label={t('Höchstens so viele Aufrufe')}
          placeholder={t('Unbegrenzt')}
          value={draft.maxViews}
          onChange={(event) => onChange({ ...draft, maxViews: event.target.value.replace(/\D/g, '').slice(0, 5) })}
          error={Boolean(errors.maxViews)}
          helperText={errors.maxViews}
          slotProps={{ htmlInput: { inputMode: 'numeric' }, inputLabel: { shrink: true } }}
        />
      </Box>
      <Box sx={{ display: 'grid', gap: 1 }}>
        <FormControlLabel
          control={<Switch checked={draft.passwordOn} onChange={(event) => onChange({ ...draft, passwordOn: event.target.checked })} />}
          label={t('Mit Passwort schützen')}
        />
        {draft.passwordOn && (
          <PasswordField
            label={existing?.password ? t('Neues Passwort (leer lassen = unverändert)') : t('Passwort')}
            value={draft.password}
            onChange={(password) => onChange({ ...draft, password })}
            autoComplete="new-password"
          />
        )}
        <FormControlLabel
          control={<Switch checked={draft.download} onChange={(event) => onChange({ ...draft, download: event.target.checked })} />}
          label={
            <Box>
              {t('Herunterladen erlauben')}
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                {t('Ausgeschaltet fehlt der Knopf. Wer etwas ansehen kann, kann es mit Aufwand trotzdem speichern.')}
              </Typography>
            </Box>
          }
          sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
        />
      </Box>
    </Box>
  );
}

function inputOf(draft: Draft, existing: ShareLink | null): ShareInput {
  const views = draft.maxViews ? Number(draft.maxViews) : null;
  if (!existing) {
    return {
      name: draft.name.trim() || null,
      expires: draft.expires || 'never',
      password: draft.passwordOn && draft.password ? draft.password : null,
      maxViews: views,
      download: draft.download,
    };
  }
  const input: ShareInput = {};
  if ((draft.name.trim() || '') !== (existing.name || '')) input.name = draft.name.trim() || null;
  if (draft.expires) input.expires = draft.expires;
  if (!draft.passwordOn && existing.password) input.password = null;
  if (draft.passwordOn && draft.password) input.password = draft.password;
  if (views !== existing.maxViews) input.maxViews = views;
  if (draft.download !== existing.download) input.download = draft.download;
  return input;
}

export function SharesDialog({
  file,
  info,
  onClose,
  onChanged,
  onCount,
}: {
  file: FileItem | null;
  info: UploadOptionsInfo;
  onClose: () => void;
  onChanged: (file: FileItem) => void;
  onCount?: () => void;
}) {
  const toast = useToast();
  const phone = useMediaQuery('(max-width:599.95px)', { noSsr: true });
  const [shares, setShares] = useState<ShareLink[] | null>(null);
  const [form, setForm] = useState<{ draft: Draft; existing: ShareLink | null } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<ShareLink | null>(null);
  const fileId = file ? file.id : null;

  useEffect(() => {
    if (fileId === null) return undefined;
    let alive = true;
    setShares(null);
    setForm(null);
    setErrors({});
    fetchShares(fileId)
      .then((result) => {
        if (!alive) return;
        setShares(result.shares);
        if (!result.shares.length) setForm({ draft: blank(), existing: null });
      })
      .catch((failure) => {
        if (!alive) return;
        setShares([]);
        setErrors({ form: errorMessage(failure) });
      });
    return () => {
      alive = false;
    };
  }, [fileId]);

  if (!file) return null;

  const reload = async () => {
    const [list, fresh] = await Promise.all([fetchShares(file.id), fetchFile(file.id)]);
    setShares(list.shares);
    onChanged(fresh.file);
    onCount?.();
  };

  const save = async () => {
    if (!form) return;
    const views = form.draft.maxViews ? Number(form.draft.maxViews) : null;
    if (views !== null && (views < 1 || views > MAX_VIEWS)) {
      setErrors({ maxViews: t('Erlaubt sind 1 bis {max} Aufrufe.', { max: formatNumber(MAX_VIEWS) }) });
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      const input = inputOf(form.draft, form.existing);
      if (form.existing) {
        if (Object.keys(input).length) await updateShare(form.existing.id, input);
        toast(t('Freigabelink gespeichert'), { variant: 'success' });
      } else {
        const { share } = await createShare(file.id, input);
        const copied = await copyText(share.url);
        toast(copied ? t('Freigabelink erstellt und kopiert') : t('Freigabelink erstellt'), { variant: 'success' });
      }
      await reload();
      setForm(null);
    } catch (failure) {
      const field = failure instanceof ApiError && failure.field ? failure.field : 'form';
      setErrors({ [field]: errorMessage(failure) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (share: ShareLink) => {
    try {
      const result = await deleteShare(share.id);
      setShares(result.shares);
      onCount?.();
      toast(t('Freigabelink gelöscht'), { variant: 'success' });
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error' });
    }
  };

  const missing = Boolean(form && form.draft.passwordOn && !form.draft.password && !form.existing?.password);

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={phone}
      sx={{ zIndex: 1450 }}
      slots={{ transition: GrowTransition }}
      aria-labelledby="shares-title"
    >
      <DialogTitle id="shares-title" sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <FileThumb file={file} size={44} />
        <Box sx={{ minWidth: 0 }}>
          <Box component="span" sx={{ display: 'block' }}>
            {t('Freigabelinks')}
          </Box>
          <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
            {displayName(file)}
          </Typography>
        </Box>
      </DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gap: 2 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {file.private
              ? t('Die Datei ist privat. Sie öffnet sich nur für dich und über die Links hier, jeder mit eigenen Regeln.')
              : t(
                  'Mit dem ersten Freigabelink wird die Datei privat: Die normale Adresse funktioniert dann nur noch für dich, alle anderen brauchen einen Link von hier.'
                )}
          </Typography>
          {shares === null ? (
            <Skeleton variant="rounded" height={76} />
          ) : (
            shares.map((share) => (
              <Box
                key={share.id}
                data-testid="share-link"
                sx={{
                  p: 1.5,
                  borderRadius: `${radius.md}px`,
                  bgcolor: c.surfaceContainerHigh,
                  opacity: share.state === 'active' ? 1 : 0.72,
                }}
              >
                <Box sx={{ display: 'flex', flexWrap: { xs: 'wrap', sm: 'nowrap' }, alignItems: 'center', columnGap: 0.5 }}>
                  <Box sx={{ flex: { xs: '1 1 100%', sm: 1 }, minWidth: 0 }}>
                    <Typography variant="subtitle2" noWrap>
                      {share.name || t('Ohne Namen')}
                    </Typography>
                    <Typography variant="body2" noWrap title={share.url} sx={{ fontFamily: fonts.mono, fontSize: '0.75rem' }}>
                      {share.url.replace(/^https?:\/\//, '')}
                    </Typography>
                  </Box>
                  <CopyIconButton value={share.url} label={t('Freigabelink kopieren')} message={t('Freigabelink kopiert')} />
                  <Tooltip title={t('QR-Code')}>
                    <IconButton aria-label={t('QR-Code')} onClick={() => setQr(share)}>
                      <QrCode2Rounded />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={t('Bearbeiten')}>
                    <IconButton
                      aria-label={t('Freigabelink bearbeiten')}
                      onClick={() => {
                        setErrors({});
                        setForm({ draft: draftOf(share), existing: share });
                      }}
                    >
                      <EditOutlined />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={t('Löschen')}>
                    <IconButton aria-label={t('Freigabelink löschen')} onClick={() => void remove(share)}>
                      <DeleteOutlineRounded />
                    </IconButton>
                  </Tooltip>
                </Box>
                <Box sx={{ mt: 0.75 }}>
                  <ShareFacts share={share} />
                </Box>
              </Box>
            ))
          )}
          {form && (
            <Box sx={{ p: 2, borderRadius: `${radius.md}px`, border: `1px solid ${c.outlineVariant}` }}>
              <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 700, mb: 1.5 }}>
                {form.existing ? t('Freigabelink bearbeiten') : t('Neuer Freigabelink')}
              </Typography>
              <ShareForm
                draft={form.draft}
                existing={form.existing}
                maxExpiry={info.maxExpiry}
                errors={errors}
                onChange={(draft) => {
                  setErrors({});
                  setForm({ ...form, draft });
                }}
              />
            </Box>
          )}
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
        </Box>
      </DialogContent>
      <DialogActions>
        {form ? (
          <>
            <Button onClick={shares && shares.length ? () => setForm(null) : onClose} disabled={busy}>
              {t('Abbrechen')}
            </Button>
            <Button
              variant="contained"
              onClick={() => void save()}
              disabled={busy || missing}
              startIcon={busy ? <CircularProgress size={16} color="inherit" /> : form.existing ? undefined : <AddLinkRounded />}
            >
              {form.existing ? t('Speichern') : t('Link erstellen')}
            </Button>
          </>
        ) : (
          <>
            <Button
              startIcon={<AddLinkRounded />}
              onClick={() => {
                setErrors({});
                setForm({ draft: blank(), existing: null });
              }}
              sx={{ mr: 'auto' }}
              disabled={shares === null}
            >
              {t('Neuer Freigabelink')}
            </Button>
            <Button variant="contained" onClick={onClose}>
              {t('Fertig')}
            </Button>
          </>
        )}
      </DialogActions>
      <QrDialog url={qr ? qr.url : null} title={qr ? qr.name || displayName(file) : undefined} zIndex={1600} onClose={() => setQr(null)} />
    </Dialog>
  );
}

function SharesOverview({ onOpen, version }: { onOpen: (file: FileItem) => void; version: number }) {
  const toast = useToast();
  const [shares, setShares] = useState<ShareLink[] | null>(null);

  const load = useCallback(async () => {
    try {
      setShares((await fetchAllShares()).shares);
    } catch (failure) {
      setShares([]);
      toast(errorMessage(failure), { variant: 'error' });
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const remove = async (share: ShareLink) => {
    try {
      await deleteShare(share.id);
      setShares((list) => (list || []).filter((entry) => entry.id !== share.id));
      toast(t('Freigabelink gelöscht'), { variant: 'success' });
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error' });
    }
  };

  if (shares === null) {
    return (
      <Box sx={{ display: 'grid', gap: 1 }}>
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} variant="rounded" height={84} />
        ))}
      </Box>
    );
  }
  if (!shares.length) {
    return (
      <Box sx={{ textAlign: 'center', py: { xs: 8, md: 12 } }}>
        <Box
          sx={{
            width: 112,
            height: 112,
            mx: 'auto',
            borderRadius: '36px',
            display: 'grid',
            placeItems: 'center',
            bgcolor: c.primaryContainer,
            color: c.onPrimaryContainer,
          }}
        >
          <KeyRounded sx={{ fontSize: 52 }} />
        </Box>
        <Typography variant="h4" component="h2" sx={{ mt: 3 }}>
          {t('Noch keine Freigabelinks')}
        </Typography>
        <Typography variant="body1" sx={{ color: 'text.secondary', mt: 1, maxWidth: 520, mx: 'auto' }}>
          {t(
            'Öffne eine Datei und wähle „Teilen › Freigabelinks“. Jeder Link hat eigene Regeln für Ablauf, Passwort und Aufrufe, und du kannst jeden einzeln zurückziehen.'
          )}
        </Typography>
      </Box>
    );
  }
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      {shares.map((share) => (
        <Box
          key={share.id}
          data-testid="share-row"
          sx={{
            display: 'flex',
            flexWrap: { xs: 'wrap', sm: 'nowrap' },
            alignItems: 'center',
            columnGap: 1.5,
            rowGap: 0.5,
            minWidth: 0,
            px: { xs: 1.5, sm: 2 },
            py: 1.5,
            borderRadius: `${radius.md}px`,
            bgcolor: c.surfaceContainerLow,
            opacity: share.state === 'active' ? 1 : 0.7,
          }}
        >
          {share.file && <FileThumb file={share.file} size={48} />}
          <Box sx={{ flex: { xs: '1 1 calc(100% - 72px)', sm: 1 }, minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap>
              {[share.name, share.file ? displayName(share.file) : ''].filter(Boolean).join(' · ')}
            </Typography>
            <Typography
              variant="body2"
              noWrap
              title={share.url}
              sx={{ fontFamily: fonts.mono, fontSize: '0.75rem', color: 'text.secondary' }}
            >
              {share.url.replace(/^https?:\/\//, '')}
            </Typography>
            <Box sx={{ mt: 0.5 }}>
              <ShareFacts share={share} />
            </Box>
          </Box>
          <Box sx={{ display: 'flex', flexShrink: 0, ml: { xs: 6.5, sm: 0 } }}>
            <CopyIconButton value={share.url} label={t('Freigabelink kopieren')} message={t('Freigabelink kopiert')} />
            {share.file && (
              <Tooltip title={t('Bearbeiten')}>
                <IconButton aria-label={t('Freigabelinks dieser Datei bearbeiten')} onClick={() => onOpen(share.file as FileItem)}>
                  <EditOutlined />
                </IconButton>
              </Tooltip>
            )}
            <Tooltip title={t('Löschen')}>
              <IconButton aria-label={t('Freigabelink löschen')} onClick={() => void remove(share)}>
                <DeleteOutlineRounded />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export type LinksPart = 'short' | 'shares';

export function LinksSection({
  info,
  version,
  sharesVersion,
  part,
  onPart,
  onOpen,
}: {
  info: UploadOptionsInfo;
  version: number;
  sharesVersion: number;
  part: LinksPart;
  onPart: (part: LinksPart) => void;
  onOpen: (file: FileItem) => void;
}) {
  const both = info.links && Boolean(info.shareLinks);
  const shown: LinksPart = !info.links ? 'shares' : !info.shareLinks ? 'short' : part;
  return (
    <Box>
      {both && (
        <ToggleButtonGroup
          exclusive
          size="small"
          value={shown}
          onChange={(_event, value: LinksPart | null) => value && onPart(value)}
          aria-label={t('Art der Links')}
          sx={{ mb: 2 }}
        >
          <ToggleButton value="short">{t('Kurzlinks')}</ToggleButton>
          <ToggleButton value="shares">{t('Freigabelinks')}</ToggleButton>
        </ToggleButtonGroup>
      )}
      {shown === 'short' ? <LinksView info={info} version={version} /> : <SharesOverview onOpen={onOpen} version={sharesVersion} />}
    </Box>
  );
}
