import { useMemo, useState, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import Collapse from '@mui/material/Collapse';
import Link from '@mui/material/Link';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import KeyRounded from '@mui/icons-material/KeyRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import { readBoot } from '../../lib/boot';
import type { ApiOperation, ApiSchema, ApiSpec, DeveloperBoot, TokenScope } from '../../lib/types';
import { t } from '../../lib/i18n';
import { mix } from '../../lib/color';
import { BrandMark } from '../../components/BrandMark';
import { CopyIconButton } from '../../components/CopyButton';
import { SiteFooter } from '../../components/SiteFooter';
import { ThemeToggleButton } from '../../components/ThemeToggle';
import { scopeLabel } from '../../components/TokenDialog';
import { c, css, fonts, radius } from '../../theme/tokens';
import { sampleFor, type ApiMethod, type SampleLanguage } from './samples';

const METHODS: ApiMethod[] = ['get', 'post', 'put', 'patch', 'delete'];
const PLACEHOLDER = 'ms_…';

const METHOD_COLORS: Record<ApiMethod, { bg: string; fg: string }> = {
  get: { bg: c.primaryContainer, fg: c.onPrimaryContainer },
  post: { bg: c.tertiaryContainer, fg: c.onTertiaryContainer },
  put: { bg: c.tertiaryContainer, fg: c.onTertiaryContainer },
  patch: { bg: c.secondaryContainer, fg: c.onSecondaryContainer },
  delete: { bg: c.errorContainer, fg: c.onErrorContainer },
};

interface Endpoint {
  id: string;
  path: string;
  method: ApiMethod;
  operation: ApiOperation;
}

const anchorOf = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function endpointsOf(spec: ApiSpec) {
  const list: Endpoint[] = [];
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const method of METHODS) {
      const operation = item[method];
      if (!operation) continue;
      list.push({
        id: anchorOf(`${method}-${path}`),
        path,
        method,
        operation: { ...operation, parameters: [...(item.parameters || []), ...(operation.parameters || [])] },
      });
    }
  }
  return list;
}

function resolver(spec: ApiSpec) {
  const resolve = (schema: ApiSchema): ApiSchema => {
    if (!schema.$ref) return schema;
    const found = spec.components.schemas[schema.$ref.split('/').pop() || ''];
    return found ? resolve(found) : {};
  };
  return resolve;
}

const typeName = (schema: ApiSchema, resolve: (schema: ApiSchema) => ApiSchema): string => {
  const real = resolve(schema);
  const base = Array.isArray(real.type) ? real.type.filter((entry) => entry !== 'null').join(' | ') : real.type || 'object';
  const name = schema.$ref
    ? schema.$ref.split('/').pop() || base
    : base === 'array' && real.items
      ? `${typeName(real.items, resolve)}[]`
      : base;
  return Array.isArray(real.type) && real.type.includes('null') ? `${name} | null` : name;
};

function Code({ text, label }: { text: string; label: string }) {
  return (
    <Box sx={{ position: 'relative', borderRadius: `${radius.md}px`, bgcolor: c.surfaceContainerHighest, overflow: 'hidden' }}>
      <Box
        component="pre"
        aria-label={label}
        tabIndex={0}
        sx={{ m: 0, p: 2, pr: 6, overflow: 'auto', maxHeight: 420, fontFamily: fonts.mono, fontSize: '0.8125rem', lineHeight: 1.6 }}
      >
        {text}
      </Box>
      <Box sx={{ position: 'absolute', top: 6, right: 6 }}>
        <CopyIconButton value={text} message={t('Kopiert')} label={t('Kopieren')} size="small" />
      </Box>
    </Box>
  );
}

function Fields({ rows }: { rows: Array<{ name: string; type: string; note?: string; required?: boolean; where?: string }> }) {
  if (!rows.length) return null;
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', rowGap: 1.25 }}>
      {rows.map((row) => (
        <Box
          key={`${row.where || ''}${row.name}`}
          sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(150px, 210px) 1fr' }, columnGap: 2, rowGap: 0.25 }}
        >
          <Box component="dt" sx={{ minWidth: 0 }}>
            <Typography component="span" sx={{ fontFamily: fonts.mono, fontSize: '0.8125rem', fontWeight: 700, overflowWrap: 'anywhere' }}>
              {row.name}
            </Typography>
            <Typography component="p" variant="caption" sx={{ color: 'text.secondary' }}>
              {[row.type, row.required ? t('nötig') : ''].filter(Boolean).join(', ')}
            </Typography>
          </Box>
          <Typography component="dd" variant="body2" sx={{ m: 0, color: 'text.secondary' }}>
            {row.note}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" sx={{ display: 'grid', gap: 1.25 }}>
      <Typography variant="subtitle2" component="h4">
        {title}
      </Typography>
      {children}
    </Box>
  );
}

function rowsOf(schema: ApiSchema, resolve: (schema: ApiSchema) => ApiSchema) {
  const real = resolve(schema);
  const required = new Set(real.required || []);
  return Object.entries(real.properties || {}).map(([name, value]) => {
    const inner = resolve(value);
    const options = inner.enum ? ` ${t('Möglich: {values}', { values: inner.enum.join(', ') })}` : '';
    return {
      name,
      type: typeName(value, resolve),
      note: `${value.description || inner.description || ''}${options}`.trim(),
      required: required.has(name),
    };
  });
}

function TryIt({ endpoint }: { endpoint: Endpoint }) {
  const names = (endpoint.operation.parameters || []).filter((entry) => entry.in !== 'header');
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ status: number; text: string } | null>(null);
  const missing = names.some((entry) => entry.in === 'path' && !(values[entry.name] || '').trim());

  const run = async () => {
    setBusy(true);
    try {
      let path = endpoint.path;
      const query = new URLSearchParams();
      for (const entry of names) {
        const value = (values[entry.name] || '').trim();
        if (entry.in === 'path') path = path.replace(`{${entry.name}}`, encodeURIComponent(value));
        else if (value) query.set(entry.name, value);
      }
      const response = await fetch(`${path}${query.size ? `?${query}` : ''}`, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const type = response.headers.get('content-type') || '';
      const text = type.includes('json')
        ? JSON.stringify(await response.json(), null, 2)
        : t('Antwort vom Typ {type}', { type: type.split(';')[0] || '?' });
      setAnswer({ status: response.status, text });
    } catch {
      setAnswer({ status: 0, text: t('Keine Verbindung zum Server.') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Part title={t('Ausprobieren')}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('Läuft mit deiner Anmeldung und liest nur.')}
      </Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.25, alignItems: 'flex-start' }}>
        {names.map((entry) => (
          <TextField
            key={entry.name}
            size="small"
            label={entry.name}
            value={values[entry.name] || ''}
            onChange={(event) => setValues((current) => ({ ...current, [entry.name]: event.target.value }))}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !missing) void run();
            }}
            slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: 'off' } }}
            sx={{ width: 150 }}
          />
        ))}
        <Button
          variant="tonal"
          onClick={run}
          disabled={busy || missing}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <PlayArrowRounded />}
          sx={{ height: 40 }}
        >
          {t('Abschicken')}
        </Button>
      </Box>
      {answer && (
        <Box sx={{ display: 'grid', gap: 1 }}>
          <Typography variant="caption" sx={{ color: answer.status >= 200 && answer.status < 300 ? c.success : c.error, fontWeight: 700 }}>
            HTTP {answer.status || '–'}
          </Typography>
          <Code text={answer.text.length > 40000 ? `${answer.text.slice(0, 40000)}\n…` : answer.text} label={t('Antwort')} />
        </Box>
      )}
    </Part>
  );
}

function EndpointCard({
  endpoint,
  spec,
  token,
  language,
  signedIn,
  open,
  onToggle,
}: {
  endpoint: Endpoint;
  spec: ApiSpec;
  token: string;
  language: SampleLanguage;
  signedIn: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const { path, method, operation } = endpoint;
  const resolve = useMemo(() => resolver(spec), [spec]);
  const colors = METHOD_COLORS[method];
  const content = operation.requestBody?.content || {};
  const kind = Object.keys(content)[0];
  const success = Object.entries(operation.responses).find(([code]) => code.startsWith('2'));
  const failures = Object.entries(operation.responses).filter(([code]) => !code.startsWith('2'));
  const answer = success?.[1].content?.['application/json']?.schema;
  const parameters = operation.parameters || [];
  const integration = operation.security?.some((entry) => 'integration' in entry);
  return (
    <Box id={endpoint.id} sx={{ borderRadius: `${radius.lg}px`, bgcolor: c.surfaceContainerLow, overflow: 'hidden', scrollMarginTop: 90 }}>
      <ButtonBase
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={`${endpoint.id}-details`}
        sx={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          gap: 1.5,
          px: { xs: 1.5, sm: 2 },
          py: 1.5,
          textAlign: 'left',
          '&:hover, &:focus-visible': { bgcolor: mix(c.primary, 7) },
        }}
      >
        <Box
          component="span"
          sx={{
            flexShrink: 0,
            width: 62,
            py: 0.5,
            borderRadius: `${radius.sm}px`,
            textAlign: 'center',
            fontFamily: fonts.mono,
            fontSize: '0.75rem',
            fontWeight: 700,
            bgcolor: colors.bg,
            color: colors.fg,
          }}
        >
          {method.toUpperCase()}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h3" variant="body1" sx={{ fontWeight: 700 }}>
            {operation.summary}
          </Typography>
          <Typography
            component="p"
            sx={{ fontFamily: fonts.mono, fontSize: '0.8125rem', color: 'text.secondary', overflowWrap: 'anywhere' }}
          >
            {path}
          </Typography>
        </Box>
        <ExpandMoreRounded
          sx={{ color: 'text.secondary', transform: open ? 'rotate(180deg)' : 'none', transition: `transform 200ms ${css.standard}` }}
        />
      </ButtonBase>
      <Collapse in={open} id={`${endpoint.id}-details`} mountOnEnter unmountOnExit>
        <Box sx={{ px: { xs: 1.5, sm: 2.5 }, pt: 0.5, pb: 3, display: 'grid', gap: 3, '& > *': { minWidth: 0 } }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {[
              operation.description,
              integration
                ? t('Braucht den Schlüssel einer Integration.')
                : operation['x-scope']
                  ? t('Das Token braucht das Recht „{scope}“.', { scope: scopeLabel(operation['x-scope']) })
                  : '',
            ]
              .filter(Boolean)
              .join(' ')}
          </Typography>
          <Part title={t('Beispiel')}>
            <Code
              text={sampleFor(language, {
                base: spec.servers[0].url,
                path,
                method,
                operation,
                token: integration ? 'msi_…' : token,
                resolve,
              })}
              label={t('Beispiel')}
            />
          </Part>
          {parameters.length > 0 && (
            <Part title={t('Angaben')}>
              <Fields
                rows={parameters.map((entry) => ({
                  name: entry.name,
                  where: entry.in,
                  type: entry.in === 'path' ? t('im Pfad') : entry.in === 'header' ? t('als Header') : t('in der Adresse'),
                  note: `${entry.description || ''}${entry.schema.enum ? ` ${t('Möglich: {values}', { values: entry.schema.enum.join(', ') })}` : ''}`,
                  required: entry.required,
                }))}
              />
            </Part>
          )}
          {kind && !['application/octet-stream', 'application/offset+octet-stream'].includes(kind) && (
            <Part title={kind === 'application/json' ? t('Felder im JSON') : t('Felder im Formular')}>
              <Fields rows={rowsOf(content[kind].schema, resolve)} />
            </Part>
          )}
          {success && (
            <Part title={t('Antwort')}>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {success[1].description}
              </Typography>
              {answer && <Fields rows={rowsOf(answer, resolve)} />}
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {t('Fehler: {list}', { list: failures.map(([code, entry]) => `${code} ${entry.description}`).join(', ') })}
              </Typography>
            </Part>
          )}
          {signedIn && method === 'get' && !integration && <TryIt endpoint={endpoint} />}
        </Box>
      </Collapse>
    </Box>
  );
}

const SCOPE_NOTES: Record<TokenScope, () => string> = {
  upload: () => t('Dateien und Texte hochladen'),
  links: () => t('Kurzlinks anlegen, ändern und löschen'),
  read: () => t('Dateien, Alben und Kurzlinks lesen'),
  edit: () => t('Dateien, Tags und Alben ändern, Freigabelinks anlegen'),
  delete: () => t('Dateien löschen'),
};

export function DeveloperPage() {
  const boot = readBoot<DeveloperBoot>();
  const { site, spec, user } = boot;
  const endpoints = useMemo(() => endpointsOf(spec), [spec]);
  const [open, setOpen] = useState<string | null>(() => {
    const hash = window.location.hash.slice(1);
    return endpoints.some((entry) => entry.id === hash) ? hash : null;
  });
  const [language, setLanguage] = useState<SampleLanguage>('curl');
  const [token, setToken] = useState('');
  const shown = token.trim() || PLACEHOLDER;
  const groups = spec.tags.map((tag) => ({
    name: tag.name,
    id: anchorOf(tag.name),
    list: endpoints.filter((entry) => entry.operation.tags[0] === tag.name),
  }));

  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <Box
        component="header"
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 10,
          bgcolor: mix(c.surface, 92),
          backdropFilter: 'blur(14px)',
          borderBottom: `1px solid ${mix(c.outlineVariant, 60)}`,
        }}
      >
        <Box sx={{ maxWidth: 1240, mx: 'auto', height: 64, px: { xs: 2, md: 3 }, display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box
            component="a"
            href={user ? '/dashboard' : '/'}
            sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flex: 1, minWidth: 0, color: 'inherit', textDecoration: 'none' }}
          >
            <BrandMark src={site.favicon} title={site.title} size={34} />
            <Typography variant="subtitle1" noWrap sx={{ fontWeight: 800 }}>
              {spec.info.title}
            </Typography>
          </Box>
          <Button size="small" href="/api/openapi.json" target="_blank" rel="noopener">
            OpenAPI
          </Button>
          <ThemeToggleButton />
        </Box>
      </Box>
      <Box
        sx={{
          flex: 1,
          width: '100%',
          maxWidth: 1240,
          mx: 'auto',
          px: { xs: 2, md: 3 },
          pt: { xs: 3, md: 5 },
          pb: 8,
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '200px minmax(0, 1fr)' },
          gap: { xs: 3, md: 5 },
          alignItems: 'start',
        }}
      >
        <Box
          component="nav"
          aria-label={t('Inhalt')}
          sx={{ position: { md: 'sticky' }, top: 96, display: { xs: 'none', md: 'grid' }, gap: 0.25 }}
        >
          {[{ id: 'anmelden', name: t('Anmelden') }, ...groups].map((entry) => (
            <Link
              key={entry.id}
              href={`#${entry.id}`}
              underline="none"
              sx={{
                px: 1.5,
                py: 0.75,
                borderRadius: `${radius.sm}px`,
                color: 'text.secondary',
                fontWeight: 600,
                '&:hover': { bgcolor: mix(c.primary, 9), color: c.primary },
              }}
            >
              {entry.name}
            </Link>
          ))}
        </Box>
        <Box component="main" sx={{ display: 'grid', gap: 5, minWidth: 0, '& > *': { minWidth: 0 } }}>
          <Box>
            <Typography
              component="h1"
              sx={{ fontSize: { xs: '2rem', md: '2.75rem' }, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.1 }}
            >
              {t('API für eigene Programme')}
            </Typography>
            <Typography sx={{ mt: 1.5, maxWidth: '68ch', color: 'text.secondary' }}>
              {t(
                'Was du im Dashboard machst, geht auch per Skript: hochladen, suchen, ordnen, teilen und Links kürzen. Antworten kommen als JSON.'
              )}
            </Typography>
          </Box>

          <Box component="section" id="anmelden" sx={{ scrollMarginTop: 96, display: 'grid', gap: 2 }}>
            <Typography variant="h5" component="h2">
              {t('Anmelden')}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: '72ch' }}>
              {t('Jede Anfrage bringt ein Token im Header Authorization mit. Gib ihm nur die Rechte, die dein Programm braucht.')}
            </Typography>
            <Box sx={{ borderRadius: `${radius.lg}px`, bgcolor: c.surfaceContainerLow, p: { xs: 2, sm: 2.5 }, display: 'grid', gap: 2 }}>
              <Fields rows={boot.scopes.map((scope) => ({ name: scope, type: scopeLabel(scope), note: SCOPE_NOTES[scope]() }))} />
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' }}>
                <Button variant="contained" href={user ? '/account#sharex' : '/login?next=/account%23sharex'} startIcon={<KeyRounded />}>
                  {t('Token anlegen')}
                </Button>
                <TextField
                  size="small"
                  label={t('Token in die Beispiele einsetzen')}
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="ms_…"
                  autoComplete="off"
                  slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: fonts.mono } } }}
                  sx={{ flex: 1, minWidth: 220, maxWidth: 420 }}
                />
              </Box>
              {token.trim() !== '' && !/^ms_[\w-]{20,}$/.test(token.trim()) && (
                <Alert severity="warning">{t('Das sieht nicht wie ein Token aus. Es beginnt mit ms_.')}</Alert>
              )}
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t('Beispiele in')}
              </Typography>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={language}
                aria-label={t('Beispiele in')}
                onChange={(_event, next: SampleLanguage | null) => next && setLanguage(next)}
              >
                <ToggleButton value="curl">curl</ToggleButton>
                <ToggleButton value="javascript">JavaScript</ToggleButton>
                <ToggleButton value="python">Python</ToggleButton>
              </ToggleButtonGroup>
            </Box>
          </Box>

          {groups.map((group) => (
            <Box
              key={group.id}
              component="section"
              id={group.id}
              sx={{ scrollMarginTop: 96, display: 'grid', gap: 1.25, '& > *': { minWidth: 0 } }}
            >
              <Typography variant="h5" component="h2" sx={{ mb: 0.5 }}>
                {group.name}
              </Typography>
              {group.list.map((endpoint) => (
                <EndpointCard
                  key={endpoint.id}
                  endpoint={endpoint}
                  spec={spec}
                  token={shown}
                  language={language}
                  signedIn={Boolean(user)}
                  open={open === endpoint.id}
                  onToggle={() => {
                    const next = open === endpoint.id ? null : endpoint.id;
                    setOpen(next);
                    window.history.replaceState(null, '', next ? `#${next}` : window.location.pathname);
                  }}
                />
              ))}
            </Box>
          ))}
        </Box>
      </Box>
      <SiteFooter site={site} sx={{ px: 2, pb: 3 }} />
    </Box>
  );
}
