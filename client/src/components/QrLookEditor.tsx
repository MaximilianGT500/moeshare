import { useRef, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import RestartAltRounded from '@mui/icons-material/RestartAltRounded';
import { PLAIN_LOOK, pictureUrl, scanRisk, type QrDots, type QrEyes, type QrLook } from '../lib/qrArt';
import { t } from '../lib/i18n';
import { c } from '../theme/tokens';

const PAIRS: Array<{ label: string; color: string; second: string | null; background: string }> = [
  { label: t('Schwarz'), color: '#000000', second: null, background: '#ffffff' },
  { label: t('Violett'), color: '#4a2c8f', second: null, background: '#ffffff' },
  { label: t('Meer'), color: '#0b5563', second: '#1d3f8f', background: '#f2fbfd' },
  { label: t('Beere'), color: '#8f1d52', second: '#4a2c8f', background: '#fff7fb' },
  { label: t('Wald'), color: '#1f5130', second: null, background: '#f4faf3' },
  { label: t('Abendrot'), color: '#9a3412', second: '#8f1d52', background: '#fff8f3' },
];

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '92px 1fr' }, alignItems: 'center', gap: { xs: 0.5, sm: 1 } }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75, minWidth: 0 }}>{children}</Box>
    </Box>
  );
}

function ColorWell({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  return (
    <Tooltip title={label}>
      <Box
        component="input"
        type="color"
        aria-label={label}
        value={value}
        onChange={(event) => onChange((event.target as HTMLInputElement).value)}
        sx={{
          width: 36,
          height: 36,
          p: 0,
          border: `2px solid ${c.outlineVariant}`,
          borderRadius: '10px',
          overflow: 'hidden',
          bgcolor: 'transparent',
          cursor: 'pointer',
          '&::-webkit-color-swatch-wrapper': { p: 0 },
          '&::-webkit-color-swatch': { border: 0 },
        }}
      />
    </Tooltip>
  );
}

export function QrLookEditor({
  look,
  onChange,
  ownLogo,
  onOwnLogo,
}: {
  look: QrLook;
  onChange: (patch: Partial<QrLook>) => void;
  ownLogo: string | null;
  onOwnLogo: (picture: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const risk = scanRisk(look);
  return (
    <Box sx={{ display: 'grid', gap: 1.5, pt: 0.5, pb: 1 }}>
      <Line label={t('Farben')}>
        {PAIRS.map((pair) => {
          const active = pair.color === look.color && pair.second === look.second && pair.background === look.background;
          return (
            <Tooltip key={pair.label} title={pair.label}>
              <ButtonBase
                aria-label={pair.label}
                aria-pressed={active}
                onClick={() => onChange({ color: pair.color, second: pair.second, background: pair.background })}
                sx={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  background: pair.second ? `linear-gradient(135deg, ${pair.color}, ${pair.second})` : pair.color,
                  border: `3px solid ${active ? c.primary : c.surfaceContainerHigh}`,
                }}
              />
            </Tooltip>
          );
        })}
      </Line>
      <Line label={t('Eigene')}>
        <ColorWell label={t('Farbe des Musters')} value={look.color} onChange={(color) => onChange({ color })} />
        {look.second && <ColorWell label={t('Zweite Farbe')} value={look.second} onChange={(second) => onChange({ second })} />}
        <ColorWell label={t('Hintergrund')} value={look.background} onChange={(background) => onChange({ background })} />
        <Button size="small" onClick={() => onChange({ second: look.second ? null : look.color })}>
          {look.second ? t('Ohne Verlauf') : t('Verlauf')}
        </Button>
      </Line>
      <Line label={t('Punkte')}>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={look.dots}
          aria-label={t('Punkte')}
          onChange={(_event, dots: QrDots | null) => dots && onChange({ dots })}
          sx={{ flexWrap: 'wrap' }}
        >
          <ToggleButton value="square">{t('Eckig')}</ToggleButton>
          <ToggleButton value="fluid">{t('Fließend')}</ToggleButton>
          <ToggleButton value="round">{t('Rund')}</ToggleButton>
          <ToggleButton value="diamond">{t('Rauten')}</ToggleButton>
        </ToggleButtonGroup>
      </Line>
      <Line label={t('Ecken')}>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={look.eyes}
          aria-label={t('Ecken')}
          onChange={(_event, eyes: QrEyes | null) => eyes && onChange({ eyes })}
        >
          <ToggleButton value="square">{t('Eckig')}</ToggleButton>
          <ToggleButton value="soft">{t('Weich')}</ToggleButton>
          <ToggleButton value="round">{t('Rund')}</ToggleButton>
        </ToggleButtonGroup>
      </Line>
      <Line label={t('Bild')}>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={look.logo}
          aria-label={t('Bild in der Mitte')}
          onChange={(_event, logo: QrLook['logo'] | null) => {
            if (!logo) return;
            if (logo === 'own' && !ownLogo) file.current?.click();
            else onChange({ logo });
          }}
        >
          <ToggleButton value="none">{t('Ohne')}</ToggleButton>
          <ToggleButton value="site">{t('Logo der Seite')}</ToggleButton>
          <ToggleButton value="own">{t('Eigenes')}</ToggleButton>
        </ToggleButtonGroup>
        {look.logo === 'own' && (
          <Button size="small" onClick={() => file.current?.click()}>
            {t('Ändern')}
          </Button>
        )}
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = '';
            if (!picked) return;
            pictureUrl(picked)
              .then((picture) => {
                onOwnLogo(picture);
                onChange({ logo: 'own' });
              })
              .catch(() => {});
          }}
        />
      </Line>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <FormControlLabel
          control={<Switch size="small" checked={look.transparent} onChange={(event) => onChange({ transparent: event.target.checked })} />}
          label={<Typography variant="body2">{t('Ohne Hintergrund speichern')}</Typography>}
        />
        <Button size="small" startIcon={<RestartAltRounded />} onClick={() => onChange(PLAIN_LOOK)}>
          {t('Zurücksetzen')}
        </Button>
      </Box>
      {risk && (
        <Alert severity="warning">
          {risk === 'inverted'
            ? t('Helles Muster auf dunklem Grund lesen manche Kameras nicht.')
            : t('Der Kontrast ist gering, manche Kameras lesen das nicht.')}
        </Alert>
      )}
    </Box>
  );
}
