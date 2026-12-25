import { useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, m } from 'motion/react';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import TuneRounded from '@mui/icons-material/TuneRounded';
import CloudUploadRounded from '@mui/icons-material/CloudUploadRounded';
import LoginRounded from '@mui/icons-material/LoginRounded';
import HubRounded from '@mui/icons-material/HubRounded';
import GavelRounded from '@mui/icons-material/GavelRounded';
import NotificationsRounded from '@mui/icons-material/NotificationsRounded';
import DnsRounded from '@mui/icons-material/DnsRounded';
import SendRounded from '@mui/icons-material/SendRounded';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import CloudRounded from '@mui/icons-material/CloudRounded';
import BackupRounded from '@mui/icons-material/BackupRounded';
import LanguageRounded from '@mui/icons-material/LanguageRounded';
import MailOutlineRounded from '@mui/icons-material/MailOutlineRounded';
import AppsRounded from '@mui/icons-material/AppsRounded';
import PaletteOutlined from '@mui/icons-material/PaletteOutlined';
import PhotoSizeSelectLargeRounded from '@mui/icons-material/PhotoSizeSelectLargeRounded';
import CoronavirusOutlined from '@mui/icons-material/CoronavirusOutlined';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import MoveDownRounded from '@mui/icons-material/MoveDownRounded';
import type { AdminBoot, BackupInfo, ExpiryChoice, SettingsPayload, SettingValue, SiteLink, StorageInfo, UrlStyle } from '../../lib/types';
import { EXPIRY_CHOICES, LINK_STYLES, URL_STYLES, UrlStyleSelect, expiryLabel } from '../../components/ShareOptions';
import { PhrasesEditor } from '../../components/PhrasesEditor';
import { AiModelField, AiServicePicker, GuestAccountField, OcrTools } from './AssistTools';
import { StorageTools } from './StorageTools';
import { BackupTools } from './BackupTools';
import { LinkListEditor } from '../../components/LinkListEditor';
import { providerIcon } from '../../lib/providers';
import { ApiError, errorMessage, saveSettings, testClamav, testMail } from '../../lib/api';
import { WebhookTargets } from './WebhookTools';
import { ImportTools } from './ImportTools';
import { CaddyHint, DomainList } from './DomainTools';
import { MetricsTools } from './MetricsTools';
import { DiscordAppTools } from './DiscordAppTools';
import { TelegramTools } from './TelegramTools';
import { RetentionPreviewCard } from './RetentionTools';
import { TermsEditor } from './TermsTools';
import { SaveBar, SettingRow, SettingsSection, SwitchRow } from '../../components/SettingsKit';
import { BytesField, ColorField } from '../../components/Fields';
import { formatNumber } from '../../lib/format';
import { BrandMark } from '../../components/BrandMark';
import { CopyIconButton } from '../../components/CopyButton';
import { useToast } from '../../components/Toaster';
import { isCancelled, useSudo } from '../../components/Sudo';
import { buildScheme } from '../../theme/scheme';
import { useThemeSeed } from '../../app/mount';
import { c, ease, fonts, radius } from '../../theme/tokens';
import { rich, t } from '../../lib/i18n';
import { siteName, siteSlug } from '../../lib/boot';

type Values = Record<string, SettingValue>;
type SectionKey =
  | 'allgemein'
  | 'uploads'
  | 'bilder'
  | 'ki'
  | 'funktionen'
  | 'virenscan'
  | 'import'
  | 'domains'
  | 'speicher'
  | 'sicherungen'
  | 'email'
  | 'anmeldung'
  | 'dienste'
  | 'rechtliches'
  | 'benachrichtigungen'
  | 'system';

const SECTIONS: Array<{ key: SectionKey; label: string; icon: ReactNode; prefixes: string[] }> = [
  { key: 'allgemein', label: t('Allgemein'), icon: <TuneRounded />, prefixes: ['site.', 'push.'] },
  { key: 'uploads', label: t('Uploads'), icon: <CloudUploadRounded />, prefixes: ['uploads.', 'hotlink.', 'retention.', 'guests.'] },
  { key: 'bilder', label: t('Bilder'), icon: <PhotoSizeSelectLargeRounded />, prefixes: ['images.', 'ocr.'] },
  { key: 'ki', label: t('KI-Helfer'), icon: <AutoAwesomeOutlined />, prefixes: ['ai.'] },
  {
    key: 'funktionen',
    label: t('Funktionen'),
    icon: <AppsRounded />,
    prefixes: [
      'links.',
      'albums.',
      'trash.',
      'stats.',
      'zip.',
      'reports.',
      'profiles.',
      'search.',
      'export.',
      'requests.',
      'reactions.',
      'comments.',
      'frames.',
      'autoShare.',
      'telegram.',
      'api.',
    ],
  },
  { key: 'virenscan', label: t('Virenscan'), icon: <CoronavirusOutlined />, prefixes: ['clamav.'] },
  { key: 'domains', label: t('Eigene Domains'), icon: <LanguageRounded />, prefixes: ['domains.'] },
  { key: 'speicher', label: t('Speicherort'), icon: <CloudRounded />, prefixes: ['storage.'] },
  { key: 'sicherungen', label: t('Sicherungen'), icon: <BackupRounded />, prefixes: ['backup.'] },
  { key: 'email', label: t('E-Mail'), icon: <MailOutlineRounded />, prefixes: ['mail.'] },
  {
    key: 'anmeldung',
    label: t('Anmeldung'),
    icon: <LoginRounded />,
    prefixes: [
      'auth.registration',
      'auth.sessionDays',
      'auth.passwordMinLength',
      'auth.enforceMfa',
      'auth.passkeys',
      'auth.tokenLogin',
      'auth.passwordLogin',
      'auth.loginLink',
      'auth.emailLinks',
      'auth.breachCheck',
    ],
  },
  {
    key: 'dienste',
    label: t('Anmeldedienste'),
    icon: <HubRounded />,
    prefixes: ['auth.discord.', 'auth.github.', 'auth.google.', 'auth.microsoft.', 'auth.gitlab.', 'auth.oidc.'],
  },
  { key: 'rechtliches', label: t('Rechtliches und Links'), icon: <GavelRounded />, prefixes: ['legal.', 'site.links'] },
  { key: 'benachrichtigungen', label: t('Benachrichtigungen'), icon: <NotificationsRounded />, prefixes: ['webhook.'] },
  { key: 'import', label: t('Import'), icon: <MoveDownRounded />, prefixes: [] },
  { key: 'system', label: t('System'), icon: <DnsRounded />, prefixes: ['system.', 'metrics.'] },
];

const RECOMMENDED_BLOCKED = [
  '.exe',
  '.msi',
  '.msix',
  '.bat',
  '.cmd',
  '.com',
  '.scr',
  '.pif',
  '.cpl',
  '.vbs',
  '.vbe',
  '.jse',
  '.wsf',
  '.wsh',
  '.ps1',
  '.hta',
  '.lnk',
  '.reg',
  '.dll',
  '.jar',
  '.apk',
];

const sectionOf = (key: string) =>
  SECTIONS.flatMap((s) => s.prefixes.map((prefix) => ({ prefix, key: s.key })))
    .filter(({ prefix }) => key === prefix || key.startsWith(prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0]?.key;

type ProviderKey = 'discord' | 'github' | 'google' | 'microsoft' | 'gitlab' | 'oidc';

const PROVIDERS: Array<{ key: ProviderKey; label: string; steps: string; console?: (values: Values) => string }> = [
  {
    key: 'discord',
    label: t('Discord'),
    steps: t('Lege im Developer Portal eine Anwendung an und füge unter OAuth2 die Redirect-Adresse hinzu.'),
    console: () => 'https://discord.com/developers/applications',
  },
  {
    key: 'github',
    label: t('GitHub'),
    steps: t(
      'Lege unter Settings › Developer settings › OAuth Apps eine App an und trage die Redirect-Adresse als Authorization callback URL ein.'
    ),
    console: (values) => `${String(values['auth.github.baseUrl'] || 'https://github.com')}/settings/developers`,
  },
  {
    key: 'google',
    label: t('Google'),
    steps: t(
      'Lege in der Google Cloud Console unter APIs und Dienste › Anmeldedaten eine OAuth-Client-ID vom Typ Webanwendung an und trage die Redirect-Adresse als autorisierte Weiterleitungs-URI ein.'
    ),
    console: () => 'https://console.cloud.google.com/apis/credentials',
  },
  {
    key: 'microsoft',
    label: t('Microsoft'),
    steps: t(
      'Registriere im Microsoft Entra Admin Center unter App-Registrierungen eine App mit der Plattform Web und der Redirect-Adresse. Unter Zertifikate und Geheimnisse erstellst du das Client-Secret.'
    ),
    console: () => 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
  },
  {
    key: 'gitlab',
    label: t('GitLab'),
    steps: t(
      'Lege unter Einstellungen › Anwendungen eine vertrauliche Anwendung mit den Scopes openid und profile und der Redirect-Adresse an.'
    ),
    console: (values) => `${String(values['auth.gitlab.baseUrl'] || 'https://gitlab.com')}/-/user_settings/applications`,
  },
  {
    key: 'oidc',
    label: 'OIDC',
    steps: t(
      'Für Authentik, Keycloak, Authelia, Zitadel, Pocket ID und andere OpenID-Connect-Anbieter. Lege dort einen vertraulichen Client (Authorization Code) mit der Redirect-Adresse an.'
    ),
  },
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const expiryOptions = (unlimited?: string) =>
  EXPIRY_CHOICES.map((choice: ExpiryChoice) => ({
    value: choice,
    label: choice === 'never' && unlimited ? unlimited : expiryLabel(choice),
  }));

function SchemeSwatches({ seed }: { seed: string }) {
  const swatches = useMemo(() => {
    try {
      const dark = buildScheme(seed, true);
      const light = buildScheme(seed, false);
      return [
        { label: t('Primär'), colors: [light.primary, dark.primary] },
        { label: t('Container'), colors: [light.primaryContainer, dark.primaryContainer] },
        { label: t('Sekundär'), colors: [light.secondaryContainer, dark.secondaryContainer] },
        { label: t('Tertiär'), colors: [light.tertiaryContainer, dark.tertiaryContainer] },
        { label: t('Fläche'), colors: [light.surfaceContainer, dark.surfaceContainer] },
      ];
    } catch {
      return [];
    }
  }, [seed]);
  return (
    <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }} aria-label={t('Farbvorschau hell und dunkel')}>
      {swatches.map((swatch) => (
        <Box key={swatch.label} sx={{ textAlign: 'center' }}>
          <Box
            sx={{ display: 'flex', borderRadius: `${radius.sm}px`, overflow: 'hidden', boxShadow: `inset 0 0 0 1px ${c.outlineVariant}` }}
          >
            {swatch.colors.map((color, index) => (
              <Box key={index} sx={{ width: 26, height: 32, bgcolor: color, transition: 'background-color 300ms ease' }} />
            ))}
          </Box>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {swatch.label}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

export function SettingsPanel({
  initial,
  currentUserTotp,
  currentUserWayIn,
  mailReady,
  initialSection = 'allgemein',
  onSaved,
  storage,
  backups,
  webhooks,
  imports,
}: {
  initial: SettingsPayload;
  currentUserTotp: boolean;
  currentUserWayIn: boolean;
  mailReady: boolean;
  initialSection?: string;
  onSaved: (payload: SettingsPayload) => void;
  storage: StorageInfo;
  backups: BackupInfo;
  webhooks: AdminBoot['webhooks'];
  imports: AdminBoot['imports'];
}) {
  const toast = useToast();
  const sudo = useSudo();
  const applySeed = useThemeSeed();
  const [saved, setSaved] = useState<Values>(initial.values);
  const [draft, setDraft] = useState<Values>(initial.values);
  const [secretSet, setSecretSet] = useState(initial.secrets);
  const [secrets, setSecrets] = useState<Record<string, string | undefined>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [section, setSection] = useState<SectionKey>(() =>
    SECTIONS.some((candidate) => candidate.key === initialSection) ? (initialSection as SectionKey) : 'allgemein'
  );
  const [provider, setProvider] = useState<ProviderKey>(
    () => PROVIDERS.find(({ key }) => initial.values[`auth.${key}.enabled`] === true)?.key || 'discord'
  );
  const [busy, setBusy] = useState(false);
  const [clamTesting, setClamTesting] = useState(false);
  const [clamResult, setClamResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [mailTo, setMailTo] = useState('');
  const [mailTesting, setMailTesting] = useState(false);

  const changedKeys = useMemo(() => {
    const keys = Object.keys(draft).filter((key) => !same(draft[key], saved[key]));
    for (const [key, value] of Object.entries(secrets)) if (value !== undefined) keys.push(key);
    return keys;
  }, [draft, saved, secrets]);
  const dirtySections = new Set(changedKeys.map(sectionOf));

  const v = <T extends SettingValue>(key: string) => draft[key] as T;
  const set = (key: string, value: SettingValue) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const save = async () => {
    setBusy(true);
    setErrors({});
    const patch: Values = {};
    for (const key of changedKeys) patch[key] = key in secrets && secrets[key] !== undefined ? (secrets[key] as string) : draft[key];
    try {
      const result = await sudo(() => saveSettings(patch));
      setSaved(result.values);
      setDraft(result.values);
      setSecretSet(result.secrets);
      setSecrets({});
      onSaved({ ...initial, values: result.values, secrets: result.secrets });
      toast(t('Einstellungen gespeichert'), { variant: 'success' });
      if (patch['site.uiColor'] !== undefined) applySeed(result.values['site.uiColor'] as string);
      if (patch['site.title'] !== undefined || patch['site.favicon'] !== undefined) {
        toast(t('Name und Symbol siehst du nach dem Neuladen der Seite.'), { variant: 'info' });
      }
    } catch (failure) {
      if (isCancelled(failure)) return;
      if (failure instanceof ApiError && failure.field) {
        setErrors({ [failure.field]: failure.message });
        const target = sectionOf(failure.field);
        if (target) setSection(target);
      }
      toast(errorMessage(failure), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setDraft(saved);
    setSecrets({});
    setErrors({});
  };

  const text = (
    key: string,
    label: string,
    description: ReactNode,
    options: { placeholder?: string; mono?: boolean; helper?: string } = {}
  ) => (
    <SettingRow label={label} description={description} stacked>
      <TextField
        value={(v<string>(key) ?? '') as string}
        onChange={(event) => set(key, event.target.value)}
        placeholder={options.placeholder}
        size="small"
        fullWidth
        error={!!errors[key]}
        helperText={errors[key] || options.helper}
        slotProps={{ htmlInput: { 'aria-label': label, spellCheck: false, style: options.mono ? { fontFamily: fonts.mono } : undefined } }}
      />
    </SettingRow>
  );

  const toggle = (key: string, label: string, description: ReactNode) => (
    <SwitchRow
      id={`setting-${key}`}
      label={label}
      description={errors[key] || description}
      checked={Boolean(v<boolean>(key))}
      onChange={(value) => set(key, value)}
    />
  );

  const number = (key: string, label: string, description: ReactNode, { min, max, unit }: { min: number; max: number; unit: string }) => (
    <SettingRow label={label} description={description}>
      <TextField
        type="number"
        size="small"
        value={v<number>(key)}
        onChange={(event) => set(key, event.target.value === '' ? '' : Number(event.target.value))}
        error={!!errors[key]}
        helperText={errors[key]}
        sx={{ width: 150 }}
        slotProps={{
          htmlInput: { min, max, 'aria-label': label },
          input: {
            endAdornment: (
              <Typography variant="body2" sx={{ color: 'text.secondary', ml: 1 }}>
                {unit}
              </Typography>
            ),
          },
        }}
      />
    </SettingRow>
  );

  const choice = (key: string, label: string, description: ReactNode, options: Array<{ value: string; label: string }>) => (
    <SettingRow label={label} description={errors[key] || description} stacked>
      <ToggleButtonGroup
        exclusive
        value={v<string>(key)}
        onChange={(_e, next) => next && set(key, next)}
        aria-label={label}
        sx={{ flexWrap: 'wrap' }}
      >
        {options.map((option) => (
          <ToggleButton key={option.value} value={option.value}>
            {option.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </SettingRow>
  );

  const select = (key: string, label: string, description: ReactNode, options: Array<{ value: string; label: ReactNode }>) => (
    <SettingRow label={label} description={errors[key] || description}>
      <TextField
        select
        size="small"
        value={(v<string>(key) ?? '') as string}
        onChange={(event) => set(key, event.target.value)}
        error={!!errors[key]}
        sx={{ width: { xs: '100%', sm: 320 }, flexShrink: 0 }}
        slotProps={{ select: { SelectDisplayProps: { 'aria-label': label } } }}
      >
        {options.map((option) => (
          <MenuItem key={option.value} value={option.value}>
            {option.label}
          </MenuItem>
        ))}
      </TextField>
    </SettingRow>
  );

  const styleSelect = (key: string, label: string, description: ReactNode, styles: UrlStyle[]) => (
    <SettingRow label={label} description={errors[key] || description} htmlFor={`setting-${key}`} stacked>
      <UrlStyleSelect
        id={`setting-${key}`}
        label=""
        value={v<string>(key) as UrlStyle}
        styles={styles}
        onChange={(style) => style && set(key, style)}
        error={Boolean(errors[key])}
        examples
        hint
      />
    </SettingRow>
  );

  const list = (key: string, label: string, description: ReactNode, placeholder: string) => (
    <SettingRow label={label} description={description} stacked>
      <Autocomplete
        multiple
        freeSolo
        options={[]}
        value={(v<string[]>(key) || []) as string[]}
        onChange={(_e, next) => set(key, (next as string[]).map((item) => item.trim()).filter(Boolean))}
        renderValue={(value, getItemProps) =>
          value.map((option, index) => <Chip size="small" label={option} {...getItemProps({ index })} key={option} />)
        }
        renderInput={(params) => (
          <TextField
            {...params}
            size="small"
            placeholder={placeholder}
            error={!!errors[key]}
            helperText={errors[key] || t('Mit Enter hinzufügen')}
          />
        )}
      />
    </SettingRow>
  );

  const secret = (key: string, label: string, description: ReactNode) => {
    const stored = secretSet[key];
    const pending = secrets[key];
    return (
      <SettingRow label={label} description={description} stacked>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
          <TextField
            type="password"
            size="small"
            fullWidth
            value={pending ?? ''}
            placeholder={stored && pending === undefined ? t('Gespeichert. Zum Ändern neu eingeben.') : ''}
            onChange={(event) =>
              setSecrets((prev) => ({ ...prev, [key]: event.target.value === '' && !stored ? undefined : event.target.value }))
            }
            error={!!errors[key]}
            helperText={errors[key] || (pending === '' ? t('Wird beim Speichern entfernt.') : undefined)}
            slotProps={{ htmlInput: { autoComplete: 'off', 'aria-label': label, spellCheck: false } }}
          />
          {stored && pending === undefined && (
            <Button onClick={() => setSecrets((prev) => ({ ...prev, [key]: '' }))} sx={{ flexShrink: 0 }}>
              {t('Entfernen')}
            </Button>
          )}
        </Box>
      </SettingRow>
    );
  };

  const longText = (key: string, label: string, description: ReactNode, max: number) => (
    <SettingRow label={label} description={description} stacked>
      <TextField
        fullWidth
        multiline
        minRows={5}
        maxRows={18}
        value={(v<string>(key) ?? '') as string}
        onChange={(event) => set(key, event.target.value)}
        error={!!errors[key]}
        helperText={
          errors[key] ||
          t('{count} von {max} Zeichen', { count: formatNumber(((v<string>(key) as string) || '').length), max: formatNumber(max) })
        }
        slotProps={{ htmlInput: { 'aria-label': label, maxLength: max } }}
      />
    </SettingRow>
  );

  const redirectBox = (value: string) => (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        mt: 0.75,
        pl: 1.5,
        pr: 0.5,
        py: 0.5,
        borderRadius: `${radius.sm}px`,
        bgcolor: c.surfaceContainerHighest,
        color: 'text.primary',
        fontFamily: fonts.mono,
        fontSize: '0.8125rem',
        wordBreak: 'break-all',
      }}
    >
      <Box sx={{ flex: 1 }}>{value}</Box>
      <CopyIconButton
        value={value}
        label={t('Adresse kopieren')}
        message={t('Redirect-Adresse kopiert')}
        icon={<ContentCopyRounded fontSize="inherit" />}
        size="small"
      />
    </Box>
  );

  const providerPanel = (key: ProviderKey) => {
    const meta = PROVIDERS.find((candidate) => candidate.key === key)!;
    const name = key === 'oidc' ? v<string>('auth.oidc.name') || 'SSO' : meta.label;
    const consoleUrl = meta.console ? meta.console(draft) : null;
    return (
      <Stack spacing={4}>
        <SettingsSection title={t('{label} verbinden', { label: meta.label })} description={meta.steps}>
          <Box sx={{ px: { xs: 2, sm: 3 }, py: 2.25 }}>
            <Typography variant="body2" component="div" sx={{ color: 'text.secondary' }}>
              Redirect-Adresse:
              {redirectBox(initial.redirectUris[key] || '')}
            </Typography>
            {consoleUrl && (
              <Link
                href={consoleUrl}
                target="_blank"
                rel="noopener noreferrer"
                underline="hover"
                variant="body2"
                sx={{ display: 'inline-block', mt: 1.5 }}
              >
                {t('Zur Einrichtung bei {label}', { label: meta.label })}{' '}
                <OpenInNewRounded sx={{ fontSize: 14, verticalAlign: 'middle' }} />
              </Link>
            )}
          </Box>
          {key === 'oidc' && text('auth.oidc.name', t('Name auf dem Knopf'), t('Zum Beispiel „Authentik“ oder der Name deines Vereins.'))}
          {key === 'oidc' &&
            text('auth.oidc.issuer', t('Issuer'), t('Die Adresse des Anbieters, unter der /.well-known/openid-configuration liegt.'), {
              mono: true,
              placeholder: `https://auth.example.com/application/o/${siteSlug()}`,
            })}
          {key === 'github' &&
            text('auth.github.baseUrl', t('GitHub-Adresse'), t('Nur für GitHub Enterprise Server ändern.'), {
              mono: true,
              placeholder: 'https://github.com',
            })}
          {key === 'gitlab' &&
            text('auth.gitlab.baseUrl', t('GitLab-Adresse'), t('Für eine eigene GitLab-Instanz deren Adresse eintragen.'), {
              mono: true,
              placeholder: 'https://gitlab.com',
            })}
          {key === 'microsoft' &&
            text(
              'auth.microsoft.tenant',
              t('Mandant'),
              t('common für alle Konten, organizations nur Arbeits- und Schulkonten, consumers nur private Konten, oder die Mandanten-ID.'),
              {
                mono: true,
              }
            )}
          {text(`auth.${key}.clientId`, 'Client-ID', undefined, { mono: true })}
          {secret(`auth.${key}.clientSecret`, t('Client-Secret'), t('Wird nach dem Speichern nicht wieder angezeigt.'))}
          {key === 'oidc' &&
            text('auth.oidc.scopes', t('Scopes'), t('Durch Leerzeichen getrennt, beginnend mit openid.'), {
              mono: true,
              placeholder: t('openid profile email'),
            })}
          {toggle(
            `auth.${key}.enabled`,
            t('Anmeldung mit {name}', { name }),
            t('Zeigt „Mit {name} anmelden“. Wer schon ein Konto hat, verknüpft {name2} unter Konto › Sicherheit.', { name, name2: name })
          )}
          {toggle(
            `auth.${key}.allowRegistration`,
            t('Neue Konten mit {name}', { name }),
            t('Wer noch kein Konto hat, kann eins anlegen. Es gelten die Regeln unter Anmeldung › Registrierung.')
          )}
        </SettingsSection>
        {key === 'oidc' && (
          <SettingsSection
            title={t('Gruppen')}
            description={t('Bestimme mit den Gruppen aus deinem Anbieter, wer sich anmelden darf und wer Admin ist.')}
          >
            {text('auth.oidc.groupsClaim', t('Claim mit den Gruppen'), t('Meist groups. Manche Anbieter nennen ihn roles.'), {
              mono: true,
              placeholder: 'groups',
            })}
            {list(
              'auth.oidc.allowedGroups',
              t('Erlaubte Gruppen'),
              t(
                'Leer: alle, die sich beim Anbieter anmelden können. Sonst muss man in mindestens einer dieser Gruppen sein, auch für bestehende Konten.'
              ),
              t('Gruppe')
            )}
            {(v<string[]>('auth.oidc.allowedGroups') || []).length > 0 &&
              toggle(
                'auth.oidc.groupsSkipInvite',
                t('Gruppenmitglieder brauchen keine Einladung'),
                t('Mitglieder der erlaubten Gruppen dürfen sich registrieren, auch wenn sonst eine Einladung nötig ist.')
              )}
            {list(
              'auth.oidc.adminGroups',
              t('Admin-Gruppen'),
              t('Wer in einer dieser Gruppen ist, wird bei der Anmeldung Admin.'),
              t('Gruppe')
            )}
            {(v<string[]>('auth.oidc.adminGroups') || []).length > 0 &&
              toggle(
                'auth.oidc.syncAdmins',
                t('Admin-Rechte bei jeder Anmeldung abgleichen'),
                t(
                  'Wer nicht mehr in einer Admin-Gruppe ist, verliert die Admin-Rechte bei der nächsten Anmeldung. Das letzte Admin-Konto bleibt Admin.'
                )
              )}
          </SettingsSection>
        )}
        {key === 'discord' && (
          <SettingsSection title={t('Discord-Server')} description={t('Neue Konten nur für Mitglieder deines Discord-Servers.')}>
            {text(
              'auth.discord.guildId',
              'Server-ID',
              t('Rechtsklick auf den Server › Server-ID kopieren, dafür den Entwicklermodus aktivieren. Leer: jedes Discord-Konto.'),
              { mono: true, placeholder: '123456789012345678' }
            )}
            {v<string>('auth.discord.guildId') &&
              list(
                'auth.discord.roleIds',
                t('Benötigte Rollen'),
                t('Optional: Rollen-IDs, von denen man mindestens eine haben muss.'),
                'Rollen-ID'
              )}
            {v<string>('auth.discord.guildId') &&
              toggle(
                'auth.discord.guildSkipsInvite',
                t('Mitglieder brauchen keine Einladung'),
                t('Mitglieder deines Servers dürfen sich auch dann registrieren, wenn sonst eine Einladung nötig ist.')
              )}
          </SettingsSection>
        )}
        {key === 'discord' && (
          <SettingsSection
            title={t('Discord-App')}
            description={t(
              'Speichert Anhänge aus Discord dauerhaft: Rechtsklick auf eine Nachricht › Apps › „In {name} speichern“ oder /hochladen. Für Konten, die mit Discord verknüpft sind.',
              { name: siteName() }
            )}
          >
            {toggle(
              'auth.discord.app',
              t('Discord-App einschalten'),
              t(
                'Damit die App auch auf fremden Servern und in DMs geht, schalte im Developer Portal unter Installation „User Install“ ein.'
              )
            )}
            {text('auth.discord.publicKey', t('Public Key'), t('Steht im Developer Portal unter General Information.'), { mono: true })}
            <DiscordAppTools unsaved={changedKeys.some((name) => name.startsWith('auth.discord.'))} />
          </SettingsSection>
        )}
      </Stack>
    );
  };

  const runClamTest = async () => {
    setClamTesting(true);
    setClamResult(null);
    try {
      const result = await testClamav({
        host: String(v<string>('clamav.host') || ''),
        port: v<number>('clamav.port'),
        socket: String(v<string>('clamav.socket') || ''),
      });
      setClamResult({
        ok: result.detects,
        text: result.detects
          ? t('{version} antwortet nach {ms} ms und erkennt die Testsignatur.', { version: result.version, ms: formatNumber(result.ms) })
          : t('{version} antwortet, hat die Testsignatur aber nicht erkannt. Prüfe die Signaturen von ClamAV.', {
              version: result.version,
            }),
      });
    } catch (failure) {
      setClamResult({ ok: false, text: errorMessage(failure) });
    } finally {
      setClamTesting(false);
    }
  };

  const runMailTest = async () => {
    setMailTesting(true);
    try {
      const result = await testMail(mailTo.trim());
      toast(t('Testnachricht an {to} verschickt ({ms} ms).', { to: result.to, ms: formatNumber(result.ms) }), {
        variant: 'success',
        duration: 6000,
      });
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error', duration: 9000 });
    } finally {
      setMailTesting(false);
    }
  };

  const mailUnsaved = changedKeys.some((key) => key.startsWith('mail.'));

  const baseUrl = v<string>('site.baseUrl');
  const originMismatch = baseUrl && baseUrl !== window.location.origin;
  const enforce = v<string>('auth.enforceMfa');
  const lockoutRisk = enforce !== 'off' && !currentUserTotp;
  const passwordless = v<boolean>('auth.passwordLogin') === false;
  const passwordlessRisk = passwordless && saved['auth.passwordLogin'] !== false && !currentUserWayIn;

  const content: Record<SectionKey, ReactNode> = {
    allgemein: (
      <Stack spacing={4}>
        <SettingsSection title={t('Seite')}>
          {text('site.title', t('Name'), t('Erscheint im Browser-Tab, auf der Anmeldeseite und in Link-Vorschauen.'))}
          {text(
            'site.baseUrl',
            t('Basis-URL'),
            t(
              'Die öffentliche Adresse, unter der {name} erreichbar ist. Daraus entstehen alle Links, und Passkeys sind an diese Domain gebunden.',
              { name: siteName() }
            ),
            { mono: true, placeholder: 'https://share.example.com' }
          )}
          {originMismatch && (
            <Box sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>
              <Alert severity="warning">
                {t('Du öffnest die Seite gerade über {origin}. Links und Passkeys verwenden {baseUrl}.', {
                  origin: window.location.origin,
                  baseUrl,
                })}
              </Alert>
            </Box>
          )}
          <SettingRow
            label={t('Symbol')}
            description={t(
              'Adresse eines Bildes (PNG oder SVG). Leer lassen für das eingebaute Symbol. Eigene Dateien legst du in den Ordner public und gibst den Pfad an, z. B. /logo.png.'
            )}
            stacked
          >
            <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
              <BrandMark src={v<string>('site.favicon') || ''} title={v<string>('site.title') || 'M'} size={40} />
              <TextField
                size="small"
                fullWidth
                value={v<string>('site.favicon') || ''}
                onChange={(event) => set('site.favicon', event.target.value)}
                error={!!errors['site.favicon']}
                helperText={errors['site.favicon']}
                slotProps={{ htmlInput: { 'aria-label': t('Symbol'), spellCheck: false, style: { fontFamily: fonts.mono } } }}
              />
            </Box>
          </SettingRow>
          {text('site.copyright', t('Fußzeile'), t('Kurzer Text unter Ansichts- und Anmeldeseiten, z. B. © 2026 Dein Name.'))}
        </SettingsSection>
        <SettingsSection
          title={t('Farbe der Oberfläche')}
          description={t('Aus einer Grundfarbe berechnet {name} alle Farben für helles und dunkles Design.', { name: siteName() })}
        >
          <SettingRow label={t('Grundfarbe')} description={t('Wird nach dem Speichern sofort übernommen.')} stacked>
            <Stack spacing={2}>
              <ColorField
                label={t('Grundfarbe')}
                value={v<string>('site.uiColor')}
                onChange={(hex) => set('site.uiColor', hex)}
                error={!!errors['site.uiColor']}
                helperText={errors['site.uiColor']}
              />
              <SchemeSwatches seed={v<string>('site.uiColor')} />
            </Stack>
          </SettingRow>
        </SettingsSection>
        <SettingsSection title={t('Sprache')} description={t('Jeder kann die Sprache im eigenen Konto ändern.')}>
          {choice('site.language', t('Standardsprache'), t('Für Besucher und alle, die im Konto nichts anderes gewählt haben.'), [
            { value: 'de', label: 'Deutsch' },
            { value: 'en', label: 'English' },
          ])}
          {toggle(
            'site.detectLanguage',
            t('Sprache des Browsers verwenden'),
            t('Besucher ohne Konto sehen {name} in der Sprache ihres Browsers, wenn es sie gibt.', { name: siteName() })
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Weitere Domains')}
          description={t(
            'Links lassen sich auch unter anderen Adressen verschicken, die auf diesen Server zeigen. Die Basis-URL bleibt die Hauptadresse.'
          )}
        >
          {list(
            'site.domains',
            t('Domains'),
            t('Jede Domain muss per DNS und Reverse-Proxy auf {name} zeigen. Anmeldung und Verwaltung laufen weiter über die Basis-URL.', {
              name: siteName(),
            }),
            'https://i.example.com'
          )}
        </SettingsSection>
        <SettingsSection title={t('App')}>
          {toggle(
            'site.pwa',
            t('Als App installierbar'),
            t('{name} lässt sich auf Handy und Computer installieren und taucht dann im Teilen-Menü auf. Braucht HTTPS.', {
              name: siteName(),
            })
          )}
          {toggle(
            'push.enabled',
            t('Push-Benachrichtigungen'),
            t(
              'Jeder kann sich Hinweise aufs Handy oder den Rechner schicken lassen, zum Beispiel bei neuen Dateien in Datei-Anfragen. Klappt auch ohne E-Mail-Server, braucht aber HTTPS.'
            )
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Versionshinweise')}
          description={t(
            'Steuert, wo die Software und ihre Version erwähnt werden. Admins sehen die Version immer unter System, den Hinweis auf Updates schaltest du dort unter Einstellungen › System ab.'
          )}
        >
          {toggle(
            'site.poweredBy',
            t('„Läuft mit MoeShare“ zeigen'),
            t('Ein kleiner Hinweis unten auf der Startseite, mit welcher Software der Server läuft.')
          )}
          {toggle(
            'site.showVersion',
            t('Versionsnummer öffentlich zeigen'),
            t(
              'Auf der Anmeldeseite, der Startseite, im Menü und unter /healthz. Abgeschaltet sieht niemand außer den Admins, welche Version läuft.'
            )
          )}
        </SettingsSection>
      </Stack>
    ),

    uploads: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('Größe und Speicher')}
          description={t('Gilt für alle, die kein eigenes Limit haben. Einzelne Benutzer stellst du unter Benutzer ein.')}
        >
          <SettingRow label={t('Größte erlaubte Datei')} description={t('Pro Upload.')} stacked>
            <BytesField
              label={t('Dateigröße')}
              value={v<number | null>('uploads.maxFileBytes')}
              onChange={(value) => set('uploads.maxFileBytes', value)}
              error={!!errors['uploads.maxFileBytes']}
              helperText={errors['uploads.maxFileBytes']}
            />
          </SettingRow>
          <SettingRow label={t('Speicher pro Benutzer')} description={t('Wie viel jedes Konto insgesamt belegen darf.')} stacked>
            <BytesField
              label={t('Speicher')}
              value={v<number | null>('uploads.defaultQuotaBytes')}
              onChange={(value) => set('uploads.defaultQuotaBytes', value)}
              error={!!errors['uploads.defaultQuotaBytes']}
              helperText={errors['uploads.defaultQuotaBytes']}
            />
          </SettingRow>
        </SettingsSection>
        <SettingsSection
          title={t('Adressen und Ablauf')}
          description={t('Voreinstellungen für alle. Jeder kann sie im Konto für sich ändern und beim Hochladen anpassen.')}
        >
          {styleSelect('uploads.urlStyle', t('Adressstil'), t('Wie neue Links aussehen.'), URL_STYLES)}
          <SettingRow
            label={t('Sprüche für den Stil „Eigene Sprüche“')}
            description={t(
              'Gilt für alle, die im Konto keine eigenen eingetragen haben. {name} setzt Zufälliges für die Platzhalter ein.',
              {
                name: siteName(),
              }
            )}
            htmlFor="setting-uploads.phrases"
            stacked
          >
            <PhrasesEditor
              id="setting-uploads.phrases"
              value={(v<string[]>('uploads.phrases') || []) as string[]}
              onChange={(next) => set('uploads.phrases', next)}
              error={errors['uploads.phrases']}
            />
          </SettingRow>
          {select(
            'uploads.defaultExpiry',
            t('Automatisch löschen nach'),
            t('Gilt, wenn beim Hochladen nichts anderes gewählt wird.'),
            expiryOptions()
          )}
          {select(
            'uploads.maxExpiry',
            t('Höchstens aufbewahren'),
            t('Spätestens nach dieser Zeit wird jeder neue Upload gelöscht, egal was gewählt wurde.'),
            expiryOptions(t('Unbegrenzt'))
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Texte')}
          description={t('Text und Code direkt einfügen statt eine Datei hochzuladen, mit Syntaxhervorhebung.')}
        >
          {toggle('uploads.texts', t('Texte erlauben'), t('Im Dashboard, mit ShareX und über die API.'))}
          <SettingRow label={t('Längster Text')} description={t('Größere Texte lädt man als Datei hoch.')} stacked>
            <BytesField
              label={t('Textgröße')}
              value={v<number | null>('uploads.textMaxBytes')}
              onChange={(value) => set('uploads.textMaxBytes', value)}
              error={!!errors['uploads.textMaxBytes']}
              helperText={errors['uploads.textMaxBytes']}
            />
          </SettingRow>
        </SettingsSection>
        <SettingsSection title={t('Verarbeitung')}>
          {toggle(
            'uploads.preview',
            t('Vorschaubilder'),
            t('Kleinere Vorschauen für Bilder und Standbilder für Videos. Macht die Galerie deutlich schneller.')
          )}
          {toggle(
            'uploads.removeMetadata',
            t('Standortdaten entfernen'),
            t('Löscht GPS-Koordinaten aus Fotos, bevor sie öffentlich erreichbar sind.')
          )}
          {toggle(
            'uploads.dominantColor',
            t('Hauptfarbe erkennen'),
            t('Bestimmt die prägende Farbe eines Bildes für Ansichtsseite und Discord-Rand.')
          )}
          {choice(
            'uploads.webVideo',
            t('Videos für alle Browser'),
            t(
              'Videos im HEVC- oder 10-Bit-Format, MKV, AVI und ähnliche zeigen viele Browser nur schwarz. {name} legt dafür im Hintergrund eine H.264-Fassung an, das Original bleibt zum Herunterladen.',
              { name: siteName() }
            ),
            [
              { value: 'auto', label: t('Bei Bedarf umwandeln') },
              { value: 'off', label: t('Nur das Original') },
            ]
          )}
          {toggle(
            'uploads.hls',
            t('Videos als Stream (HLS)'),
            t('Wandelt Videos zusätzlich in einen Stream um. Lädt große Videos schneller, braucht aber mehr Speicher und Rechenzeit.')
          )}
          {toggle(
            'uploads.urlFetch',
            t('Hochladen per Link'),
            t('Im Dashboard Dateien direkt aus dem Internet übernehmen. Adressen im internen Netz sind immer gesperrt.')
          )}
          {toggle(
            'uploads.phone',
            t('Vom Handy hochladen'),
            t(
              'Im Dashboard erscheint ein QR-Code. Wer ihn mit dem Handy scannt, lädt ohne Anmeldung Fotos und Dateien ins eigene Konto, bis zu 15 Minuten lang.'
            )
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Netzlaufwerk, Terminal und Browser')}
          description={t('Weitere Wege zu den eigenen Dateien. Alle melden sich mit einem Token aus dem Konto an.')}
        >
          {toggle(
            'uploads.webdav',
            t('Netzlaufwerk (WebDAV)'),
            t('Windows, macOS, Linux und Apps wie rclone binden die eigenen Dateien und Alben unter /dav als Laufwerk ein.')
          )}
          {toggle(
            'uploads.terminal',
            t('Hochladen aus dem Terminal'),
            t('curl -T datei {url}/up/ schickt eine Datei ab und antwortet mit dem Link.', { url: String(v<string>('site.baseUrl') || '') })
          )}
          {toggle(
            'uploads.extension',
            t('Browser-Erweiterung'),
            t('Jeder kann unter Konto eine fertig eingerichtete Erweiterung für Chrome, Edge und Firefox herunterladen.')
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Private Dateien und Freigabelinks')}
          description={t(
            'Private Dateien sieht nur, wer sie hochgeladen hat. Mit Freigabelinks öffnet man sie für einzelne Leute, auch mit Ablauf und Passwort.'
          )}
        >
          {toggle(
            'uploads.shareLinks',
            t('Freigabelinks erlauben'),
            t('Ausgeschaltet führen bestehende Freigabelinks ins Leere, private Dateien bleiben privat.')
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Hochladen ohne Konto')}
          description={t(
            'Auf der Startseite und unter /gast lädt dann jeder hoch, ohne sich anzumelden. Schalte das nur ein, wenn du die Meldungen im Blick hast.'
          )}
        >
          {toggle('guests.enabled', t('Für alle erlauben'), t('Wer hochlädt, bekommt den Link und eine Adresse zum Löschen.'))}
          <GuestAccountField
            value={(v<string>('guests.account') ?? '') as string}
            onChange={(name) => set('guests.account', name)}
            error={errors['guests.account']}
          />
          {choice('guests.types', t('Erlaubte Dateien'), t('Gesperrte Dateitypen bleiben immer gesperrt.'), [
            { value: 'images', label: t('Nur Bilder') },
            { value: 'media', label: t('Bilder, Videos und Audio') },
            { value: 'any', label: t('Alles') },
          ])}
          <SettingRow label={t('Größte erlaubte Datei')} stacked>
            <BytesField
              label={t('Dateigröße')}
              value={v<number | null>('guests.maxFileBytes')}
              onChange={(value) => set('guests.maxFileBytes', value)}
              error={!!errors['guests.maxFileBytes']}
              helperText={errors['guests.maxFileBytes']}
            />
          </SettingRow>
          {select(
            'guests.expiry',
            t('Löschen nach'),
            t('Dateien ohne Konto verschwinden nach dieser Zeit immer.'),
            expiryOptions().filter((option) => option.value !== 'never')
          )}
          {number(
            'guests.perDay',
            t('Uploads am Tag'),
            t('Pro Internetanschluss. Gemerkt wird nur ein Kürzel, das täglich wechselt, keine IP-Adresse.'),
            { min: 1, max: 1000, unit: t('Dateien') }
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Große Dateien')}
          description={t('Im Browser gehen große Dateien in Teilen hoch. Bricht die Verbindung ab, geht es an derselben Stelle weiter.')}
        >
          {toggle(
            'uploads.chunked',
            t('Fortsetzbare Uploads'),
            t('Gilt im Dashboard und über die API unter /api/uploads. ShareX lädt weiter in einem Stück hoch.')
          )}
          {number(
            'uploads.resumeHours',
            t('Unfertige Uploads aufbewahren'),
            t('So lange lässt sich ein abgebrochener Upload fortsetzen. Danach räumt {name} die Teile weg.', { name: siteName() }),
            { min: 1, max: 168, unit: t('Stunden') }
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Versionen und Duplikate')}
          description={t('Neue Fassungen ersetzen eine Datei, ohne dass sich ihre Links ändern.')}
        >
          {toggle(
            'uploads.versions',
            t('Ältere Fassungen aufbewahren'),
            t('Wer eine Datei ersetzt oder im Editor bearbeitet, kann zur vorherigen Fassung zurück. Alte Fassungen zählen zum Speicher.')
          )}
          {number('uploads.versionsKeep', t('Fassungen pro Datei'), t('Ältere werden automatisch gelöscht. Originale bleiben.'), {
            min: 1,
            max: 100,
            unit: t('Stück'),
          })}
          {toggle(
            'uploads.deduplicate',
            t('Gleiche Dateien nur einmal speichern'),
            t(
              'Lädt jemand dieselbe Datei mehrmals hoch, liegt sie nur einmal auf der Festplatte und zählt nur einmal. Gilt für Dateien auf dem Server, nicht in S3.'
            )
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Unbenutzte Dateien')}
          description={t(
            'Dateien, die lange niemand aufgerufen oder heruntergeladen hat, laufen nach einer Vorwarnung ab und landen im Papierkorb. Favoriten, Dateien mit eigener Ablaufzeit, gesperrte und geplante Dateien bleiben.'
          )}
        >
          {select('retention.unused', t('Ablaufen lassen'), t('Gezählt ab dem letzten Aufruf. Braucht die Statistik.'), [
            { value: 'off', label: t('Nie') },
            { value: '30d', label: t('Nach 30 Tagen ohne Aufruf') },
            { value: '60d', label: t('Nach 60 Tagen ohne Aufruf') },
            { value: '90d', label: t('Nach 90 Tagen ohne Aufruf') },
            { value: '180d', label: t('Nach einem halben Jahr ohne Aufruf') },
            { value: '365d', label: t('Nach einem Jahr ohne Aufruf') },
            { value: '730d', label: t('Nach zwei Jahren ohne Aufruf') },
          ])}
          {select(
            'retention.grace',
            t('Vorwarnung'),
            t('So lange haben die Besitzer Zeit, die Dateien zu behalten. Sie bekommen dazu eine E-Mail oder Push-Nachricht.'),
            [
              { value: '3d', label: t('3 Tage') },
              { value: '7d', label: t('7 Tage') },
              { value: '14d', label: t('14 Tage') },
              { value: '30d', label: t('30 Tage') },
            ]
          )}
          {toggle('retention.admins', t('Auch für Admins'), t('Ausgeschaltet bleiben die Dateien von Admins immer.'))}
          <RetentionPreviewCard
            dirty={changedKeys.some((key) => key.startsWith('retention.') || key === 'stats.enabled' || key === 'stats.retentionDays')}
            version={JSON.stringify([
              saved['retention.unused'],
              saved['retention.grace'],
              saved['retention.admins'],
              saved['stats.enabled'],
              saved['stats.retentionDays'],
            ])}
          />
        </SettingsSection>
        <SettingsSection
          title={t('Dateitypen')}
          description={t('Bestimmt, welche Endungen als Bild, Video oder Audio gelten. Andere Dateien werden als Datei gespeichert.')}
        >
          {list('uploads.formats.image', t('Bilder'), t('GIFs sind immer dabei.'), t('Endung, z. B. .avif'))}
          {list('uploads.formats.video', t('Videos'), undefined, t('Endung, z. B. .m4v'))}
          {list('uploads.formats.audio', t('Audio'), undefined, t('Endung, z. B. .opus'))}
        </SettingsSection>
        <SettingsSection
          title={t('Gesperrte Dateitypen')}
          description={t(
            'Solche Dateien werden nicht angenommen, auch nicht über Datei-Anfragen oder die Discord-App. Admins dürfen sie trotzdem hochladen.'
          )}
        >
          {list('uploads.blockedTypes', t('Gesperrte Endungen'), undefined, t('Endung, z. B. .exe'))}
          <SettingRow
            label={t('Empfohlene Liste')}
            description={t('Programme und Skripte für Windows, Java und Android: {list}', { list: RECOMMENDED_BLOCKED.join(' ') })}
          >
            <Button
              variant="tonal"
              onClick={() =>
                set(
                  'uploads.blockedTypes',
                  Array.from(new Set([...((v<string[]>('uploads.blockedTypes') || []) as string[]), ...RECOMMENDED_BLOCKED]))
                )
              }
            >
              {t('Übernehmen')}
            </Button>
          </SettingRow>
          {toggle(
            'uploads.blockPrograms',
            t('Programme am Inhalt erkennen'),
            t('Lehnt Programme für Windows, Linux und macOS auch dann ab, wenn sie umbenannt wurden, etwa von .exe in .png.')
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Ende-zu-Ende-Verschlüsselung')}
          description={t(
            'Dateien und Texte lassen sich schon im Browser verschlüsseln. Den Schlüssel enthält nur der Link, auch Admins sehen den Inhalt nicht. Bei Meldungen wird der Link mit Schlüssel mitgeschickt.'
          )}
        >
          {toggle(
            'uploads.encrypted',
            t('Verschlüsselte Uploads erlauben'),
            t('Ausgeschaltet nimmt der Server keine verschlüsselten Dateien mehr an.')
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Hotlink-Schutz')}
          description={t(
            'Verhindert, dass andere Seiten Bilder und Videos direkt von diesem Server einbinden. Vorschauen in Discord, Telegram und ähnlichen Diensten funktionieren weiter, wer einen Direktlink anklickt, landet auf der Ansichtsseite.'
          )}
        >
          {toggle('hotlink.enabled', t('Hotlink-Schutz einschalten'), t('Gilt für alle direkten Dateilinks.'))}
          {list(
            'hotlink.allowed',
            t('Erlaubte Seiten'),
            t('Diese Seiten dürfen trotzdem einbinden. Mit *.example.org sind alle Subdomains erlaubt. Eigene Domains sind immer erlaubt.'),
            'forum.example.org'
          )}
          {toggle(
            'hotlink.allowEmpty',
            t('Abrufe ohne Herkunft erlauben'),
            t(
              'Apps, Feed-Reader und manche Browser schicken nicht mit, von welcher Seite sie kommen. Ausgeschaltet bekommen sie keine Dateien mehr, Link-Vorschauen von Discord, Telegram und Co. gehen trotzdem.'
            )
          )}
        </SettingsSection>
      </Stack>
    ),

    bilder: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('Bilder optimieren')}
          description={t(
            'Rechnet hochgeladene Bilder in ein sparsameres Format um. Sichtbar ändert sich nichts, die Dateien werden aber deutlich kleiner.'
          )}
        >
          {toggle(
            'images.optimize',
            t('Beim Hochladen optimieren'),
            t('Gilt für JPEG, PNG, WebP, AVIF und TIFF. GIFs bleiben, wie sie sind. Jeder kann es im Konto für sich abschalten.')
          )}
          {choice('images.format', t('Format'), t('WebP klappt überall, AVIF ist noch kleiner, braucht aber mehr Rechenzeit.'), [
            { value: 'keep', label: t('Beibehalten') },
            { value: 'webp', label: 'WebP' },
            { value: 'avif', label: 'AVIF' },
          ])}
          {number('images.quality', t('Qualität'), t('82 ist ein guter Mittelweg. PNG-Grafiken werden immer verlustfrei gespeichert.'), {
            min: 40,
            max: 100,
            unit: '%',
          })}
          {number('images.maxDimension', t('Größte Kantenlänge'), t('Größere Bilder werden verkleinert. 0 heißt: nie verkleinern.'), {
            min: 0,
            max: 30000,
            unit: 'px',
          })}
          {toggle(
            'images.keepOriginal',
            t('Original aufheben'),
            t('Das unveränderte Bild bleibt als ältere Fassung erhalten. Braucht eingeschaltete Versionen unter Uploads.')
          )}
          {toggle(
            'images.convertHeic',
            t('iPhone-Fotos umwandeln'),
            t('HEIC zeigen viele Browser nicht an. Neue Fotos in diesem Format werden beim Hochladen zu JPEG.')
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Text in Bildern')}
          description={t(
            'Liest Text aus Bildschirmfotos, Memes und eingescannten Seiten. Er lässt sich danach suchen, markieren und kopieren. Alles passiert auf diesem Server.'
          )}
        >
          {toggle('ocr.enabled', t('Text erkennen'), t('Läuft im Hintergrund, auch für Bilder, die schon da sind.'))}
          <OcrTools
            languages={(v<string[]>('ocr.languages') || []) as string[]}
            onLanguages={(next) => set('ocr.languages', next)}
            error={errors['ocr.languages']}
            unsaved={changedKeys.some((name) => name.startsWith('ocr.'))}
          />
        </SettingsSection>
        <SettingsSection
          title={t('Bildgrößen über die Adresse')}
          description={t(
            'Mit ?w=800, ?h=600, ?fit=cover oder ?format=webp an der direkten Adresse eines Bildes liefert der Server eine passende Fassung. Passwörter, Aufruflimits und Hotlink-Schutz gelten weiter.'
          )}
        >
          {toggle(
            'images.transforms',
            t('Andere Größen und Formate liefern'),
            t('Gut für Websites und Foren, die kleinere Bilder brauchen.')
          )}
          <SettingRow
            label={t('Zwischenspeicher')}
            description={t('Fertige Fassungen werden aufgehoben, bis dieser Platz voll ist. Die ältesten fliegen zuerst raus.')}
            stacked
          >
            <BytesField
              label={t('Größe')}
              value={v<number | null>('images.transformCache')}
              onChange={(value) => set('images.transformCache', value)}
              nullLabel={t('Standard (512 MB)')}
              error={!!errors['images.transformCache']}
              helperText={errors['images.transformCache']}
            />
          </SettingRow>
        </SettingsSection>
        <SettingsSection title={t('Wasserzeichen')}>
          {toggle(
            'images.watermarks',
            t('Wasserzeichen erlauben'),
            t('Jeder kann unter Gestalten einen Text oder ein Logo festlegen, das in neue Bilder geschrieben wird.')
          )}
        </SettingsSection>
      </Stack>
    ),

    ki: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('KI-Helfer')}
          description={t(
            'Schlägt Titel, Alternativtexte und Tags vor und schreibt mit, was in Videos und Aufnahmen gesagt wird. Du bestimmst den Dienst: mit Ollama auf deinem eigenen Rechner oder jeden Anbieter mit OpenAI-kompatibler Adresse.'
          )}
        >
          {toggle('ai.enabled', t('KI-Helfer einschalten'), t('Ohne diesen Schalter verlässt nichts den Server.'))}
          <SettingRow
            label={t('Adresse des Dienstes')}
            description={t('Endet meist auf /v1. Läuft {name} in Docker, erreichst du den Rechner darunter als host.docker.internal.', {
              name: siteName(),
            })}
            htmlFor="setting-ai.baseUrl"
            stacked
          >
            <Box>
              <TextField
                id="setting-ai.baseUrl"
                size="small"
                fullWidth
                value={(v<string>('ai.baseUrl') ?? '') as string}
                onChange={(event) => set('ai.baseUrl', event.target.value)}
                placeholder="http://127.0.0.1:11434/v1"
                error={!!errors['ai.baseUrl']}
                helperText={errors['ai.baseUrl']}
                slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: fonts.mono } } }}
              />
              <AiServicePicker value={String(v<string>('ai.baseUrl') || '')} onChange={(url) => set('ai.baseUrl', url)} />
            </Box>
          </SettingRow>
          {secret('ai.apiKey', t('API-Schlüssel'), t('Ollama und LM Studio brauchen keinen.'))}
          <Box sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
            <Alert severity="info">
              {t(
                'Bei einem Dienst im Internet gehen verkleinerte Bilder und Tonspuren an dessen Betreiber. Verschlüsselte Dateien bleiben immer außen vor.'
              )}
            </Alert>
          </Box>
        </SettingsSection>
        <SettingsSection
          title={t('Bilder beschreiben')}
          description={t('Der Vorschlag erscheint beim Bearbeiten einer Datei. Gespeichert wird erst, was du übernimmst.')}
        >
          <AiModelField
            label={t('Modell')}
            description={t('Es muss Bilder verstehen. In Ollama sind das zum Beispiel qwen3-vl und gemma4.')}
            value={(v<string>('ai.visionModel') ?? '') as string}
            onChange={(model) => set('ai.visionModel', model)}
            error={errors['ai.visionModel']}
            placeholder="qwen3-vl:4b"
            baseUrl={String(v<string>('ai.baseUrl') || '')}
            apiKey={secrets['ai.apiKey']}
            newService={v<string>('ai.baseUrl') !== saved['ai.baseUrl']}
          />
          {toggle(
            'ai.autoDescribe',
            t('Alternativtexte automatisch eintragen'),
            t('Neue Bilder und Videos ohne Alternativtext bekommen gleich einen. Er lässt sich jederzeit ändern.')
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Mitschriften')}
          description={t('Aus gesprochenem Text werden Untertitel und eine durchsuchbare Mitschrift. Braucht FFmpeg auf dem Server.')}
        >
          {text(
            'ai.speechUrl',
            t('Eigene Adresse für Sprache'),
            t('Leer: dieselbe wie oben. Ollama kann keine Sprache, dafür passt zum Beispiel ein Server mit faster-whisper.'),
            {
              mono: true,
              placeholder: 'http://127.0.0.1:8000/v1',
            }
          )}
          <AiModelField
            label={t('Sprachmodell')}
            description={t('Zum Beispiel whisper-1 oder Systran/faster-whisper-small.')}
            value={(v<string>('ai.speechModel') ?? '') as string}
            onChange={(model) => set('ai.speechModel', model)}
            error={errors['ai.speechModel']}
            placeholder="whisper-1"
            baseUrl={String(v<string>('ai.speechUrl') || v<string>('ai.baseUrl') || '')}
            apiKey={secrets['ai.apiKey']}
            newService={v<string>('ai.speechUrl') !== saved['ai.speechUrl'] || v<string>('ai.baseUrl') !== saved['ai.baseUrl']}
          />
        </SettingsSection>
      </Stack>
    ),

    virenscan: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('ClamAV')}
          description={t(
            'Prüft jede hochgeladene Datei mit einem ClamAV-Daemon (clamd). Gefundene Schadsoftware wird abgewiesen und nicht gespeichert.'
          )}
        >
          {toggle('clamav.enabled', t('Uploads prüfen'), t('Erst einschalten, wenn der Test unten klappt.'))}
          {text('clamav.host', t('Host'), t('Wo clamd läuft. Im Docker-Stack heißt der Dienst clamav.'), {
            mono: true,
            placeholder: '127.0.0.1',
          })}
          {number('clamav.port', t('Port'), t('Meist 3310.'), { min: 1, max: 65535, unit: '' })}
          {text(
            'clamav.socket',
            t('Socket'),
            t('Statt Host und Port: Pfad zum Unix-Socket oder zur Named Pipe unter Windows. Hat Vorrang, wenn ausgefüllt.'),
            { mono: true, placeholder: '/run/clamav/clamd.ctl' }
          )}
          <SettingRow
            label={t('Größte geprüfte Datei')}
            description={t('Größere Dateien werden ungeprüft angenommen. Sollte zu StreamMaxLength in clamd.conf passen.')}
            stacked
          >
            <BytesField
              label={t('Dateigröße')}
              value={v<number | null>('clamav.maxBytes')}
              onChange={(value) => set('clamav.maxBytes', value)}
              nullLabel={t('Alles prüfen')}
              error={!!errors['clamav.maxBytes']}
              helperText={errors['clamav.maxBytes']}
            />
          </SettingRow>
          {choice('clamav.onError', t('Wenn ClamAV nicht antwortet'), t('Abweisen ist sicherer, Annehmen hält Uploads am Laufen.'), [
            { value: 'reject', label: t('Upload abweisen') },
            { value: 'allow', label: t('Ungeprüft annehmen') },
          ])}
        </SettingsSection>
        <SettingsSection title={t('Test')}>
          <SettingRow
            label={t('Verbindung prüfen')}
            description={t('Schickt die harmlose EICAR-Testsignatur an ClamAV. Nutzt die Werte oben, auch ungespeichert.')}
            stacked
          >
            <Box sx={{ display: 'grid', gap: 1.5 }}>
              <Box>
                <Button
                  variant="tonal"
                  onClick={runClamTest}
                  disabled={clamTesting}
                  startIcon={clamTesting ? <CircularProgress size={16} color="inherit" /> : <SendRounded />}
                >
                  {t('Testen')}
                </Button>
              </Box>
              {clamResult && <Alert severity={clamResult.ok ? 'success' : 'warning'}>{clamResult.text}</Alert>}
            </Box>
          </SettingRow>
        </SettingsSection>
      </Stack>
    ),

    import: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('Aus einem anderen Uploader übernehmen')}
          description={t(
            'Holt Konten, Dateien, Alben, Texte und Kurzlinks aus Zipline, XBackBone oder Chibisafe. Alte Links leiten danach auf {name} weiter.',
            { name: siteName() }
          )}
        >
          <ImportTools sources={imports.sources} argon2={imports.argon2} redirects={imports.redirects} />
        </SettingsSection>
      </Stack>
    ),

    funktionen: (
      <Stack spacing={4}>
        <SettingsSection title={t('Kurzlinks')} description={t('Lange Adressen kürzen, im Dashboard oder mit ShareX.')}>
          {toggle('links.enabled', t('Link-Kürzer'), t('Angemeldete können Kurzlinks anlegen. Sie leiten über /s/… zum Ziel weiter.'))}
          {styleSelect('links.urlStyle', t('Adressstil für Kurzlinks'), t('Wie neue Kurzlinks aussehen.'), LINK_STYLES)}
          {toggle(
            'links.check',
            t('Ziele regelmäßig prüfen'),
            t(
              'Ruft das Ziel jedes Kurzlinks etwa einmal pro Woche auf und markiert Links, die ins Leere führen. Abgerufen wird nur der Kopf der Seite.'
            )
          )}
          {select(
            'links.interstitial',
            t('Zwischenseite'),
            t('Zeigt vor der Weiterleitung, wohin ein Kurzlink führt. Mit einem + am Ende sieht jeder diese Seite, etwa /s/abc+.'),
            [
              { value: 'off', label: t('Nur bei Links, die das so eingestellt haben') },
              { value: 'always', label: t('Bei allen Kurzlinks') },
            ]
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Eigene Links')}
          description={t('Alte Adressen leiten nach einer Änderung weiter und bleiben für andere gesperrt.')}
        >
          {toggle(
            'links.customAddresses',
            t('Eigene Adressen'),
            t('Dateien, Kurzlinks und Alben bekommen auf Wunsch eine selbst gewählte Adresse wie /view/urlaub.')
          )}
          {toggle(
            'links.personalPaths',
            t('Eigener Pfad statt /view/'),
            t('Jeder kann einen Pfad wählen, etwa /max/JrinQR99. Abgeschaltet leiten solche Links auf /view/ weiter.')
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Datei-Anfragen')}
          description={t('Andere schicken dir Dateien über einen Link, ohne ein Konto zu brauchen.')}
        >
          {toggle(
            'requests.enabled',
            t('Datei-Anfragen'),
            t('Angemeldete erstellen im Dashboard Links, über die andere Dateien hochladen. Die Uploads zählen zum Speicher des Kontos.')
          )}
          {number('requests.maxPerUser', t('Offene Anfragen pro Konto'), t('Geschlossene und abgelaufene Anfragen zählen nicht.'), {
            min: 1,
            max: 100,
            unit: t('Anfragen'),
          })}
        </SettingsSection>
        <SettingsSection title={t('Alben')}>
          {toggle('albums.enabled', t('Alben'), t('Dateien in Alben sammeln und gemeinsam über einen Link teilen.'))}
          {toggle('zip.enabled', t('ZIP-Download'), t('Alben und ausgewählte Dateien lassen sich als ZIP-Archiv herunterladen.'))}
          {toggle(
            'albums.subscriptions',
            t('Alben abonnieren'),
            t(
              'Wer ein Album sehen darf, bekommt auf Wunsch Bescheid, wenn neue Dateien dazukommen: mit Konto über die Glocke, sonst per E-Mail.'
            )
          )}
        </SettingsSection>
        <SettingsSection title={t('Für Entwickler')}>
          {choice(
            'api.docs',
            t('Beschreibung der API'),
            t('Unter /api/docs steht, wie eigene Programme Dateien, Alben und Kurzlinks verwalten, mit Beispielen zum Kopieren.'),
            [
              { value: 'users', label: t('Für Angemeldete') },
              { value: 'public', label: t('Für alle') },
              { value: 'off', label: t('Aus') },
            ]
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Papierkorb')}
          description={t('Gelöschte Dateien lassen sich eine Weile wiederherstellen. So lange zählen sie weiter zum Speicher.')}
        >
          {toggle(
            'trash.enabled',
            t('Papierkorb'),
            t('Ausgeschaltet ist Löschen sofort endgültig. Was schon im Papierkorb liegt, bleibt bis zum Ablauf.')
          )}
          {number('trash.days', t('Aufbewahren'), t('Danach löscht {name} die Dateien endgültig.', { name: siteName() }), {
            min: 1,
            max: 365,
            unit: t('Tage'),
          })}
        </SettingsSection>
        <SettingsSection
          title={t('Statistiken')}
          description={t(
            'Aufrufe, Downloads und Herkunft pro Tag. Gespeichert werden nur Zähler und Domains, keine IP-Adressen oder Geräte.'
          )}
        >
          {toggle('stats.enabled', t('Statistiken zählen'), t('Jeder sieht die Zahlen zu den eigenen Dateien, Alben und Kurzlinks.'))}
          {number('stats.retentionDays', t('Aufbewahren'), t('Ältere Tage löscht {name} automatisch.', { name: siteName() }), {
            min: 30,
            max: 1825,
            unit: t('Tage'),
          })}
        </SettingsSection>
        <SettingsSection title={t('Teilen und Reaktionen')}>
          {toggle(
            'reactions.enabled',
            t('Reaktionen'),
            t(
              'Besucher reagieren mit Emojis auf Dateien und Alben, ohne Konto. Gezählt werden nur Summen, jede Person einmal am Tag pro Emoji.'
            )
          )}
          {toggle(
            'frames.enabled',
            t('Einbetten auf anderen Seiten'),
            t('Bilder, Videos, Audio und Alben lassen sich mit einem Code als kleiner Player in andere Websites einbauen.')
          )}
          {toggle(
            'autoShare.enabled',
            t('Automatisch teilen'),
            t(
              'Jeder kann bis zu zehn Regeln anlegen, die neue Uploads an Discord, Slack, Telegram, ntfy, Matrix, Mastodon oder einen eigenen Webhook schicken.'
            )
          )}
          {toggle(
            'sharing.email',
            t('Per E-Mail teilen'),
            t(
              'Dateien und Alben lassen sich direkt aus dem Dashboard an bis zu fünf Adressen schicken. Braucht den E-Mail-Versand weiter unten.'
            )
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Kommentare')}
          description={t(
            'Unter Dateien und Alben. Jeder schaltet sie für seine Ansichtsseiten unter Gestalten ab oder für einzelne Dateien und Alben an und aus. Besitzer und Admins können Kommentare ausblenden und löschen.'
          )}
        >
          {choice('comments.mode', t('Wer kommentieren darf'), t('Lesen dürfen alle, die die Datei sehen.'), [
            { value: 'off', label: t('Niemand') },
            { value: 'accounts', label: t('Mit Konto') },
            { value: 'everyone', label: t('Alle, auch Gäste') },
          ])}
          {toggle(
            'comments.guestLinks',
            t('Links von Gästen erlauben'),
            t('Ausgeschaltet werden Kommentare von Gästen mit Links abgewiesen. Das hält die meiste Werbung fern.')
          )}
          {list(
            'comments.blockedWords',
            t('Gesperrte Wörter'),
            t('Kommentare mit diesen Wörtern werden abgewiesen. Groß- und Kleinschreibung zählt nicht.'),
            t('Wort')
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Telegram-Bot')}
          description={t(
            'Wer seinen Telegram-Account verbindet, schickt dem Bot einfach Fotos, Videos, Dateien oder Text und bekommt den Link zurück. Den Bot legst du bei @BotFather an.'
          )}
        >
          {toggle(
            'telegram.enabled',
            t('Telegram-Bot einschalten'),
            t('Der Bot holt neue Nachrichten selbst bei Telegram ab. Dafür muss der Server nicht von außen erreichbar sein.')
          )}
          {secret('telegram.token', t('Bot-Token'), t('Bekommst du von @BotFather mit /newbot, sieht aus wie 123456789:AA…'))}
          <TelegramTools
            unsaved={changedKeys.some((name) => name.startsWith('telegram.'))}
            pendingToken={typeof secrets['telegram.token'] === 'string' ? secrets['telegram.token'] : undefined}
          />
        </SettingsSection>
        <SettingsSection title={t('Suche und Daten')}>
          {toggle(
            'search.content',
            t('In Texten suchen'),
            t('Die Suche im Dashboard findet auch Wörter in Texten, Code und anderen Textdateien bis 512 KB.')
          )}
          {toggle(
            'export.enabled',
            t('Datenexport'),
            t('Jeder kann unter Konto alle eigenen Dateien und Angaben als ZIP-Archiv herunterladen.')
          )}
        </SettingsSection>
        <SettingsSection title={t('Öffentliche Seiten')}>
          {toggle(
            'profiles.enabled',
            t('Profilseiten'),
            t(
              'Jeder kann unter /u/name eine öffentliche Seite mit Beschreibung, Links, öffentlichen Alben und ausgewählten Dateien einschalten.'
            )
          )}
          {toggle(
            'profiles.avatars',
            t('Profilbilder'),
            t('Jeder kann ein Profilbild hochladen. Es erscheint im Profil, auf Vorschauseiten und in Alben.')
          )}
          {toggle(
            'profiles.animatedAvatars',
            t('Bewegte Profilbilder'),
            t('GIFs und animierte WebP-Bilder bleiben bewegt. Ausgeschaltet wird nur das erste Bild verwendet.')
          )}
          {toggle(
            'profiles.customIcons',
            t('Eigene Symbole für Links'),
            t('Jeder kann eigene Bilder als Symbole für die Links im Profil hochladen. Vorgefertigte Symbole und Emojis gehen immer.')
          )}
          {toggle(
            'reports.enabled',
            t('Melden'),
            t('Besucher können Dateien, Alben, Kurzlinks und Profile melden. Die Meldungen landen unter Administration › Meldungen.')
          )}
          <SettingRow
            icon={<PaletteOutlined />}
            label={t('Vorschauseiten')}
            description={t('Designs, erlaubte Anpassungen und eigenes CSS stellst du unter Gestalten ein.')}
          >
            <Button variant="tonal" href="/design#vorschauseite">
              {t('Gestalten öffnen')}
            </Button>
          </SettingRow>
        </SettingsSection>
      </Stack>
    ),

    domains: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('Eigene Domains')}
          description={t(
            'Benutzer verbinden eine eigene Domain und bestätigen sie mit einem TXT-Eintrag. Danach sind ihre Dateien, Alben, Kurzlinks und Profile auch darüber erreichbar.'
          )}
        >
          {toggle(
            'domains.enabled',
            t('Eigene Domains erlauben'),
            t('Ausgeschaltet antworten bereits verbundene Domains nicht mehr, bleiben aber gespeichert.')
          )}
          {number('domains.maxPerUser', t('Domains pro Benutzer'), t('Wie viele Domains jedes Konto verbinden darf.'), {
            min: 1,
            max: 20,
            unit: t('Domains'),
          })}
          {text(
            'domains.target',
            t('Ziel für CNAME-Einträge'),
            t('Auf diesen Hostnamen sollen eigene Domains zeigen. Meist der Hostname der Basis-URL.'),
            {
              mono: true,
              placeholder: (() => {
                try {
                  return new URL(String(v<string>('site.baseUrl') || '')).hostname;
                } catch {
                  return 'share.example.com';
                }
              })(),
            }
          )}
          {toggle(
            'domains.https',
            t('HTTPS'),
            t('Links über eigene Domains beginnen mit https://. Nur abschalten, wenn dein Proxy für sie kein HTTPS kann.')
          )}
          {toggle(
            'domains.legalRequired',
            t('Impressum und Datenschutz verlangen'),
            t(
              'Jede Domain braucht ein eigenes Impressum und eine Datenschutzerklärung, per Vorlage, eigenem Text oder Link. Fehlt etwas, leitet die Domain auf die Hauptadresse um. Bestehende Domains bekommen 14 Tage Zeit.'
            )
          )}
        </SettingsSection>
        <SettingsSection title={t('Reverse-Proxy')}>
          <CaddyHint upstream={`localhost:${initial.environment.port}`} />
        </SettingsSection>
        <SettingsSection title={t('Verbundene Domains')}>
          <DomainList />
        </SettingsSection>
      </Stack>
    ),

    email: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('E-Mail-Versand')}
          description={t(
            'Für „Passwort vergessen“, das Bestätigen von Adressen, Einladungen und Hinweise an Admins. Funktioniert mit jedem SMTP-Server.'
          )}
        >
          {toggle('mail.enabled', t('E-Mails verschicken'), t('Erst einschalten, wenn die Testnachricht ankommt.'))}
          {text('mail.host', t('SMTP-Server'), undefined, { mono: true, placeholder: 'smtp.example.com' })}
          {number('mail.port', t('Port'), t('Meist 587 mit STARTTLS oder 465 mit TLS.'), { min: 1, max: 65535, unit: '' })}
          {choice(
            'mail.security',
            t('Verschlüsselung'),
            t('STARTTLS beginnt unverschlüsselt und wechselt dann, TLS ist von Anfang an verschlüsselt.'),
            [
              { value: 'starttls', label: 'STARTTLS' },
              { value: 'tls', label: 'TLS' },
              { value: 'none', label: t('Keine') },
            ]
          )}
          {text('mail.username', t('Benutzername'), t('Leer lassen, wenn der Server keine Anmeldung braucht.'), { mono: true })}
          {secret('mail.password', t('Passwort'), t('Wird verschlüsselt gespeichert und nicht wieder angezeigt.'))}
        </SettingsSection>
        <SettingsSection title={t('Absender')}>
          {text('mail.from', t('Absenderadresse'), t('Muss zum SMTP-Zugang passen, sonst landen Nachrichten im Spam.'), {
            mono: true,
            placeholder: 'noreply@example.com',
          })}
          {text('mail.fromName', t('Absendername'), t('Leer: der Name der Seite.'), {
            placeholder: String(v<string>('site.title') || 'MoeShare'),
          })}
        </SettingsSection>
        <SettingsSection title={t('Test')}>
          <SettingRow
            label={t('Testnachricht')}
            description={
              mailUnsaved
                ? t('Speichere zuerst deine Änderungen. Der Test nutzt die gespeicherten Einstellungen.')
                : t('Leer: an deine eigene, bestätigte Adresse.')
            }
            stacked
          >
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
              <TextField
                size="small"
                fullWidth
                type="email"
                placeholder={t('E-Mail-Adresse')}
                value={mailTo}
                onChange={(event) => setMailTo(event.target.value)}
                slotProps={{ htmlInput: { 'aria-label': t('Empfänger der Testnachricht') } }}
              />
              <Button
                variant="tonal"
                onClick={runMailTest}
                disabled={mailTesting || mailUnsaved}
                startIcon={mailTesting ? <CircularProgress size={16} color="inherit" /> : <SendRounded />}
                sx={{ flexShrink: 0, height: 40 }}
              >
                {t('Senden')}
              </Button>
            </Box>
          </SettingRow>
        </SettingsSection>
      </Stack>
    ),

    speicher: (
      <Stack spacing={4}>
        <SettingsSection title={t('Neue Uploads')}>
          {choice('storage.driver', t('Speicherort'), t('Gilt für neue Uploads. Vorhandene Dateien verschiebst du weiter unten.'), [
            { value: 'local', label: t('Auf dem Server') },
            { value: 's3', label: 'S3' },
          ])}
        </SettingsSection>
        <SettingsSection
          title={t('S3-Zugang')}
          description={t('Für AWS S3, Cloudflare R2, Backblaze B2, MinIO, Wasabi und andere S3-kompatible Dienste.')}
        >
          {text(
            'storage.s3.endpoint',
            t('Endpoint'),
            t('Für AWS leer lassen. Bei R2 die Adresse aus dem Cloudflare-Dashboard, bei MinIO die deines Servers.'),
            { mono: true, placeholder: 'https://s3.eu-central-003.backblazeb2.com' }
          )}
          {text(
            'storage.s3.region',
            t('Region'),
            t('Bei AWS zum Beispiel eu-central-1, bei R2 auto. Leer: wird aus dem Endpoint abgeleitet.'),
            {
              mono: true,
              placeholder: 'eu-central-1',
            }
          )}
          {text('storage.s3.bucket', t('Bucket'), undefined, { mono: true })}
          {text('storage.s3.accessKeyId', t('Access Key ID'), undefined, { mono: true })}
          {secret('storage.s3.secretAccessKey', t('Secret Access Key'), t('Wird verschlüsselt gespeichert und nicht wieder angezeigt.'))}
          {text(
            'storage.s3.prefix',
            t('Ordner im Bucket'),
            t('Optional. So kann sich {name} einen Bucket mit anderem teilen.', { name: siteName() }),
            {
              mono: true,
              placeholder: siteSlug(),
            }
          )}
          {toggle(
            'storage.s3.pathStyle',
            t('Pfad-Adressen'),
            t('Für MinIO und andere selbst betriebene Dienste einschalten, die keine Bucket-Subdomains kennen.')
          )}
          {choice(
            'storage.s3.delivery',
            t('Auslieferung'),
            t(
              'Über den Server bleibt der Bucket privat und alles läuft durch {name}. Direkt laden Besucher über eine kurzlebige, signierte Adresse aus S3, das entlastet den Server.',
              { name: siteName() }
            ),
            [
              { value: 'proxy', label: t('Über den Server') },
              { value: 'redirect', label: t('Direkt aus S3') },
            ]
          )}
        </SettingsSection>
        <SettingsSection title={t('Dateien')} description={t('Wo die Dateien gerade liegen. Beim Verschieben bleiben alle Links gleich.')}>
          <StorageTools
            initial={storage}
            draft={draft}
            secret={secrets['storage.s3.secretAccessKey']}
            unsaved={changedKeys.some((key) => key.startsWith('storage.'))}
          />
        </SettingsSection>
      </Stack>
    ),

    sicherungen: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('Automatische Sicherung')}
          description={t(
            'Sichert Datenbank und Einstellungen, auf Wunsch auch alle Dateien. Die Sicherungen liegen in db/backups oder in deinem S3-Bucket.'
          )}
        >
          {toggle('backup.enabled', t('Automatisch sichern'), t('Läuft im Hintergrund, auch wenn niemand angemeldet ist.'))}
          {number('backup.intervalHours', t('Abstand'), t('Wie oft eine neue Sicherung entsteht.'), {
            min: 1,
            max: 720,
            unit: t('Stunden'),
          })}
          {number(
            'backup.keep',
            t('Aufbewahren'),
            t('So viele automatische Sicherungen bleiben, ältere werden gelöscht. Manuelle bleiben, bis du sie löschst.'),
            { min: 1, max: 100, unit: t('Stück') }
          )}
          {toggle(
            'backup.includeUploads',
            t('Dateien mitsichern'),
            t('Die Sicherung wird dann etwa so groß wie dein Upload-Ordner. Dateien, die schon in S3 liegen, sind nicht dabei.')
          )}
          {choice('backup.target', t('Ablage'), t('S3 nutzt den Zugang unter Speicherort, im Ordner backups.'), [
            { value: 'local', label: t('Auf dem Server') },
            { value: 's3', label: t('Im S3-Bucket') },
          ])}
        </SettingsSection>
        <SettingsSection title={t('Vorhandene Sicherungen')}>
          <BackupTools initial={backups} includeUploads={Boolean(saved['backup.includeUploads'])} />
        </SettingsSection>
      </Stack>
    ),

    anmeldung: (
      <Stack spacing={4}>
        <SettingsSection title={t('Registrierung')}>
          {choice('auth.registration', t('Neue Konten'), t('Admins können unter Benutzer immer Konten anlegen.'), [
            { value: 'closed', label: t('Nur durch Admins') },
            { value: 'invite', label: t('Mit Einladung') },
            { value: 'open', label: t('Für alle offen') },
          ])}
        </SettingsSection>
        <SettingsSection title={t('Sicherheit')}>
          {choice(
            'auth.enforceMfa',
            t('Zwei-Faktor-Pflicht'),
            t('Betroffene müssen eine Authenticator-App einrichten, bevor sie weiterarbeiten können.'),
            [
              { value: 'off', label: t('Freiwillig') },
              { value: 'admins', label: t('Für Admins') },
              { value: 'all', label: t('Für alle') },
            ]
          )}
          {lockoutRisk && (
            <Box sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>
              <Alert severity="warning">
                {t('Du selbst hast noch keine Authenticator-App. Nach dem Speichern wirst du direkt zur Einrichtung geschickt.')}
              </Alert>
            </Box>
          )}
          {number('auth.passwordMinLength', t('Mindestlänge für Passwörter'), t('Gilt für neue und geänderte Passwörter.'), {
            min: 8,
            max: 64,
            unit: t('Zeichen'),
          })}
          {toggle(
            'auth.breachCheck',
            t('Passwörter aus Datenlecks ablehnen'),
            t(
              'Fragt bei neuen Passwörtern Have I Been Pwned. Übertragen werden nur die ersten fünf Zeichen einer Prüfsumme, nie das Passwort.'
            )
          )}
          {number(
            'auth.sessionDays',
            t('Angemeldet bleiben'),
            t('So lange bleibt man mit „Angemeldet bleiben“ eingeloggt, solange man die Seite ab und zu benutzt.'),
            { min: 1, max: 365, unit: t('Tage') }
          )}
        </SettingsSection>
        <SettingsSection title={t('Anmeldeverfahren')}>
          {toggle(
            'auth.passkeys',
            t('Passkeys'),
            t('Anmeldung mit Fingerabdruck, Gesicht oder Geräte-PIN. Braucht HTTPS und eine korrekte Basis-URL.')
          )}
          {toggle(
            'auth.tokenLogin',
            t('Anmeldung mit ShareX-Token'),
            t(
              'Übergangshilfe für Konten aus der alten Version, die ihr Passwort nicht kennen. Schalte sie ab, sobald alle ein Passwort haben.'
            )
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Passwort')}
          description={t('Ohne Passwörter melden sich alle mit Passkey, über einen verknüpften Dienst oder mit einem Einmal-Link an.')}
        >
          {toggle(
            'auth.passwordLogin',
            t('Anmeldung mit Passwort'),
            t('Abgeschaltet gibt es keine Anmeldung mit Benutzername und Passwort mehr, auch kein Zurücksetzen per E-Mail.')
          )}
          {passwordless && (
            <Box sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>
              <Alert severity={passwordlessRisk ? 'error' : 'info'}>
                {passwordlessRisk
                  ? t(
                      'Du selbst hast noch keinen Passkey und keinen verknüpften Dienst. Lege zuerst einen an, sonst lässt sich das nicht speichern.'
                    )
                  : t(
                      'Gespeicherte Passwörter bleiben erhalten, funktionieren aber nicht mehr. Neue Konten bekommen keins. Wer weder Passkey noch verknüpften Dienst hat, braucht einen Einmal-Link.'
                    )}
              </Alert>
            </Box>
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Einmal-Links')}
          description={t('Ein Einmal-Link meldet genau einmal an und läuft danach ab. Verwalten unter Admin › Zugänge.')}
        >
          {toggle(
            'auth.loginLinks',
            t('Einmal-Links erlauben'),
            t('Admins erstellen sie für ein Konto, Integrationen fordern sie über die API an.')
          )}
          {number('auth.loginLinkMinutes', t('Übliche Gültigkeit'), t('Vorauswahl für neue Links.'), {
            min: 1,
            max: 10080,
            unit: t('Minuten'),
          })}
          {number('auth.loginLinkMaxMinutes', t('Längste Gültigkeit'), t('Länger gilt kein Link, egal wer ihn erstellt oder anfordert.'), {
            min: 1,
            max: 43200,
            unit: t('Minuten'),
          })}
          {toggle(
            'auth.emailLinks',
            t('Link per E-Mail anfordern'),
            mailReady
              ? t(
                  'Auf der Anmeldeseite kann man sich einen Link an die bestätigte Adresse schicken lassen. Mit Zwei-Faktor-Anmeldung fragt der Server danach noch nach dem Code.'
                )
              : t('Braucht den E-Mail-Versand. Richte ihn unter E-Mail ein.')
          )}
        </SettingsSection>
      </Stack>
    ),

    dienste: (
      <Stack spacing={3}>
        <ToggleButtonGroup
          exclusive
          value={provider}
          onChange={(_event, next: ProviderKey | null) => next && setProvider(next)}
          aria-label={t('Anmeldedienst')}
          sx={{
            flexWrap: 'wrap',
            gap: 1,
            '& .MuiToggleButtonGroup-grouped': {
              borderRadius: `${radius.full}px !important`,
              border: `1px solid ${c.outlineVariant} !important`,
            },
          }}
        >
          {PROVIDERS.map(({ key, label }) => (
            <ToggleButton key={key} value={key} sx={{ gap: 1, px: 2, textTransform: 'none' }}>
              <Box component="span" aria-hidden sx={{ display: 'flex', '& svg': { fontSize: 18 } }}>
                {providerIcon(key)}
              </Box>
              {key === 'oidc' ? v<string>('auth.oidc.name') || label : label}
              {v<boolean>(`auth.${key}.enabled`) && (
                <Box component="span" aria-label={t('aktiv')} sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: c.primary }} />
              )}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        {providerPanel(provider)}
      </Stack>
    ),

    rechtliches: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('Impressum')}
          description={t(
            'Erscheint unten auf jeder Seite. Verlinke eine bestehende Seite oder schreib den Text hier, dann zeigt {name} ihn unter /impressum.',
            { name: siteName() }
          )}
        >
          {text('legal.imprintUrl', t('Link'), t('Hat Vorrang vor dem eigenen Text.'), {
            mono: true,
            placeholder: 'https://example.com/impressum',
          })}
          {longText(
            'legal.imprintText',
            t('Eigener Text'),
            t('Zeilenumbrüche bleiben erhalten, Adressen und E-Mails werden zu Links.'),
            20000
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Nutzungsbedingungen')}
          description={t(
            'Wer sich registriert, stimmt ihnen zu. Bei einer neuen Fassung stimmen alle beim nächsten Besuch neu zu. Sie stehen unter /nutzungsbedingungen und unten auf jeder Seite.'
          )}
        >
          <TermsEditor />
        </SettingsSection>
        <SettingsSection
          title={t('Datenschutz')}
          description={t(
            'Erscheint unten auf jeder Seite. Verlinke deine Datenschutzerklärung oder schreib sie hier, dann zeigt {name} sie unter /datenschutz.',
            { name: siteName() }
          )}
        >
          {text('legal.privacyUrl', t('Link'), t('Hat Vorrang vor dem eigenen Text.'), {
            mono: true,
            placeholder: 'https://example.com/datenschutz',
          })}
          {longText(
            'legal.privacyText',
            t('Eigener Text'),
            t('Zeilenumbrüche bleiben erhalten, Adressen und E-Mails werden zu Links.'),
            100000
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Eigene Links')}
          description={t(
            'Zum Beispiel dein Discord-Server, eine Status-Seite oder Kontakt. Sie stehen neben Impressum und Datenschutz im Fuß jeder Seite.'
          )}
        >
          <Box sx={{ px: { xs: 2, sm: 3 }, py: 2.25 }}>
            <LinkListEditor
              links={(v<SiteLink[]>('site.links') as SiteLink[]) || []}
              onChange={(links) => set('site.links', links)}
              error={errors['site.links']}
              max={8}
            />
          </Box>
        </SettingsSection>
      </Stack>
    ),

    benachrichtigungen: (
      <Stack spacing={4}>
        <SettingsSection
          title={t('Benachrichtigungen')}
          description={t('{name} meldet Ereignisse wie neue Konten, Anmeldungen oder Virenfunde an die Dienste, die du hier einträgst.', {
            name: siteName(),
          })}
        >
          <WebhookTargets initial={webhooks.targets} kinds={webhooks.kinds} events={webhooks.events} />
        </SettingsSection>
      </Stack>
    ),

    system: (
      <Stack spacing={4}>
        <SettingsSection title={t('Betrieb')}>
          {initial.environment.updateCheck === 'off' ? (
            <SettingRow
              label={t('Nach neuen Versionen suchen')}
              description={t('Abgeschaltet über die Umgebungsvariable UPDATE_CHECK_URL.')}
            />
          ) : (
            toggle(
              'system.updateCheck',
              t('Nach neuen Versionen suchen'),
              t(
                'Fragt einmal am Tag nach, ob es eine neue Version gibt, ohne Angaben über deinen Server. Admins sehen neue Versionen im Dashboard und unter System, dort steht auch der Befehl zum Aktualisieren.'
              )
            )
          )}
          {toggle(
            'system.trustProxy',
            t('Hinter einem Reverse-Proxy'),
            t(
              'Einschalten, wenn nginx, Caddy, Traefik oder Cloudflare vor {name} sitzen. Sonst sehen alle Besucher gleich aus und das Bremsen falscher Anmeldungen trifft alle.',
              { name: siteName() }
            )
          )}
          {initial.environment.errorReports === 'off' ? (
            <SettingRow
              label={t('Eigenes GlitchTip')}
              description={t(
                'Mit der Umgebungsvariable GLITCHTIP_DSN schickt {name} Fehlermeldungen an dein eigenes GlitchTip oder Sentry. Fehlerberichte an MoeStudio schaltest du unter System ein.',
                { name: siteName() }
              )}
            />
          ) : (
            toggle(
              'system.errorReports',
              t('Fehlerberichte an dein GlitchTip'),
              t(
                'Schickt Fehlermeldungen und vom Browser blockierte Inhalte an das GlitchTip aus GLITCHTIP_DSN, damit Fehler schneller behoben werden. Benutzernamen, IP-Adressen, Dateinamen und Links werden vorher entfernt.'
              )
            )
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Metriken für Prometheus')}
          description={t(
            'Unter /metrics stehen Zahlen zu Konten, Dateien, Speicher, Aufrufen, Datei-Anfragen und zur Restlaufzeit der Zertifikate. Abrufen kann sie nur, wer das Token kennt.'
          )}
        >
          {toggle('metrics.enabled', t('Metriken anbieten'), t('Abgeschaltet antwortet /metrics nicht.'))}
          <MetricsTools
            hasToken={Boolean(v<string>('metrics.tokenHash'))}
            onValues={(values) => {
              const picked = { 'metrics.enabled': values['metrics.enabled'], 'metrics.tokenHash': values['metrics.tokenHash'] };
              setSaved((prev) => ({ ...prev, ...picked }));
              setDraft((prev) => ({ ...prev, ...picked }));
              onSaved({ ...initial, values: { ...saved, ...picked }, secrets: secretSet });
            }}
          />
        </SettingsSection>
        <SettingsSection
          title={t('Datenschutz')}
          description={t('Aktivitäten wie Anmeldungen werden protokolliert, damit du fremde Zugriffe erkennst.')}
        >
          {toggle(
            'system.logIps',
            t('IP-Adressen speichern'),
            t('Bei Sitzungen und im Aktivitätsprotokoll. Werden mit den Einträgen gelöscht.')
          )}
          {number(
            'system.auditRetentionDays',
            t('Aktivität aufbewahren'),
            t('Ältere Einträge löscht {name} automatisch.', { name: siteName() }),
            {
              min: 7,
              max: 730,
              unit: t('Tage'),
            }
          )}
        </SettingsSection>
        <SettingsSection
          title={t('Server')}
          description={t(
            'Der Port steht schon vor dem Start fest. Ändern kannst du ihn mit der Umgebungsvariable PORT, er gilt dann nach einem Neustart.'
          )}
        >
          <SettingRow
            label={t('Port')}
            description={
              <Box component="span" sx={{ fontFamily: fonts.mono }}>
                {initial.environment.port}
              </Box>
            }
          />
          <SettingRow
            label={t('Protokoll')}
            description={
              <>
                {rich('Stufe {level}, Format {format}. Ändern mit LOG_LEVEL (debug, info, warn, error) und LOG_FORMAT (text, json).', {
                  level: (
                    <Box component="span" sx={{ fontFamily: fonts.mono }}>
                      {initial.environment.logLevel}
                    </Box>
                  ),
                  format: (
                    <Box component="span" sx={{ fontFamily: fonts.mono }}>
                      {initial.environment.logFormat}
                    </Box>
                  ),
                })}
              </>
            }
          />
        </SettingsSection>
      </Stack>
    ),
  };

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '220px minmax(0, 1fr)' },
        gap: { xs: 2, md: 4 },
        alignItems: 'start',
        pb: 10,
      }}
    >
      <Box
        component="nav"
        aria-label={t('Einstellungsbereiche')}
        sx={{
          position: { md: 'sticky' },
          top: { md: 96 },
          display: 'flex',
          flexDirection: { xs: 'row', md: 'column' },
          flexWrap: { xs: 'wrap', md: 'nowrap' },
          gap: { xs: 1, md: 0.5 },
        }}
      >
        {SECTIONS.map((s) => {
          const active = section === s.key;
          return (
            <ButtonBase
              key={s.key}
              onClick={() => setSection(s.key)}
              aria-current={active ? 'true' : undefined}
              sx={{
                justifyContent: 'flex-start',
                gap: 1.5,
                px: { xs: 1.75, md: 2 },
                py: { xs: 0.875, md: 1.25 },
                borderRadius: `${radius.full}px`,
                border: { xs: `1px solid ${active ? 'transparent' : c.outlineVariant}`, md: 'none' },
                bgcolor: active ? c.secondaryContainer : 'transparent',
                color: active ? c.onSecondaryContainer : c.onSurfaceVariant,
                fontWeight: active ? 700 : 500,
                fontSize: '0.875rem',
                transition: 'background-color 180ms ease, border-color 180ms ease',
                '&:hover': {
                  bgcolor: active ? c.secondaryContainer : 'color-mix(in srgb, var(--mui-palette-m3-onSurface) 6%, transparent)',
                },
              }}
            >
              <Box component="span" aria-hidden sx={{ display: { xs: 'none', md: 'flex' }, '& svg': { fontSize: 20 } }}>
                {s.icon}
              </Box>
              {s.label}
              {dirtySections.has(s.key) && (
                <Tooltip title={t('Ungespeicherte Änderungen')}>
                  <Box
                    component="span"
                    aria-label={t('geändert')}
                    sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: c.primary, ml: { xs: 0, md: 'auto' } }}
                  />
                </Tooltip>
              )}
            </ButtonBase>
          );
        })}
      </Box>

      <AnimatePresence mode="wait" initial={false}>
        <m.div
          key={section}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
          transition={{ duration: 0.3, ease: ease.emphasizedDecelerate }}
        >
          {content[section]}
        </m.div>
      </AnimatePresence>

      <SaveBar count={changedKeys.length} busy={busy} onSave={save} onReset={reset} />
    </Box>
  );
}
