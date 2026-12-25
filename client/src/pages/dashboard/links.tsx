import { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Collapse from '@mui/material/Collapse';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import AddLinkRounded from '@mui/icons-material/AddLinkRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import InsertLinkRounded from '@mui/icons-material/InsertLinkRounded';
import LockOutlined from '@mui/icons-material/LockOutlined';
import TimerOutlined from '@mui/icons-material/TimerOutlined';
import AdsClickRounded from '@mui/icons-material/AdsClickRounded';
import BarChartRounded from '@mui/icons-material/BarChartRounded';
import BlockRounded from '@mui/icons-material/BlockRounded';
import EditOutlined from '@mui/icons-material/EditOutlined';
import LinkOffRounded from '@mui/icons-material/LinkOffRounded';
import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined';
import SignpostOutlined from '@mui/icons-material/SignpostOutlined';
import PreviewOutlined from '@mui/icons-material/PreviewOutlined';
import { ApiError, checkLink, createLink, deleteLink, listLinks, updateLink, type LinkCardInput } from '../../lib/api';
import type { ExpiryChoice, LinkTargets, ShortLink, UploadOptionsInfo, UrlStyle } from '../../lib/types';
import AltRouteRounded from '@mui/icons-material/AltRouteRounded';
import TranslateRounded from '@mui/icons-material/TranslateRounded';
import { formatDateTime, formatNumber, relativeMs } from '../../lib/format';
import { t, tn } from '../../lib/i18n';
import { useDebouncedValue, useInView } from '../../lib/hooks';
import { CopyIconButton, CopyTextButton } from '../../components/CopyButton';
import { QrDialog } from '../../components/QrDialog';
import QrCode2Rounded from '@mui/icons-material/QrCode2Rounded';
import { useConfirm } from '../../components/ConfirmDialog';
import { useToast } from '../../components/Toaster';
import { SearchField } from '../../components/SearchField';
import { GrowTransition } from '../../components/transitions';
import { AddressField, DomainSelect, ExpirySelect, LINK_STYLES, UrlStyleSelect, prefixOf } from '../../components/ShareOptions';
import { PasswordField } from '../../components/PasswordField';
import { StatsDialog, type StatsTarget } from '../../components/StatsView';
import { c, css, fonts, radius } from '../../theme/tokens';
import { LinkCardFields, cardDraft, cardInput, sameCard, type CardDraft } from './linkCard';

const linkHost = (domain: string, info: UploadOptionsInfo) =>
  domain && domain !== 'base' && domain !== 'random' ? domain : info.domains[0] || window.location.origin;

function InterstitialSwitch({
  info,
  checked,
  onChange,
}: {
  info: UploadOptionsInfo;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const forced = info.interstitial === 'always';
  return (
    <Box>
      <FormControlLabel
        control={<Switch checked={forced || checked} disabled={forced} onChange={(event) => onChange(event.target.checked)} />}
        label={t('Zwischenseite vor der Weiterleitung')}
      />
      <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: -0.5, ml: 6.5 }}>
        {forced
          ? t('Auf diesem Server zeigen alle Kurzlinks vorher, wohin sie führen.')
          : t('Besucher sehen zuerst, wohin der Link führt, und gehen dann selbst weiter.')}
      </Typography>
    </Box>
  );
}

interface TargetsDraft {
  ios: string;
  android: string;
  languages: Array<{ code: string; url: string }>;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

const MAX_LANGUAGES = 10;

const targetsDraft = (targets?: LinkTargets | null): TargetsDraft => ({
  ios: targets?.ios || '',
  android: targets?.android || '',
  languages: Object.entries(targets?.languages || {}).map(([code, url]) => ({ code, url })),
});

function targetsOfDraft(draft: TargetsDraft): LinkTargets | null {
  const languages = Object.fromEntries(
    draft.languages
      .filter((entry) => entry.code.trim() && entry.url.trim())
      .map((entry) => [entry.code.trim().toLowerCase(), entry.url.trim()])
  );
  const result = { ios: draft.ios.trim() || null, android: draft.android.trim() || null, languages };
  return result.ios || result.android || Object.keys(languages).length ? result : null;
}

const sameTargets = (a: LinkTargets | null | undefined, b: LinkTargets | null | undefined) =>
  JSON.stringify(a ? targetsOfDraft(targetsDraft(a)) : null) === JSON.stringify(b ? targetsOfDraft(targetsDraft(b)) : null);

function TargetsFields({ value, onChange, error }: { value: TargetsDraft; onChange: (next: TargetsDraft) => void; error?: string }) {
  const [open, setOpen] = useState(() => Boolean(targetsOfDraft(value)));
  const used = Boolean(targetsOfDraft(value));
  const setLanguage = (index: number, patch: Partial<{ code: string; url: string }>) =>
    onChange({ ...value, languages: value.languages.map((entry, position) => (position === index ? { ...entry, ...patch } : entry)) });
  return (
    <Box>
      <Button
        onClick={() => setOpen((current) => !current)}
        startIcon={<AltRouteRounded />}
        endIcon={<ExpandMoreRounded sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: `transform 200ms ${css.standard}` }} />}
        aria-expanded={open}
      >
        {used ? t('Ziele nach Gerät und Sprache (aktiv)') : t('Ziele nach Gerät und Sprache')}
      </Button>
      <Collapse in={open}>
        <Box sx={{ display: 'grid', gap: 1.5, pt: 1.5 }}>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {t('Gerät geht vor Sprache. Wer zu keiner Angabe passt, landet beim normalen Ziel.')}
          </Typography>
          <TextField
            size="small"
            label={t('Auf iPhone und iPad')}
            placeholder="https://apps.apple.com/…"
            value={value.ios}
            onChange={(event) => onChange({ ...value, ios: event.target.value })}
            slotProps={{ htmlInput: { inputMode: 'url', spellCheck: false, autoComplete: 'off' } }}
          />
          <TextField
            size="small"
            label={t('Auf Android')}
            placeholder="https://play.google.com/…"
            value={value.android}
            onChange={(event) => onChange({ ...value, android: event.target.value })}
            slotProps={{ htmlInput: { inputMode: 'url', spellCheck: false, autoComplete: 'off' } }}
          />
          {value.languages.map((entry, index) => (
            <Box key={index} sx={{ display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr) auto', gap: 1, alignItems: 'start' }}>
              <TextField
                size="small"
                label={t('Sprache')}
                placeholder="en"
                value={entry.code}
                onChange={(event) => setLanguage(index, { code: event.target.value.replace(/[^A-Za-z0-9-]/g, '').slice(0, 12) })}
                slotProps={{
                  htmlInput: { spellCheck: false, autoCapitalize: 'off', 'aria-label': t('Sprachcode {number}', { number: index + 1 }) },
                }}
              />
              <TextField
                size="small"
                label={t('Ziel')}
                placeholder="https://example.com/en"
                value={entry.url}
                onChange={(event) => setLanguage(index, { url: event.target.value })}
                slotProps={{ htmlInput: { inputMode: 'url', spellCheck: false, autoComplete: 'off' } }}
              />
              <Tooltip title={t('Entfernen')}>
                <IconButton
                  aria-label={t('Sprache {code} entfernen', { code: entry.code || String(index + 1) })}
                  onClick={() => onChange({ ...value, languages: value.languages.filter((_entry, position) => position !== index) })}
                  sx={{ mt: 0.25 }}
                >
                  <DeleteOutlineRounded fontSize="small" />
                </IconButton>
              </Tooltip>
            </Box>
          ))}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
            <Button
              size="small"
              startIcon={<TranslateRounded />}
              onClick={() => onChange({ ...value, languages: [...value.languages, { code: '', url: '' }] })}
              disabled={value.languages.length >= MAX_LANGUAGES}
            >
              {t('Sprache hinzufügen')}
            </Button>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {t('Zum Beispiel de, en oder pt-br. Es zählt die Spracheinstellung im Browser.')}
            </Typography>
          </Box>
          {error && (
            <Typography variant="body2" sx={{ color: c.error }}>
              {error}
            </Typography>
          )}
        </Box>
      </Collapse>
    </Box>
  );
}

export function brokenText(link: ShortLink) {
  const check = link.check;
  if (!check || !check.brokenSince) return '';
  const reason = check.status ? t('Antwort {status}', { status: check.status }) : t('keine Antwort');
  return t('Seit {date} nicht erreichbar ({reason}), zuletzt geprüft {when}.', {
    date: formatDateTime(new Date(check.brokenSince)),
    reason,
    when: relativeMs(check.checkedAt),
  });
}

function LinkEditDialog({
  link,
  info,
  onClose,
  onSaved,
}: {
  link: ShortLink | null;
  info: UploadOptionsInfo;
  onClose: () => void;
  onSaved: (link: ShortLink) => void;
}) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [interstitial, setInterstitial] = useState(false);
  const [targets, setTargets] = useState<TargetsDraft>(targetsDraft(null));
  const [card, setCard] = useState<CardDraft>(cardDraft(null));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!link) return;
    setUrl(link.url);
    setTitle(link.title || '');
    setCode(link.code);
    setInterstitial(link.interstitial);
    setTargets(targetsDraft(link.targets));
    setCard(cardDraft(link.card));
    setErrors({});
  }, [link]);

  if (!link) return null;

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const data: {
        url?: string;
        title?: string | null;
        code?: string;
        interstitial?: boolean;
        targets?: LinkTargets | null;
        card?: LinkCardInput | null;
      } = {};
      if (url.trim() !== link.url) data.url = url.trim();
      if ((title.trim() || null) !== (link.title || null)) data.title = title.trim() || null;
      if (interstitial !== link.interstitial) data.interstitial = interstitial;
      const nextTargets = targetsOfDraft(targets);
      if (!sameTargets(nextTargets, link.targets)) data.targets = nextTargets;
      const nextCard = cardInput(card);
      if (!sameCard(nextCard, cardInput(cardDraft(link.card)))) data.card = nextCard;
      if (info.customAddresses && code.trim() && code.trim() !== link.code) data.code = code.trim();
      const result = Object.keys(data).length ? await updateLink(link.id, data) : { link };
      onSaved(result.link);
      onClose();
    } catch (err) {
      const field = err instanceof ApiError && err.field ? err.field : 'form';
      setErrors({ [field]: err instanceof ApiError ? err.message : t('Die Änderungen konnten nicht gespeichert werden.') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      slots={{ transition: GrowTransition }}
      aria-labelledby="link-edit-title"
    >
      <Box sx={{ display: 'flex', justifyContent: 'center', pt: 2, color: c.secondary }}>
        <EditOutlined sx={{ fontSize: 28 }} />
      </Box>
      <DialogTitle id="link-edit-title" sx={{ textAlign: 'center' }}>
        {t('Kurzlink bearbeiten')}
      </DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gap: 2, pt: 0.5 }}>
          <TextField
            label={t('Ziel')}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            error={!!errors.url}
            helperText={errors.url}
            size="small"
            slotProps={{ htmlInput: { inputMode: 'url', spellCheck: false, autoComplete: 'off' } }}
          />
          <TextField label={t('Notiz (nur für dich)')} value={title} onChange={(event) => setTitle(event.target.value)} size="small" />
          {info.customAddresses && (
            <AddressField
              label={t('Kürzel')}
              value={code}
              onChange={setCode}
              prefix={prefixOf(link.short)}
              error={errors.code}
              renaming
              maxLength={64}
            />
          )}
          <InterstitialSwitch info={info} checked={interstitial} onChange={setInterstitial} />
          <LinkCardFields key={link.id} value={card} onChange={setCard} host={hostOf(link.short)} error={errors.card} />
          <TargetsFields value={targets} onChange={setTargets} error={errors.targets} />
          {errors.form && (
            <Typography variant="body2" sx={{ color: c.error }}>
              {errors.form}
            </Typography>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {t('Abbrechen')}
        </Button>
        <Button
          variant="contained"
          onClick={save}
          disabled={busy || !url.trim()}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {t('Speichern')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function LinkDialog({
  open,
  info,
  initialUrl = '',
  onClose,
  onCreated,
}: {
  open: boolean;
  info: UploadOptionsInfo;
  initialUrl?: string;
  onClose: () => void;
  onCreated: (short: string) => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState('');
  const [expires, setExpires] = useState<'' | ExpiryChoice>('');
  const [password, setPassword] = useState('');
  const [maxClicks, setMaxClicks] = useState('');
  const [style, setStyle] = useState<'' | UrlStyle>('');
  const [domain, setDomain] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [interstitial, setInterstitial] = useState(false);
  const [targets, setTargets] = useState<TargetsDraft>(targetsDraft(null));
  const [targetsError, setTargetsError] = useState('');
  const [card, setCard] = useState<CardDraft>(cardDraft(null));
  const [cardError, setCardError] = useState('');
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState('');

  useEffect(() => {
    if (!open) return;
    setUrl(initialUrl);
    setCreated('');
    setError('');
  }, [open, initialUrl]);

  const reset = () => {
    setUrl('');
    setTitle('');
    setExpires('');
    setPassword('');
    setMaxClicks('');
    setStyle('');
    setDomain('');
    setCode('');
    setCodeError('');
    setInterstitial(false);
    setTargets(targetsDraft(null));
    setTargetsError('');
    setCard(cardDraft(null));
    setCardError('');
    setMore(false);
  };

  const submit = async () => {
    const value = url.trim();
    try {
      const parsed = new URL(value);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol');
    } catch {
      setError(t('Gib eine vollständige Adresse ein, die mit http:// oder https:// beginnt.'));
      return;
    }
    const clicks = maxClicks ? Number(maxClicks) : null;
    if (clicks !== null && (!Number.isInteger(clicks) || clicks < 1)) {
      setError(t('Die Anzahl der Klicks muss eine ganze Zahl ab 1 sein.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await createLink(
        value,
        {
          title: title.trim() || undefined,
          expires: expires || undefined,
          password: password || undefined,
          maxViews: clicks,
          urlStyle: style || undefined,
          domain: domain || undefined,
          code: code.trim() || undefined,
        },
        { interstitial, targets: targetsOfDraft(targets), card: cardInput(card) }
      );
      setCreated(result.url);
      reset();
      onCreated(result.url);
    } catch (err) {
      if (err instanceof ApiError && err.field === 'code') {
        setMore(true);
        setCodeError(err.message);
      } else if (err instanceof ApiError && err.field === 'targets') {
        setMore(true);
        setTargetsError(err.message);
      } else if (err instanceof ApiError && err.field === 'card') {
        setMore(true);
        setCardError(err.message);
      } else setError(err instanceof ApiError ? err.message : t('Der Link konnte nicht gekürzt werden.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      slots={{ transition: GrowTransition }}
      aria-labelledby="link-title"
    >
      <Box sx={{ display: 'flex', justifyContent: 'center', pt: 2, color: c.secondary }}>
        <AddLinkRounded sx={{ fontSize: 28 }} />
      </Box>
      <DialogTitle id="link-title" sx={{ textAlign: 'center' }}>
        {created ? t('Kurzlink erstellt') : t('Link kürzen')}
      </DialogTitle>
      <DialogContent>
        {created ? (
          <Box sx={{ textAlign: 'center' }}>
            <Box
              sx={{
                mx: 'auto',
                px: 2,
                py: 1.5,
                borderRadius: `${radius.md}px`,
                bgcolor: c.surfaceContainerHigh,
                fontFamily: fonts.mono,
                fontSize: '1rem',
                wordBreak: 'break-all',
              }}
            >
              {created}
            </Box>
            <CopyTextButton value={created} variant="contained" message={t('Kurzlink kopiert')} sx={{ mt: 2 }}>
              {t('Kopieren')}
            </CopyTextButton>
          </Box>
        ) : (
          <Box sx={{ display: 'grid', gap: 2, pt: 0.5 }}>
            <TextField
              autoFocus
              label={t('Lange Adresse')}
              placeholder="https://beispiel.de/ein/sehr/langer/link"
              value={url}
              error={!!error}
              helperText={error || ' '}
              onChange={(event) => {
                setUrl(event.target.value);
                if (error) setError('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submit();
              }}
              slotProps={{ htmlInput: { inputMode: 'url', spellCheck: false, autoComplete: 'off' } }}
            />
            <Button
              onClick={() => setMore((value) => !value)}
              endIcon={
                <ExpandMoreRounded sx={{ transform: more ? 'rotate(180deg)' : 'none', transition: `transform 200ms ${css.standard}` }} />
              }
              sx={{ justifySelf: 'start', mt: -1.5 }}
            >
              {t('Weitere Optionen')}
            </Button>
            <Collapse in={more}>
              <Box sx={{ display: 'grid', gap: 2 }}>
                <TextField
                  label={t('Notiz (nur für dich)')}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  size="small"
                />
                <ExpirySelect
                  value={expires}
                  onChange={setExpires}
                  max={info.maxExpiry}
                  label={t('Gültig für')}
                  includeDefault={t('Unbegrenzt')}
                />
                <PasswordField label={t('Passwort (optional)')} value={password} onChange={setPassword} autoComplete="new-password" />
                <TextField
                  label={t('Höchstens so viele Klicks (optional)')}
                  value={maxClicks}
                  onChange={(event) => setMaxClicks(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  size="small"
                  slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                />
                {info.customAddresses && (
                  <AddressField
                    label={t('Eigenes Kürzel (optional)')}
                    value={code}
                    onChange={(next) => {
                      setCode(next);
                      setCodeError('');
                    }}
                    prefix={`${linkHost(domain, info)}/s/`}
                    error={codeError}
                    maxLength={64}
                  />
                )}
                {!code.trim() && (
                  <UrlStyleSelect value={style} onChange={setStyle} styles={LINK_STYLES} includeDefault={t('Standard')} examples />
                )}
                <DomainSelect value={domain} onChange={setDomain} domains={info.domains} includeDefault={t('Standard')} />
                <InterstitialSwitch info={info} checked={interstitial} onChange={setInterstitial} />
                <LinkCardFields
                  value={card}
                  onChange={(next) => {
                    setCard(next);
                    setCardError('');
                  }}
                  host={hostOf(linkHost(domain, info))}
                  error={cardError}
                />
                <TargetsFields
                  value={targets}
                  onChange={(next) => {
                    setTargets(next);
                    setTargetsError('');
                  }}
                  error={targetsError}
                />
              </Box>
            </Collapse>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {created ? (
          <>
            <Button onClick={() => setCreated('')}>{t('Noch einen kürzen')}</Button>
            <Button variant="contained" onClick={onClose}>
              {t('Fertig')}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>
              {t('Abbrechen')}
            </Button>
            <Button
              variant="contained"
              onClick={submit}
              disabled={busy || !url.trim()}
              startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <AddLinkRounded />}
            >
              {t('Kürzen')}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}

function LinkRow({
  link,
  onDelete,
  onEdit,
  onStats,
  onQr,
  onCheck,
  checking = false,
}: {
  link: ShortLink;
  onDelete: () => void;
  onEdit: () => void;
  onStats?: () => void;
  onQr: () => void;
  onCheck?: () => void;
  checking?: boolean;
}) {
  const broken = brokenText(link);
  let host = '';
  try {
    host = new URL(link.url).host;
  } catch {}
  const used = link.maxClicks !== null && link.clicks >= link.maxClicks;
  return (
    <Box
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
        opacity: used ? 0.6 : 1,
      }}
    >
      <Box
        sx={{
          width: 40,
          height: 40,
          borderRadius: `${radius.sm}px`,
          display: { xs: 'none', sm: 'grid' },
          placeItems: 'center',
          bgcolor: c.secondaryContainer,
          color: c.onSecondaryContainer,
          flexShrink: 0,
        }}
      >
        <InsertLinkRounded />
      </Box>
      <Box sx={{ flex: { xs: '1 1 100%', sm: 1 }, minWidth: 0 }}>
        <Typography variant="subtitle2" noWrap sx={{ fontFamily: fonts.mono }}>
          {link.short.replace(/^https?:\/\//, '')}
        </Typography>
        <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }} title={link.url}>
          {link.title ? `${link.title} · ` : ''}
          {host ? `${host} · ` : ''}
          {link.url}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1.5, mt: 0.5, color: 'text.secondary', fontSize: '0.75rem', flexWrap: 'wrap' }}>
          <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            <AdsClickRounded sx={{ fontSize: 14 }} />
            {link.maxClicks
              ? t('{clicks} von {max} Klicks', { clicks: formatNumber(link.clicks), max: formatNumber(link.maxClicks) })
              : tn(link.clicks, '1 Klick', '{count} Klicks')}
          </Box>
          {link.password && (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
              <LockOutlined sx={{ fontSize: 14 }} />
              {t('Passwort')}
            </Box>
          )}
          {link.expiresAt && (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
              <TimerOutlined sx={{ fontSize: 14 }} />
              {t('läuft ab {when}', { when: relativeMs(link.expiresAt) })}
            </Box>
          )}
          <span>{t('erstellt {when}', { when: relativeMs(link.createdAt) })}</span>
          {link.interstitial && (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
              <SignpostOutlined sx={{ fontSize: 14 }} />
              {t('mit Zwischenseite')}
            </Box>
          )}
          {link.targets && (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
              <AltRouteRounded sx={{ fontSize: 14 }} />
              {t('Ziel nach Gerät oder Sprache')}
            </Box>
          )}
          {link.card && (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
              <PreviewOutlined sx={{ fontSize: 14 }} />
              {t('eigene Vorschau')}
            </Box>
          )}
          {link.blocked && (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: c.error, fontWeight: 700 }}>
              <BlockRounded sx={{ fontSize: 14 }} />
              {t('Von der Moderation gesperrt')}
            </Box>
          )}
          {broken && (
            <Tooltip title={broken}>
              <Box
                component="span"
                data-testid="link-broken"
                tabIndex={0}
                sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: c.error, fontWeight: 700 }}
              >
                <LinkOffRounded sx={{ fontSize: 14 }} />
                {t('Ziel nicht erreichbar')}
              </Box>
            </Tooltip>
          )}
        </Box>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, ml: { xs: -1, sm: 0 } }}>
        {onStats && (
          <Tooltip title={t('Statistik')}>
            <IconButton aria-label={t('Statistik')} onClick={onStats}>
              <BarChartRounded />
            </IconButton>
          </Tooltip>
        )}
        {onCheck && (
          <Tooltip title={t('Ziel jetzt prüfen')}>
            <span>
              <IconButton aria-label={t('Ziel jetzt prüfen')} onClick={onCheck} disabled={checking}>
                {checking ? <CircularProgress size={20} /> : <FactCheckOutlined />}
              </IconButton>
            </span>
          </Tooltip>
        )}
        <Tooltip title={t('QR-Code')}>
          <IconButton aria-label={t('QR-Code')} onClick={onQr}>
            <QrCode2Rounded />
          </IconButton>
        </Tooltip>
        <CopyIconButton value={link.short} label={t('Kurzlink kopieren')} message={t('Kurzlink kopiert')} />
        <Tooltip title={t('Bearbeiten')}>
          <IconButton aria-label={t('Kurzlink bearbeiten')} onClick={onEdit}>
            <EditOutlined />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('Löschen')}>
          <IconButton aria-label={t('Kurzlink löschen')} onClick={onDelete}>
            <DeleteOutlineRounded />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
}

export function LinksView({ info, version }: { info: UploadOptionsInfo; version: number }) {
  const toast = useToast();
  const [statsTarget, setStatsTarget] = useState<StatsTarget | null>(null);
  const confirm = useConfirm();
  const [links, setLinks] = useState<ShortLink[] | null>(null);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState('');
  const search = useDebouncedValue(query.trim(), 280);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ShortLink | null>(null);
  const [qr, setQr] = useState<ShortLink | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [onlyBroken, setOnlyBroken] = useState(false);
  const [brokenCount, setBrokenCount] = useState(0);
  const [checking, setChecking] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await listLinks({ page: 1, limit: 30, search, broken: onlyBroken });
      setLinks(res.links);
      setPage(res.page);
      setHasNext(res.hasNext);
      setTotal(res.total);
      setBrokenCount(res.broken || 0);
      if (onlyBroken && !res.broken) setOnlyBroken(false);
    } catch (err) {
      setLinks([]);
      toast(err instanceof ApiError ? err.message : t('Die Links konnten nicht geladen werden.'), { variant: 'error' });
    }
  }, [search, toast, onlyBroken]);

  useEffect(() => {
    load();
  }, [load, version]);

  const recheck = async (link: ShortLink) => {
    setChecking(link.id);
    try {
      const { link: fresh } = await checkLink(link.id);
      setLinks((prev) => (prev || []).map((entry) => (entry.id === fresh.id ? fresh : entry)));
      setBrokenCount((count) => Math.max(0, count + (fresh.check?.brokenSince ? 1 : 0) - (link.check?.brokenSince ? 1 : 0)));
      toast(fresh.check?.brokenSince ? t('Das Ziel ist nicht erreichbar.') : t('Das Ziel ist erreichbar.'), {
        variant: fresh.check?.brokenSince ? 'error' : 'success',
      });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('Das hat nicht geklappt.'), { variant: 'error' });
    } finally {
      setChecking(null);
    }
  };

  const more = useCallback(async () => {
    if (!hasNext || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await listLinks({ page: page + 1, limit: 30, search, broken: onlyBroken });
      setLinks((prev) => [...(prev || []), ...res.links.filter((link) => !(prev || []).some((known) => known.id === link.id))]);
      setPage(res.page);
      setHasNext(res.hasNext);
    } finally {
      setLoadingMore(false);
    }
  }, [hasNext, loadingMore, page, search, onlyBroken]);

  const sentinel = useInView(more, hasNext && !loadingMore);

  const remove = async (link: ShortLink) => {
    const ok = await confirm({
      title: t('Kurzlink löschen?'),
      message: t('{short} funktioniert danach nicht mehr.', { short: link.short }),
      confirmLabel: t('Löschen'),
    });
    if (!ok) return;
    try {
      await deleteLink(link.id);
      setLinks((prev) => (prev || []).filter((entry) => entry.id !== link.id));
      setTotal((count) => Math.max(0, count - 1));
      toast(t('Kurzlink gelöscht'), { variant: 'success' });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('Das hat nicht geklappt.'), { variant: 'error' });
    }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: 1, minWidth: 220, maxWidth: 480 }}>
          <SearchField value={query} onChange={setQuery} placeholder={t('Links durchsuchen')} />
        </Box>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {links ? tn(total, '1 Link', '{count} Links') : ''}
        </Typography>
        {(brokenCount > 0 || onlyBroken) && (
          <Chip
            icon={<LinkOffRounded />}
            label={tn(brokenCount, '1 nicht erreichbar', '{count} nicht erreichbar')}
            color={onlyBroken ? 'error' : 'default'}
            variant={onlyBroken ? 'filled' : 'outlined'}
            onClick={() => setOnlyBroken((value) => !value)}
            aria-pressed={onlyBroken}
          />
        )}
        <Button variant="tonal" startIcon={<AddLinkRounded />} onClick={() => setCreating(true)} sx={{ ml: 'auto' }}>
          {t('Link kürzen')}
        </Button>
      </Box>
      {links === null ? (
        <Box sx={{ display: 'grid', gap: 1 }}>
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} variant="rounded" height={84} />
          ))}
        </Box>
      ) : links.length === 0 ? (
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
            <InsertLinkRounded sx={{ fontSize: 52 }} />
          </Box>
          <Typography variant="h4" component="h2" sx={{ mt: 3 }}>
            {search ? t('Nichts gefunden') : t('Noch keine Kurzlinks')}
          </Typography>
          <Typography variant="body1" sx={{ color: 'text.secondary', mt: 1, maxWidth: 480, mx: 'auto' }}>
            {search ? t('Kein Link passt zu „{query}“.', { query: search }) : t('Kürze lange Adressen hier oder direkt aus ShareX heraus.')}
          </Typography>
          {!search && (
            <Button variant="contained" startIcon={<AddLinkRounded />} onClick={() => setCreating(true)} sx={{ mt: 3 }}>
              {t('Link kürzen')}
            </Button>
          )}
        </Box>
      ) : (
        <Box sx={{ display: 'grid', gap: 1 }}>
          {links.map((link) => (
            <LinkRow
              key={link.id}
              link={link}
              onDelete={() => remove(link)}
              onEdit={() => setEditing(link)}
              onQr={() => setQr(link)}
              onCheck={info.linkChecks ? () => recheck(link) : undefined}
              checking={checking === link.id}
              onStats={
                info.stats ? () => setStatsTarget({ kind: 'link', id: link.id, title: link.short.replace(/^https?:\/\//, '') }) : undefined
              }
            />
          ))}
        </Box>
      )}
      <QrDialog url={qr ? qr.short : null} title={qr ? qr.title || qr.url : undefined} onClose={() => setQr(null)} />
      <Box ref={sentinel} sx={{ height: '1px' }} />
      {loadingMore && (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 2 }}>
          <CircularProgress size={24} />
        </Box>
      )}
      <StatsDialog target={statsTarget} onClose={() => setStatsTarget(null)} />
      <LinkEditDialog
        link={editing}
        info={info}
        onClose={() => setEditing(null)}
        onSaved={(saved) => {
          setLinks((prev) => (prev || []).map((entry) => (entry.id === saved.id ? saved : entry)));
          toast(t('Kurzlink gespeichert'), { variant: 'success' });
        }}
      />
      <LinkDialog
        open={creating}
        info={info}
        onClose={() => setCreating(false)}
        onCreated={() => {
          load();
        }}
      />
    </Box>
  );
}
