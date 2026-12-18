import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminClient } from '@/lib/supabase/admin';

const schema = z.object({ tableNumber: z.number().int().positive(), requestType: z.enum(['waiter','bill']) });
export async function POST(request: NextRequest) {
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: 'Choose a valid table and request.' }, { status: 400 });
    const db = getAdminClient();
    const { data: table, error: tableError } = await db.from('cafe_tables').select('id').eq('table_number', parsed.data.tableNumber).eq('is_active', true).maybeSingle();
    if (tableError) throw tableError;
    if (!table) return NextResponse.json({ error: 'Table not found.' }, { status: 404 });
    const { error } = await db.from('service_requests').insert({ table_id: table.id, request_type: parsed.data.requestType });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Request could not be sent.';
    return NextResponse.json({ error: message }, { status: message.includes('not configured') ? 503 : 400 });
  }
}
