import { useCallback, useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CasinoOutlined from '@mui/icons-material/CasinoOutlined';
import type { UrlStyle } from '../lib/types';
import { fetchStyleExamples } from '../lib/api';
import { t } from '../lib/i18n';
import { mix } from '../lib/color';
import { c, css, fonts, radius } from '../theme/tokens';

export function StyleExamples({ style, count = 4, refresh = 0 }: { style: UrlStyle; count?: number; refresh?: number }) {
  const [examples, setExamples] = useState<string[]>([]);
  const [phrases, setPhrases] = useState<number | null>(null);
  const [turns, setTurns] = useState(0);
  const request = useRef(0);

  const load = useCallback(() => {
    const mine = (request.current += 1);
    fetchStyleExamples(style, count)
      .then((result) => {
        if (mine !== request.current) return;
        setExamples(result.examples);
        setPhrases(result.phrases);
      })
      .catch(() => {});
  }, [style, count]);

  useEffect(() => {
    load();
    return () => {
      request.current += 1;
    };
  }, [load, refresh]);

  if (style === 'invisible' || style === 'uuid') return null;
  return (
    <Box sx={{ display: 'grid', gap: 0.75 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
        <Box
          component="ul"
          aria-label={t('Beispiele')}
          aria-live="polite"
          sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexWrap: 'wrap', gap: 0.75, flex: 1, minWidth: 0, minHeight: 28 }}
        >
          {examples.map((example) => (
            <Box
              component="li"
              key={example}
              sx={{
                px: 1.25,
                py: 0.5,
                maxWidth: '100%',
                borderRadius: `${radius.sm}px`,
                bgcolor: mix(c.primary, 10),
                color: 'text.primary',
                fontFamily: fonts.mono,
                fontSize: '0.75rem',
                lineHeight: 1.5,
                overflowWrap: 'anywhere',
              }}
            >
              {example}
            </Box>
          ))}
        </Box>
        <Tooltip title={t('Neue Beispiele')}>
          <IconButton
            size="small"
            aria-label={t('Neue Beispiele')}
            onClick={() => {
              setTurns((current) => current + 1);
              load();
            }}
          >
            <CasinoOutlined
              fontSize="small"
              sx={{
                transform: `rotate(${turns * 180}deg)`,
                transition: `transform 320ms ${css.decelerate}`,
                '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
              }}
            />
          </IconButton>
        </Tooltip>
      </Box>
      {style === 'own' && phrases === 0 && (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {t('Noch keine eigenen Sprüche. Bis welche da sind, gibt es Memes. Eintragen kannst du sie unter „Konto › Einstellungen“.')}
        </Typography>
      )}
    </Box>
  );
}
