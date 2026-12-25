import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import FormatListBulletedRounded from '@mui/icons-material/FormatListBulletedRounded';
import type { AdminUser, OcrState } from '../../lib/types';
import { errorMessage, fetchAiModels, fetchOcrState, listUsers, restartOcr } from '../../lib/api';
import { SettingRow } from '../../components/SettingsKit';
import { useToast } from '../../components/Toaster';
import { formatNumber } from '../../lib/format';
import { locale, t, tn } from '../../lib/i18n';
import { fonts } from '../../theme/tokens';

const names = new Intl.DisplayNames([locale], { type: 'language' });

function languageName(code: string) {
  const base = code.split('_')[0];
  try {
    const name = names.of(base);
    return name && name !== base ? `${name}${code.includes('_') ? ` (${code.split('_').slice(1).join(' ')})` : ''}` : code;
  } catch {
    return code;
  }
}

export function OcrTools({
  languages,
  onLanguages,
  error,
  unsaved,
}: {
  languages: string[];
  onLanguages: (next: string[]) => void;
  error?: string;
  unsaved: boolean;
}) {
  const toast = useToast();
  const [state, setState] = useState<OcrState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchOcrState()
        .then((next) => alive && setState(next))
        .catch(() => {});
    void load();
    const timer = window.setInterval(load, 15000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [unsaved]);

  if (!state) return null;
  if (!state.available) {
    return (
      <Box sx={{ px: { xs: 2, sm: 3 }, py: 2.25 }}>
        <Alert severity="info">
          {t('Auf diesem Server fehlt Tesseract. Im Docker-Image ist es dabei, unter Debian und Ubuntu installierst du es so:')}
          <Box component="code" sx={{ display: 'block', mt: 1, fontFamily: fonts.mono, fontSize: '0.8125rem', wordBreak: 'break-all' }}>
            sudo apt install tesseract-ocr tesseract-ocr-deu
          </Box>
        </Alert>
      </Box>
    );
  }

  const toggle = (code: string) =>
    onLanguages(languages.includes(code) ? languages.filter((entry) => entry !== code) : [...languages, code]);

  const restart = async () => {
    setBusy(true);
    try {
      const next = await restartOcr();
      setState(next);
      toast(tn(next.count, 'Ein Bild wird neu gelesen', '{count} Bilder werden neu gelesen'), { variant: 'success' });
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const shown = state.languages.slice(0, 40);
  return (
    <>
      <SettingRow
        label={t('Sprachen')}
        description={error || t('In welchen Sprachen gesucht wird. Je weniger, desto schneller und genauer.')}
        stacked
      >
        <Box role="group" aria-label={t('Sprachen')} sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {shown.map((code) => (
            <Chip
              key={code}
              label={languageName(code)}
              color={languages.includes(code) ? 'primary' : 'default'}
              variant={languages.includes(code) ? 'filled' : 'outlined'}
              aria-pressed={languages.includes(code)}
              onClick={() => toggle(code)}
            />
          ))}
        </Box>
      </SettingRow>
      <SettingRow
        label={t('Stand')}
        description={
          state.pending > 0
            ? t('In {found} Bildern steht Text, {pending} warten noch.', {
                found: formatNumber(state.found),
                pending: formatNumber(state.pending),
              })
            : t('In {found} Bildern steht Text, {empty} sind ohne.', {
                found: formatNumber(state.found),
                empty: formatNumber(state.empty),
              })
        }
      >
        <Button
          variant="tonal"
          onClick={restart}
          disabled={busy || unsaved || !state.enabled}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <RefreshRounded />}
        >
          {t('Bilder ohne Text neu lesen')}
        </Button>
      </SettingRow>
    </>
  );
}

const SERVICES = [
  { label: 'Ollama', url: 'http://127.0.0.1:11434/v1' },
  { label: 'LM Studio', url: 'http://127.0.0.1:1234/v1' },
  { label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
];

export function AiServicePicker({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  return (
    <Box role="group" aria-label={t('Vorschläge')} sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1 }}>
      {SERVICES.map((service) => (
        <Chip
          key={service.url}
          size="small"
          label={service.label}
          variant={value === service.url ? 'filled' : 'outlined'}
          onClick={() => onChange(service.url)}
        />
      ))}
    </Box>
  );
}

export function AiModelField({
  label,
  description,
  value,
  onChange,
  error,
  placeholder,
  baseUrl,
  apiKey,
  newService,
}: {
  label: string;
  description: string;
  value: string;
  onChange: (model: string) => void;
  error?: string;
  placeholder: string;
  baseUrl: string;
  apiKey?: string;
  newService: boolean;
}) {
  const toast = useToast();
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    try {
      const result = await fetchAiModels({ baseUrl, apiKey, newService });
      setModels(result.models);
      toast(tn(result.models.length, 'Verbunden, ein Modell gefunden', 'Verbunden, {count} Modelle gefunden'), { variant: 'success' });
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error', duration: 9000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingRow label={label} description={description} stacked>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
        <Autocomplete
          freeSolo
          options={models}
          value={value}
          inputValue={value}
          onInputChange={(_event, next) => onChange(next.trim())}
          sx={{ flex: 1, minWidth: 220 }}
          renderInput={(params) => (
            <TextField
              {...params}
              size="small"
              placeholder={placeholder}
              error={Boolean(error)}
              helperText={error}
              slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps?.htmlInput, 'aria-label': label, spellCheck: false } }}
            />
          )}
        />
        <Button
          variant="tonal"
          onClick={load}
          disabled={busy || !baseUrl}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <FormatListBulletedRounded />}
          sx={{ flexShrink: 0, height: 40 }}
        >
          {t('Modelle laden')}
        </Button>
      </Box>
    </SettingRow>
  );
}

export function GuestAccountField({ value, onChange, error }: { value: string; onChange: (name: string) => void; error?: string }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  useEffect(() => {
    let alive = true;
    listUsers('')
      .then((result) => alive && setUsers(result.users))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const active = users.filter((user) => user.status === 'active').map((user) => user.username);
  const options = value && !active.includes(value) ? [value, ...active] : active;
  return (
    <SettingRow
      label={t('Konto für die Dateien')}
      description={t('Hier landen die Dateien, sie zählen zum Speicher dieses Kontos. Am besten legst du dafür ein eigenes an.')}
      stacked
    >
      <Autocomplete
        options={options}
        value={value || null}
        onChange={(_event, next) => onChange(next || '')}
        noOptionsText={t('Kein Konto gefunden')}
        renderInput={(params) => (
          <TextField
            {...params}
            size="small"
            placeholder={t('Konto wählen')}
            error={Boolean(error)}
            helperText={error}
            slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps?.htmlInput, 'aria-label': t('Konto für die Dateien') } }}
          />
        )}
      />
      {active.length === 0 && (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {t('Konten werden geladen …')}
        </Typography>
      )}
    </SettingRow>
  );
}
