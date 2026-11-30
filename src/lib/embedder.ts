import * as ort from 'onnxruntime-web';
import type { CandidateMatch, LostDogReport, ModelMeta, SimilarityBand } from '../types';

const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const;
const IMAGENET_STD = [0.229, 0.224, 0.225] as const;

let cachedMetaPromise: Promise<ModelMeta> | null = null;
let cachedSessionPromise: Promise<ort.InferenceSession> | null = null;

export async function loadModelMeta(): Promise<ModelMeta> {
  if (!cachedMetaPromise) {
    cachedMetaPromise = fetch('/models/model_meta.json', { cache: 'no-cache' }).then(
      async (res) => {
        if (!res.ok) {
          throw new Error(`Failed to load model metadata (${res.status})`);
        }
        return (await res.json()) as ModelMeta;
      }
    );
  }
  return cachedMetaPromise;
}

export async function loadEmbedderSession(): Promise<ort.InferenceSession> {
  if (!cachedSessionPromise) {
    cachedSessionPromise = (async () => {
      const meta = await loadModelMeta();
      ort.env.wasm.wasmPaths = '/ort/';
      ort.env.wasm.numThreads = 1;
      const versionedOnnxPath = `${meta.onnx_path}?v=${encodeURIComponent(meta.model_signature)}`;
      return ort.InferenceSession.create(versionedOnnxPath, {
        executionProviders: ['wasm'],
      });
    })();
  }
  return cachedSessionPromise;
}

/**
 * Matches torchvision MobileNet_V3_Small_Weights.IMAGENET1K_V1.transforms():
 * Resize shortest edge to 256 (square crop -> 256x256), center-crop 224x224,
 * rescale to [0, 1], and normalize per channel with ImageNet mean/std.
 */
export function canvasToImageNetTensor(canvas: HTMLCanvasElement): Float32Array {
  const resizeCanvas = document.createElement('canvas');
  resizeCanvas.width = 256;
  resizeCanvas.height = 256;
  const rctx = resizeCanvas.getContext('2d');
  if (!rctx) {
    throw new Error('Could not initialize 2D context for preprocessing.');
  }
  rctx.imageSmoothingEnabled = true;
  rctx.imageSmoothingQuality = 'high';
  rctx.drawImage(canvas, 0, 0, 256, 256);

  // Center crop 224x224 starting at (16, 16)
  const { data } = rctx.getImageData(16, 16, 224, 224);
  const hw = 224 * 224;
  const tensorData = new Float32Array(3 * hw);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    tensorData[p] = (r - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
    tensorData[hw + p] = (g - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
    tensorData[2 * hw + p] = (b - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
  }
  return tensorData;
}

export async function embedCroppedCanvas(canvas: HTMLCanvasElement): Promise<{
  embedding: number[];
  meta: ModelMeta;
}> {
  const [meta, session] = await Promise.all([loadModelMeta(), loadEmbedderSession()]);
  const inputData = canvasToImageNetTensor(canvas);
  const inputTensor = new ort.Tensor('float32', inputData, [1, 3, 224, 224]);
  const outputs = await session.run({ input: inputTensor });
  const rawVec = outputs.embedding.data as Float32Array;

  // Ensure unit length in JS as a defensive invariant
  let normSq = 0;
  for (let i = 0; i < rawVec.length; i++) {
    normSq += rawVec[i] * rawVec[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  const embedding = Array.from(rawVec, (v) => v / norm);
  return { embedding, meta };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

export function rankGallery(
  queryEmbedding: number[],
  activeReports: LostDogReport[],
  spottedBarangay: string,
  lowSimilarityThreshold: number,
  highSimilarityThreshold: number,
  topK = 5
): {
  shortlist: CandidateMatch[];
  topSimilarity: number | null;
  lowSimilarityWarning: boolean;
} {
  if (activeReports.length === 0) {
    return {
      shortlist: [],
      topSimilarity: null,
      lowSimilarityWarning: false,
    };
  }

  const scored = activeReports.map((report, index) => ({
    index,
    report,
    similarity: cosineSimilarity(queryEmbedding, report.embedding),
  }));

  // Rank purely by Visual Similarity across all of Silang (ADR-0002), stable on ties
  scored.sort((a, b) => {
    if (b.similarity !== a.similarity) return b.similarity - a.similarity;
    return a.index - b.index;
  });

  const sliced = scored.slice(0, Math.min(topK, scored.length));
  const shortlist: CandidateMatch[] = sliced.map((entry, idx) => {
    const sim = Number(entry.similarity.toFixed(4));
    let similarityBand: SimilarityBand = 'low';
    if (sim >= highSimilarityThreshold) {
      similarityBand = 'high';
    } else if (sim >= lowSimilarityThreshold) {
      similarityBand = 'moderate';
    }
    return {
      rank: idx + 1,
      similarity: sim,
      similarityBand,
      sameBarangay: entry.report.barangay === spottedBarangay,
      report: entry.report,
    };
  });

  const topSimilarity = shortlist[0].similarity;
  return {
    shortlist,
    topSimilarity,
    lowSimilarityWarning: topSimilarity < lowSimilarityThreshold,
  };
}
