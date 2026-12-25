'use strict';

const STYLES = require('./slugs').STYLES;

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema) => ({ 'application/json': { schema } });
const text = (description, extra = {}) => ({ type: 'string', description, ...extra });
const number = (description, extra = {}) => ({ type: 'integer', description, ...extra });
const flag = (description, extra = {}) => ({ type: 'boolean', description, ...extra });
const list = (items, description) => ({ type: 'array', items, ...(description ? { description } : {}) });
const object = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const orNull = (schema) => ({ ...schema, type: [schema.type, 'null'] });

function options(t) {
  return {
    expires: text(t('Löschen nach Minuten, Stunden, Tagen oder Wochen. „never“ bedeutet nie.'), { examples: ['7d'] }),
    password: text(t('Nur mit diesem Passwort abrufbar'), { examples: ['geheim'] }),
    once: flag(t('Nur ein einziger Abruf, danach ist die Datei weg')),
    maxViews: number(t('Höchstens so viele Abrufe'), { minimum: 1, maximum: 1000 }),
    private: flag(t('Nur für dich sichtbar, teilen geht über Freigabelinks')),
    urlStyle: text(t('Stil der Adresse'), { enum: STYLES }),
    slug: text(t('Eigene Adresse, etwa „urlaub“'), { examples: ['urlaub'] }),
    domain: text(t('Eine der eingetragenen Domains oder „random“')),
    title: text(t('Titel')),
    description: text(t('Beschreibung mit bis zu 2000 Zeichen')),
    alt: text(t('Alternativtext für Bilder und Videos')),
    tags: text(t('Tags, durch Kommas getrennt'), { examples: ['urlaub,2026'] }),
    album: text(t('Code oder ID eines Albums')),
    warning: text(t('Inhaltswarnung, „true“ für eine Warnung ohne Text')),
    publishAt: text(t('Später veröffentlichen, etwa „+2h“ oder ein Datum'), { examples: ['+2h'] }),
    syntax: text(t('Sprache für die Hervorhebung von Texten'), { examples: ['python'] }),
    optimize: flag(t('Bild optimieren oder unverändert speichern')),
    watermark: flag(t('Mit „false“ bleibt das Wasserzeichen weg')),
  };
}

const HEADERS = {
  expires: 'X-Expires',
  password: 'X-Password',
  once: 'X-Once',
  maxViews: 'X-Max-Views',
  private: 'X-Private',
  urlStyle: 'X-Url-Style',
  slug: 'X-Slug',
  title: 'X-Title',
  tags: 'X-Tags',
  album: 'X-Album',
};

function schemas(t) {
  return {
    Error: object(
      { error: text(t('Was schiefgelaufen ist')), code: text(t('Kurzer Schlüssel für Programme')), field: text(t('Betroffenes Feld')) },
      ['error']
    ),
    Upload: object({
      success: flag(t('Immer true')),
      id: number(t('ID der Datei')),
      file: text(t('Direkte Adresse der Datei'), { format: 'uri' }),
      view: text(t('Adresse der Ansichtsseite'), { format: 'uri' }),
      preview: text(t('Adresse des Vorschaubilds'), { format: 'uri' }),
      delete: text(t('Adresse zum Löschen'), { format: 'uri' }),
      filename: text(t('Name auf dem Server')),
      slug: text(t('Teil der Adresse nach /view/')),
      expiresAt: orNull(number(t('Ablaufzeit als Unix-Zeit in Millisekunden'))),
      duplicateOf: text(t('Name der Datei, die schon mit demselben Inhalt da war')),
    }),
    File: object({
      id: number(t('ID der Datei')),
      filename: text(t('Name auf dem Server')),
      originalName: orNull(text(t('Ursprünglicher Dateiname'))),
      title: orNull(text(t('Titel'))),
      type: text(t('Art der Datei'), { enum: ['image', 'video', 'audio', 'text', 'file'] }),
      sizeBytes: number(t('Größe in Byte')),
      createdAt: number(t('Hochgeladen, Unix-Zeit in Millisekunden')),
      expiresAt: orNull(number(t('Ablaufzeit als Unix-Zeit in Millisekunden'))),
      tags: list(text(t('Tag'))),
      starred: flag(t('Favorit')),
      private: flag(t('Privat')),
      urls: object({
        view: text(t('Adresse der Ansichtsseite'), { format: 'uri' }),
        direct: text(t('Direkte Adresse der Datei'), { format: 'uri' }),
        download: text(t('Adresse zum Herunterladen'), { format: 'uri' }),
      }),
    }),
    FilePatch: object({
      title: orNull(text(t('Titel'))),
      description: orNull(text(t('Beschreibung mit bis zu 2000 Zeichen'))),
      alt: orNull(text(t('Alternativtext für Bilder und Videos'))),
      tags: list(text(t('Tag')), t('Ersetzt alle Tags')),
      starred: flag(t('Favorit')),
      private: flag(t('Nur für dich sichtbar, teilen geht über Freigabelinks')),
      expires: orNull(text(t('Löschen nach Minuten, Stunden, Tagen oder Wochen. „never“ bedeutet nie.'))),
      password: orNull(text(t('Nur mit diesem Passwort abrufbar'))),
      maxViews: orNull(number(t('Höchstens so viele Abrufe'))),
      warning: orNull(text(t('Inhaltswarnung, „true“ für eine Warnung ohne Text'))),
      publishAt: orNull(text(t('Später veröffentlichen, etwa „+2h“ oder ein Datum'))),
      slug: text(t('Eigene Adresse, etwa „urlaub“')),
      listed: flag(t('Auf der Profilseite zeigen')),
      comments: orNull(flag(t('Kommentare an, aus oder wie im Konto'))),
    }),
    Link: object({
      id: number(t('ID des Links')),
      code: text(t('Kürzel')),
      short: text(t('Kurze Adresse'), { format: 'uri' }),
      url: text(t('Ziel'), { format: 'uri' }),
      title: orNull(text(t('Titel'))),
      clicks: number(t('Klicks')),
      createdAt: number(t('Angelegt, Unix-Zeit in Millisekunden')),
      expiresAt: orNull(number(t('Ablaufzeit als Unix-Zeit in Millisekunden'))),
    }),
    Album: object({
      id: number(t('ID des Albums')),
      code: text(t('Kürzel')),
      title: text(t('Titel')),
      files: number(t('Zahl der Dateien')),
      visibility: text(t('Wer das Album sieht: nur du, alle mit dem Link oder alle auf deiner Profilseite'), {
        enum: ['private', 'link', 'public'],
      }),
      url: text(t('Adresse des Albums'), { format: 'uri' }),
    }),
    Share: object({
      id: number(t('ID des Freigabelinks')),
      url: text(t('Adresse des Freigabelinks'), { format: 'uri' }),
      name: orNull(text(t('Für wen der Link ist'))),
      password: flag(t('Hat ein Passwort')),
      expiresAt: orNull(number(t('Ablaufzeit als Unix-Zeit in Millisekunden'))),
      maxViews: orNull(number(t('Höchstens so viele Abrufe'))),
      views: number(t('Abrufe')),
      download: flag(t('Herunterladen erlaubt')),
    }),
    ResumableUpload: object({
      id: text(t('ID des Uploads')),
      size: number(t('Größe in Byte')),
      received: number(t('Bytes, die schon angekommen sind')),
      chunkSize: number(t('Empfohlene Größe der Teile')),
      maxChunk: number(t('Größtes erlaubtes Teil')),
    }),
    Me: object({
      username: text(t('Benutzername')),
      admin: flag(t('Admin')),
      usedBytes: number(t('Belegter Speicher')),
      quotaBytes: orNull(number(t('Speicherlimit'))),
      maxFileBytes: orNull(number(t('Größte erlaubte Datei'))),
      scopes: orNull({ ...list(text(t('Recht'))), description: t('Rechte des Tokens, null für alle') }),
    }),
  };
}

const query = (name, schema) => ({ name, in: 'query', schema, description: schema.description });
const param = (name, description, type = 'integer') => ({ name, in: 'path', required: true, schema: { type }, description });

function build({ t, base, title, version = null }) {
  const upload = options(t);
  const fail = (codes) => {
    const labels = {
      400: t('Eine Angabe stimmt nicht'),
      401: t('Token fehlt oder ist ungültig'),
      403: t('Das Token darf das nicht'),
      404: t('Gibt es nicht'),
      409: t('Passt nicht zum aktuellen Stand'),
      413: t('Zu groß oder kein Platz mehr'),
      429: t('Zu viele Anfragen'),
    };
    return Object.fromEntries(codes.map((code) => [String(code), { description: labels[code], content: json(ref('Error')) }]));
  };
  const answer = (description, schema, codes = [401, 403], status = '200') => ({
    [status]: { description, ...(schema ? { content: json(schema) } : {}) },
    ...fail(codes),
  });
  const operation = (tag, summary, scope, rest = {}) => {
    const { description, ...other } = rest;
    return {
      tags: [tag],
      summary,
      ...(description ? { description } : {}),
      security: scope === 'integration' ? [{ integration: [] }] : [{ token: [] }],
      ...(scope && scope !== 'integration' ? { 'x-scope': scope } : {}),
      ...other,
    };
  };
  const tags = {
    upload: t('Hochladen'),
    files: t('Dateien'),
    shares: t('Freigabelinks'),
    links: t('Kurzlinks'),
    albums: t('Alben'),
    account: t('Konto'),
    integration: t('Integrationen'),
  };
  const headers = Object.entries(HEADERS).map(([key, name]) => ({
    name,
    in: 'header',
    schema: upload[key],
    description: upload[key].description,
  }));
  const visibility = text(t('Wer das Album sieht: nur du, alle mit dem Link oder alle auf deiner Profilseite'), {
    enum: ['private', 'link', 'public'],
  });
  const fileId = param('id', t('ID der Datei'));
  const linkId = param('id', t('ID des Links'));
  const albumId = param('id', t('ID des Albums'));
  const uploadId = param('id', t('ID des Uploads'), 'string');

  return {
    openapi: '3.1.1',
    info: {
      title: `${title} API`,
      ...(version ? { version } : { version: '1' }),
      description: t(
        'Hochladen, verwalten und teilen mit eigenen Programmen. Das Token legst du unter „Konto › ShareX und API“ an und schickst es im Header Authorization mit.'
      ),
    },
    servers: [{ url: base }],
    tags: Object.values(tags).map((name) => ({ name })),
    security: [{ token: [] }],
    paths: {
      '/upload': {
        post: operation(tags.upload, t('Datei hochladen'), 'upload', {
          description: t('Die Angaben gehen als Header oder als Felder im Formular.'),
          parameters: headers,
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: object({ file: { type: 'string', format: 'binary', description: t('Die Datei') }, ...upload }, ['file']),
              },
            },
          },
          responses: answer(t('Die Datei ist da'), ref('Upload'), [400, 401, 403, 413]),
        }),
      },
      '/up/{name}': {
        put: operation(tags.upload, t('Datei roh hochladen, für das Terminal'), 'upload', {
          description: t(
            'Der Inhalt ist die Datei selbst. Hier gehen auch Benutzername und Token als Basic-Anmeldung. Die Antwort ist die Adresse als Text, mit json=1 kommt JSON.'
          ),
          parameters: [
            param('name', t('Dateiname'), 'string'),
            query('expires', upload.expires),
            query('private', upload.private),
            query('album', upload.album),
            query('tags', upload.tags),
            query('json', flag(t('Mit 1 kommt JSON zurück'))),
          ],
          requestBody: { required: true, content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } },
          responses: answer(t('Die Datei ist da'), ref('Upload'), [400, 401, 403, 413]),
        }),
      },
      '/api/texts': {
        post: operation(tags.upload, t('Text hochladen'), 'upload', {
          requestBody: { required: true, content: json(object({ content: text(t('Der Text')), ...upload }, ['content'])) },
          responses: answer(t('Der Text ist da'), ref('Upload'), [400, 401, 403, 413]),
        }),
      },
      '/api/fetch': {
        post: operation(tags.upload, t('Datei von einer Adresse holen'), 'upload', {
          requestBody: {
            required: true,
            content: json(object({ url: text(t('Adresse der Datei'), { format: 'uri' }), ...upload }, ['url'])),
          },
          responses: answer(t('Die Datei ist da'), ref('Upload'), [400, 401, 403, 413]),
        }),
      },
      '/api/uploads': {
        post: operation(tags.upload, t('Großen Upload in Teilen beginnen'), 'upload', {
          requestBody: {
            required: true,
            content: json(
              object(
                {
                  name: text(t('Dateiname'), { examples: ['video.mp4'] }),
                  size: number(t('Größe in Byte'), { examples: [734003200] }),
                  fileId: number(t('Mit dieser ID wird daraus eine neue Fassung der Datei')),
                  ...upload,
                },
                ['name', 'size']
              )
            ),
          },
          responses: answer(t('Der Upload ist angelegt'), ref('ResumableUpload'), [400, 401, 403, 413], '201'),
        }),
        get: operation(tags.upload, t('Unfertige Uploads zeigen'), 'upload', {
          responses: answer(t('Unfertige Uploads'), object({ uploads: list(ref('ResumableUpload')) })),
        }),
      },
      '/api/uploads/{id}': {
        parameters: [uploadId],
        get: operation(tags.upload, t('Stand eines Uploads'), 'upload', {
          responses: answer(t('Stand des Uploads'), ref('ResumableUpload'), [401, 403, 404]),
        }),
        patch: operation(tags.upload, t('Nächstes Teil schicken'), 'upload', {
          parameters: [
            {
              name: 'Upload-Offset',
              in: 'header',
              required: true,
              schema: { type: 'integer' },
              description: t('Bytes, die schon angekommen sind'),
            },
          ],
          requestBody: {
            required: true,
            content: { 'application/offset+octet-stream': { schema: { type: 'string', format: 'binary' } } },
          },
          responses: answer(t('Stand des Uploads'), ref('ResumableUpload'), [401, 403, 404, 409, 413]),
        }),
        delete: operation(tags.upload, t('Upload verwerfen'), 'upload', {
          responses: answer(t('Verworfen'), object({ ok: flag(t('Immer true')) })),
        }),
      },
      '/api/uploads/{id}/complete': {
        parameters: [uploadId],
        post: operation(tags.upload, t('Upload abschließen'), 'upload', {
          responses: answer(t('Die Datei ist da'), ref('Upload'), [401, 403, 404, 409]),
        }),
      },
      '/api/files': {
        get: operation(tags.files, t('Dateien auflisten'), 'read', {
          parameters: [
            query('page', number(t('Seite, ab 1'))),
            query('limit', number(t('Dateien pro Seite'), { maximum: 100 })),
            query('search', text(t('Suche in Namen, Titeln, Tags und Inhalten'))),
            query('type', text(t('Art der Datei'), { enum: ['image', 'video', 'audio', 'text', 'file'] })),
            query('tag', text(t('Nur mit diesem Tag'))),
            query('album', number(t('Nur aus diesem Album'))),
            query('sort', text(t('Reihenfolge'), { enum: ['newest', 'oldest', 'name', 'size', 'views', 'reactions', 'expiring'] })),
            query('starred', text(t('Mit 1 nur Favoriten'), { enum: ['1'] })),
            query('scheduled', text(t('Mit 1 nur geplante Dateien'), { enum: ['1'] })),
            query(
              'color',
              text(t('Nur in dieser Farbe'), {
                enum: ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'brown', 'neutral'],
              })
            ),
            query('from', number(t('Hochgeladen ab, Unix-Zeit in Millisekunden'))),
            query('to', number(t('Hochgeladen bis, Unix-Zeit in Millisekunden'))),
          ],
          responses: answer(
            t('Eine Seite Dateien'),
            object({
              files: list(ref('File')),
              total: number(t('Zahl aller Treffer')),
              page: number(t('Seite, ab 1')),
              pages: number(t('Zahl der Seiten')),
            })
          ),
        }),
      },
      '/api/files/{id}': {
        parameters: [fileId],
        get: operation(tags.files, t('Datei zeigen'), 'read', {
          responses: answer(t('Die Datei'), object({ file: ref('File') }), [401, 403, 404]),
        }),
        patch: operation(tags.files, t('Datei ändern'), 'edit', {
          description: t('Nur die Felder schicken, die sich ändern sollen. Mit null wird ein Feld geleert.'),
          requestBody: { required: true, content: json(ref('FilePatch')) },
          responses: answer(t('Die geänderte Datei'), object({ file: ref('File') }), [400, 401, 403, 404]),
        }),
        delete: operation(tags.files, t('Datei löschen'), 'delete', {
          description: t('Legt die Datei in den Papierkorb. Ohne Papierkorb ist sie sofort weg.'),
          responses: answer(t('Gelöscht'), object({ ok: flag(t('Immer true')), trashed: flag(t('Liegt im Papierkorb')) }), [401, 403, 404]),
        }),
      },
      '/api/files/{id}/download': {
        parameters: [fileId],
        get: operation(tags.files, t('Datei herunterladen'), 'read', {
          description: t('Geht auch bei privaten und geschützten Dateien.'),
          responses: {
            200: { description: t('Die Datei'), content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } },
            ...fail([401, 403, 404]),
          },
        }),
      },
      '/api/files/{id}/versions': {
        parameters: [fileId],
        get: operation(tags.files, t('Frühere Fassungen zeigen'), 'read', {
          responses: answer(t('Fassungen der Datei'), object({ versions: list({ type: 'object' }) }), [401, 403, 404]),
        }),
        post: operation(tags.files, t('Neue Fassung hochladen'), 'upload', {
          description: t('Die Adresse der Datei bleibt gleich.'),
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: object({ file: { type: 'string', format: 'binary', description: t('Die Datei') } }, ['file']),
              },
            },
          },
          responses: answer(t('Die geänderte Datei'), object({ ok: flag(t('Immer true')), file: ref('File') }), [400, 401, 403, 404, 413]),
        }),
      },
      '/api/files/{id}/stats': {
        parameters: [fileId],
        get: operation(tags.files, t('Aufrufe einer Datei'), 'read', {
          responses: answer(t('Aufrufe nach Tagen, Ländern und Herkunft'), { type: 'object' }, [401, 403, 404]),
        }),
      },
      '/api/files/{id}/text': {
        parameters: [fileId],
        get: operation(tags.files, t('Erkannten Text lesen'), 'read', {
          description: t('Der Text aus einem Bild oder die Mitschrift eines Videos.'),
          responses: answer(t('Der erkannte Text'), { type: 'object' }, [401, 403, 404]),
        }),
      },
      '/api/tags': {
        get: operation(tags.files, t('Tags auflisten'), 'read', {
          responses: answer(t('Tags mit der Zahl ihrer Dateien'), object({ tags: list({ type: 'object' }) })),
        }),
      },
      '/api/files/{id}/shares': {
        parameters: [fileId],
        get: operation(tags.shares, t('Freigabelinks einer Datei zeigen'), 'read', {
          responses: answer(t('Freigabelinks'), object({ shares: list(ref('Share')) }), [401, 403, 404]),
        }),
        post: operation(tags.shares, t('Freigabelink anlegen'), 'edit', {
          requestBody: {
            required: true,
            content: json(
              object({
                name: text(t('Für wen der Link ist'), { examples: ['Lea'] }),
                expires: upload.expires,
                password: upload.password,
                maxViews: upload.maxViews,
                download: flag(t('Herunterladen erlaubt')),
              })
            ),
          },
          responses: answer(t('Der neue Freigabelink'), object({ share: ref('Share') }), [400, 401, 403, 404]),
        }),
      },
      '/api/shares/{id}': {
        parameters: [param('id', t('ID des Freigabelinks'))],
        delete: operation(tags.shares, t('Freigabelink beenden'), 'edit', {
          responses: answer(t('Beendet'), object({ ok: flag(t('Immer true')) }), [401, 403, 404]),
        }),
      },
      '/api/shorten': {
        post: operation(tags.links, t('Link kürzen'), 'links', {
          requestBody: {
            required: true,
            content: json(
              object(
                {
                  url: text(t('Ziel'), { format: 'uri', examples: ['https://example.com/ein/langer/pfad'] }),
                  code: text(t('Eigenes Kürzel')),
                  title: text(t('Titel')),
                  expires: upload.expires,
                  password: upload.password,
                  maxViews: number(t('Höchstens so viele Klicks')),
                  urlStyle: upload.urlStyle,
                },
                ['url']
              )
            ),
          },
          responses: answer(
            t('Der Kurzlink'),
            object({
              success: flag(t('Immer true')),
              url: text(t('Kurze Adresse'), { format: 'uri' }),
              target: text(t('Ziel')),
              code: text(t('Kürzel')),
            }),
            [400, 401, 403]
          ),
        }),
      },
      '/api/links': {
        get: operation(tags.links, t('Kurzlinks auflisten'), 'read', {
          parameters: [query('page', number(t('Seite, ab 1'))), query('search', text(t('Suche in Kürzel, Titel und Ziel')))],
          responses: answer(t('Eine Seite Kurzlinks'), object({ links: list(ref('Link')) })),
        }),
      },
      '/api/links/{id}': {
        parameters: [linkId],
        patch: operation(tags.links, t('Kurzlink ändern'), 'links', {
          requestBody: {
            required: true,
            content: json(
              object({ url: text(t('Ziel'), { format: 'uri' }), title: orNull(text(t('Titel'))), expires: orNull(upload.expires) })
            ),
          },
          responses: answer(t('Der geänderte Kurzlink'), object({ link: ref('Link') }), [400, 401, 403, 404]),
        }),
        delete: operation(tags.links, t('Kurzlink löschen'), 'links', {
          responses: answer(t('Gelöscht'), object({ ok: flag(t('Immer true')) }), [401, 403, 404]),
        }),
      },
      '/api/links/{id}/stats': {
        parameters: [linkId],
        get: operation(tags.links, t('Klicks eines Kurzlinks'), 'read', {
          responses: answer(t('Klicks nach Tagen, Ländern und Herkunft'), { type: 'object' }, [401, 403, 404]),
        }),
      },
      '/api/albums': {
        get: operation(tags.albums, t('Alben auflisten'), 'read', {
          responses: answer(t('Deine Alben'), object({ albums: list(ref('Album')) })),
        }),
        post: operation(tags.albums, t('Album anlegen'), 'edit', {
          requestBody: {
            required: true,
            content: json(object({ title: text(t('Titel')), description: text(t('Beschreibung')), visibility }, ['title'])),
          },
          responses: answer(t('Das neue Album'), object({ album: ref('Album') }), [400, 401, 403]),
        }),
      },
      '/api/albums/{id}': {
        parameters: [albumId],
        get: operation(tags.albums, t('Album zeigen'), 'read', {
          responses: answer(t('Das Album mit seinen Dateien'), object({ album: ref('Album') }), [401, 403, 404]),
        }),
        patch: operation(tags.albums, t('Album ändern'), 'edit', {
          requestBody: {
            required: true,
            content: json(object({ title: text(t('Titel')), description: text(t('Beschreibung')), visibility })),
          },
          responses: answer(t('Das geänderte Album'), object({ album: ref('Album') }), [400, 401, 403, 404]),
        }),
      },
      '/api/albums/{id}/files': {
        parameters: [albumId],
        post: operation(tags.albums, t('Dateien ins Album legen'), 'edit', {
          requestBody: { required: true, content: json(object({ fileIds: list({ type: 'integer' }, t('IDs der Dateien')) }, ['fileIds'])) },
          responses: answer(t('Das geänderte Album'), { type: 'object' }, [400, 401, 403, 404]),
        }),
        delete: operation(tags.albums, t('Dateien aus dem Album nehmen'), 'edit', {
          requestBody: { required: true, content: json(object({ fileIds: list({ type: 'integer' }, t('IDs der Dateien')) }, ['fileIds'])) },
          responses: answer(t('Das geänderte Album'), { type: 'object' }, [400, 401, 403, 404]),
        }),
      },
      '/api/me': {
        get: operation(tags.account, t('Konto und Rechte des Tokens'), 'read', {
          description: t('Gut, um ein Token zu prüfen.'),
          responses: answer(t('Dein Konto'), ref('Me')),
        }),
      },
      '/api/integrations/login-links': {
        post: operation(tags.integration, t('Einmal-Link zur Anmeldung anfordern'), 'integration', {
          description: t('Geht nur mit dem Schlüssel einer Integration, den Admins unter „Admin › Zugänge“ anlegen.'),
          requestBody: {
            required: true,
            content: json(
              object({
                user: text(t('Benutzername'), { examples: ['emi'] }),
                email: text(t('Bestätigte E-Mail-Adresse'), { format: 'email' }),
                minutes: number(t('Gültigkeit in Minuten')),
                note: text(t('Notiz')),
              })
            ),
          },
          responses: {
            201: { description: t('Der Link ist da'), content: json({ type: 'object' }) },
            202: { description: t('Wartet auf eine Freigabe'), content: json({ type: 'object' }) },
            ...fail([400, 401, 403, 404, 429]),
          },
        }),
      },
    },
    components: {
      securitySchemes: {
        token: { type: 'http', scheme: 'bearer', description: t('Token aus „Konto › ShareX und API“, beginnt mit ms_') },
        integration: { type: 'http', scheme: 'bearer', description: t('Schlüssel einer Integration, beginnt mit msi_') },
      },
      schemas: schemas(t),
    },
  };
}

module.exports = { build };
