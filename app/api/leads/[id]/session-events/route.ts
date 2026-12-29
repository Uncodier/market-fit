import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSiteAccess } from '@/lib/auth/api-site-access';

const date = z.union([z.string().date(), z.string().datetime({ offset: true })]);
const querySchema = z.object({
  leadId: z.string().uuid(), siteId: z.string().uuid(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  eventType: z.string().trim().min(1).max(100).optional(),
  startDate: date.optional(), endDate: date.optional(),
}).refine(q => !q.startDate || !q.endDate || Date.parse(q.startDate) <= Date.parse(q.endDate));

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsed = querySchema.safeParse({ ...Object.fromEntries(new URL(request.url).searchParams), leadId: (await params).id });
  if (!parsed.success) return NextResponse.json({ error: 'Invalid lead or filters' }, { status: 400 });
  const { leadId, siteId, page, pageSize, eventType, startDate, endDate } = parsed.data;
  try {
    const access = await requireSiteAccess(request, siteId);
    if (access.error) return access.error;
    const lead = await access.supabase.from('leads').select('id').eq('site_id', siteId).eq('id', leadId).maybeSingle();
    if (lead.error || !lead.data) return NextResponse.json({ error: 'Lead unavailable' }, { status: 404 });
    const { data, error } = await access.supabase.rpc('lead_digital_behavior', {
      p_site: siteId, p_lead: leadId, p_page: page, p_size: pageSize,
      p_event: eventType === 'all' ? null : eventType ?? null,
      p_start: startDate ?? null, p_end: endDate ?? null,
    });
    if (error || !data) return NextResponse.json({ error: 'Session events unavailable' }, {
      status: error?.code === '42501' ? 403 : 503,
    });
    return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Session events unavailable' }, { status: 500 });
  }
}