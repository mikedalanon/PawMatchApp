export type ReportStatus = 'active' | 'resolved';

export type SimilarityBand = 'high' | 'moderate' | 'low';

export interface QualityWarning {
  code: 'dim' | 'overexposed' | 'blurry';
  message: string;
}

export interface LostDogReport {
  id: string;
  status: ReportStatus;
  dog_name: string;
  description: string;
  barangay: string;
  last_seen_note: string;
  owner_name: string;
  owner_contact: string;
  reference_photo_url: string;
  embedding: number[];
  model_signature: string;
  created_at: string;
  resolved_at: string | null;
  match_lead_count?: number;
}

export interface MatchLead {
  id: string;
  report_id: string;
  spotted_barangay: string;
  query_photo_url: string;
  note: string;
  finder_name: string;
  finder_contact: string;
  similarity_score: number | null;
  created_at: string;
}

export interface Sighting {
  id: string;
  barangay: string;
  photo_url: string;
  note: string;
  finder_name: string;
  finder_contact: string;
  created_at: string;
}

export interface CandidateMatch {
  rank: number;
  similarity: number;
  similarityBand: SimilarityBand;
  sameBarangay: boolean;
  report: LostDogReport;
}

export interface SearchResult {
  queryPreviewUrl: string;
  queryBlob: Blob;
  spottedBarangay: string;
  warnings: QualityWarning[];
  activeGalleryCount: number;
  lowSimilarityThreshold: number;
  lowSimilarityWarning: boolean;
  topSimilarity: number | null;
  shortlist: CandidateMatch[];
}

export interface ModelMeta {
  mode: string;
  embedding_dim: number;
  model_signature: string;
  onnx_path: string;
  onnx_size_bytes: number;
  checkpoint_epoch: number | null;
  val_top5_rate: number | null;
  low_similarity_threshold: number;
  high_similarity_threshold: number;
  blur_laplacian_threshold: number;
  dim_brightness_threshold: number;
  overexposed_brightness_threshold: number;
}

export interface BarangayProperties {
  id: string;
  name: string;
  psgc: string;
  zone: string;
  centroid: [number, number];
}

export interface BarangayFeature {
  type: 'Feature';
  properties: BarangayProperties;
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
}

export interface SilangGeoJson {
  type: 'FeatureCollection';
  metadata: {
    municipality: string;
    psgc: string;
    barangay_count: number;
    source: string;
  };
  features: BarangayFeature[];
}

export interface SampleQueryItem {
  filename: string;
  label: string;
  description: string;
  url: string;
}

export interface BarangayCounts {
  [barangay: string]: {
    activeReportsCount: number;
    sightingsCount: number;
  };
}
