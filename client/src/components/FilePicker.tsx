import { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import { errorMessage, listFiles, type TypeFilter } from '../lib/api';
import type { FileItem } from '../lib/types';
import { useDebouncedValue } from '../lib/hooks';
import { t } from '../lib/i18n';
import { SearchField } from './SearchField';
import { GrowTransition } from './transitions';
import { c, radius } from '../theme/tokens';

const PAGE = 36;

export function FilePickerDialog({
  open,
  type = 'image',
  title,
  usable = () => true,
  zIndex = 1500,
  onClose,
  onPick,
}: {
  open: boolean;
  type?: TypeFilter;
  title: string;
  usable?: (file: FileItem) => boolean;
  zIndex?: number;
  onClose: () => void;
  onPick: (file: FileItem) => void;
}) {
  const [query, setQuery] = useState('');
  const search = useDebouncedValue(query.trim(), 280);
  const [files, setFiles] = useState<FileItem[] | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    async (next: number) => {
      const result = await listFiles({ page: next, limit: PAGE, search, type, sort: 'newest' });
      setFiles((current) => (next === 1 ? result.files : [...(current || []), ...result.files]));
      setPage(result.page);
      setMore(result.hasNext);
    },
    [search, type]
  );

  useEffect(() => {
    if (!open) return;
    setError('');
    setFiles(null);
    load(1).catch((failure) => {
      setFiles([]);
      setError(errorMessage(failure));
    });
  }, [open, load]);

  const shown = (files || []).filter(usable);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      sx={{ zIndex }}
      slots={{ transition: GrowTransition }}
      aria-labelledby="picker-title"
    >
      <DialogTitle id="picker-title">{title}</DialogTitle>
      <DialogContent>
        <Box sx={{ mb: 2 }}>
          <SearchField value={query} onChange={setQuery} placeholder={t('Dateien durchsuchen')} />
        </Box>
        {files === null ? (
          <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
            <CircularProgress size={28} />
          </Box>
        ) : shown.length === 0 ? (
          <Typography variant="body2" sx={{ color: error ? c.error : 'text.secondary', textAlign: 'center', py: 6 }}>
            {error || t('Nichts gefunden')}
          </Typography>
        ) : (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))', gap: 1 }}>
            {shown.map((file) => (
              <ButtonBase
                key={file.id}
                aria-label={file.title || file.originalName || file.filename}
                onClick={() => onPick(file)}
                sx={{
                  aspectRatio: '1',
                  borderRadius: `${radius.tile}px`,
                  overflow: 'hidden',
                  bgcolor: c.surfaceContainerHighest,
                  '&:hover img, &:focus-visible img': { transform: 'scale(1.05)' },
                  '&:focus-visible': { outline: `3px solid ${c.primary}`, outlineOffset: 2 },
                }}
              >
                <Box
                  component="img"
                  src={file.urls.preview}
                  alt=""
                  loading="lazy"
                  sx={{ width: '100%', height: '100%', objectFit: 'cover', transition: 'transform 240ms' }}
                />
              </ButtonBase>
            ))}
          </Box>
        )}
        {more && files && (
          <Box sx={{ display: 'grid', placeItems: 'center', mt: 2 }}>
            <Button onClick={() => load(page + 1).catch((failure) => setError(errorMessage(failure)))}>{t('Mehr laden')}</Button>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Abbrechen')}</Button>
      </DialogActions>
    </Dialog>
  );
}
