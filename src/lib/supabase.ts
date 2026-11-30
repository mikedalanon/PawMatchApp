import { createClient } from '@supabase/supabase-js';
import type { BarangayCounts, LostDogReport, MatchLead, Sighting } from '../types';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY in environment.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseKey);

const BUCKET = 'pawmatch-photos';

export async function uploadCroppedPhoto(
  folder: 'reports' | 'queries' | 'sightings',
  blob: Blob
): Promise<string> {
  const filename = `${folder}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(filename, blob, {
    contentType: 'image/jpeg',
    upsert: false,
  });
  if (error) {
    throw new Error(`Photo upload failed: ${error.message}`);
  }
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(filename);
  return data.publicUrl;
}

export async function listReports(
  barangay: string | null,
  includeResolved: boolean
): Promise<LostDogReport[]> {
  let query = supabase
    .from('lost_dog_reports')
    .select('*, match_leads(count)')
    .order('created_at', { ascending: false });

  if (!includeResolved) {
    query = query.eq('status', 'active');
  }
  if (barangay) {
    query = query.eq('barangay', barangay);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to load Lost Dog Reports: ${error.message}`);
  }

  return (data ?? []).map((row: Record<string, unknown>) => {
    const leadsRel = row.match_leads as Array<{ count: number }> | undefined;
    const leadCount = leadsRel && leadsRel[0] ? Number(leadsRel[0].count) : 0;
    const { match_leads: _ignored, ...rest } = row;
    return {
      ...(rest as unknown as LostDogReport),
      match_lead_count: leadCount,
    };
  });
}

export async function listActiveGallery(): Promise<LostDogReport[]> {
  const { data, error } = await supabase
    .from('lost_dog_reports')
    .select('*')
    .eq('status', 'active')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to load active Reference Gallery: ${error.message}`);
  }
  return (data ?? []) as LostDogReport[];
}

export async function getReportWithLeads(
  reportId: string
): Promise<{ report: LostDogReport; leads: MatchLead[] }> {
  const [{ data: repData, error: repErr }, { data: leadData, error: leadErr }] =
    await Promise.all([
      supabase.from('lost_dog_reports').select('*').eq('id', reportId).single(),
      supabase
        .from('match_leads')
        .select('*')
        .eq('report_id', reportId)
        .order('created_at', { ascending: false }),
    ]);

  if (repErr || !repData) {
    throw new Error(repErr?.message || 'Lost Dog Report not found.');
  }
  if (leadErr) {
    throw new Error(`Failed to load Match Leads: ${leadErr.message}`);
  }

  return {
    report: repData as LostDogReport,
    leads: (leadData ?? []) as MatchLead[],
  };
}

export async function createActiveReport(input: {
  dog_name: string;
  description: string;
  barangay: string;
  last_seen_note: string;
  owner_name: string;
  owner_contact: string;
  reference_photo_url: string;
  embedding: number[];
  model_signature: string;
}): Promise<{ report: LostDogReport; ownerPin: string }> {
  const { data, error } = await supabase.rpc('create_lost_dog_report_with_pin', {
    p_dog_name: input.dog_name,
    p_description: input.description,
    p_barangay: input.barangay,
    p_last_seen_note: input.last_seen_note,
    p_owner_name: input.owner_name,
    p_owner_contact: input.owner_contact,
    p_reference_photo_url: input.reference_photo_url,
    p_embedding: input.embedding,
    p_model_signature: input.model_signature,
  });

  if (error || !data) {
    throw new Error(error?.message || 'Failed to publish Lost Dog Report.');
  }

  const payload = data as { report?: LostDogReport; owner_pin?: string };
  if (!payload.report || !payload.owner_pin) {
    throw new Error('Unexpected response when generating owner PIN.');
  }

  return {
    report: payload.report,
    ownerPin: payload.owner_pin,
  };
}

export async function resolveReport(reportId: string, pin: string): Promise<LostDogReport> {
  const { data, error } = await supabase.rpc('resolve_lost_dog_report', {
    p_report_id: reportId,
    p_pin: pin,
  });

  if (error) {
    throw new Error(error.message || 'Failed to mark report as reunited.');
  }

  const payload = data as { ok?: boolean; error?: string; report?: LostDogReport } | null;
  if (!payload?.ok || !payload.report) {
    throw new Error(payload?.error || 'Failed to mark report as reunited.');
  }
  return payload.report;
}

export async function deleteReport(reportId: string, pin: string): Promise<void> {
  const { data, error } = await supabase.rpc('remove_lost_dog_report', {
    p_report_id: reportId,
    p_pin: pin,
  });

  if (error) {
    throw new Error(error.message || 'Failed to delete report.');
  }

  const payload = data as { ok?: boolean; error?: string } | null;
  if (!payload?.ok) {
    throw new Error(payload?.error || 'Failed to delete report.');
  }
}

export async function createMatchLead(input: {
  report_id: string;
  spotted_barangay: string;
  query_photo_url: string;
  note: string;
  finder_name: string;
  finder_contact: string;
  similarity_score: number | null;
}): Promise<MatchLead> {
  const { data, error } = await supabase
    .from('match_leads')
    .insert(input)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to attach Match Lead.');
  }
  return data as MatchLead;
}

export async function listSightings(barangay: string | null): Promise<Sighting[]> {
  let query = supabase
    .from('sightings')
    .select('*')
    .order('created_at', { ascending: false });

  if (barangay) {
    query = query.eq('barangay', barangay);
  }
  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to load Sightings: ${error.message}`);
  }
  return (data ?? []) as Sighting[];
}

export async function createSighting(input: {
  barangay: string;
  photo_url: string;
  note: string;
  finder_name: string;
  finder_contact: string;
}): Promise<Sighting> {
  const { data, error } = await supabase
    .from('sightings')
    .insert(input)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to save Sighting.');
  }
  return data as Sighting;
}

export async function getBarangayCounts(): Promise<BarangayCounts> {
  const [{ data: activeRows, error: repErr }, { data: sightRows, error: sightErr }] =
    await Promise.all([
      supabase.from('lost_dog_reports').select('barangay').eq('status', 'active'),
      supabase.from('sightings').select('barangay'),
    ]);

  if (repErr) throw new Error(repErr.message);
  if (sightErr) throw new Error(sightErr.message);

  const counts: BarangayCounts = {};
  for (const row of activeRows ?? []) {
    const brgy = String(row.barangay);
    if (!counts[brgy]) counts[brgy] = { activeReportsCount: 0, sightingsCount: 0 };
    counts[brgy].activeReportsCount += 1;
  }
  for (const row of sightRows ?? []) {
    const brgy = String(row.barangay);
    if (!counts[brgy]) counts[brgy] = { activeReportsCount: 0, sightingsCount: 0 };
    counts[brgy].sightingsCount += 1;
  }
  return counts;
}
