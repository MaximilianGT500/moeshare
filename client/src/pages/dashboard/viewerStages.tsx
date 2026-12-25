import { useRef, useState } from 'react';
import Box from '@mui/material/Box';
import { fileContentUrl } from '../../lib/api';
import type { FileItem, RecognizedText } from '../../lib/types';
import { ImageOverlay } from '../../components/mediaBridge';
import { OfficeStage } from '../../components/office/OfficeStage';
import { ModelStage } from '../../components/three/ModelStage';
import { PanoramaStage } from '../../components/three/PanoramaStage';
import { c } from '../../theme/tokens';
import { displayName } from './MediaTile';

export type StageKind = 'office' | 'model' | 'panorama';

export function stageOf(file: FileItem, flat: boolean): StageKind | null {
  if (file.blocked || file.sealedKey !== undefined) return null;
  if ((file.type === 'image' || file.type === 'video') && file.projection === 'equirect') return flat ? null : 'panorama';
  if (file.office) return 'office';
  return file.model ? 'model' : null;
}

export function ViewerStage({
  file,
  kind,
  width,
  height,
  onFlat,
}: {
  file: FileItem;
  kind: StageKind;
  width: number;
  height: number;
  onFlat: () => void;
}) {
  const name = displayName(file);
  return (
    <Box
      sx={{
        width,
        maxHeight: height,
        overflow: 'auto',
        color: c.onSurface,
        pointerEvents: 'none',
        '& > *': { pointerEvents: 'auto' },
      }}
    >
      {kind === 'office' && file.office && (
        <OfficeStage slug={file.slug} kind={file.office} filename={file.filename} size={file.sizeBytes} />
      )}
      {kind === 'model' && file.model && (
        <ModelStage
          src={fileContentUrl(file.id)}
          format={file.model}
          size={file.sizeBytes}
          label={name}
          height={`${Math.max(260, height - 48)}px`}
        />
      )}
      {kind === 'panorama' && (
        <PanoramaStage
          src={file.type === 'video' ? file.urls.playback || fileContentUrl(file.id) : fileContentUrl(file.id)}
          kind={file.type === 'video' ? 'video' : 'image'}
          label={name}
          height={`${height}px`}
          onFlat={onFlat}
        />
      )}
    </Box>
  );
}

export function ViewerPicture({
  file,
  thumb,
  full,
  text,
  active,
  onNatural,
}: {
  file: FileItem;
  thumb: string;
  full: string;
  text: RecognizedText | null;
  active: boolean;
  onNatural: (width: number, height: number) => void;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [sharp, setSharp] = useState(false);
  return (
    <>
      <img
        ref={ref}
        src={thumb}
        alt={file.alt || file.filename}
        draggable={false}
        onLoad={(event) => {
          const img = event.currentTarget;
          if (!file.width && img.naturalWidth) onNatural(img.naturalWidth, img.naturalHeight);
        }}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', userSelect: 'none' }}
      />
      {!file.isGif && (
        <img
          src={full}
          alt=""
          aria-hidden
          draggable={false}
          onLoad={() => setSharp(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            opacity: sharp ? 1 : 0,
            transition: 'opacity 240ms',
            userSelect: 'none',
          }}
        />
      )}
      {active && <ImageOverlay image={ref} text={text} />}
    </>
  );
}
