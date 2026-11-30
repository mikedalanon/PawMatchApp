import React from 'react';
import type { LostDogReport, Sighting } from '../types';

interface BarangayPanelProps {
  selectedBarangay: string | null;
  activeTab: 'reports' | 'sightings';
  showResolved: boolean;
  reports: LostDogReport[];
  sightings: Sighting[];
  loading: boolean;
  onClearBarangay: () => void;
  onChangeTab: (tab: 'reports' | 'sightings') => void;
  onToggleResolved: (show: boolean) => void;
  onOpenReportView: () => void;
  onOpenSearchView: () => void;
  onSelectReport: (reportId: string) => void;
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

export const BarangayPanel: React.FC<BarangayPanelProps> = ({
  selectedBarangay,
  activeTab,
  showResolved,
  reports,
  sightings,
  loading,
  onClearBarangay,
  onChangeTab,
  onToggleResolved,
  onOpenReportView,
  onOpenSearchView,
  onSelectReport,
}) => {
  return (
    <div>
      {selectedBarangay && (
        <div className="panel-filter-row">
          <span className="badge badge--same">Filtered to {selectedBarangay}</span>
          <button className="btn btn--quiet btn--sm" type="button" onClick={onClearBarangay}>
            Show all of Silang
          </button>
        </div>
      )}

      <div className="panel-cta-row">
        <button className="btn btn--secondary" type="button" onClick={onOpenReportView}>
          Report a lost dog
        </button>
        <button className="btn btn--primary" type="button" onClick={onOpenSearchView}>
          <span>Send a photo</span>
          <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
            <line className="m-arrow__stem" x1="1" y1="6" x2="8" y2="6" />
            <polyline className="m-arrow__head" points="5 2 9 6 5 10" />
          </svg>
        </button>
      </div>

      <div className="tabs-bar">
        <div className="tabs" role="tablist" aria-label="Barangay records">
          <div
            className={`tabs__ind ${activeTab === 'sightings' ? 'is-second' : ''}`}
            aria-hidden="true"
          />
          <button
            className="tab-btn"
            type="button"
            role="tab"
            aria-selected={activeTab === 'reports'}
            onClick={() => onChangeTab('reports')}
          >
            Active reports <span>({reports.length})</span>
          </button>
          <button
            className="tab-btn"
            type="button"
            role="tab"
            aria-selected={activeTab === 'sightings'}
            onClick={() => onChangeTab('sightings')}
          >
            Sightings <span>({sightings.length})</span>
          </button>
        </div>

        {activeTab === 'reports' && (
          <label className="switch-label">
            <input
              type="checkbox"
              checked={showResolved}
              onChange={(e) => onToggleResolved(e.target.checked)}
            />
            <span>Include resolved</span>
          </label>
        )}
      </div>

      <div className="card-stack">
        {loading ? (
          <div className="empty-state">Loading records...</div>
        ) : activeTab === 'reports' ? (
          reports.length === 0 ? (
            <div className="empty-state">
              <h4>
                No {showResolved ? '' : 'active '}lost dog reports
                {selectedBarangay ? ` in ${selectedBarangay}` : ''}
              </h4>
              <p>
                File a lost dog report with a cropped face photo so finders across Silang can search
                and match it.
              </p>
            </div>
          ) : (
            reports.map((rep) => (
              <div
                key={rep.id}
                className="dog-card dog-card--interactive"
                onClick={() => onSelectReport(rep.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectReport(rep.id);
                }}
              >
                <div className="dog-card__thumb">
                  <img src={rep.reference_photo_url} alt={`${rep.dog_name} in ${rep.barangay}`} />
                </div>
                <div>
                  <div className="dog-card__top">
                    <h4 className="dog-card__title">{rep.dog_name}</h4>
                    <span
                      className={`badge ${
                        rep.status === 'active' ? 'badge--active' : 'badge--resolved'
                      }`}
                    >
                      {rep.status === 'active' ? 'Active' : 'Reunited'}
                    </span>
                  </div>
                  <p className="dog-card__desc">{rep.description}</p>
                  <div className="dog-card__meta">
                    {rep.barangay} · {formatDate(rep.created_at)}
                    {(rep.match_lead_count ?? 0) > 0 && (
                      <>
                        {' '}
                        · {rep.match_lead_count} lead{rep.match_lead_count === 1 ? '' : 's'}
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))
          )
        ) : sightings.length === 0 ? (
          <div className="empty-state">
            <h4>No sightings{selectedBarangay ? ` in ${selectedBarangay}` : ''} yet</h4>
            <p>
              When a finder sends a photo and no active lost dog report matches, they can save a
              sighting here.
            </p>
          </div>
        ) : (
          sightings.map((s) => (
            <div key={s.id} className="dog-card">
              <div className="dog-card__thumb">
                <img src={s.photo_url} alt={`Dog spotted in ${s.barangay}`} />
              </div>
              <div>
                <div className="dog-card__top">
                  <h4 className="dog-card__title">{s.barangay}</h4>
                  <span className="badge badge--moderate">Sighting</span>
                </div>
                <p className="dog-card__desc">{s.note}</p>
                <div className="dog-card__meta">
                  {s.finder_name}
                  {s.finder_contact ? ` · ${s.finder_contact}` : ''} · {formatDate(s.created_at)}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
