import React, { useEffect, useState } from 'react';
import { deleteReport, getReportWithLeads, resolveReport } from '../lib/supabase';
import type { LostDogReport, MatchLead } from '../types';

interface ReportDetailViewProps {
  reportId: string;
  onMutated: () => Promise<void>;
  onDone: () => void;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const ReportDetailView: React.FC<ReportDetailViewProps> = ({
  reportId,
  onMutated,
  onDone,
}) => {
  const [report, setReport] = useState<LostDogReport | null>(null);
  const [leads, setLeads] = useState<MatchLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<'resolve' | 'delete' | null>(null);
  const [pin, setPin] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setActionError(null);
    setPendingAction(null);
    setPin('');

    getReportWithLeads(reportId)
      .then((res) => {
        if (cancelled) return;
        setReport(res.report);
        setLeads(res.leads);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load report details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reportId]);

  const handleConfirmAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!report || !pendingAction) return;
    setSubmittingAction(true);
    setActionError(null);
    try {
      if (pendingAction === 'resolve') {
        await resolveReport(report.id, pin);
      } else {
        await deleteReport(report.id, pin);
      }
      await onMutated();
      onDone();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : pendingAction === 'resolve'
            ? 'Failed to mark report as reunited.'
            : 'Failed to delete report.'
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  if (loading) {
    return <div className="empty-state">Loading report details...</div>;
  }

  if (error && !report) {
    return <div className="alert alert--error">{error}</div>;
  }

  if (!report) return null;

  return (
    <div>
      {error && <div className="alert alert--error">{error}</div>}

      <div className="detail-hero">
        <img src={report.reference_photo_url} alt={`${report.dog_name} reference face`} />
        <div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <span className="badge badge--same">{report.barangay}</span>
            <span
              className={`badge ${report.status === 'active' ? 'badge--active' : 'badge--resolved'}`}
            >
              {report.status === 'active' ? 'Active' : 'Resolved'}
            </span>
          </div>
          <p style={{ margin: '0 0 8px' }}>{report.description}</p>
          <p className="field-hint" style={{ marginBottom: 12 }}>
            {report.last_seen_note || 'No additional landmark note recorded.'}
          </p>
        </div>
      </div>

      <div className="owner-card">
        <span className="owner-card__eyebrow">Owner contact</span>
        <div className="owner-card__name">{report.owner_name}</div>
        <div className="owner-card__contact">{report.owner_contact}</div>
      </div>

      {pendingAction === null && (
        <div style={{ marginBottom: 16 }}>
          <div className="owner-actions-row">
            {report.status === 'active' && (
              <button
                className="btn btn--secondary"
                type="button"
                onClick={() => {
                  setPendingAction('resolve');
                  setPin('');
                  setActionError(null);
                }}
              >
                Mark as reunited
              </button>
            )}
            <button
              className="btn btn--danger-ghost"
              type="button"
              onClick={() => {
                setPendingAction('delete');
                setPin('');
                setActionError(null);
              }}
            >
              Delete report
            </button>
          </div>
          <p className="field-hint">
            Requires the 6-digit owner PIN shown when this report was published.
          </p>
        </div>
      )}

      {pendingAction !== null && (
        <form
          className={
            pendingAction === 'delete' ? 'confirm-bar confirm-bar--danger' : 'confirm-bar'
          }
          onSubmit={handleConfirmAction}
        >
          <div>
            <strong>
              {pendingAction === 'resolve'
                ? `Mark ${report.dog_name} as reunited`
                : `Delete report for ${report.dog_name}`}
            </strong>
          </div>
          <p
            className="field-hint"
            style={{
              color:
                pendingAction === 'delete'
                  ? 'var(--status-err-ink)'
                  : 'var(--status-warn-ink)',
            }}
          >
            {pendingAction === 'resolve'
              ? 'Moves this report to resolved lost dog reports and removes it from active photo searches.'
              : 'Permanently removes this listing and any attached match leads. This cannot be undone.'}
          </p>

          <div className="field" style={{ marginTop: 10, marginBottom: 0 }}>
            <label htmlFor="owner-pin-input">6-digit owner PIN</label>
            <input
              id="owner-pin-input"
              className="pin-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              placeholder="000000"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
            />
          </div>

          {actionError && (
            <div className="alert alert--error" style={{ marginTop: 10, marginBottom: 0 }}>
              {actionError}
            </div>
          )}

          <div className="confirm-bar__actions">
            <button
              className={
                pendingAction === 'delete' ? 'btn btn--danger btn--sm' : 'btn btn--primary btn--sm'
              }
              type="submit"
              disabled={submittingAction || pin.length !== 6}
            >
              {submittingAction
                ? pendingAction === 'resolve'
                  ? 'Updating...'
                  : 'Deleting...'
                : pendingAction === 'resolve'
                  ? 'Confirm reunited'
                  : 'Confirm delete'}
            </button>
            <button
              className="btn btn--secondary btn--sm"
              type="button"
              disabled={submittingAction}
              onClick={() => {
                setPendingAction(null);
                setPin('');
                setActionError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="leads-section">
        <h4>Incoming match leads ({leads.length})</h4>
        {leads.length === 0 ? (
          <p className="field-hint">No match leads attached to this report yet.</p>
        ) : (
          <div className="card-stack">
            {leads.map((lead) => (
              <div key={lead.id} className="lead-row">
                <img src={lead.query_photo_url} alt={`Lead spotted in ${lead.spotted_barangay}`} />
                <div>
                  <div>
                    <strong>Spotted in {lead.spotted_barangay}</strong>
                    {lead.similarity_score !== null && lead.similarity_score !== undefined && (
                      <span className="dog-card__meta">
                        {' '}
                        · {Math.round(lead.similarity_score * 100)}% similarity
                      </span>
                    )}
                  </div>
                  <p className="dog-card__desc">
                    {lead.note || 'Possible same-dog match shared by a finder.'}
                  </p>
                  <div className="dog-card__meta">
                    {lead.finder_name} · {lead.finder_contact} · {formatDate(lead.created_at)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
