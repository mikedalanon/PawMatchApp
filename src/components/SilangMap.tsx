import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BarangayCounts, BarangayFeature, BarangayProperties, ModelMeta } from '../types';

interface SilangMapProps {
  features: BarangayFeature[];
  counts: BarangayCounts;
  selectedBarangay: string | null;
  modelMeta: ModelMeta | null;
  onSelectBarangay: (name: string | null) => void;
}

interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const BASE_VIEWBOX: ViewBox = { x: 0, y: 0, w: 1200, h: 900 };

export const SilangMap: React.FC<SilangMapProps> = ({
  features,
  counts,
  selectedBarangay,
  modelMeta,
  onSelectBarangay,
}) => {
  const [viewBox, setViewBox] = useState<ViewBox>(BASE_VIEWBOX);
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    props: BarangayProperties;
    active: number;
    sightings: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  // Searchable barangay combobox state
  const [query, setQuery] = useState('');
  const [comboOpen, setComboOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const comboRef = useRef<HTMLDivElement | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const panState = useRef<{
    active: boolean;
    moved: boolean;
    x: number;
    y: number;
    vx: number;
    vy: number;
  }>({
    active: false,
    moved: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
  });

  useEffect(() => {
    setQuery(selectedBarangay ?? '');
  }, [selectedBarangay]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setComboOpen(false);
        setQuery(selectedBarangay ?? '');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [selectedBarangay]);

  const sortedNames = useMemo(
    () => [...features].map((f) => f.properties.name).sort((a, b) => a.localeCompare(b)),
    [features]
  );

  const filteredNames = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || (selectedBarangay && q === selectedBarangay.toLowerCase())) {
      return sortedNames;
    }
    return sortedNames.filter((name) => name.toLowerCase().includes(q));
  }, [sortedNames, query, selectedBarangay]);

  const projection = useMemo(() => {
    if (features.length === 0) return null;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    const visitRing = (ring: number[][]) => {
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    };

    for (const feat of features) {
      if (feat.geometry.type === 'Polygon') {
        (feat.geometry.coordinates as number[][][]).forEach(visitRing);
      } else {
        (feat.geometry.coordinates as number[][][][]).forEach((poly) => poly.forEach(visitRing));
      }
    }

    const avgLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const cosLat = Math.cos(avgLatRad);
    const spanX = (maxLon - minLon) * cosLat;
    const spanY = maxLat - minLat;
    const padX = 56;
    const padY = 56;
    const scale = Math.min(
      (BASE_VIEWBOX.w - padX * 2) / spanX,
      (BASE_VIEWBOX.h - padY * 2) / spanY
    );
    const offsetX = (BASE_VIEWBOX.w - spanX * scale) / 2;
    const offsetY = (BASE_VIEWBOX.h - spanY * scale) / 2;

    return (lon: number, lat: number): [number, number] => [
      offsetX + (lon - minLon) * cosLat * scale,
      offsetY + (maxLat - lat) * scale,
    ];
  }, [features]);

  const projectedFeatures = useMemo(() => {
    if (!projection) return [];
    const ringToPath = (ring: number[][]) =>
      ring
        .map(([lon, lat], idx) => {
          const [x, y] = projection(lon, lat);
          return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join('') + 'Z';

    return features.map((feat) => {
      const d =
        feat.geometry.type === 'Polygon'
          ? (feat.geometry.coordinates as number[][][]).map(ringToPath).join(' ')
          : (feat.geometry.coordinates as number[][][][])
              .map((poly) => poly.map(ringToPath).join(' '))
              .join(' ');
      const [cx, cy] = projection(feat.properties.centroid[0], feat.properties.centroid[1]);
      return { feat, d, cx, cy };
    });
  }, [features, projection]);

  const zoomRatio = viewBox.w / BASE_VIEWBOX.w;
  const markerScale = Math.max(0.28, Math.min(1, zoomRatio * 1.05));

  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    setViewBox((vb) => {
      const newW = Math.max(160, Math.min(BASE_VIEWBOX.w, vb.w * factor));
      const newH = Math.max(120, Math.min(BASE_VIEWBOX.h, vb.h * factor));
      let anchorX = vb.x + vb.w / 2;
      let anchorY = vb.y + vb.h / 2;

      if (clientX !== undefined && clientY !== undefined && svgRef.current) {
        const rect = svgRef.current.getBoundingClientRect();
        const rx = (clientX - rect.left) / rect.width;
        const ry = (clientY - rect.top) / rect.height;
        anchorX = vb.x + rx * vb.w;
        anchorY = vb.y + ry * vb.h;
        const nextX = Math.max(0, Math.min(BASE_VIEWBOX.w - newW, anchorX - rx * newW));
        const nextY = Math.max(0, Math.min(BASE_VIEWBOX.h - newH, anchorY - ry * newH));
        return { x: nextX, y: nextY, w: newW, h: newH };
      }

      return {
        x: Math.max(0, Math.min(BASE_VIEWBOX.w - newW, anchorX - newW / 2)),
        y: Math.max(0, Math.min(BASE_VIEWBOX.h - newH, anchorY - newH / 2)),
        w: newW,
        h: newH,
      };
    });
  };

  const zoomToPoblacion = () => {
    if (!projection) return;
    const pob = features.filter((f) => f.properties.zone === 'Poblacion');
    if (pob.length === 0) return;
    const pts = pob.map((f) => projection(f.properties.centroid[0], f.properties.centroid[1]));
    const avgX = pts.reduce((acc, p) => acc + p[0], 0) / pts.length;
    const avgY = pts.reduce((acc, p) => acc + p[1], 0) / pts.length;
    const targetW = 300;
    const targetH = 225;
    setViewBox({
      x: Math.max(0, Math.min(BASE_VIEWBOX.w - targetW, avgX - targetW / 2)),
      y: Math.max(0, Math.min(BASE_VIEWBOX.h - targetH, avgY - targetH / 2)),
      w: targetW,
      h: targetH,
    });
  };

  const commitComboSelect = (name: string | null) => {
    onSelectBarangay(name);
    setComboOpen(false);
    setQuery(name ?? '');
  };

  return (
    <>
      {/* Full-bleed interactive map */}
      <div className="map-viewport">
        <svg
          ref={svgRef}
          id="silang-map"
          className={`silang-svg ${isPanning ? 'panning' : ''}`}
          viewBox={`${viewBox.x.toFixed(1)} ${viewBox.y.toFixed(1)} ${viewBox.w.toFixed(1)} ${viewBox.h.toFixed(1)}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Interactive map of Silang, Cavite barangays"
          onWheel={(e) => {
            e.preventDefault();
            zoomAt(e.deltaY < 0 ? 0.85 : 1.18, e.clientX, e.clientY);
          }}
          onDoubleClick={(e) => {
            zoomAt(0.65, e.clientX, e.clientY);
          }}
          onMouseDown={(e) => {
            panState.current = {
              active: true,
              moved: false,
              x: e.clientX,
              y: e.clientY,
              vx: viewBox.x,
              vy: viewBox.y,
            };
            setIsPanning(true);
          }}
          onMouseMove={(e) => {
            if (!panState.current.active || !svgRef.current) return;
            const dx = e.clientX - panState.current.x;
            const dy = e.clientY - panState.current.y;
            if (Math.abs(dx) > 4 || Math.abs(dy) > 4) panState.current.moved = true;
            if (!panState.current.moved) return;
            const rect = svgRef.current.getBoundingClientRect();
            const scaleX = viewBox.w / rect.width;
            const scaleY = viewBox.h / rect.height;
            setViewBox((vb) => ({
              ...vb,
              x: Math.max(0, Math.min(BASE_VIEWBOX.w - vb.w, panState.current.vx - dx * scaleX)),
              y: Math.max(0, Math.min(BASE_VIEWBOX.h - vb.h, panState.current.vy - dy * scaleY)),
            }));
          }}
          onMouseUp={() => {
            panState.current.active = false;
            setIsPanning(false);
          }}
          onMouseLeave={() => {
            panState.current.active = false;
            setIsPanning(false);
            setTooltip(null);
          }}
        >
          <defs>
            <pattern id="silang-dot-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1" fill="rgba(20,20,20,0.09)" />
            </pattern>
            <filter id="landmass-shadow" x="-5%" y="-5%" width="110%" height="110%">
              <feDropShadow dx="0" dy="8" stdDeviation="12" floodColor="#141414" floodOpacity="0.09" />
            </filter>
          </defs>

          <rect
            x="0"
            y="0"
            width={BASE_VIEWBOX.w}
            height={BASE_VIEWBOX.h}
            fill="url(#silang-dot-grid)"
          />

          <g filter="url(#landmass-shadow)">
            {projectedFeatures.map(({ feat, d }) => {
              const p = feat.properties;
              const c = counts[p.name] ?? { activeReportsCount: 0, sightingsCount: 0 };
              const classes = ['bgy-poly'];
              if (c.activeReportsCount > 0) classes.push('has-active');
              else if (c.sightingsCount > 0) classes.push('has-sightings');
              if (selectedBarangay === p.name) classes.push('selected');

              return (
                <path
                  key={p.id}
                  d={d}
                  className={classes.join(' ')}
                  onClick={() => {
                    if (!panState.current.moved) onSelectBarangay(p.name);
                  }}
                  onMouseMove={(e) => {
                    setTooltip({
                      x: Math.min(window.innerWidth - 220, e.clientX + 14),
                      y: Math.max(12, e.clientY - 18),
                      props: p,
                      active: c.activeReportsCount,
                      sightings: c.sightingsCount,
                    });
                  }}
                  onMouseLeave={() => setTooltip(null)}
                />
              );
            })}
          </g>

          {/* Zoom-adaptive labels when zoomed in */}
          {zoomRatio <= 0.58 && (
            <g>
              {projectedFeatures.map(({ feat, cx, cy }) => {
                const p = feat.properties;
                const c = counts[p.name] ?? { activeReportsCount: 0, sightingsCount: 0 };
                if (c.activeReportsCount + c.sightingsCount > 0) return null;
                return (
                  <text
                    key={`${p.id}-lbl`}
                    x={cx}
                    y={cy}
                    className="bgy-label"
                    style={{ fontSize: `${(10 * markerScale).toFixed(1)}px` }}
                  >
                    {p.name.replace(' (Poblacion)', '')}
                  </text>
                );
              })}
            </g>
          )}

          {/* Active & sighting count badges */}
          <g>
            {projectedFeatures.map(({ feat, cx, cy }) => {
              const p = feat.properties;
              const c = counts[p.name] ?? { activeReportsCount: 0, sightingsCount: 0 };
              const total = c.activeReportsCount + c.sightingsCount;
              if (total === 0) return null;
              return (
                <g
                  key={`${p.id}-badge`}
                  className="bgy-badge-group"
                  transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${markerScale.toFixed(3)})`}
                >
                  <circle
                    cx={0}
                    cy={0}
                    r={8}
                    className={
                      c.activeReportsCount > 0 ? 'bgy-badge-circle' : 'bgy-badge-circle sighting-only'
                    }
                  />
                  <text x={0} y={0} className="bgy-badge-text">
                    {total}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {tooltip && (
          <div className="map-tooltip" style={{ left: tooltip.x, top: tooltip.y }} role="status">
            <div>
              <strong>{tooltip.props.name}</strong> · {tooltip.props.zone}
            </div>
            <div className="map-tooltip__meta">
              {tooltip.active} active · {tooltip.sightings} sighting
              {tooltip.sightings === 1 ? '' : 's'}
            </div>
          </div>
        )}
      </div>

      {/* Floating top-left brand + searchable barangay combobox */}
      <div className="float-top-left">
        <div className="brand-chip">
          <svg
            className="brand-mark"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="7" cy="8" r="2" />
            <circle cx="17" cy="8" r="2" />
            <circle cx="12" cy="6" r="2" />
            <path d="M7.5 16.5c0-2.5 2-4.5 4.5-4.5s4.5 2 4.5 4.5c0 1.4-1.1 2.5-2.5 2.5h-4c-1.4 0-2.5-1.1-2.5-2.5z" />
          </svg>
          <span className="brand-name">PawMatch</span>
          <span className="brand-tag">Silang · 64</span>
        </div>

        <div className="combo-wrap" ref={comboRef}>
          <div className="combo-input-row">
            <svg
              className="combo-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <label htmlFor="barangay-combobox" className="sr-only">
              Search Silang barangays
            </label>
            <input
              id="barangay-combobox"
              className="combo-input"
              type="text"
              role="combobox"
              aria-expanded={comboOpen}
              aria-controls="barangay-listbox"
              placeholder="Search 64 barangays..."
              value={query}
              onFocus={() => {
                setComboOpen(true);
                setHighlightIdx(0);
              }}
              onChange={(e) => {
                setQuery(e.target.value);
                setComboOpen(true);
                setHighlightIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setComboOpen(true);
                  setHighlightIdx((i) => Math.min(filteredNames.length, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter' && comboOpen) {
                  e.preventDefault();
                  if (highlightIdx === 0 && !query.trim()) {
                    commitComboSelect(null);
                  } else {
                    const target = filteredNames[Math.max(0, highlightIdx - (query.trim() ? 0 : 1))];
                    if (target) commitComboSelect(target);
                  }
                } else if (e.key === 'Escape') {
                  setComboOpen(false);
                  setQuery(selectedBarangay ?? '');
                }
              }}
            />
            {(query || selectedBarangay) && (
              <button
                type="button"
                className="combo-clear"
                aria-label="Clear barangay filter"
                onClick={() => commitComboSelect(null)}
              >
                &times;
              </button>
            )}
          </div>

          {comboOpen && (
            <ul id="barangay-listbox" className="combo-list" role="listbox">
              <li
                role="option"
                aria-selected={selectedBarangay === null}
                className={`combo-option ${selectedBarangay === null ? 'selected' : ''}`}
                onClick={() => commitComboSelect(null)}
              >
                <span>All of Silang</span>
                <span className="combo-option__counts">64</span>
              </li>
              {filteredNames.map((name) => {
                const c = counts[name] ?? { activeReportsCount: 0, sightingsCount: 0 };
                const total = c.activeReportsCount + c.sightingsCount;
                return (
                  <li
                    key={name}
                    role="option"
                    aria-selected={selectedBarangay === name}
                    className={`combo-option ${selectedBarangay === name ? 'selected' : ''}`}
                    onClick={() => commitComboSelect(name)}
                  >
                    <span>{name}</span>
                    {total > 0 && (
                      <span className="combo-option__counts">
                        {c.activeReportsCount}/{c.sightingsCount}
                      </span>
                    )}
                  </li>
                );
              })}
              {filteredNames.length === 0 && (
                <li className="combo-option" style={{ cursor: 'default', color: 'var(--p-muted)' }}>
                  No matching barangay
                </li>
              )}
            </ul>
          )}
        </div>
      </div>

      {/* Floating bottom-left zoom controls + ONNX status chip */}
      <div className="float-bottom-left">
        <div className="zoom-bar" role="group" aria-label="Map zoom controls">
          <button
            className="zoom-btn"
            type="button"
            aria-label="Zoom in"
            onClick={() => zoomAt(0.75)}
          >
            +
          </button>
          <button
            className="zoom-btn"
            type="button"
            aria-label="Zoom out"
            onClick={() => zoomAt(1.33)}
          >
            −
          </button>
          <span className="zoom-divider" aria-hidden="true" />
          <button className="zoom-btn" type="button" onClick={zoomToPoblacion}>
            Poblacion
          </button>
          <button className="zoom-btn" type="button" onClick={() => setViewBox(BASE_VIEWBOX)}>
            Reset
          </button>
        </div>

        <div
          className="model-chip"
          title={modelMeta ? `Model: ${modelMeta.model_signature}` : 'Loading ONNX model'}
        >
          <span className="model-dot" aria-hidden="true" />
          <span>{modelMeta ? `${modelMeta.embedding_dim}-d ONNX` : 'Loading ONNX'}</span>
        </div>
      </div>
    </>
  );
};
