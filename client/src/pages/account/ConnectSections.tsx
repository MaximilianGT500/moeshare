import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Tab from '@mui/material/Tab';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import ExtensionOutlined from '@mui/icons-material/ExtensionOutlined';
import LanOutlined from '@mui/icons-material/LanOutlined';
import NotificationsOffOutlined from '@mui/icons-material/NotificationsOffOutlined';
import PhotoAlbumOutlined from '@mui/icons-material/PhotoAlbumOutlined';
import { createToken, downloadExtension, errorMessage, fetchSubscriptions, unsubscribeAlbum } from '../../lib/api';
import { relativeMs } from '../../lib/format';
import { rich, t } from '../../lib/i18n';
import { CopyIconButton } from '../../components/CopyButton';
import { ScrollTabs } from '../../components/ScrollTabs';
import { SettingRow, SettingsSection } from '../../components/SettingsKit';
import { isCancelled, useSudo } from '../../components/Sudo';
import { useToast } from '../../components/Toaster';
import { GrowTransition } from '../../components/transitions';
import { c, fonts, radius } from '../../theme/tokens';

function Field({ label, value, message }: { label: string; value: string; message: string }) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        pl: 2,
        pr: 0.5,
        py: 0.75,
        borderRadius: `${radius.md}px`,
        bgcolor: c.surfaceContainerHighest,
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
          {label}
        </Typography>
        <Typography variant="body2" sx={{ fontFamily: fonts.mono, fontSize: '0.8125rem', overflowWrap: 'anywhere' }}>
          {value}
        </Typography>
      </Box>
      <CopyIconButton
        value={value}
        label={t('{label} kopieren', { label })}
        message={message}
        icon={<ContentCopyRounded fontSize="inherit" />}
      />
    </Box>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <Box component="ol" sx={{ m: 0, pl: 2.5, display: 'grid', gap: 1 }}>
      {items.map((item, index) => (
        <Typography component="li" variant="body2" key={index} sx={{ overflowWrap: 'anywhere' }}>
          {item}
        </Typography>
      ))}
    </Box>
  );
}

const Mono = ({ children }: { children: ReactNode }) => (
  <Box
    component="code"
    sx={{ fontFamily: fonts.mono, fontSize: '0.8125rem', px: 0.5, borderRadius: '4px', bgcolor: c.surfaceContainerHighest }}
  >
    {children}
  </Box>
);

type System = 'windows' | 'mac' | 'linux' | 'rclone' | 'phone';

const SYSTEMS: Array<{ key: System; label: string }> = [
  { key: 'windows', label: 'Windows' },
  { key: 'mac', label: 'macOS' },
  { key: 'linux', label: 'Linux' },
  { key: 'rclone', label: 'rclone' },
  { key: 'phone', label: t('Handy') },
];

const guessSystem = (): System => {
  const agent = navigator.userAgent;
  if (/iPhone|iPad|Android/i.test(agent)) return 'phone';
  if (/Mac/i.test(agent)) return 'mac';
  return /Linux/i.test(agent) ? 'linux' : 'windows';
};

function stepsFor(system: System, address: string, username: string, token: string): ReactNode[] {
  const host = address.replace(/^https?:\/\//, '');
  const secure = address.startsWith('https:');
  if (system === 'windows') {
    return [
      t('Öffne den Explorer, dann „Dieser PC“ und im Menü „Netzlaufwerk verbinden“.'),
      t('Trag als Ordner die Adresse von oben ein und setze den Haken bei „Verbindung mit anderen Anmeldeinformationen herstellen“.'),
      t('Melde dich mit Benutzername und Passwort von oben an.'),
      secure
        ? t('Windows überträgt so ab Werk höchstens 50 MB pro Datei. Für größere Dateien nimmst du ein Programm wie WinSCP oder rclone.')
        : t('Windows verbindet sich nur mit Adressen, die mit https:// beginnen. Über http:// klappt es mit WinSCP oder rclone.'),
    ];
  }
  if (system === 'mac') {
    return [
      t('Wähle im Finder „Gehe zu › Mit Server verbinden“ oder drück Cmd+K.'),
      t('Trag die Adresse von oben ein und klick auf „Verbinden“.'),
      t('Melde dich als registrierter Benutzer mit Benutzername und Passwort von oben an.'),
    ];
  }
  if (system === 'linux') {
    return [
      rich('GNOME: In „Dateien“ unter „Netzwerk“ {address} eintragen.', {
        address: <Mono>{`${secure ? 'davs' : 'dav'}://${host}`}</Mono>,
      }),
      rich('KDE: In Dolphin {address} in die Adresszeile schreiben.', {
        address: <Mono>{`${secure ? 'webdavs' : 'webdav'}://${host}`}</Mono>,
      }),
      t('Benutzername und Passwort von oben eingeben und merken lassen.'),
    ];
  }
  if (system === 'rclone') {
    return [
      rich('Einmal einrichten: {command}', {
        command: <Mono>{`rclone config create moeshare webdav url=${address} vendor=other user=${username} pass=${token}`}</Mono>,
      }),
      rich('Ordner hochladen: {command}', { command: <Mono>{`rclone copy ./Fotos moeshare:${t('Dateien')}`}</Mono> }),
      rich('Als Laufwerk einhängen: {command}', { command: <Mono>rclone mount moeshare: ~/moeshare</Mono> }),
    ];
  }
  return [
    t('Du brauchst eine Datei-App, die WebDAV kann. Die eingebaute Dateien-App von iPhone und Android kann es nicht.'),
    t('Leg dort eine neue WebDAV-Verbindung an und trag Adresse, Benutzername und Passwort von oben ein.'),
  ];
}

function DriveDialog({
  token,
  address,
  username,
  onClose,
}: {
  token: string | null;
  address: string;
  username: string;
  onClose: () => void;
}) {
  const phone = useMediaQuery('(max-width:599.95px)', { noSsr: true });
  const [system, setSystem] = useState<System>(guessSystem);
  return (
    <Dialog
      open={Boolean(token)}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={phone}
      slots={{ transition: GrowTransition }}
      aria-labelledby="drive-title"
    >
      <DialogTitle id="drive-title">{t('Netzlaufwerk verbinden')}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
          <Box sx={{ display: 'grid', gap: 1 }}>
            <Field label={t('Adresse')} value={address} message={t('Adresse kopiert')} />
            <Field label={t('Benutzername')} value={username} message={t('Benutzername kopiert')} />
            <Field label={t('Passwort')} value={token || ''} message={t('Passwort kopiert')} />
          </Box>
          <Alert severity="warning">
            {t(
              'Dieses Passwort gilt nur für das Netzlaufwerk und steht nur jetzt im Klartext da. Dein Kontopasswort funktioniert hier nicht.'
            )}
          </Alert>
          <Box sx={{ borderBottom: `1px solid ${c.outlineVariant}` }}>
            <ScrollTabs value={system} onChange={setSystem} label={t('Betriebssystem')}>
              {SYSTEMS.map((entry) => (
                <Tab key={entry.key} value={entry.key} label={entry.label} />
              ))}
            </ScrollTabs>
          </Box>
          <Steps items={stepsFor(system, address, username, token || '')} />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onClose}>
          {t('Fertig')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function DriveSection({ baseUrl, username, reload }: { baseUrl: string; username: string; reload: () => Promise<void> }) {
  const toast = useToast();
  const sudo = useSudo();
  const [token, setToken] = useState<string | null>(null);

  const connect = async () => {
    try {
      const result = await sudo(() => createToken(t('Netzlaufwerk'), { scopes: ['upload', 'read', 'edit', 'delete'] }));
      setToken(result.token);
      void reload();
    } catch (failure) {
      if (!isCancelled(failure)) toast(errorMessage(failure), { variant: 'error' });
    }
  };

  return (
    <SettingsSection
      id="netzlaufwerk"
      title={t('Netzlaufwerk')}
      description={t(
        'Deine Dateien und Alben als Ordner im Explorer, im Finder oder in jedem Programm, das WebDAV kann. Was du hineinziehst, wird hochgeladen.'
      )}
    >
      <SettingRow
        icon={<LanOutlined />}
        label={`${baseUrl}/dav`}
        description={t('Zum Verbinden bekommst du ein eigenes Passwort, das du hier jederzeit widerrufen kannst.')}
      >
        <Button variant="tonal" onClick={() => void connect()}>
          {t('Verbinden')}
        </Button>
      </SettingRow>
      <DriveDialog token={token} address={`${baseUrl}/dav`} username={username} onClose={() => setToken(null)} />
    </SettingsSection>
  );
}

type Browser = 'chrome' | 'firefox';

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ExtensionDialog({ browser, onClose }: { browser: Browser | null; onClose: () => void }) {
  const phone = useMediaQuery('(max-width:599.95px)', { noSsr: true });
  const chrome = browser === 'chrome';
  return (
    <Dialog
      open={Boolean(browser)}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={phone}
      slots={{ transition: GrowTransition }}
      aria-labelledby="extension-title"
    >
      <DialogTitle id="extension-title">{chrome ? t('In Chrome, Edge und Co. einrichten') : t('In Firefox einrichten')}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
          {chrome ? (
            <Steps
              items={[
                t('Entpacke die ZIP-Datei in einen Ordner, der liegen bleiben darf. Löschst du ihn, ist auch die Erweiterung weg.'),
                rich('Öffne {chrome}, in Edge {edge}. Du findest die Seite auch im Menü unter „Erweiterungen“.', {
                  chrome: <Mono>chrome://extensions</Mono>,
                  edge: <Mono>edge://extensions</Mono>,
                }),
                t('Schalte den Entwicklermodus ein. In Chrome steht der Schalter oben rechts, in Edge links.'),
                t('Klick auf „Entpackte Erweiterung laden“ und wähle den Ordner aus.'),
              ]}
            />
          ) : (
            <>
              <Alert severity="info">
                {t(
                  'Firefox nimmt auf Dauer nur Erweiterungen an, die Mozilla signiert hat. Deine Erweiterung kennt deinen Server und dein Token, deshalb signierst du sie selbst.'
                )}
              </Alert>
              <Typography variant="subtitle2">{t('Dauerhaft')}</Typography>
              <Steps
                items={[
                  rich('Melde dich bei {site} an und reiche im Entwicklerbereich ein neues Add-on ein.', {
                    site: <Mono>addons.mozilla.org</Mono>,
                  }),
                  t(
                    'Gib an, dass du es selbst verteilst („On your own“), und lade die ZIP-Datei hoch. So wird die Erweiterung signiert, aber nicht veröffentlicht.'
                  ),
                  t('Lade die fertige .xpi-Datei herunter und zieh sie in ein Firefox-Fenster.'),
                ]}
              />
              <Typography variant="subtitle2">{t('Nur zum Ausprobieren')}</Typography>
              <Steps
                items={[
                  rich('Öffne {page} und klick auf „Temporäres Add-on laden“.', {
                    page: <Mono>about:debugging#/runtime/this-firefox</Mono>,
                  }),
                  t('Wähle die ZIP-Datei aus. Nach dem nächsten Neustart von Firefox ist die Erweiterung wieder weg.'),
                ]}
              />
            </>
          )}
          <Alert severity="warning">
            {t(
              'In der Datei steckt ein Token für dein Konto. Gib sie nicht weiter. Widerrufen kannst du es weiter unten unter „API-Tokens“.'
            )}
          </Alert>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onClose}>
          {t('Fertig')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function ExtensionSection({ reload }: { reload: () => Promise<void> }) {
  const toast = useToast();
  const sudo = useSudo();
  const [busy, setBusy] = useState<Browser | null>(null);
  const [shown, setShown] = useState<Browser | null>(null);

  const download = async (browser: Browser) => {
    setBusy(browser);
    try {
      const { blob, name } = await sudo(() => downloadExtension(browser));
      save(blob, name);
      setShown(browser);
      void reload();
    } catch (failure) {
      if (!isCancelled(failure)) toast(errorMessage(failure), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsSection
      id="erweiterung"
      title={t('Browser-Erweiterung')}
      description={t(
        'Rechtsklick auf ein Bild, einen Link oder markierten Text, und es liegt hier. Dazu Bildschirmfotos vom Tab oder einem Ausschnitt. Adresse und Zugang sind schon eingetragen.'
      )}
    >
      {(
        [
          {
            key: 'chrome',
            label: t('Chrome, Edge, Brave, Opera und Vivaldi'),
            text: t('Als entpackte Erweiterung, in einer Minute eingerichtet.'),
          },
          { key: 'firefox', label: 'Firefox', text: t('Ab Version 128. Auf Dauer nur mit eigener Signatur von Mozilla.') },
        ] as const
      ).map((entry) => (
        <SettingRow key={entry.key} icon={<ExtensionOutlined />} label={entry.label} description={entry.text}>
          <Button
            variant="tonal"
            disabled={Boolean(busy)}
            startIcon={busy === entry.key ? <CircularProgress size={16} color="inherit" /> : undefined}
            onClick={() => void download(entry.key)}
          >
            {t('Herunterladen')}
          </Button>
        </SettingRow>
      ))}
      <ExtensionDialog browser={shown} onClose={() => setShown(null)} />
    </SettingsSection>
  );
}

type Subscription = Awaited<ReturnType<typeof fetchSubscriptions>>['albums'][number];

export function SubscriptionsSection() {
  const toast = useToast();
  const [albums, setAlbums] = useState<Subscription[]>([]);

  const load = useCallback(() => {
    fetchSubscriptions()
      .then((result) => setAlbums(result.albums))
      .catch(() => {});
  }, []);
  useEffect(load, [load]);

  const remove = async (album: Subscription) => {
    try {
      await unsubscribeAlbum(album.code);
      setAlbums((list) => list.filter((entry) => entry.id !== album.id));
      toast(t('Abo beendet'), { variant: 'success' });
    } catch (failure) {
      toast(errorMessage(failure), { variant: 'error' });
    }
  };

  if (!albums.length) return null;
  return (
    <SettingsSection
      id="abos"
      title={t('Abonnierte Alben')}
      description={t('Bei neuen Bildern in diesen Alben bekommst du Bescheid, wie unter „Benachrichtigungen“ eingestellt.')}
    >
      {albums.map((album) => (
        <SettingRow
          key={album.id}
          icon={<PhotoAlbumOutlined />}
          label={
            <>
              <Box component="a" href={album.url} target="_blank" rel="noopener" sx={{ color: 'inherit' }}>
                {album.title}
              </Box>
              <Chip size="small" variant="outlined" label={t('seit {when}', { when: relativeMs(album.createdAt) })} />
            </>
          }
          description={album.url.replace(/^https?:\/\//, '')}
        >
          <Button startIcon={<NotificationsOffOutlined />} onClick={() => void remove(album)}>
            {t('Abbestellen')}
          </Button>
        </SettingRow>
      ))}
    </SettingsSection>
  );
}
