import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { t, tn } from '../lib/i18n';
import { formatNumber } from '../lib/format';
import { fonts } from '../theme/tokens';

const MAX_PHRASES = 200;
const PLACEHOLDERS = [
  { token: t('{zahl}'), label: t('Zufallszahl') },
  { token: t('{tier}'), label: t('Tier') },
  { token: t('{wort}'), label: t('Wort') },
  { token: t('{datum}'), label: t('Datum') },
  { token: '{name}', label: t('Dateiname') },
];

export const phrasesOf = (text: string) => [
  ...new Set(
    text
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
  ),
];

export function PhrasesEditor({
  id,
  value,
  onChange,
  disabled = false,
  error = '',
}: {
  id: string;
  value: string[];
  onChange: (phrases: string[]) => void;
  disabled?: boolean;
  error?: string;
}) {
  const [text, setText] = useState(() => value.join('\n'));
  const field = useRef<HTMLTextAreaElement>(null);
  const joined = value.join('\n');
  useEffect(() => {
    setText((current) => (phrasesOf(current).join('\n') === joined ? current : joined));
  }, [joined]);

  const update = (next: string) => {
    setText(next);
    onChange(phrasesOf(next));
  };

  const insert = (token: string) => {
    const node = field.current;
    const start = node ? node.selectionStart : text.length;
    const end = node ? node.selectionEnd : text.length;
    update(`${text.slice(0, start)}${token}${text.slice(end)}`);
    window.requestAnimationFrame(() => {
      node?.focus();
      node?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const count = phrasesOf(text).length;
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      <TextField
        id={id}
        multiline
        minRows={3}
        maxRows={10}
        fullWidth
        size="small"
        disabled={disabled}
        value={text}
        placeholder={t('{tier}-starrt-dich-an\npfoten-weg-{zahl}')}
        onChange={(event) => update(event.target.value)}
        inputRef={field}
        error={Boolean(error) || count > MAX_PHRASES}
        helperText={
          error ||
          (count > MAX_PHRASES
            ? t('Höchstens {max} Sprüche.', { max: formatNumber(MAX_PHRASES) })
            : count
              ? tn(count, 'Ein Spruch', '{count} Sprüche')
              : t('Ein Spruch pro Zeile. Leerzeichen werden zu Bindestrichen.'))
        }
        slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: 'off', style: { fontFamily: fonts.mono, fontSize: '0.8125rem' } } }}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }}>
        <Typography variant="caption" sx={{ color: 'text.secondary', mr: 0.5 }}>
          {t('Einfügen:')}
        </Typography>
        {PLACEHOLDERS.map((entry) => (
          <Chip
            key={entry.token}
            size="small"
            variant="outlined"
            disabled={disabled}
            label={entry.label}
            title={entry.token}
            onClick={() => insert(entry.token)}
          />
        ))}
      </Box>
    </Box>
  );
}
