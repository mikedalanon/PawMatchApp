import type { ModelMeta, QualityWarning } from '../types';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MIN_CROP_SIDE_PX = 112;

export class PhotoValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoValidationError';
  }
}

export function validateSourceFile(file: File): void {
  if (file.size === 0) {
    throw new PhotoValidationError('The selected file is empty.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new PhotoValidationError('Photo exceeds the 10 MB size limit. Please choose a smaller image.');
  }
  if (file.type && !file.type.startsWith('image/')) {
    throw new PhotoValidationError(
      'Unreadable or non-image file. Please upload a valid JPEG, PNG, or WebP photo.'
    );
  }
}

export function computeLaplacianVariance(gray: Float32Array, width: number, height: number): number {
  const count = (width - 2) * (height - 2);
  if (count <= 0) return 0;

  let sum = 0;
  let sumSq = 0;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const lap =
        gray[idx - width] +
        gray[idx + width] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      sum += lap;
      sumSq += lap * lap;
    }
  }
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

export function assessCropQuality(
  canvas: HTMLCanvasElement,
  thresholds?: Partial<
    Pick<
      ModelMeta,
      'dim_brightness_threshold' | 'overexposed_brightness_threshold' | 'blur_laplacian_threshold'
    >
  >
): QualityWarning[] {
  if (canvas.width < MIN_CROP_SIDE_PX || canvas.height < MIN_CROP_SIDE_PX) {
    throw new PhotoValidationError(
      `Cropped face is too small (${canvas.width}×${canvas.height} px). Zoom out or upload a clearer photo so the square crop is at least ${MIN_CROP_SIDE_PX}×${MIN_CROP_SIDE_PX} px.`
    );
  }

  const probe = document.createElement('canvas');
  probe.width = 224;
  probe.height = 224;
  const ctx = probe.getContext('2d');
  if (!ctx) return [];
  ctx.drawImage(canvas, 0, 0, 224, 224);
  const { data } = ctx.getImageData(0, 0, 224, 224);

  const gray = new Float32Array(224 * 224);
  let lumaSum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray[p] = luma;
    lumaSum += luma;
  }

  const meanLuma = lumaSum / gray.length;
  const lapVar = computeLaplacianVariance(gray, 224, 224);

  const dimThresh = thresholds?.dim_brightness_threshold ?? 40.0;
  const overThresh = thresholds?.overexposed_brightness_threshold ?? 230.0;
  const blurThresh = thresholds?.blur_laplacian_threshold ?? 25.0;

  const warnings: QualityWarning[] = [];
  if (meanLuma < dimThresh) {
    warnings.push({
      code: 'dim',
      message: 'This crop looks quite dim. Results may be less accurate; try a brighter photo if available.',
    });
  } else if (meanLuma > overThresh) {
    warnings.push({
      code: 'overexposed',
      message: 'This crop looks very bright or washed out. Facial markings may be harder to match.',
    });
  }

  if (lapVar < blurThresh) {
    warnings.push({
      code: 'blurry',
      message: 'This crop looks blurry. You can still search now, or retake/re-crop a sharper face photo.',
    });
  }

  return warnings;
}
