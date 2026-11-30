import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { MIN_CROP_SIDE_PX, PhotoValidationError, validateSourceFile } from '../lib/photoValidation';
import type { SampleQueryItem } from '../types';

export interface CropExport {
  canvas: HTMLCanvasElement;
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
}

export interface FaceCropperHandle {
  exportCrop: () => Promise<CropExport>;
  hasImage: () => boolean;
  reset: () => void;
}

interface FaceCropperProps {
  samples: SampleQueryItem[];
  onImageChange?: (hasImg: boolean) => void;
}

const CANVAS_SIZE = 260;

export const FaceCropper = React.forwardRef<FaceCropperHandle, FaceCropperProps>(
  ({ samples, onImageChange }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const imageRef = useRef<HTMLImageElement | null>(null);

    const [zoom, setZoom] = useState(1);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [sampleUrl, setSampleUrl] = useState('');
    const [fileName, setFileName] = useState<string>('');
    const [dragging, setDragging] = useState(false);
    const [hasImg, setHasImg] = useState(false);
    const [cropPx, setCropPx] = useState<number | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);

    const dragStart = useRef({ x: 0, y: 0 });

    const getMetrics = (img: HTMLImageElement, currentZoom: number) => {
      const minDim = Math.min(img.naturalWidth, img.naturalHeight);
      const baseScale = CANVAS_SIZE / minDim;
      const scale = baseScale * currentZoom;
      return {
        scale,
        drawW: img.naturalWidth * scale,
        drawH: img.naturalHeight * scale,
      };
    };

    const clampOffset = (
      img: HTMLImageElement,
      currentZoom: number,
      nextX: number,
      nextY: number
    ) => {
      const { drawW, drawH } = getMetrics(img, currentZoom);
      const maxX = Math.max(0, (drawW - CANVAS_SIZE) / 2);
      const maxY = Math.max(0, (drawH - CANVAS_SIZE) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, nextX)),
        y: Math.max(-maxY, Math.min(maxY, nextY)),
      };
    };

    const getSourceRect = (
      img: HTMLImageElement,
      currentZoom: number,
      currentOffset: { x: number; y: number }
    ) => {
      const { scale, drawW, drawH } = getMetrics(img, currentZoom);
      const drawX = (CANVAS_SIZE - drawW) / 2 + currentOffset.x;
      const drawY = (CANVAS_SIZE - drawH) / 2 + currentOffset.y;
      return {
        sx: Math.max(0, -drawX / scale),
        sy: Math.max(0, -drawY / scale),
        sSide: CANVAS_SIZE / scale,
      };
    };

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      ctx.fillStyle = '#e8e1d7';
      ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

      const img = imageRef.current;
      if (!img) {
        ctx.fillStyle = '#57524b';
        ctx.font = '500 14px "Instrument Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Choose a dog face photo', CANVAS_SIZE / 2, CANVAS_SIZE / 2 - 8);
        ctx.font = '13px "Instrument Sans", sans-serif';
        ctx.fillText('or select a test photo above', CANVAS_SIZE / 2, CANVAS_SIZE / 2 + 14);
        setCropPx(null);
        return;
      }

      const { drawW, drawH } = getMetrics(img, zoom);
      const x = (CANVAS_SIZE - drawW) / 2 + offset.x;
      const y = (CANVAS_SIZE - drawH) / 2 + offset.y;
      ctx.drawImage(img, x, y, drawW, drawH);

      const { sSide } = getSourceRect(img, zoom, offset);
      setCropPx(Math.round(sSide));
    }, [hasImg, zoom, offset]);

    const loadImageSource = (src: string) => {
      setLoadError(null);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        imageRef.current = img;
        setZoom(1);
        setOffset({ x: 0, y: 0 });
        setHasImg(true);
        onImageChange?.(true);
      };
      img.onerror = () => {
        imageRef.current = null;
        setHasImg(false);
        onImageChange?.(false);
        setLoadError('Unreadable image file. Choose a valid JPEG, PNG, or WebP photo.');
      };
      img.src = src;
    };

    useImperativeHandle(ref, () => ({
      hasImage: () => Boolean(imageRef.current),
      reset: () => {
        imageRef.current = null;
        setZoom(1);
        setOffset({ x: 0, y: 0 });
        setSampleUrl('');
        setFileName('');
        setHasImg(false);
        setLoadError(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        onImageChange?.(false);
      },
      exportCrop: async (): Promise<CropExport> => {
        if (loadError) {
          throw new PhotoValidationError(loadError);
        }
        const img = imageRef.current;
        if (!img) {
          throw new PhotoValidationError('Upload and crop a clear photo of one dog face.');
        }
        const { sx, sy, sSide } = getSourceRect(img, zoom, offset);
        const outSide = Math.min(512, Math.max(1, Math.round(sSide)));
        const off = document.createElement('canvas');
        off.width = outSide;
        off.height = outSide;
        const octx = off.getContext('2d');
        if (!octx) {
          throw new Error('Failed to create crop canvas.');
        }
        octx.drawImage(img, sx, sy, sSide, sSide, 0, 0, outSide, outSide);

        const blob = await new Promise<Blob>((resolve, reject) => {
          off.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Failed to encode cropped image.'))),
            'image/jpeg',
            0.92
          );
        });
        const previewUrl = off.toDataURL('image/jpeg', 0.92);
        return { canvas: off, blob, previewUrl, width: outSide, height: outSide };
      },
    }));

    const sampleInputId = useRef(`sample-${Math.random().toString(36).slice(2, 8)}`).current;
    const fileInputId = useRef(`file-${Math.random().toString(36).slice(2, 8)}`).current;
    const zoomInputId = useRef(`zoom-${Math.random().toString(36).slice(2, 8)}`).current;

    return (
      <div className="cropper-box">
        <div className="cropper-controls-top">
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor={fileInputId}>Upload photo from device</label>
            <input
              id={fileInputId}
              ref={fileInputRef}
              className="sr-only"
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setSampleUrl('');
                setFileName(file.name);
                try {
                  validateSourceFile(file);
                } catch (err) {
                  imageRef.current = null;
                  setHasImg(false);
                  onImageChange?.(false);
                  setLoadError(err instanceof Error ? err.message : 'Invalid file.');
                  return;
                }
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    loadImageSource(reader.result);
                  }
                };
                reader.readAsDataURL(file);
              }}
            />
            <div className="file-picker-row">
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span>Choose photo</span>
              </button>
              <span className="file-picker-name" title={fileName || 'No photo chosen'}>
                {fileName || 'No photo chosen'}
              </span>
            </div>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor={sampleInputId}>Or test with a held-out sample</label>
            <select
              id={sampleInputId}
              className="select-input"
              value={sampleUrl}
              onChange={(e) => {
                const url = e.target.value;
                setSampleUrl(url);
                if (!url) return;
                setFileName('');
                if (fileInputRef.current) fileInputRef.current.value = '';
                loadImageSource(url);
              }}
            >
              <option value="">Select a verification photo...</option>
              {samples.map((s) => (
                <option key={s.filename} value={s.url} title={s.description}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="cropper-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={CANVAS_SIZE}
            height={CANVAS_SIZE}
            className={`cropper-canvas ${dragging ? 'dragging' : ''}`}
            onMouseDown={(e) => {
              if (!imageRef.current) return;
              setDragging(true);
              dragStart.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
            }}
            onMouseMove={(e) => {
              if (!dragging || !imageRef.current) return;
              setOffset(
                clampOffset(
                  imageRef.current,
                  zoom,
                  e.clientX - dragStart.current.x,
                  e.clientY - dragStart.current.y
                )
              );
            }}
            onMouseUp={() => setDragging(false)}
            onMouseLeave={() => setDragging(false)}
            onTouchStart={(e) => {
              if (!imageRef.current || e.touches.length !== 1) return;
              setDragging(true);
              dragStart.current = {
                x: e.touches[0].clientX - offset.x,
                y: e.touches[0].clientY - offset.y,
              };
            }}
            onTouchMove={(e) => {
              if (!dragging || !imageRef.current || e.touches.length !== 1) return;
              setOffset(
                clampOffset(
                  imageRef.current,
                  zoom,
                  e.touches[0].clientX - dragStart.current.x,
                  e.touches[0].clientY - dragStart.current.y
                )
              );
            }}
            onTouchEnd={() => setDragging(false)}
          />
          <div className="cropper-guide" />
        </div>

        <div className="cropper-slider-row">
          <label htmlFor={zoomInputId}>Zoom</label>
          <input
            id={zoomInputId}
            type="range"
            min={1}
            max={4}
            step={0.05}
            value={zoom}
            disabled={!hasImg}
            onChange={(e) => {
              const nextZoom = parseFloat(e.target.value);
              setZoom(nextZoom);
              if (imageRef.current) {
                setOffset((prev) => clampOffset(imageRef.current!, nextZoom, prev.x, prev.y));
              }
            }}
          />
          <span>{zoom.toFixed(1)}x</span>
        </div>

        <div
          className={`cropper-readout ${
            loadError || (cropPx !== null && cropPx < MIN_CROP_SIDE_PX) ? 'too-small' : ''
          }`}
        >
          {loadError
            ? loadError
            : cropPx === null
              ? 'Frame one dog face clearly inside the square.'
              : cropPx < MIN_CROP_SIDE_PX
                ? `${cropPx}×${cropPx} px (minimum ${MIN_CROP_SIDE_PX}×${MIN_CROP_SIDE_PX} px required)`
                : `${cropPx}×${cropPx} px · drag image to center face`}
        </div>
      </div>
    );
  }
);

FaceCropper.displayName = 'FaceCropper';
