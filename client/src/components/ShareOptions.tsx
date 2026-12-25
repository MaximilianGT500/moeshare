import { useEffect, useId, useState, type ReactNode } from 'react';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import ListSubheader from '@mui/material/ListSubheader';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CasinoOutlined from '@mui/icons-material/CasinoOutlined';
import TimerOutlined from '@mui/icons-material/TimerOutlined';
import LockOutlined from '@mui/icons-material/LockOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import ScheduleRounded from '@mui/icons-material/ScheduleRounded';
import type { ExpiryChoice, FunStyle, TagCount, UrlStyle } from '../lib/types';
import { fetchStyleExamples } from '../lib/api';
import { t } from '../lib/i18n';
import { formatDateTime, formatNumber, relativeMs } from '../lib/format';
import { PasswordField } from './PasswordField';
import { StyleExamples } from './StyleExamples';
import { c, fonts, radius } from '../theme/tokens';

export const EXPIRY_CHOICES: ExpiryChoice[] = ['never', '10m', '1h', '6h', '1d', '3d', '7d', '30d', '90d', '365d'];

const EXPIRY_MINUTES: Record<ExpiryChoice, number> = {
  never: Infinity,
  '10m': 10,
  '1h': 60,
  '6h': 360,
  '1d': 1440,
  '3d': 4320,
  '7d': 10080,
  '30d': 43200,
  '90d': 129600,
  '365d': 525600,
};

const EXPIRY_LABELS: Record<ExpiryChoice, string> = {
  never: t('Nie'),
  '10m': t('10 Minuten'),
  '1h': t('1 Stunde'),
  '6h': t('6 Stunden'),
  '1d': t('1 Tag'),
  '3d': t('3 Tage'),
  '7d': t('7 Tage'),
  '30d': t('30 Tage'),
  '90d': t('90 Tage'),
  '365d': t('1 Jahr'),
};

export const expiryLabel = (choice: ExpiryChoice) => EXPIRY_LABELS[choice] || choice;

const EXPIRY_AFTER: Partial<Record<ExpiryChoice, string>> = {
  '3d': t('3 Tagen'),
  '7d': t('7 Tagen'),
  '30d': t('30 Tagen'),
  '90d': t('90 Tagen'),
};

export const expiryAfter = (choice: ExpiryChoice) => EXPIRY_AFTER[choice] || expiryLabel(choice);

export const expiryChoicesUpTo = (max: ExpiryChoice) => EXPIRY_CHOICES.filter((choice) => EXPIRY_MINUTES[choice] <= EXPIRY_MINUTES[max]);

const PLAIN_STYLES: UrlStyle[] = ['uuid', 'random', 'words', 'emoji', 'invisible', 'original'];
const FUN_STYLES: FunStyle[] = ['memes', 'uwu', 'doge', 'gaming', 'dev', 'slang', 'excuses', 'keysmash', 'kaomoji', 'own'];
export const URL_STYLES: UrlStyle[] = [...PLAIN_STYLES, ...FUN_STYLES];
export const LINK_STYLES = URL_STYLES.filter((style) => style !== 'original');
export const isFunStyle = (style: string): style is FunStyle => (FUN_STYLES as string[]).includes(style);

const STYLE_INFO: Record<UrlStyle, { label: string; example: string }> = {
  uuid: { label: t('Lange Kennung'), example: '3f2c9a1e-…-b7d4.png' },
  random: { label: t('Kurz und zufällig'), example: 'kr4D7Tc9' },
  words: { label: t('Drei Wörter'), example: 'kaktus-wolke-laterne' },
  emoji: { label: t('Emojis'), example: '🐙🌵🎈🦊' },
  invisible: { label: t('Unsichtbar'), example: '…/view/␣␣␣' },
  original: { label: t('Originaler Dateiname'), example: 'urlaub-am-meer.jpg' },
  memes: { label: t('Memes, bunt gemischt'), example: 'winks-at-your-cat' },
  uwu: { label: t('UwU'), example: 'paws-at-you' },
  doge: { label: t('Doge'), example: 'much-wow-such-link' },
  gaming: { label: t('Gaming'), example: 'boss-music-starts' },
  dev: { label: t('Programmierer'), example: 'works-on-my-machine' },
  slang: { label: t('Jugendsprache'), example: t('kein-scherz-bruder') },
  excuses: { label: t('Ausreden'), example: t('die-katze-war-es') },
  keysmash: { label: t('Tastatur-Chaos'), example: 'asdfhjklgsh' },
  kaomoji: { label: t('Kaomoji'), example: 'ʕ•ᴥ•ʔ' },
  own: { label: t('Eigene Sprüche'), example: t('aus deiner Liste') },
};

export const urlStyleLabel = (style: UrlStyle) => STYLE_INFO[style]?.label || style;
export const urlStyleExample = (style: UrlStyle) => STYLE_INFO[style]?.example || '';

const defaultShown = (includeDefault?: string) =>
  includeDefault !== undefined ? { select: { displayEmpty: true }, inputLabel: { shrink: true } } : {};

export function ExpirySelect({
  value,
  onChange,
  max = 'never',
  label = t('Löschen nach'),
  includeDefault,
  disabled,
}: {
  value: ExpiryChoice | '';
  onChange: (value: ExpiryChoice | '') => void;
  max?: ExpiryChoice;
  label?: string;
  includeDefault?: string;
  disabled?: boolean;
}) {
  return (
    <TextField
      select
      fullWidth
      size="small"
      label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as ExpiryChoice | '')}
      slotProps={{
        ...defaultShown(includeDefault),
        input: { startAdornment: <TimerOutlined sx={{ mr: 1, color: 'text.secondary' }} fontSize="small" /> },
      }}
    >
      {includeDefault !== undefined && <MenuItem value="">{includeDefault}</MenuItem>}
      {expiryChoicesUpTo(max).map((choice) => (
        <MenuItem key={choice} value={choice}>
          {expiryLabel(choice)}
        </MenuItem>
      ))}
    </TextField>
  );
}

export function UrlStyleSelect({
  value,
  onChange,
  styles = URL_STYLES,
  includeDefault,
  label = t('Adressstil'),
  id,
  examples = false,
  hint = false,
  error = false,
  helperText,
}: {
  value: UrlStyle | '';
  onChange: (value: UrlStyle | '') => void;
  styles?: UrlStyle[];
  includeDefault?: string;
  label?: string;
  id?: string;
  examples?: boolean;
  hint?: boolean;
  error?: boolean;
  helperText?: ReactNode;
}) {
  const fun = value !== '' && isFunStyle(value);
  const group = (title: string, list: UrlStyle[]) => [
    <ListSubheader key={title} sx={{ bgcolor: 'transparent', backgroundImage: 'none', lineHeight: 2.75, position: 'static' }}>
      {title}
    </ListSubheader>,
    ...list.map((style) => (
      <MenuItem key={style} value={style}>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5, width: '100%', minWidth: 0 }}>
          <span>{urlStyleLabel(style)}</span>
          <Box
            component="span"
            sx={{
              ml: 'auto',
              color: 'text.secondary',
              fontFamily: fonts.mono,
              fontSize: '0.8125rem',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {urlStyleExample(style)}
          </Box>
        </Box>
      </MenuItem>
    )),
  ];
  const plain = styles.filter((style) => !isFunStyle(style));
  const playful = styles.filter(isFunStyle);
  return (
    <Box sx={{ display: 'grid', gap: 1, minWidth: 0 }}>
      <TextField
        id={id}
        select
        fullWidth
        size="small"
        label={label}
        value={value}
        error={error}
        helperText={helperText}
        onChange={(event) => onChange(event.target.value as UrlStyle | '')}
        slotProps={defaultShown(includeDefault)}
      >
        {includeDefault !== undefined && <MenuItem value="">{includeDefault}</MenuItem>}
        {group(t('Schlicht'), plain)}
        {playful.length > 0 && group(t('Zum Schmunzeln'), playful)}
      </TextField>
      {examples && fun && <StyleExamples style={value} />}
      {hint && fun && (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {t('Solche Adressen lassen sich leichter erraten als zufällige. Vertrauliches stellst du besser auf privat oder schützt es.')}
        </Typography>
      )}
    </Box>
  );
}

export function DomainSelect({
  value,
  onChange,
  domains,
  includeDefault,
}: {
  value: string;
  onChange: (value: string) => void;
  domains: string[];
  includeDefault?: string;
}) {
  if (domains.length < 2) return null;
  return (
    <TextField
      select
      fullWidth
      size="small"
      label={t('Domain')}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      slotProps={defaultShown(includeDefault)}
    >
      {includeDefault !== undefined && <MenuItem value="">{includeDefault}</MenuItem>}
      <MenuItem value="base">{t('Hauptadresse ({host})', { host: new URL(domains[0]).host })}</MenuItem>
      <MenuItem value="random">{t('Zufällig wechseln')}</MenuItem>
      {domains.slice(1).map((domain) => (
        <MenuItem key={domain} value={domain}>
          {new URL(domain).host}
        </MenuItem>
      ))}
    </TextField>
  );
}

export function TagInput({
  value,
  onChange,
  suggestions = [],
  label = t('Tags'),
  placeholder = t('urlaub, arbeit …'),
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions?: TagCount[];
  label?: string;
  placeholder?: string;
}) {
  const [input, setInput] = useState('');
  const normalize = (raw: string) =>
    raw
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/\s+/g, '-')
      .replace(/[^\p{L}\p{N}_-]/gu, '')
      .slice(0, 32);
  const commit = (raw: string) => {
    const next = [...value];
    for (const part of raw.split(/[,\s]+/)) {
      const tag = normalize(part);
      if (tag && !next.includes(tag) && next.length < 10) next.push(tag);
    }
    onChange(next);
    setInput('');
  };
  return (
    <Autocomplete
      multiple
      freeSolo
      size="small"
      options={suggestions.map((entry) => entry.tag).filter((tag) => !value.includes(tag))}
      value={value}
      inputValue={input}
      onInputChange={(_event, next, reason) => {
        if (reason === 'reset') return;
        if (/[,\s]$/.test(next)) commit(next);
        else setInput(next);
      }}
      onChange={(_event, next) => onChange([...new Set(next.map((tag) => normalize(String(tag))).filter(Boolean))].slice(0, 10))}
      onBlur={() => input && commit(input)}
      renderValue={(tags, getItemProps) =>
        tags.map((tag, index) => {
          const { key, ...rest } = getItemProps({ index });
          return <Chip key={key} label={`#${tag}`} size="small" {...rest} />;
        })
      }
      renderOption={(props, option) => {
        const { key, ...rest } = props as typeof props & { key: string };
        const count = suggestions.find((entry) => entry.tag === option)?.files;
        return (
          <li key={key} {...rest}>
            <Box sx={{ display: 'flex', width: '100%', gap: 1 }}>
              <span>#{option}</span>
              {count ? (
                <Box component="span" sx={{ ml: 'auto', color: 'text.secondary', fontSize: '0.8125rem' }}>
                  {formatNumber(count)}
                </Box>
              ) : null}
            </Box>
          </li>
        );
      }}
      renderInput={(params) => <TextField {...params} label={label} placeholder={value.length ? '' : placeholder} />}
    />
  );
}

export interface ProtectionValue {
  passwordEnabled: boolean;
  password: string;
  once: boolean;
}

export function ProtectionFields({
  value,
  onChange,
  hasPassword = false,
  onceLabel = t('Nur einmal abrufbar'),
  onceHelp = t('Nach dem ersten Öffnen ist die Datei für alle anderen weg.'),
}: {
  value: ProtectionValue;
  onChange: (value: ProtectionValue) => void;
  hasPassword?: boolean;
  onceLabel?: string;
  onceHelp?: string;
}) {
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      <FormControlLabel
        control={
          <Switch checked={value.passwordEnabled} onChange={(event) => onChange({ ...value, passwordEnabled: event.target.checked })} />
        }
        label={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <LockOutlined fontSize="small" sx={{ color: 'text.secondary' }} />
            {t('Mit Passwort schützen')}
          </Box>
        }
      />
      {value.passwordEnabled && (
        <PasswordField
          label={hasPassword ? t('Neues Passwort (leer lassen = unverändert)') : t('Passwort')}
          value={value.password}
          onChange={(password) => onChange({ ...value, password })}
          autoComplete="new-password"
        />
      )}
      <FormControlLabel
        control={<Switch checked={value.once} onChange={(event) => onChange({ ...value, once: event.target.checked })} />}
        label={
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <VisibilityOutlined fontSize="small" sx={{ color: 'text.secondary' }} />
              {onceLabel}
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
              {onceHelp}
            </Typography>
          </Box>
        }
        sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
      />
    </Box>
  );
}

export function PrivateSwitch({
  checked,
  onChange,
  shareLinks,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  shareLinks: boolean;
  disabled?: boolean;
}) {
  return (
    <FormControlLabel
      control={<Switch checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />}
      label={
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <VisibilityOffOutlined fontSize="small" sx={{ color: 'text.secondary' }} />
            {t('Privat')}
          </Box>
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
            {shareLinks ? t('Nur du siehst die Datei, bis du einen Freigabelink verschickst.') : t('Nur du siehst die Datei.')}
          </Typography>
        </Box>
      }
      sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
    />
  );
}

const WARNING_SUGGESTIONS = () => [t('Spoiler'), t('NSFW'), t('Blut'), t('Flackern')];

export function WarningFields({
  value,
  onChange,
  help = t('Bilder und Videos erscheinen unscharf, bis jemand bewusst draufklickt. Auch Vorschauen in Discord und Co. zeigen nichts.'),
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  help?: string;
}) {
  const enabled = value !== null;
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      <FormControlLabel
        control={<Switch checked={enabled} onChange={(event) => onChange(event.target.checked ? '' : null)} />}
        label={
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <WarningAmberRounded fontSize="small" sx={{ color: 'text.secondary' }} />
              {t('Inhaltswarnung')}
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
              {help}
            </Typography>
          </Box>
        }
        sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
      />
      {enabled && (
        <Box sx={{ pl: { xs: 0, sm: 6.5 } }}>
          <WarningLabelInput value={value} onChange={onChange} />
        </Box>
      )}
    </Box>
  );
}

const pad = (value: number) => String(value).padStart(2, '0');

export const toLocalInput = (ms: number) => {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const fromLocalInput = (value: string) => {
  const ms = value ? new Date(value).getTime() : Number.NaN;
  return Number.isFinite(ms) ? ms : null;
};

const MAX_SCHEDULE_MS = 365 * 24 * 60 * 60 * 1000;

function presetTimes(now = new Date()) {
  const inHour = new Date(now.getTime() + 60 * 60 * 1000);
  inHour.setSeconds(0, 0);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const evening = new Date(now);
  evening.setHours(18, 0, 0, 0);
  const week = new Date(now);
  week.setDate(week.getDate() + 7);
  week.setHours(9, 0, 0, 0);
  return [
    { key: 'hour', label: t('In 1 Stunde'), at: inHour.getTime() },
    ...(evening.getTime() - now.getTime() > 30 * 60 * 1000 ? [{ key: 'evening', label: t('Heute 18 Uhr'), at: evening.getTime() }] : []),
    { key: 'tomorrow', label: t('Morgen 9 Uhr'), at: tomorrow.getTime() },
    { key: 'week', label: t('In einer Woche'), at: week.getTime() },
  ];
}

export function scheduleError(ms: number | null, now = Date.now()) {
  if (ms === null) return t('Bitte Datum und Uhrzeit wählen.');
  if (ms <= now) return t('Der Zeitpunkt liegt in der Vergangenheit.');
  if (ms > now + MAX_SCHEDULE_MS) return t('Höchstens ein Jahr im Voraus.');
  return '';
}

export function PublishAtFields({
  value,
  onChange,
  help = t(
    'Bis dahin siehst nur du die Datei. Wer den Link schon hat, erfährt, wann sie erscheint. Automatisches Teilen startet erst dann.'
  ),
  error = '',
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  help?: string;
  error?: string;
}) {
  const enabled = value !== null;
  const [text, setText] = useState(() => (value ? toLocalInput(value) : ''));
  useEffect(() => {
    if (value !== null) setText((current) => (fromLocalInput(current) === value ? current : toLocalInput(value)));
  }, [value]);
  const problem = error || (enabled ? scheduleError(fromLocalInput(text)) : '');
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      <FormControlLabel
        control={
          <Switch
            checked={enabled}
            onChange={(event) => {
              if (!event.target.checked) {
                onChange(null);
                return;
              }
              const first = presetTimes()[0].at;
              setText(toLocalInput(first));
              onChange(first);
            }}
          />
        }
        label={
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <ScheduleRounded fontSize="small" sx={{ color: 'text.secondary' }} />
              {t('Später veröffentlichen')}
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
              {help}
            </Typography>
          </Box>
        }
        sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
      />
      {enabled && (
        <Box sx={{ pl: { xs: 0, sm: 6.5 }, display: 'grid', gap: 1 }}>
          <TextField
            type="datetime-local"
            size="small"
            label={t('Erscheint am')}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              const ms = fromLocalInput(event.target.value);
              if (ms !== null) onChange(ms);
            }}
            error={Boolean(problem)}
            helperText={problem || (value ? t('Das ist {when}.', { when: relativeMs(value) }) : ' ')}
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: { min: toLocalInput(Date.now()), max: toLocalInput(Date.now() + MAX_SCHEDULE_MS), step: 60 },
            }}
            sx={{ maxWidth: 280 }}
          />
          <Box role="group" aria-label={t('Schnellauswahl')} sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {presetTimes().map((preset) => (
              <Chip
                key={preset.key}
                size="small"
                label={preset.label}
                onClick={() => {
                  setText(toLocalInput(preset.at));
                  onChange(preset.at);
                }}
                variant={value === preset.at ? 'filled' : 'outlined'}
                title={formatDateTime(new Date(preset.at))}
              />
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
}

export function WarningLabelInput({
  value,
  onChange,
  autoFocus = false,
}: {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      <TextField
        size="small"
        label={t('Hinweis (optional)')}
        placeholder={t('zum Beispiel Spoiler')}
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value.slice(0, 100))}
        slotProps={{ htmlInput: { maxLength: 100 } }}
      />
      <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
        {WARNING_SUGGESTIONS().map((suggestion) => (
          <Chip
            key={suggestion}
            size="small"
            label={suggestion}
            variant={value === suggestion ? 'filled' : 'outlined'}
            onClick={() => onChange(value === suggestion ? '' : suggestion)}
          />
        ))}
      </Box>
    </Box>
  );
}

export function ProtectionBadges({
  expiresAt,
  password,
  maxViews,
  compact = false,
}: {
  expiresAt: number | null;
  password: boolean;
  maxViews: number | null;
  compact?: boolean;
}) {
  const items: Array<{ key: string; icon: ReactNode; label: string }> = [];
  if (password) items.push({ key: 'password', icon: <LockOutlined sx={{ fontSize: 14 }} />, label: t('Passwort') });
  if (maxViews) {
    items.push({
      key: 'once',
      icon: <VisibilityOutlined sx={{ fontSize: 14 }} />,
      label: maxViews === 1 ? t('Einmal') : t('{count} Aufrufe', { count: maxViews }),
    });
  }
  if (expiresAt) items.push({ key: 'expires', icon: <TimerOutlined sx={{ fontSize: 14 }} />, label: relativeMs(expiresAt) });
  if (!items.length) return null;
  return (
    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
      {items.map((item) => (
        <Box
          key={item.key}
          title={item.label}
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.5,
            height: 22,
            px: compact ? 0.75 : 1,
            borderRadius: `${radius.full}px`,
            bgcolor: c.secondaryContainer,
            color: c.onSecondaryContainer,
            fontSize: '0.75rem',
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          {item.icon}
          {!compact && item.label}
        </Box>
      ))}
    </Box>
  );
}

const DICE_STYLES: UrlStyle[] = ['words', 'memes', 'uwu', 'doge', 'gaming', 'dev', 'slang', 'excuses', 'own'];

export const prefixOf = (url: string) => url.slice(0, url.lastIndexOf('/') + 1);

export function AddressField({
  value,
  onChange,
  prefix,
  error,
  label = t('Eigene Adresse'),
  placeholder,
  renaming = false,
  maxLength = 100,
  dice = null,
}: {
  value: string;
  onChange: (value: string) => void;
  prefix: string;
  error?: string;
  label?: string;
  placeholder?: string;
  renaming?: boolean;
  maxLength?: number;
  dice?: UrlStyle | null;
}) {
  const previewId = useId();
  const roll = () => {
    fetchStyleExamples(dice && DICE_STYLES.includes(dice) ? dice : 'memes', 1)
      .then((result) => result.examples[0] && onChange(result.examples[0].slice(0, maxLength)))
      .catch(() => {});
  };
  return (
    <Box>
      <TextField
        label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        size="small"
        fullWidth
        error={!!error}
        helperText={error || undefined}
        slotProps={{
          htmlInput: { maxLength, spellCheck: false, autoCapitalize: 'off', autoComplete: 'off', 'aria-describedby': previewId },
          input: {
            endAdornment: (
              <InputAdornment position="end">
                <Tooltip title={t('Lustige Adresse würfeln')}>
                  <IconButton size="small" edge="end" aria-label={t('Lustige Adresse würfeln')} onClick={roll}>
                    <CasinoOutlined fontSize="small" />
                  </IconButton>
                </Tooltip>
              </InputAdornment>
            ),
          },
        }}
      />
      <Typography
        id={previewId}
        variant="caption"
        component="p"
        sx={{ color: 'text.secondary', mt: 0.75, fontFamily: fonts.mono, fontSize: '0.75rem', wordBreak: 'break-all' }}
      >
        {prefix}
        <Box component="span" sx={{ color: value ? c.primary : 'inherit', fontWeight: value ? 700 : 400 }}>
          {value || placeholder || '…'}
        </Box>
      </Typography>
      <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: 0.5 }}>
        {renaming
          ? t('Die alte Adresse leitet danach weiter. Eigene Adressen sind leichter zu erraten, für Privates besser ein Passwort setzen.')
          : t('Buchstaben, Ziffern, Punkte, Binde- und Unterstriche. Eigene Adressen sind leichter zu erraten.')}
      </Typography>
    </Box>
  );
}
