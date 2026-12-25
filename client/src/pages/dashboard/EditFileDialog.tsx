import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import { ApiError, describeFile, errorMessage, updateFile, type FilePatch } from '../../lib/api';
import type { ExpiryChoice, FileItem, TagCount, UploadOptionsInfo } from '../../lib/types';
import { formatDateTime } from '../../lib/format';
import { t } from '../../lib/i18n';
import { GrowTransition } from '../../components/transitions';
import {
  AddressField,
  ExpirySelect,
  PrivateSwitch,
  ProtectionFields,
  PublishAtFields,
  TagInput,
  WarningFields,
  prefixOf,
  scheduleError,
} from '../../components/ShareOptions';
import Alert from '@mui/material/Alert';
import { SYNTAXES } from './TextDialog';
import { isSealedName } from '../../lib/sealed';
import { c, radius } from '../../theme/tokens';

interface Suggestion {
  title: string;
  alt: string;
  tags: string[];
}

const roundRatio = (file: FileItem) => file.width > 0 && file.height > 0 && Math.abs(file.width / file.height - 2) < 0.06;

function SuggestionRow({ label, text, onTake }: { label: string; text: string; onTake: () => void }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
          {label}
        </Typography>
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {text}
        </Typography>
      </Box>
      <Button size="small" onClick={onTake} aria-label={t('{label} übernehmen', { label })}>
        {t('Übernehmen')}
      </Button>
    </Box>
  );
}

export function EditFileDialog({
  file,
  info,
  tags,
  onClose,
  onSaved,
}: {
  file: FileItem | null;
  info: UploadOptionsInfo;
  tags: TagCount[];
  onClose: () => void;
  onSaved: (file: FileItem) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [alt, setAlt] = useState('');
  const [fileTags, setFileTags] = useState<string[]>([]);
  const [expires, setExpires] = useState<ExpiryChoice | ''>('');
  const [protection, setProtection] = useState({ passwordEnabled: false, password: '', once: false });
  const [syntax, setSyntax] = useState('auto');
  const [listed, setListed] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [publishAt, setPublishAt] = useState<number | null>(null);
  const [publishError, setPublishError] = useState('');
  const [address, setAddress] = useState('');
  const [addressError, setAddressError] = useState('');
  const [comments, setComments] = useState<'default' | 'on' | 'off'>('default');
  const [restricted, setRestricted] = useState(false);
  const [around, setAround] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!file) return;
    setTitle(file.title || '');
    setDescription(file.description || '');
    setAlt(file.alt || '');
    setFileTags(file.tags || []);
    setExpires('');
    setProtection({ passwordEnabled: file.password, password: '', once: Boolean(file.maxViews) });
    setSyntax(file.syntax || 'auto');
    setListed(Boolean(file.listed));
    setWarning(typeof file.warning === 'string' ? file.warning : null);
    setPublishAt(file.publishAt ?? null);
    setPublishError('');
    setAddress(file.slug);
    setAddressError('');
    setComments(file.comments === true ? 'on' : file.comments === false ? 'off' : 'default');
    setRestricted(Boolean(file.private));
    setAround(file.projection === 'equirect');
    setSuggestion(null);
    setAskError('');
    setError('');
  }, [file]);

  if (!file) return null;

  const save = async () => {
    const patch: FilePatch = { title: title.trim() || null, tags: fileTags };
    if (description.trim() !== (file.description || '')) patch.description = description.trim() || null;
    if (alt.trim() !== (file.alt || '')) patch.alt = alt.trim() || null;
    if (expires) patch.expires = expires;
    if (!protection.passwordEnabled && file.password) patch.password = null;
    if (protection.passwordEnabled && protection.password) patch.password = protection.password;
    if (protection.once !== Boolean(file.maxViews)) patch.maxViews = protection.once ? 1 : null;
    if (file.type === 'text') patch.syntax = syntax;
    if (info.profiles && listed !== Boolean(file.listed)) patch.listed = listed;
    const nextWarning = warning === null ? null : warning.trim();
    if (nextWarning !== (typeof file.warning === 'string' ? file.warning : null)) patch.warning = nextWarning;
    if (info.customAddresses && address.trim() && address.trim() !== file.slug) patch.slug = address.trim();
    const nextComments = comments === 'on' ? true : comments === 'off' ? false : null;
    if (nextComments !== (file.comments ?? null)) patch.comments = nextComments;
    if (restricted !== Boolean(file.private)) patch.private = restricted;
    if (around !== (file.projection === 'equirect')) patch.projection = around ? 'equirect' : null;
    if (publishAt === null && file.publishAt) patch.publishAt = null;
    if (publishAt !== null && publishAt !== (file.publishAt ?? null)) {
      const problem = scheduleError(publishAt);
      if (problem) {
        setPublishError(problem);
        return;
      }
      patch.publishAt = publishAt;
    }
    setBusy(true);
    setError('');
    setAddressError('');
    try {
      const { file: updated } = await updateFile(file.id, patch);
      onSaved(updated);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.field === 'slug') setAddressError(err.message);
      else if (err instanceof ApiError && err.field === 'publishAt') setPublishError(err.message);
      else setError(err instanceof ApiError ? err.message : t('Die Änderungen konnten nicht gespeichert werden.'));
    } finally {
      setBusy(false);
    }
  };

  const ask = async () => {
    setAsking(true);
    setAskError('');
    try {
      setSuggestion((await describeFile(file.id)).suggestion);
    } catch (failure) {
      setAskError(errorMessage(failure));
    } finally {
      setAsking(false);
    }
  };

  const mergedTags = suggestion ? [...new Set([...fileTags, ...suggestion.tags])] : [];
  const passwordMissing = protection.passwordEnabled && !file.password && !protection.password;
  const pictured = file.type === 'image' || file.type === 'video';

  return (
    <Dialog
      open={!!file}
      onClose={busy ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      slots={{ transition: GrowTransition }}
      aria-labelledby="edit-title"
    >
      <Box sx={{ display: 'flex', justifyContent: 'center', pt: 2, color: c.secondary }}>
        <EditOutlined sx={{ fontSize: 28 }} />
      </Box>
      <DialogTitle id="edit-title" sx={{ textAlign: 'center' }}>
        {t('Datei bearbeiten')}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ color: 'text.secondary', textAlign: 'center', mb: 2.5, wordBreak: 'break-all' }}>
          {file.originalName || file.filename}
        </Typography>
        <Box sx={{ display: 'grid', gap: 2 }}>
          {info.describe && file.type === 'image' && !isSealedName(file.filename) && (
            <Box>
              {suggestion ? (
                <Box sx={{ display: 'grid', gap: 1.25, p: 1.5, borderRadius: `${radius.md}px`, bgcolor: c.surfaceContainerHighest }}>
                  <SuggestionRow label={t('Titel')} text={suggestion.title} onTake={() => setTitle(suggestion.title)} />
                  <SuggestionRow label={t('Alternativtext')} text={suggestion.alt} onTake={() => setAlt(suggestion.alt)} />
                  {suggestion.tags.length > 0 && (
                    <SuggestionRow
                      label={t('Tags')}
                      text={suggestion.tags.map((tag) => `#${tag}`).join(' ')}
                      onTake={() => setFileTags(mergedTags)}
                    />
                  )}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography variant="caption" sx={{ color: 'text.secondary', flex: 1 }}>
                      {t('Von einer KI vorgeschlagen. Lies kurz drüber, bevor du speicherst.')}
                    </Typography>
                    <Button
                      size="small"
                      variant="tonal"
                      onClick={() => {
                        setTitle(suggestion.title);
                        setAlt(suggestion.alt);
                        setFileTags(mergedTags);
                        setSuggestion(null);
                      }}
                    >
                      {t('Alles übernehmen')}
                    </Button>
                  </Box>
                </Box>
              ) : (
                <Button
                  variant="tonal"
                  size="small"
                  onClick={() => void ask()}
                  disabled={asking}
                  startIcon={asking ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeOutlined />}
                >
                  {asking ? t('Bild wird angesehen') : t('Titel, Beschreibung und Tags vorschlagen')}
                </Button>
              )}
              {askError && (
                <Typography variant="body2" sx={{ color: c.error, mt: 1 }}>
                  {askError}
                </Typography>
              )}
            </Box>
          )}
          <TextField
            label={t('Titel')}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            size="small"
            slotProps={{ htmlInput: { maxLength: 200 } }}
          />
          <TextField
            label={t('Beschreibung')}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            size="small"
            multiline
            minRows={2}
            maxRows={8}
            helperText={t('Steht auf der Ansichtsseite unter dem Titel und in Link-Vorschauen. {count} von 2000 Zeichen.', {
              count: description.length,
            })}
            slotProps={{ htmlInput: { maxLength: 2000 } }}
          />
          {(file.type === 'image' || file.type === 'video') && (
            <TextField
              label={t('Alternativtext')}
              value={alt}
              onChange={(event) => setAlt(event.target.value)}
              size="small"
              multiline
              maxRows={4}
              helperText={t('Beschreibt, was zu sehen ist, für Menschen, die das Bild nicht sehen können.')}
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />
          )}
          {info.customAddresses && (
            <AddressField
              value={address}
              onChange={(next) => {
                setAddress(next);
                setAddressError('');
              }}
              prefix={prefixOf(file.urls.view)}
              error={addressError}
              renaming
            />
          )}
          {file.type === 'text' && (
            <TextField select label={t('Sprache')} value={syntax} onChange={(event) => setSyntax(event.target.value)} size="small">
              {SYNTAXES.map((entry) => (
                <MenuItem key={entry.key} value={entry.key}>
                  {entry.label}
                </MenuItem>
              ))}
            </TextField>
          )}
          <TagInput value={fileTags} onChange={setFileTags} suggestions={tags} />
          <Box>
            <ExpirySelect
              value={expires}
              onChange={setExpires}
              max={info.maxExpiry}
              label={t('Ablauf')}
              includeDefault={
                file.expiresAt
                  ? t('Unverändert ({when})', { when: formatDateTime(new Date(file.expiresAt)) })
                  : t('Unverändert (läuft nie ab)')
              }
            />
            {expires && expires !== 'never' && (
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}>
                {t('Die Zeit zählt ab jetzt.')}
              </Typography>
            )}
          </Box>
          <ProtectionFields value={protection} onChange={setProtection} hasPassword={file.password} />
          <PrivateSwitch checked={restricted} onChange={setRestricted} shareLinks={Boolean(info.shareLinks)} />
          {pictured && !file.isGif && (roundRatio(file) || file.projection === 'equirect') && (
            <FormControlLabel
              control={<Switch checked={around} onChange={(event) => setAround(event.target.checked)} />}
              label={
                <Box>
                  {t('Als 360°-Aufnahme zeigen')}
                  <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                    {t('Besucher sehen sich in der Aufnahme um, statt sie flach zu sehen.')}
                  </Typography>
                </Box>
              }
              sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
            />
          )}
          <WarningFields value={warning} onChange={setWarning} />
          <PublishAtFields
            value={publishAt}
            onChange={(next) => {
              setPublishAt(next);
              setPublishError('');
            }}
            error={publishError}
          />
          {file.publishAt && publishAt === null && (
            <Alert severity="info" sx={{ mt: -1 }}>
              {t('Beim Speichern wird die Datei sofort veröffentlicht.')}
            </Alert>
          )}
          {info.comments && info.comments !== 'off' && !isSealedName(file.filename) && (
            <TextField
              select
              size="small"
              label={t('Kommentare')}
              value={comments}
              onChange={(event) => setComments(event.target.value as typeof comments)}
              helperText={t('Ob Besucher unter dieser Datei kommentieren dürfen.')}
            >
              <MenuItem value="default">{t('Wie unter Gestalten eingestellt')}</MenuItem>
              <MenuItem value="on">{t('Erlaubt')}</MenuItem>
              <MenuItem value="off">{t('Abgeschaltet')}</MenuItem>
            </TextField>
          )}
          {info.profiles && (
            <Box>
              <FormControlLabel
                control={<Switch checked={listed} onChange={(event) => setListed(event.target.checked)} />}
                label={t('Im Profil zeigen')}
              />
              <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: -0.5 }}>
                {protection.passwordEnabled || protection.once || restricted
                  ? t('Geschützte Dateien erscheinen nicht im Profil.')
                  : t('Die Datei erscheint auf deiner öffentlichen Profilseite, sobald du sie eingeschaltet hast.')}
              </Typography>
            </Box>
          )}
          {error && (
            <Typography variant="body2" sx={{ color: c.error }}>
              {error}
            </Typography>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {t('Abbrechen')}
        </Button>
        <Button
          variant="contained"
          onClick={save}
          disabled={busy || passwordMissing}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {t('Speichern')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
