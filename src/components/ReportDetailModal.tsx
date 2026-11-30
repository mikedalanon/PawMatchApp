import React, { useEffect, useState } from 'react';
import { getReportWithLeads, resolveReport } from '../lib/supabase';
import type { LostDogReport, MatchLead } from '../types';

interface ReportDetailViewProps {
  reportId: string;
  onResolved: () => Promise<void>;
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
  onResolved,
  onDone,
}) => {
  const [report, setReport] = useState<LostDogReport | null>(null);
  const [leads, setLeads] = useState<MatchLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmingReunite, setConfirmingReunite] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setConfirmingReunite(false);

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

  const handleConfirmReunited = async () => {
    if (!report) return;
    setResolving(true);
    setError(null);
    try {
      await resolveReport(report.id);
      await onResolved();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark report as reunited.');
    } finally {
      setResolving(false);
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

      {report.status === 'active' && !confirmingReunite && (
        <div style={{ marginBottom: 16 }}>
          <button
            className="btn btn--secondary"
            type="button"
            onClick={() => setConfirmingReunite(true)}
          >
            Mark as reunited
          </button>
          <p className="field-hint">
            Closes this report as a resolved lost dog report and excludes it from active searches.
          </p>
        </div>
      )}

      {report.status === 'active' && confirmingReunite && (
        <div className="confirm-bar">
          <div>
            <strong>Confirm reunion for {report.dog_name}</strong>
          </div>
          <p className="field-hint" style={{ color: 'var(--status-warn-ink)' }}>
            Once resolved, {report.dog_name} will leave the active reference gallery immediately.
          </p>
          <div className="confirm-bar__actions">
            <button
              className="btn btn--primary btn--sm"
              type="button"
              disabled={resolving}
              onClick={handleConfirmReunited}
            >
              {resolving ? 'Updating...' : 'Confirm reunited'}
            </button>
            <button
              className="btn btn--secondary btn--sm"
              type="button"
              disabled={resolving}
              onClick={() => setConfirmingReunite(false)}
            >
              Keep active
            </button>
          </div>
        </div>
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
