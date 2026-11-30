import React, { useEffect, useRef, useState } from 'react';
import { embedCroppedCanvas, loadModelMeta, rankGallery } from '../lib/embedder';
import { assessCropQuality } from '../lib/photoValidation';
import {
  createMatchLead,
  createSighting,
  listActiveGallery,
  uploadCroppedPhoto,
} from '../lib/supabase';
import type {
  CandidateMatch,
  ModelMeta,
  SampleQueryItem,
  SearchResult,
} from '../types';
import { FaceCropper, type FaceCropperHandle } from './FaceCropper';

export type SearchStep = 'upload' | 'results' | 'compare' | 'sighting';

interface SearchViewProps {
  barangays: string[];
  defaultBarangay: string;
  samples: SampleQueryItem[];
  modelMeta: ModelMeta | null;
  onStepChange?: (step: SearchStep) => void;
  onLeadSaved: () => Promise<void>;
  onSightingSaved: (barangay: string) => Promise<void>;
}

export const SearchView: React.FC<SearchViewProps> = ({
  barangays,
  defaultBarangay,
  samples,
  modelMeta,
  onStepChange,
  onLeadSaved,
  onSightingSaved,
}) => {
  const cropperRef = useRef<FaceCropperHandle | null>(null);
  const [step, setStep] = useState<SearchStep>('upload');
  const [spottedBarangay, setSpottedBarangay] = useState(defaultBarangay || barangays[0] || '');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [uploadedQueryUrl, setUploadedQueryUrl] = useState<string | null>(null);

  const [selectedCandidate, setSelectedCandidate] = useState<CandidateMatch | null>(null);
  const [leadFinderName, setLeadFinderName] = useState('');
  const [leadFinderContact, setLeadFinderContact] = useState('');
  const [leadNote, setLeadNote] = useState('');
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadFeedback, setLeadFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const [sightBarangay, setSightBarangay] = useState(defaultBarangay || barangays[0] || '');
  const [sightNote, setSightNote] = useState('');
  const [sightFinderName, setSightFinderName] = useState('');
  const [sightFinderContact, setSightFinderContact] = useState('');
  const [sightSubmitting, setSightSubmitting] = useState(false);
  const [sightError, setSightError] = useState<string | null>(null);

  useEffect(() => {
    const brgy = defaultBarangay || barangays[0] || '';
    setSpottedBarangay(brgy);
    setSightBarangay(brgy);
  }, [defaultBarangay, barangays]);

  useEffect(() => {
    onStepChange?.(step);
  }, [step, onStepChange]);

  const ensureUploadedQueryUrl = async (blob: Blob): Promise<string> => {
    if (uploadedQueryUrl) return uploadedQueryUrl;
    const url = await uploadCroppedPhoto('queries', blob);
    setUploadedQueryUrl(url);
    return url;
  };

  const handleRunSearch = async () => {
    setSearchError(null);
    if (!cropperRef.current) return;

    setSearching(true);
    try {
      const crop = await cropperRef.current.exportCrop();
      const meta = modelMeta ?? (await loadModelMeta());
      const warnings = assessCropQuality(crop.canvas, meta);

      const [{ embedding, meta: activeMeta }, activeGallery] = await Promise.all([
        embedCroppedCanvas(crop.canvas),
        listActiveGallery(),
      ]);

      const ranked = rankGallery(
        embedding,
        activeGallery,
        spottedBarangay,
        activeMeta.low_similarity_threshold,
        activeMeta.high_similarity_threshold,
        5
      );

      setUploadedQueryUrl(null);
      setSearchResult({
        queryPreviewUrl: crop.previewUrl,
        queryBlob: crop.blob,
        spottedBarangay,
        warnings,
        activeGalleryCount: activeGallery.length,
        lowSimilarityThreshold: activeMeta.low_similarity_threshold,
        lowSimilarityWarning: ranked.lowSimilarityWarning,
        topSimilarity: ranked.topSimilarity,
        shortlist: ranked.shortlist,
      });
      setStep('results');
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleSendLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchResult || !selectedCandidate) return;
    setLeadFeedback(null);
    setLeadSubmitting(true);
    try {
      const photoUrl = await ensureUploadedQueryUrl(searchResult.queryBlob);
      await createMatchLead({
        report_id: selectedCandidate.report.id,
        spotted_barangay: searchResult.spottedBarangay,
        query_photo_url: photoUrl,
        finder_name: leadFinderName.trim() || 'Anonymous finder',
        finder_contact: leadFinderContact.trim(),
        note: leadNote.trim(),
        similarity_score: selectedCandidate.similarity,
      });
      setLeadFeedback({
        ok: true,
        msg: 'Match lead attached to this active report. You can also reach the owner directly.',
      });
      await onLeadSaved();
    } catch (err) {
      setLeadFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to send match lead.',
      });
    } finally {
      setLeadSubmitting(false);
    }
  };

  const handleSaveSighting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchResult) return;
    setSightError(null);
    setSightSubmitting(true);
    try {
      const photoUrl = await ensureUploadedQueryUrl(searchResult.queryBlob);
      await createSighting({
        barangay: sightBarangay,
        photo_url: photoUrl,
        note: sightNote.trim() || 'Spotted loose dog in this barangay.',
        finder_name: sightFinderName.trim() || 'Anonymous finder',
        finder_contact: sightFinderContact.trim(),
      });
      await onSightingSaved(sightBarangay);
    } catch (err) {
      setSightError(err instanceof Error ? err.message : 'Failed to save sighting.');
    } finally {
      setSightSubmitting(false);
    }
  };

  if (step === 'upload') {
    return (
      <div>
        <div className="field">
          <label htmlFor="search-barangay">Barangay where you spotted this dog</label>
          <select
            id="search-barangay"
            className="select-input"
            value={spottedBarangay}
            onChange={(e) => setSpottedBarangay(e.target.value)}
          >
            {barangays.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <p className="field-hint">
            Searches rank all active lost dog reports across Silang by visual similarity and
            highlight reports from this barangay.
          </p>
        </div>

        <div className="field">
          <span className="field-label">Query photo (square face crop)</span>
          <FaceCropper ref={cropperRef} samples={samples} />
        </div>

        {searchError && <div className="alert alert--error">{searchError}</div>}

        <div className="form-actions">
          <button
            className="btn btn--primary"
            type="button"
            disabled={searching}
            onClick={handleRunSearch}
          >
            <span>{searching ? 'Running face search...' : 'Search active reports'}</span>
            {!searching && (
              <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
                <line className="m-arrow__stem" x1="1" y1="6" x2="8" y2="6" />
                <polyline className="m-arrow__head" points="5 2 9 6 5 10" />
              </svg>
            )}
          </button>
        </div>
      </div>
    );
  }

  if (step === 'results' && searchResult) {
    return (
      <div>
        <div className="query-strip">
          <div className="query-strip__left">
            <img src={searchResult.queryPreviewUrl} alt="Submitted query photo" />
            <div>
              <div>
                Spotted in <strong>{searchResult.spottedBarangay}</strong>
              </div>
              <div className="dog-card__meta">
                Searched {searchResult.activeGalleryCount} active report
                {searchResult.activeGalleryCount === 1 ? '' : 's'} across Silang
              </div>
            </div>
          </div>
          <button
            className="btn btn--secondary btn--sm"
            type="button"
            onClick={() => {
              setSearchError(null);
              setStep('upload');
            }}
          >
            Try another photo
          </button>
        </div>

        {searchResult.warnings.length > 0 && (
          <div className="alert alert--warning">
            {searchResult.warnings.map((w) => (
              <div key={w.code}>• {w.message}</div>
            ))}
          </div>
        )}

        {searchResult.lowSimilarityWarning && searchResult.topSimilarity !== null && (
          <div className="alert alert--warning">
            <strong>No strong visual match found.</strong> Highest similarity is{' '}
            {Math.round(searchResult.topSimilarity * 100)}%. Compare the candidates below visually,
            or save this dog as a sighting.
          </div>
        )}

        {searchResult.activeGalleryCount === 0 ? (
          <div className="empty-state">
            <h4>No active lost dog reports in Silang yet</h4>
            <p>
              Save this photo as a sighting so an owner filing a report later can find it on the
              map.
            </p>
            <button
              className="btn btn--primary"
              type="button"
              onClick={() => {
                setSightBarangay(searchResult.spottedBarangay);
                setStep('sighting');
              }}
            >
              Save as a sighting
            </button>
          </div>
        ) : (
          <>
            <p className="field-hint" style={{ marginBottom: 12 }}>
              Shortlist ranked by visual similarity. Open any candidate to compare side by side.
            </p>
            <div className="shortlist-grid">
              {searchResult.shortlist.map((item) => {
                const rep = item.report;
                const simPct = Math.round(item.similarity * 100);
                return (
                  <div
                    key={rep.id}
                    className="candidate-card"
                    onClick={() => {
                      setSelectedCandidate(item);
                      setLeadFinderName('');
                      setLeadFinderContact('');
                      setLeadNote('');
                      setLeadFeedback(null);
                      setStep('compare');
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        setSelectedCandidate(item);
                        setStep('compare');
                      }
                    }}
                  >
                    <div className="candidate-head">
                      <span className="candidate-rank">#{item.rank}</span>
                      <span className={`badge badge--${item.similarityBand}`}>{simPct}%</span>
                    </div>
                    <div className="candidate-card__frame">
                      <img src={rep.reference_photo_url} alt={`${rep.dog_name} reference`} />
                    </div>
                    <h4 className="dog-card__title">{rep.dog_name}</h4>
                    <span className={`badge ${item.sameBarangay ? 'badge--same' : ''}`}>
                      {item.sameBarangay ? `${rep.barangay} · same` : rep.barangay}
                    </span>
                    <p className="dog-card__desc">{rep.description}</p>
                  </div>
                );
              })}
            </div>

            <div className="fallback-bar">
              <div>
                <strong>None of these match</strong>
                <div className="field-hint">
                  Pin this photo as a sighting on the Silang map for owners to review later.
                </div>
              </div>
              <button
                className="btn btn--secondary"
                type="button"
                onClick={() => {
                  setSightBarangay(searchResult.spottedBarangay);
                  setSightNote('');
                  setSightFinderName('');
                  setSightFinderContact('');
                  setSightError(null);
                  setStep('sighting');
                }}
              >
                Save as a sighting
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (step === 'compare' && searchResult && selectedCandidate) {
    return (
      <div>
        <button className="btn btn--quiet btn--sm" type="button" onClick={() => setStep('results')}>
          &larr; Back to shortlist
        </button>

        <div className="compare-grid">
          <div className="compare-photos">
            <div className="compare-photo-box">
              <img src={searchResult.queryPreviewUrl} alt="Query photo" />
              <span className="badge">Spotted · {searchResult.spottedBarangay}</span>
            </div>
            <div className="compare-photo-box">
              <img src={selectedCandidate.report.reference_photo_url} alt="Reference photo" />
              <span className={`badge badge--${selectedCandidate.similarityBand}`}>
                {Math.round(selectedCandidate.similarity * 100)}% visual similarity
              </span>
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 20, fontWeight: 500 }}>
                {selectedCandidate.report.dog_name}
              </h3>
              <span className={`badge ${selectedCandidate.sameBarangay ? 'badge--same' : ''}`}>
                {selectedCandidate.report.barangay}
              </span>
            </div>
            <p style={{ margin: '0 0 6px' }}>{selectedCandidate.report.description}</p>
            <p className="field-hint" style={{ marginBottom: 12 }}>
              {selectedCandidate.report.last_seen_note}
            </p>

            <div className="owner-card">
              <span className="owner-card__eyebrow">Owner contact</span>
              <div className="owner-card__name">{selectedCandidate.report.owner_name}</div>
              <div className="owner-card__contact">{selectedCandidate.report.owner_contact}</div>
            </div>

            <form onSubmit={handleSendLead}>
              <h4 style={{ margin: '12px 0 4px', fontSize: 15, fontWeight: 500 }}>
                Send a match lead
              </h4>
              <p className="field-hint" style={{ marginBottom: 10 }}>
                Attaches your query photo and contact while keeping this report active.
              </p>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="lead-finder-name">Your name</label>
                  <input
                    id="lead-finder-name"
                    type="text"
                    placeholder="Carlo"
                    value={leadFinderName}
                    onChange={(e) => setLeadFinderName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="lead-finder-contact">Your contact</label>
                  <input
                    id="lead-finder-contact"
                    type="text"
                    required
                    placeholder="Phone or handle"
                    value={leadFinderContact}
                    onChange={(e) => setLeadFinderContact(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="lead-note">Location or condition note</label>
                <input
                  id="lead-note"
                  type="text"
                  placeholder="Wearing red collar near Biga I highway"
                  value={leadNote}
                  onChange={(e) => setLeadNote(e.target.value)}
                />
              </div>

              {leadFeedback && (
                <div className={`alert ${leadFeedback.ok ? 'alert--ok' : 'alert--error'}`}>
                  {leadFeedback.msg}
                </div>
              )}

              <button className="btn btn--primary" type="submit" disabled={leadSubmitting}>
                {leadSubmitting ? 'Sending lead...' : 'Send a match lead'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'sighting' && searchResult) {
    return (
      <div>
        <button className="btn btn--quiet btn--sm" type="button" onClick={() => setStep('results')}>
          &larr; Back to shortlist
        </button>

        <div style={{ marginTop: 14 }}>
          <img
            src={searchResult.queryPreviewUrl}
            alt="Sighting dog face"
            style={{
              width: 140,
              height: 140,
              objectFit: 'cover',
              borderRadius: 'var(--r-md)',
              border: '1px solid var(--line)',
              marginBottom: 14,
            }}
          />

          <form onSubmit={handleSaveSighting}>
            <div className="field">
              <label htmlFor="sight-barangay">Spotted barangay</label>
              <select
                id="sight-barangay"
                className="select-input"
                required
                value={sightBarangay}
                onChange={(e) => setSightBarangay(e.target.value)}
              >
                {barangays.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="sight-note">Where and when spotted</label>
              <textarea
                id="sight-note"
                rows={2}
                placeholder="Resting outside barangay hall around 3:00 PM"
                value={sightNote}
                onChange={(e) => setSightNote(e.target.value)}
              />
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="sight-finder-name">Your name (optional)</label>
                <input
                  id="sight-finder-name"
                  type="text"
                  placeholder="Liza"
                  value={sightFinderName}
                  onChange={(e) => setSightFinderName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="sight-finder-contact">Your contact (optional)</label>
                <input
                  id="sight-finder-contact"
                  type="text"
                  placeholder="Phone or handle"
                  value={sightFinderContact}
                  onChange={(e) => setSightFinderContact(e.target.value)}
                />
              </div>
            </div>

            {sightError && <div className="alert alert--error">{sightError}</div>}

            <div className="form-actions">
              <button className="btn btn--primary" type="submit" disabled={sightSubmitting}>
                {sightSubmitting ? 'Saving sighting...' : 'Save as a sighting'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return null;
};
