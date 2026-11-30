import { describe, expect, it } from 'vitest';
import { rankGallery } from '../embedder';
import { computeLaplacianVariance, MIN_CROP_SIDE_PX, PhotoValidationError, validateSourceFile } from '../photoValidation';
import type { LostDogReport } from '../../types';

function makeReport(id: string, barangay: string, embedding: number[]): LostDogReport {
  return {
    id,
    status: 'active',
    dog_name: `Dog ${id}`,
    description: 'Test dog',
    barangay,
    last_seen_note: '',
    owner_name: 'Owner',
    owner_contact: '0917-000-0000',
    reference_photo_url: `https://example.com/${id}.jpg`,
    embedding,
    model_signature: 'adapted-mobilenetv3-small-128:test',
    created_at: '2026-11-30T00:00:00Z',
    resolved_at: null,
  };
}

describe('Silang-wide ranking & open-set safeguards', () => {
  it('ranks cross-barangay match first purely by visual similarity (ADR-0002)', () => {
    const gallery = [
      makeReport('biga', 'Biga I', [0, 1, 0]),
      makeReport('pob1', 'Barangay I (Poblacion)', [1, 0, 0]),
    ];
    const res = rankGallery([0.99, 0.14, 0], gallery, 'Biga I', 0.72, 0.84, 5);
    expect(res.shortlist).toHaveLength(2);
    expect(res.shortlist[0].report.id).toBe('pob1');
    expect(res.shortlist[0].sameBarangay).toBe(false);
    expect(res.shortlist[1].sameBarangay).toBe(true);
    expect(res.lowSimilarityWarning).toBe(false);
  });

  it('handles empty and small (<5) active galleries without padding', () => {
    const empty = rankGallery([1, 0, 0], [], 'Biga I', 0.72, 0.84, 5);
    expect(empty.shortlist).toEqual([]);
    expect(empty.topSimilarity).toBeNull();
    expect(empty.lowSimilarityWarning).toBe(false);

    const three = [
      makeReport('1', 'Biga I', [1, 0, 0]),
      makeReport('2', 'Sabutan', [0.8, 0.6, 0]),
      makeReport('3', 'Lalaan I', [0, 1, 0]),
    ];
    const res = rankGallery([1, 0, 0], three, 'Biga I', 0.72, 0.84, 5);
    expect(res.shortlist).toHaveLength(3);
  });

  it('keeps shortlist visible with lowSimilarityWarning when below threshold (ADR-0003)', () => {
    const gallery = [makeReport('1', 'Sabutan', [0, 1, 0])];
    const res = rankGallery([0.9, 0.4, 0], gallery, 'Sabutan', 0.72, 0.84, 5);
    expect(res.shortlist).toHaveLength(1);
    expect(res.lowSimilarityWarning).toBe(true);
    expect(res.shortlist[0].similarityBand).toBe('low');
  });
});

describe('Photo validation helpers', () => {
  it('blocks non-image or empty files and checks 112px minimum', () => {
    expect(MIN_CROP_SIDE_PX).toBe(112);
    const nonImg = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    expect(() => validateSourceFile(nonImg)).toThrow(PhotoValidationError);

    const emptyImg = new File([], 'empty.jpg', { type: 'image/jpeg' });
    expect(() => validateSourceFile(emptyImg)).toThrow(PhotoValidationError);
  });

  it('computes near-zero Laplacian variance for flat blurry frames and high for sharp edges', () => {
    const flat = new Float32Array(20 * 20).fill(50);
    expect(computeLaplacianVariance(flat, 20, 20)).toBe(0);

    const sharp = new Float32Array(20 * 20);
    for (let i = 0; i < sharp.length; i++) {
      sharp[i] = i % 2 === 0 ? 200 : 20;
    }
    expect(computeLaplacianVariance(sharp, 20, 20)).toBeGreaterThan(1000);
  });
});
