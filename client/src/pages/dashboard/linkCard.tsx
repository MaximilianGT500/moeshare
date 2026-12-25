import { useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import ImageOutlined from '@mui/icons-material/ImageOutlined';
import PreviewOutlined from '@mui/icons-material/PreviewOutlined';
import type { LinkCardInput } from '../../lib/api';
import type { LinkCard } from '../../lib/types';
import { t } from '../../lib/i18n';
import { FilePickerDialog } from '../../components/FilePicker';
import { c, css, radius } from '../../theme/tokens';

export interface CardDraft {
  title: string;
  description: string;
  fileId: number | null;
  image: string | null;
}

export const cardDraft = (card?: LinkCard | null): CardDraft => ({
  title: card?.title || '',
  description: card?.description || '',
  fileId: card?.fileId ?? null,
  image: card?.image?.preview || null,
});

export function cardInput(draft: CardDraft): LinkCardInput | null {
  const card = { title: draft.title.trim() || null, description: draft.description.trim() || null, fileId: draft.fileId };
  return card.title || card.description || card.fileId ? card : null;
}

export const sameCard = (a: LinkCardInput | null, b: LinkCardInput | null) =>
  (a?.title || '') === (b?.title || '') && (a?.description || '') === (b?.description || '') && (a?.fileId ?? null) === (b?.fileId ?? null);

function Preview({ draft, host }: { draft: CardDraft; host: string }) {
  return (
    <Box
      aria-label={t('So sieht der Link in einer Nachricht aus')}
      role="img"
      sx={{
        display: 'grid',
        gap: 0.5,
        maxWidth: 420,
        p: 1.5,
        borderRadius: `${radius.sm}px`,
        borderLeft: `4px solid ${c.primary}`,
        bgcolor: c.surfaceContainerHigh,
      }}
    >
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {host}
      </Typography>
      <Typography variant="subtitle2" sx={{ color: c.primary, overflowWrap: 'anywhere' }}>
        {draft.title.trim() || t('Titel der Vorschau')}
      </Typography>
      {draft.description.trim() && (
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {draft.description}
        </Typography>
      )}
      {draft.image && (
        <Box
          component="img"
          src={draft.image}
          alt=""
          sx={{ width: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: `${radius.xs}px`, mt: 0.5 }}
        />
      )}
    </Box>
  );
}

export function LinkCardFields({
  value,
  onChange,
  host,
  error,
}: {
  value: CardDraft;
  onChange: (next: CardDraft) => void;
  host: string;
  error?: string;
}) {
  const used = Boolean(cardInput(value));
  const [open, setOpen] = useState(used);
  const [picking, setPicking] = useState(false);
  return (
    <Box>
      <Button
        onClick={() => setOpen((current) => !current)}
        startIcon={<PreviewOutlined />}
        endIcon={<ExpandMoreRounded sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: `transform 200ms ${css.standard}` }} />}
        aria-expanded={open}
      >
        {used ? t('Eigene Vorschau (aktiv)') : t('Eigene Vorschau')}
      </Button>
      <Collapse in={open}>
        <Box sx={{ display: 'grid', gap: 1.5, pt: 1.5 }}>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {t('Das zeigen Discord, WhatsApp und andere, wenn jemand den Kurzlink verschickt. Leer gelassen zählt die Vorschau des Ziels.')}
          </Typography>
          <TextField
            size="small"
            label={t('Titel')}
            value={value.title}
            onChange={(event) => onChange({ ...value, title: event.target.value })}
            slotProps={{ htmlInput: { maxLength: 120 } }}
          />
          <TextField
            size="small"
            label={t('Beschreibung')}
            value={value.description}
            onChange={(event) => onChange({ ...value, description: event.target.value })}
            multiline
            maxRows={4}
            slotProps={{ htmlInput: { maxLength: 300 } }}
          />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button size="small" variant="tonal" startIcon={<ImageOutlined />} onClick={() => setPicking(true)}>
              {value.fileId ? t('Anderes Bild') : t('Bild wählen')}
            </Button>
            {value.fileId && (
              <Button size="small" onClick={() => onChange({ ...value, fileId: null, image: null })}>
                {t('Ohne Bild')}
              </Button>
            )}
          </Box>
          {used && <Preview draft={value} host={host} />}
          {error && (
            <Typography variant="body2" sx={{ color: c.error }}>
              {error}
            </Typography>
          )}
        </Box>
      </Collapse>
      <FilePickerDialog
        open={picking}
        title={t('Bild für die Vorschau')}
        usable={(file) => !file.password && !file.maxViews && !file.private && !file.blocked && !file.publishAt}
        onClose={() => setPicking(false)}
        onPick={(file) => {
          onChange({ ...value, fileId: file.id, image: file.urls.preview });
          setPicking(false);
        }}
      />
    </Box>
  );
}
