import React, { useEffect, useRef, useState } from 'react';
import { embedCroppedCanvas, loadModelMeta } from '../lib/embedder';
import { assessCropQuality } from '../lib/photoValidation';
import { createActiveReport, uploadCroppedPhoto } from '../lib/supabase';
import type { ModelMeta, QualityWarning, SampleQueryItem } from '../types';
import { FaceCropper, type FaceCropperHandle } from './FaceCropper';

interface ReportViewProps {
  barangays: string[];
  defaultBarangay: string;
  samples: SampleQueryItem[];
  modelMeta: ModelMeta | null;
  onCancel: () => void;
  onPublished: (barangay: string) => Promise<void>;
  onDone: () => void;
}

export const ReportView: React.FC<ReportViewProps> = ({
  barangays,
  defaultBarangay,
  samples,
  modelMeta,
  onCancel,
  onPublished,
  onDone,
}) => {
  const cropperRef = useRef<FaceCropperHandle | null>(null);
  const [barangay, setBarangay] = useState(defaultBarangay || barangays[0] || '');
  const [dogName, setDogName] = useState('');
  const [description, setDescription] = useState('');
  const [lastSeenNote, setLastSeenNote] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerContact, setOwnerContact] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<QualityWarning[]>([]);
  const [published, setPublished] = useState<{
    dogName: string;
    barangay: string;
    ownerPin: string;
  } | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);

  useEffect(() => {
    setBarangay(defaultBarangay || barangays[0] || '');
  }, [defaultBarangay, barangays]);

  const handleCopyPin = async () => {
    if (!published) return;
    try {
      await navigator.clipboard.writeText(published.ownerPin);
      setCopiedPin(true);
      window.setTimeout(() => setCopiedPin(false), 2000);
    } catch {
      setCopiedPin(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setWarnings([]);
    if (!cropperRef.current) return;

    setSubmitting(true);
    try {
      const crop = await cropperRef.current.exportCrop();
      const meta = modelMeta ?? (await loadModelMeta());
      const qualityWarnings = assessCropQuality(crop.canvas, meta);
      setWarnings(qualityWarnings);

      const { embedding, meta: activeMeta } = await embedCroppedCanvas(crop.canvas);
      const photoUrl = await uploadCroppedPhoto('reports', crop.blob);

      const { report, ownerPin } = await createActiveReport({
        barangay,
        dog_name: dogName.trim(),
        description: description.trim(),
        last_seen_note: lastSeenNote.trim(),
        owner_name: ownerName.trim(),
        owner_contact: ownerContact.trim(),
        reference_photo_url: photoUrl,
        embedding,
        model_signature: activeMeta.model_signature,
      });

      await onPublished(barangay);
      setPublished({
        dogName: report.dog_name,
        barangay: report.barangay,
        ownerPin,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish lost dog report.');
    } finally {
      setSubmitting(false);
    }
  };

  if (published) {
    return (
      <div>
        <div className="alert alert--ok">
          Report published for <strong>{published.dogName}</strong> in {published.barangay}.
        </div>

        <div className="pin-card">
          <div className="pin-card__head">
            <span className="pin-card__label">Owner PIN (shown once)</span>
            <button type="button" className="btn btn--secondary btn--sm" onClick={handleCopyPin}>
              {copiedPin ? 'Copied' : 'Copy PIN'}
            </button>
          </div>
          <div className="pin-display" aria-label={`Owner PIN ${published.ownerPin}`}>
            {published.ownerPin}
          </div>
          <p className="field-hint">
            Save this 6-digit PIN before leaving. You will need it to mark this report as reunited
            or delete the listing.
          </p>
        </div>

        <div className="form-actions">
          <button className="btn btn--primary" type="button" onClick={onDone}>
            <span>Done, view reports</span>
            <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
              <line className="m-arrow__stem" x1="1" y1="6" x2="8" y2="6" />
              <polyline className="m-arrow__head" points="5 2 9 6 5 10" />
            </svg>
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="rep-barangay">Last-seen barangay</label>
        <select
          id="rep-barangay"
          className="select-input"
          required
          value={barangay}
          onChange={(e) => setBarangay(e.target.value)}
        >
          {barangays.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor="rep-dog-name">Dog name</label>
        <input
          id="rep-dog-name"
          type="text"
          required
          maxLength={80}
          placeholder="Bantay"
          value={dogName}
          onChange={(e) => setDogName(e.target.value)}
        />
      </div>

      <div className="field">
        <label htmlFor="rep-description">Coat, markings, and build</label>
        <textarea
          id="rep-description"
          rows={2}
          required
          placeholder="Tan aspin with white chest blaze and floppy left ear"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="field">
        <label htmlFor="rep-note">Last-seen landmark and time</label>
        <input
          id="rep-note"
          type="text"
          placeholder="Near Silang public market around 7:30 AM"
          value={lastSeenNote}
          onChange={(e) => setLastSeenNote(e.target.value)}
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="rep-owner-name">Owner name</label>
          <input
            id="rep-owner-name"
            type="text"
            required
            placeholder="Marco Villanueva"
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="rep-owner-contact">Owner contact</label>
          <input
            id="rep-owner-contact"
            type="text"
            required
            placeholder="Phone or handle"
            value={ownerContact}
            onChange={(e) => setOwnerContact(e.target.value)}
          />
        </div>
      </div>

      <div className="field">
        <span className="field-label">Reference photo (square face crop)</span>
        <FaceCropper ref={cropperRef} samples={samples} />
      </div>

      {warnings.length > 0 && (
        <div className="alert alert--warning">
          {warnings.map((w) => (
            <div key={w.code}>• {w.message}</div>
          ))}
        </div>
      )}

      {error && <div className="alert alert--error">{error}</div>}

      <div className="form-actions">
        <button className="btn btn--secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn--primary" type="submit" disabled={submitting}>
          <span>{submitting ? 'Publishing report...' : 'Publish lost dog report'}</span>
          {!submitting && (
            <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
              <line className="m-arrow__stem" x1="1" y1="6" x2="8" y2="6" />
              <polyline className="m-arrow__head" points="5 2 9 6 5 10" />
            </svg>
          )}
        </button>
      </div>
    </form>
  );
};
