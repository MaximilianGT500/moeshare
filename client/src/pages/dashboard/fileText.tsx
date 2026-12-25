import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, fetchFileText, forgetText, recognizeText, waitForJob } from '../../lib/api';
import type { FileItem, RecognizedText } from '../../lib/types';
import { t } from '../../lib/i18n';
import { isSealedName } from '../../lib/sealed';

export interface TextAbilities {
  ocr: boolean;
  transcribe: boolean;
}

export const canRead = (file: FileItem, abilities: TextAbilities) => {
  if (isSealedName(file.filename) || file.blocked) return false;
  if (file.recognized && file.type !== 'text') return true;
  if (file.type === 'image') return abilities.ocr && !file.isGif;
  return (file.type === 'video' || file.type === 'audio') && abilities.transcribe;
};

interface Entry {
  text: RecognizedText | null;
  error: string;
  busy: string;
}

const EMPTY: Entry = { text: null, error: '', busy: '' };

export function useFileText(file: FileItem | null, onChanged?: (file: FileItem) => void) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Record<number, Entry>>({});
  const alive = useRef(true);
  const loading = useRef(new Set<number>());
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const update = useCallback((id: number, patch: Partial<Entry>) => {
    if (alive.current) setEntries((current) => ({ ...current, [id]: { ...(current[id] || EMPTY), ...patch } }));
  }, []);

  const read = useCallback(
    async (item: FileItem, fresh: boolean) => {
      if (loading.current.has(item.id)) return;
      loading.current.add(item.id);
      const spoken = item.type !== 'image';
      const waiting = spoken ? t('Mitschrift wird erstellt') : t('Text wird erkannt');
      update(item.id, { text: null, error: '', busy: fresh ? waiting : '' });
      try {
        let result: RecognizedText;
        if (fresh) {
          const started = await recognizeText(item.id);
          if (started.job) {
            const finished = await waitForJob(started.job.id, (job) =>
              update(item.id, { busy: job.progress > 0 ? `${waiting}: ${Math.round(job.progress * 100)} %` : waiting })
            );
            if (finished.state === 'error') throw new Error(finished.error?.message || t('Die Mitschrift ließ sich nicht erstellen.'));
            result = await fetchFileText(item.id);
          } else result = started;
        } else result = await fetchFileText(item.id);
        update(item.id, { text: result, busy: '' });
        if (Boolean(result.text) !== Boolean(item.recognized)) changed.current?.({ ...item, recognized: Boolean(result.text) });
      } catch (failure) {
        update(item.id, { error: errorMessage(failure), busy: '' });
      } finally {
        loading.current.delete(item.id);
      }
    },
    [update]
  );

  const id = file ? file.id : null;
  const entry = id !== null ? entries[id] : undefined;
  const known = Boolean(entry);
  const current = useRef(file);
  current.current = file;
  useEffect(() => {
    if (!open || known || id === null || !current.current) return;
    if (current.current.recognized) void read(current.current, false);
  }, [open, known, id, read]);

  const shown = open && Boolean(file && (file.recognized || entry));
  const toggle = useCallback(() => {
    const item = current.current;
    if (!item) return;
    setOpen(!shown);
    if (!shown && !item.recognized && !known) void read(item, true);
  }, [read, shown, known]);

  const again = useCallback(() => {
    if (current.current) void read(current.current, true);
  }, [read]);

  const forget = useCallback(async () => {
    const item = current.current;
    if (!item) return;
    try {
      await forgetText(item.id);
      setEntries((list) => {
        const next = { ...list };
        delete next[item.id];
        return next;
      });
      setOpen(false);
      changed.current?.({ ...item, recognized: false });
    } catch (failure) {
      update(item.id, { error: errorMessage(failure) });
    }
  }, [update]);

  return { open: shown, toggle, again, forget, ...(entry || EMPTY) };
}
