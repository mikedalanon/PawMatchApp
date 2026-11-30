import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarangayPanel } from './components/BarangayPanel';
import { ReportDetailView } from './components/ReportDetailModal';
import { ReportView } from './components/ReportModal';
import { SearchView, type SearchStep } from './components/SearchModal';
import { SilangMap } from './components/SilangMap';
import { SliderDrawer } from './components/SliderDrawer';
import { loadModelMeta } from './lib/embedder';
import { getBarangayCounts, listReports, listSightings } from './lib/supabase';
import type {
  BarangayCounts,
  BarangayFeature,
  LostDogReport,
  ModelMeta,
  SampleQueryItem,
  Sighting,
  SilangGeoJson,
} from './types';

type SliderMode = 'browse' | 'detail' | 'report' | 'search';

export const App: React.FC = () => {
  const [features, setFeatures] = useState<BarangayFeature[]>([]);
  const [counts, setCounts] = useState<BarangayCounts>({});
  const [selectedBarangay, setSelectedBarangay] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'reports' | 'sightings'>('reports');
  const [showResolved, setShowResolved] = useState(false);

  const [sliderOpen, setSliderOpen] = useState(false);
  const [sliderMode, setSliderMode] = useState<SliderMode>('browse');
  const [detailReportId, setDetailReportId] = useState<string | null>(null);
  const [searchStep, setSearchStep] = useState<SearchStep>('upload');

  const [reports, setReports] = useState<LostDogReport[]>([]);
  const [sightings, setSightings] = useState<Sighting[]>([]);
  const [loadingPanel, setLoadingPanel] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [modelMeta, setModelMeta] = useState<ModelMeta | null>(null);
  const [samples, setSamples] = useState<SampleQueryItem[]>([]);

  const barangayNames = useMemo(
    () => [...features].map((f) => f.properties.name).sort((a, b) => a.localeCompare(b)),
    [features]
  );

  const totalActiveReports = useMemo(
    () => Object.values(counts).reduce((sum, c) => sum + c.activeReportsCount, 0),
    [counts]
  );

  const totalSightings = useMemo(
    () => Object.values(counts).reduce((sum, c) => sum + c.sightingsCount, 0),
    [counts]
  );

  const refreshCounts = useCallback(async () => {
    const nextCounts = await getBarangayCounts();
    setCounts(nextCounts);
  }, []);

  const refreshPanel = useCallback(async () => {
    setLoadingPanel(true);
    setLoadError(null);
    try {
      const [repList, sightList] = await Promise.all([
        listReports(selectedBarangay, showResolved),
        listSightings(selectedBarangay),
      ]);
      setReports(repList);
      setSightings(sightList);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load data from Supabase.');
    } finally {
      setLoadingPanel(false);
    }
  }, [selectedBarangay, showResolved]);

  useEffect(() => {
    Promise.all([
      fetch('/data/silang_barangays.geojson').then((r) => r.json() as Promise<SilangGeoJson>),
      loadModelMeta(),
      fetch('/sample-queries/manifest.json')
        .then((r) => (r.ok ? (r.json() as Promise<Array<Omit<SampleQueryItem, 'url'>>>) : []))
        .catch(() => []),
      getBarangayCounts(),
    ])
      .then(([geojson, meta, sampleList, initialCounts]) => {
        setFeatures(geojson.features);
        setModelMeta(meta);
        setSamples(
          sampleList.map((s) => ({
            ...s,
            url: `/sample-queries/${s.filename}`,
          }))
        );
        setCounts(initialCounts);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to initialize PawMatch.');
      });
  }, []);

  useEffect(() => {
    void refreshPanel();
  }, [refreshPanel]);

  const handleSelectBarangay = (name: string | null) => {
    setSelectedBarangay(name);
    setSliderMode('browse');
    setSliderOpen(true);
  };

  const openFindDog = () => {
    setSliderMode('browse');
    setSliderOpen(true);
  };

  const openSendPhoto = () => {
    setSearchStep('upload');
    setSliderMode('search');
    setSliderOpen(true);
  };

  const isWideSlider =
    sliderMode === 'search' && (searchStep === 'results' || searchStep === 'compare');

  const selectedFeature = selectedBarangay
    ? features.find((f) => f.properties.name === selectedBarangay)
    : undefined;

  const selectedCounts = selectedBarangay
    ? counts[selectedBarangay] ?? { activeReportsCount: 0, sightingsCount: 0 }
    : { activeReportsCount: totalActiveReports, sightingsCount: totalSightings };

  let drawerHeader: {
    eyebrow: string;
    title: string;
    subtitle?: string;
    onBack?: () => void;
  } = {
    eyebrow: selectedBarangay
      ? `${selectedFeature?.properties.zone ?? 'Silang'} barangay`
      : 'All of Silang · 64 barangays',
    title: selectedBarangay ?? 'Lost dogs and sightings',
    subtitle: `${selectedCounts.activeReportsCount} active report${
      selectedCounts.activeReportsCount === 1 ? '' : 's'
    } · ${selectedCounts.sightingsCount} sighting${
      selectedCounts.sightingsCount === 1 ? '' : 's'
    }`,
  };

  if (sliderMode === 'detail') {
    drawerHeader = {
      eyebrow: 'Lost dog report',
      title: 'Report details',
      subtitle: 'Verify markings and contact the owner directly',
      onBack: () => setSliderMode('browse'),
    };
  } else if (sliderMode === 'report') {
    drawerHeader = {
      eyebrow: 'Find a dog · owner report',
      title: 'Report a lost dog',
      subtitle: 'Adds one cropped face photo to the Silang reference gallery',
      onBack: () => setSliderMode('browse'),
    };
  } else if (sliderMode === 'search') {
    drawerHeader = {
      eyebrow: 'Send a photo · finder search',
      title:
        searchStep === 'compare'
          ? 'Compare candidate match'
          : searchStep === 'sighting'
            ? 'Save as a sighting'
            : 'Search active reports',
      subtitle:
        searchStep === 'upload'
          ? 'Ranks all active reports across Silang by visual similarity'
          : undefined,
      onBack: () => setSliderMode('browse'),
    };
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-map">
        Skip to map
      </a>

      <main id="main-map" style={{ width: '100%', height: '100%' }}>
        <SilangMap
          features={features}
          counts={counts}
          selectedBarangay={selectedBarangay}
          modelMeta={modelMeta}
          onSelectBarangay={handleSelectBarangay}
        />
      </main>

      {loadError && (
        <div
          style={{
            position: 'fixed',
            top: 68,
            left: 12,
            zIndex: 30,
            maxWidth: 420,
          }}
        >
          <div className="alert alert--error">{loadError}</div>
        </div>
      )}

      {/* Closed-state right-edge handle pill */}
      {!sliderOpen && (
        <button
          type="button"
          className="drawer-handle"
          onClick={openFindDog}
          aria-label="Open Silang reports slider"
        >
          <span>Reports</span>
          <span className="mono-count">{totalActiveReports}</span>
        </button>
      )}

      {/* Bottom-center floating primary action dock */}
      <div
        className={`action-dock ${
          sliderOpen ? (isWideSlider ? 'shifted-wide' : 'shifted') : ''
        }`}
      >
        <button className="btn btn--secondary" type="button" onClick={openFindDog}>
          <span>Find a dog</span>
          <span className="mono-count">{totalActiveReports}</span>
        </button>
        <button className="btn btn--primary" type="button" onClick={openSendPhoto}>
          <span>Send a photo</span>
          <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
            <line className="m-arrow__stem" x1="1" y1="6" x2="8" y2="6" />
            <polyline className="m-arrow__head" points="5 2 9 6 5 10" />
          </svg>
        </button>
      </div>

      {/* Unified Slide-Over Drawer ("Slider") */}
      <SliderDrawer
        open={sliderOpen}
        wide={isWideSlider}
        eyebrow={drawerHeader.eyebrow}
        title={drawerHeader.title}
        subtitle={drawerHeader.subtitle}
        onBack={drawerHeader.onBack}
        onClose={() => setSliderOpen(false)}
      >
        {sliderMode === 'browse' && (
          <BarangayPanel
            selectedBarangay={selectedBarangay}
            activeTab={activeTab}
            showResolved={showResolved}
            reports={reports}
            sightings={sightings}
            loading={loadingPanel}
            onClearBarangay={() => setSelectedBarangay(null)}
            onChangeTab={setActiveTab}
            onToggleResolved={setShowResolved}
            onOpenReportView={() => setSliderMode('report')}
            onOpenSearchView={() => {
              setSearchStep('upload');
              setSliderMode('search');
            }}
            onSelectReport={(id) => {
              setDetailReportId(id);
              setSliderMode('detail');
            }}
          />
        )}

        {sliderMode === 'detail' && detailReportId && (
          <ReportDetailView
            reportId={detailReportId}
            onResolved={async () => {
              await Promise.all([refreshCounts(), refreshPanel()]);
            }}
            onDone={() => setSliderMode('browse')}
          />
        )}

        {sliderMode === 'report' && (
          <ReportView
            barangays={barangayNames}
            defaultBarangay={selectedBarangay ?? barangayNames[0] ?? ''}
            samples={samples}
            modelMeta={modelMeta}
            onCancel={() => setSliderMode('browse')}
            onCreated={async (barangay) => {
              setActiveTab('reports');
              setSelectedBarangay(barangay);
              setSliderMode('browse');
              await Promise.all([refreshCounts(), refreshPanel()]);
            }}
          />
        )}

        {sliderMode === 'search' && (
          <SearchView
            barangays={barangayNames}
            defaultBarangay={selectedBarangay ?? barangayNames[0] ?? ''}
            samples={samples}
            modelMeta={modelMeta}
            onStepChange={setSearchStep}
            onLeadSaved={async () => {
              await refreshPanel();
            }}
            onSightingSaved={async (barangay) => {
              setActiveTab('sightings');
              setSelectedBarangay(barangay);
              setSliderMode('browse');
              await Promise.all([refreshCounts(), refreshPanel()]);
            }}
          />
        )}
      </SliderDrawer>
    </div>
  );
};
