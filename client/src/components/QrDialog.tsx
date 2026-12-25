import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import GlobalStyles from '@mui/material/GlobalStyles';
import Typography from '@mui/material/Typography';
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import PrintRounded from '@mui/icons-material/PrintRounded';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import PaletteOutlined from '@mui/icons-material/PaletteOutlined';
import { CopyIconButton } from './CopyButton';
import { QrLookEditor } from './QrLookEditor';
import { useToast } from './Toaster';
import { siteName } from '../lib/boot';
import { pictureUrl, qrMarkup, qrPng, readLook, storeLook, svgUrl, type QrLook } from '../lib/qrArt';
import { c, fonts, radius } from '../theme/tokens';
import { t } from '../lib/i18n';

export interface QrPoster {
  heading: string;
  text?: string;
}

const fileStem = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .toLowerCase() || 'qr-code';

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Poster({ url, poster, source }: { url: string; poster: QrPoster; source: string }) {
  return createPortal(
    <div className="ms-print-poster">
      <h1>{poster.heading}</h1>
      {poster.text && <p className="ms-print-text">{poster.text}</p>}
      <img src={source} alt="" />
      <p className="ms-print-hint">{t('Mit der Handykamera scannen oder die Adresse eingeben:')}</p>
      <p className="ms-print-url">{url}</p>
      <p className="ms-print-site">{siteName()}</p>
    </div>,
    document.body
  );
}

const printStyles = (
  <GlobalStyles
    styles={{
      '.ms-print-poster': { display: 'none' },
      '@media print': {
        '@page': { size: 'A4 portrait', margin: '18mm' },
        'body > *:not(.ms-print-poster)': { display: 'none !important' },
        body: { background: '#ffffff !important' },
        '.ms-print-poster': {
          display: 'flex !important',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          color: '#000000',
          fontFamily: fonts.sans,
          gap: '6mm',
          '& h1': { fontSize: '30pt', lineHeight: 1.15, margin: 0, fontWeight: 800 },
          '& .ms-print-text': { fontSize: '15pt', margin: 0, maxWidth: '150mm', whiteSpace: 'pre-line' },
          '& img': { width: '120mm', height: '120mm' },
          '& .ms-print-hint': { fontSize: '12pt', margin: 0 },
          '& .ms-print-url': { fontFamily: fonts.mono, fontSize: '12pt', margin: 0, wordBreak: 'break-all' },
          '& .ms-print-site': { fontSize: '11pt', margin: '8mm 0 0', color: '#555555' },
        },
      },
    }}
  />
);

export function QrDialog({
  url,
  title,
  poster,
  zIndex,
  onClose,
}: {
  url: string | null;
  title?: string;
  poster?: QrPoster;
  zIndex?: number;
  onClose: () => void;
}) {
  const toast = useToast();
  const [printing, setPrinting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [look, setLook] = useState<QrLook>(readLook);
  const [siteLogo, setSiteLogo] = useState<string | null>(null);
  const [ownLogo, setOwnLogo] = useState<string | null>(null);
  const stem = `qr-${fileStem(title || url || '')}`;
  const wantsSite = look.logo === 'site' && Boolean(url);

  useEffect(() => {
    if (!wantsSite || siteLogo) return undefined;
    let alive = true;
    pictureUrl('/icons/icon-192.png')
      .then((next) => alive && setSiteLogo(next))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wantsSite, siteLogo]);

  const change = (patch: Partial<QrLook>) => {
    const next = { ...look, ...patch };
    setLook(next);
    storeLook(next);
  };

  const logo = look.logo === 'site' ? siteLogo : look.logo === 'own' ? ownLogo : null;
  const markup = useMemo(() => {
    if (!url) return '';
    try {
      return qrMarkup(url, look, { logo });
    } catch {
      return qrMarkup(url, look);
    }
  }, [url, look, logo]);
  const source = markup ? svgUrl(markup) : '';

  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    const timer = window.setTimeout(() => window.print(), 250);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  const download = async (kind: 'png' | 'svg') => {
    if (!url) return;
    setBusy(true);
    try {
      if (kind === 'png') save(await qrPng(markup), `${stem}.png`);
      else save(new Blob([markup], { type: 'image/svg+xml' }), `${stem}.svg`);
    } catch {
      toast(t('Der QR-Code ließ sich nicht speichern.'), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {printStyles}
      <Dialog open={Boolean(url)} onClose={onClose} maxWidth="xs" fullWidth sx={zIndex ? { zIndex } : undefined}>
        <DialogTitle>{t('QR-Code')}</DialogTitle>
        <DialogContent sx={{ display: 'grid', justifyItems: 'center', gap: 2 }}>
          {title && (
            <Typography variant="body2" sx={{ color: 'text.secondary', textAlign: 'center', width: '100%', overflowWrap: 'anywhere' }}>
              {title}
            </Typography>
          )}
          {url && (
            <Box
              component="img"
              src={source}
              alt={t('QR-Code für {url}', { url })}
              sx={{
                width: 'min(240px, 70vw)',
                aspectRatio: '1',
                borderRadius: `${radius.md}px`,
                ...(look.transparent
                  ? { background: 'repeating-conic-gradient(#d9d5de 0 25%, #ffffff 0 50%) 0 0 / 16px 16px' }
                  : { bgcolor: look.background }),
              }}
            />
          )}
          <Button
            size="small"
            startIcon={<PaletteOutlined />}
            onClick={() => setEditing((current) => !current)}
            aria-expanded={editing}
            aria-controls="qr-look"
          >
            {t('Gestalten')}
          </Button>
          <Collapse in={editing} id="qr-look" sx={{ width: '100%' }}>
            <QrLookEditor look={look} onChange={change} ownLogo={ownLogo} onOwnLogo={setOwnLogo} />
          </Collapse>
          {url && (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                width: '100%',
                minWidth: 0,
                pl: 1.5,
                pr: 0.5,
                py: 0.5,
                borderRadius: `${radius.sm}px`,
                bgcolor: c.surfaceContainerHighest,
                fontFamily: fonts.mono,
                fontSize: '0.8125rem',
              }}
            >
              <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{url}</Box>
              <CopyIconButton
                value={url}
                label={t('Link kopieren')}
                message={t('Link kopiert')}
                icon={<ContentCopyRounded fontSize="inherit" />}
                size="small"
              />
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap', gap: 1, px: 3, pb: 2.5 }}>
          {poster && (
            <Button startIcon={<PrintRounded />} onClick={() => setPrinting(true)} disabled={!url} sx={{ mr: 'auto' }}>
              {t('Aushang drucken')}
            </Button>
          )}
          <Button startIcon={<DownloadRounded />} onClick={() => download('svg')} disabled={busy || !url}>
            {t('SVG')}
          </Button>
          <Button variant="tonal" startIcon={<DownloadRounded />} onClick={() => download('png')} disabled={busy || !url}>
            {t('PNG')}
          </Button>
        </DialogActions>
      </Dialog>
      {printing && url && poster && <Poster url={url} poster={poster} source={source} />}
    </>
  );
}
