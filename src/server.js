'use strict';

const fs = require('fs');
const config = require('./config');
const logger = require('./lib/logger');
const db = require('./lib/db');
const media = require('./lib/media');
const secrets = require('./lib/secrets');
const ephemeral = require('./lib/ephemeral');
const errorReports = require('./lib/errorReports');
const { ensureUserDirs } = require('./lib/storage');
const settings = require('./services/settingsService');
const setup = require('./services/setupService');
const sessions = require('./services/sessionService');
const audit = require('./services/auditService');
const oauth = require('./services/oauthService');
const invites = require('./services/inviteService');
const files = require('./services/fileService');
const links = require('./services/linkService');
const retention = require('./services/retentionService');
const storage = require('./services/storageService');
const backups = require('./services/backupService');
const domains = require('./services/domainService');
const paths = require('./services/pathService');
const loginLinks = require('./services/loginLinkService');
const stats = require('./services/statsService');
const resumable = require('./services/resumableService');
const dedupe = require('./services/dedupeService');
const notices = require('./services/noticeService');
const subscriptions = require('./services/subscriptionService');
const bell = require('./services/notificationService');
const shares = require('./services/shareLinkService');
const publishing = require('./services/publishService');
const search = require('./services/searchService');
const ocr = require('./services/ocrService');
const ai = require('./services/aiService');
const dav = require('./services/davService');
const redirects = require('./services/redirectService');
const webhook = require('./services/webhookService');
const updates = require('./services/updateService');
const caddy = require('./services/caddyService');
const announcements = require('./services/announcementService');
const scans = require('./services/scanService');
const telegram = require('./services/telegramService');
const pulse = require('./services/pulseService');
const { createApp } = require('./app');

const log = logger.scope('server');

const exitSoon = (code) => setTimeout(() => process.exit(code), 100);

function fatal(message, error, hint) {
  log.error(message, { error, hint });
  exitSoon(1);
}

function watchProcess() {
  process.on('unhandledRejection', (reason) => {
    const error = reason instanceof Error ? reason : new Error(String(reason));
    pulse.capture(error, { origin: 'unhandledRejection' }, 'fatal');
    log.error('Unbehandelter Fehler', { error });
  });
  process.on('uncaughtException', (error) => {
    log.error('Unerwarteter Fehler, MoeShare wird beendet', { error });
    Promise.all([errorReports.flush(2000), pulse.flush(2000)]).then(() => exitSoon(1));
  });
}

async function prepareUserFolders() {
  const users = await db.all('SELECT username FROM users');
  for (const { username } of users) {
    try {
      const { hlsDir, webDir } = ensureUserDirs(username);
      const markers = fs.readdirSync(hlsDir).filter((entry) => entry.startsWith('conversionStarted-'));
      for (const marker of markers) {
        const base = marker.slice('conversionStarted-'.length);
        await media.removeHlsArtifacts(username, base);
        log.warn('Abgebrochene Videoumwandlung aufgeräumt', { user: username, file: base });
      }
      for (const marker of fs.readdirSync(webDir).filter((entry) => entry.startsWith('conversionStarted-'))) {
        const base = marker.slice('conversionStarted-'.length);
        await media.removeWebArtifacts(username, `${base}.mp4`);
        log.warn('Abgebrochene Browser-Fassung aufgeräumt', { user: username, file: base });
      }
    } catch (error) {
      log.error('Der Benutzerordner konnte nicht vorbereitet werden', { user: username, error });
    }
  }
}

function scheduleMaintenance() {
  const run = async () => {
    try {
      const [expiredSessions, expiredFlows, auditEntries, oldInvites, oldStats, oldLinks] = await Promise.all([
        sessions.cleanup(),
        ephemeral.prune(),
        audit.prune(),
        invites.prune(),
        stats.prune(),
        loginLinks.prune(),
        bell.prune(),
        shares.purgeExpired(),
      ]);
      log.debug('Wartung erledigt', {
        sessions: expiredSessions,
        flows: expiredFlows,
        audit: auditEntries,
        invites: oldInvites,
        stats: oldStats,
        loginLinks: oldLinks,
      });
    } catch (error) {
      log.error('Die Wartung ist fehlgeschlagen', { error });
    }
  };
  run();
  setInterval(run, 60 * 60 * 1000).unref();

  const everyMinute = async () => {
    const token = await ephemeral.acquire('minute', Math.max(1000, Math.round((config.tickMs * 5) / 6))).catch(() => null);
    if (!token) return;
    try {
      const [expiredFiles, expiredLinks, trashed] = await Promise.all([files.removeExpired(), links.removeExpired(), files.purgeTrash()]);
      if (expiredFiles || expiredLinks || trashed)
        log.debug('Abgelaufenes entfernt', { files: expiredFiles, links: expiredLinks, trash: trashed });
      await backups.tick();
      await domains.checkPending();
      await resumable.cleanup();
      await search.backfill();
      await dedupe.backfill();
      await publishing.tick();
      await notices.tick();
      await subscriptions.tick();
      await files.backfillFingerprints();
    } catch (error) {
      log.error('Die minütliche Wartung ist fehlgeschlagen', { error });
    }
  };
  setTimeout(everyMinute, Math.min(5000, config.tickMs)).unref();
  setInterval(everyMinute, config.tickMs).unref();

  const exclusive = (name, ttl, task) => async () => {
    const token = await ephemeral.acquire(name, ttl).catch(() => null);
    if (!token) return;
    try {
      await task();
    } finally {
      await ephemeral.release(name, token).catch(() => {});
    }
  };
  const mediaBackfill = exclusive('media-backfill', 10 * 60 * 1000, async () => {
    const done = await files.backfillMedia().catch((error) => {
      log.warn('Kameradaten und Wellenformen ließen sich nicht nachtragen', { error });
      return null;
    });
    if (done && (done.cameras || done.waveforms || done.audio || done.palettes || done.images || done.clips))
      log.debug('Mediendaten nachgetragen', done);
  });
  setTimeout(mediaBackfill, Math.min(8000, config.tickMs * 2)).unref();
  setInterval(mediaBackfill, config.tickMs * 2).unref();
  const reading = exclusive('ocr', 10 * 60 * 1000, () =>
    ocr.backfill({ budgetMs: Math.min(45000, config.tickMs) }).catch((error) => log.debug('Texterkennung unterbrochen', { error }))
  );
  setTimeout(reading, Math.min(12000, config.tickMs * 2)).unref();
  setInterval(reading, config.tickMs * 2).unref();
  const driveSweep = exclusive('dav-sweep', 10 * 60 * 1000, () => dav.sweep().catch(() => 0));
  setInterval(driveSweep, 30 * 60 * 1000).unref();
  const linkChecks = exclusive('link-checks', 10 * 60 * 1000, async () => {
    const done = await links.checkDue().catch((error) => {
      log.warn('Kurzlinks ließen sich nicht prüfen', { error });
      return null;
    });
    if (done && done.checked) log.debug('Kurzlinks geprüft', done);
  });
  setTimeout(linkChecks, Math.min(15000, config.tickMs * 3)).unref();
  setInterval(linkChecks, config.tickMs * 5).unref();
  const retentionRun = exclusive('retention', 30 * 60 * 1000, () => retention.tick());
  setTimeout(retentionRun, Math.min(20000, config.tickMs * 4)).unref();
  setInterval(retentionRun, 60 * 60 * 1000).unref();

  storage
    .cleanupLocalCopies()
    .then((removed) => removed && log.info('Lokale Kopien von S3-Dateien aufgeräumt', { files: removed }))
    .catch((error) => log.warn('Lokale Kopien von S3-Dateien ließen sich nicht prüfen', { error }));
}

function logSummary(notifications) {
  const providers = oauth.enabled().map(({ label }) => label);
  const features = [
    ['Vorschaubilder', settings.get('uploads.preview')],
    ['Standortdaten entfernen', settings.get('uploads.removeMetadata')],
    ['Hauptfarbe', settings.get('uploads.dominantColor')],
    ['Video-Streaming', settings.get('uploads.hls') && media.ffmpegAvailable],
    ['Startseite', settings.get('home.enabled')],
    ['Passkeys', settings.get('auth.passkeys')],
    [providers.length ? `Anmeldung mit ${providers.join(', ')}` : 'Anmeldung über Dienste', providers.length > 0],
    ['Benachrichtigungen', notifications],
    ['Speicher in S3', storage.activeDriver() === 's3'],
    ['Automatische Sicherungen', settings.get('backup.enabled')],
    ['Papierkorb', settings.get('trash.enabled')],
    ['Statistiken', settings.get('stats.enabled')],
    ['Eigene Domains', settings.get('domains.enabled')],
    ['Profilseiten', settings.get('profiles.enabled')],
    ['Meldungen', settings.get('reports.enabled')],
    ['E-Mail-Versand', settings.get('mail.enabled') && Boolean(settings.get('mail.host'))],
    ['Fortsetzbare Uploads', resumable.enabled()],
    ['Dateiversionen', settings.get('uploads.versions')],
    ['Duplikate zusammenlegen', dedupe.enabled()],
    ['Bilder optimieren', settings.get('images.optimize')],
    ['Volltextsuche', search.enabled()],
    ['Texterkennung', ocr.enabled()],
    ['Netzlaufwerk', dav.enabled()],
    ['KI-Helfer', ai.canDescribe() || ai.canTranscribe()],
    ['Virenscan', scans.enabled()],
    ['Telegram-Bot', telegram.enabled()],
  ];
  const active = features.filter(([, on]) => on).map(([name]) => name);
  const inactive = features.filter(([, on]) => !on).map(([name]) => name);
  log.info(`MoeShare ${config.version} läuft auf ${settings.get('site.baseUrl')}`, {
    port: config.port,
    node: process.versions.node,
    db: db.describe(),
    log: logger.level,
  });
  if (active.length) log.info(`Aktiv: ${active.join(', ')}`);
  if (inactive.length) log.info(`Abgeschaltet: ${inactive.join(', ')}`);
}

function handleShutdown(server) {
  let stopping = false;
  const shutdown = (signal) => {
    if (stopping) {
      log.warn(`${signal} erneut empfangen, MoeShare wird sofort beendet`);
      process.exit(1);
    }
    stopping = true;
    log.info(`${signal} empfangen, MoeShare wird beendet`);
    server.close(async () => {
      await pulse.flush(2000).catch(() => {});
      await db.close();
      log.info('MoeShare ist beendet');
      exitSoon(0);
    });
    setTimeout(() => server.closeAllConnections(), 8000).unref();
    setTimeout(() => process.exit(1), 12000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

async function start() {
  watchProcess();
  errorReports.start(() => settings.get('system.errorReports'));
  try {
    await db.ready;
  } catch (error) {
    if (config.database.error) {
      return fatal(
        'Die Datenbank-Adresse ist ungültig',
        error,
        'Beispiele: sqlite:db/datenbank.sqlite, postgres://moeshare:passwort@localhost:5432/moeshare, mysql://moeshare:passwort@localhost:3306/moeshare'
      );
    }
    const hint =
      db.client === 'sqlite'
        ? `Prüfe die Dateirechte im Ordner ${config.paths.data}.`
        : 'Prüfe DATABASE_URL, ob der Datenbankserver erreichbar ist und ob Benutzer, Passwort und Datenbankname stimmen.';
    return fatal(`Die Datenbank (${db.describe()}) konnte nicht geöffnet werden`, error, hint);
  }

  try {
    await settings.load();
    settings.startSync();
    secrets.loadKey();
    await prepareUserFolders();
    await domains.refresh();
    domains.start();
    caddy.start();
    announcements.start();
    await paths.refresh();
    paths.start();
    await webhook.adoptLegacy().catch((error) => log.warn('Der bisherige Discord-Webhook ließ sich nicht übernehmen', { error }));
    await redirects.load();
  } catch (error) {
    return fatal('MoeShare konnte nicht starten', error);
  }

  const app = createApp();
  scheduleMaintenance();
  const notifications = await webhook.configured().catch(() => false);

  const server = app.listen(config.port, (error) => {
    if (error) return;
    logSummary(notifications);
    updates.start();
    telegram.start();
    pulse.start().catch((error) => log.debug('MoePulse ließ sich nicht starten', { error }));
    setup.prepare().catch((error) => log.error('Der Einrichtungslink konnte nicht erstellt werden', { error }));
  });
  server.on('error', (error) =>
    fatal(`Port ${config.port} kann nicht verwendet werden`, error, 'Läuft MoeShare schon? Sonst einen anderen Port mit PORT setzen.')
  );
  handleShutdown(server);
  return server;
}

module.exports = { start };
