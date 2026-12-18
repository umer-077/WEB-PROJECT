import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminClient } from '@/lib/supabase/admin';

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const token = z.string().regex(/^[a-f0-9]{64}$/).safeParse(request.nextUrl.searchParams.get('token'));
    if (!z.string().uuid().safeParse(id).success || !token.success) return NextResponse.json({ error: 'Order link is invalid.' }, { status: 400 });
    const db = getAdminClient();
    const { data: order, error } = await db.from('orders').select('id,order_number,status,total,created_at,updated_at').eq('id', id).maybeSingle();
    if (error) throw error;
    const { data: secret, error: secretError } = await db.from('orders').select('access_token_hash').eq('id', id).maybeSingle();
    if (secretError) throw secretError;
    if (!order || !secret) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    const expected = Buffer.from(secret.access_token_hash, 'hex');
    const actual = Buffer.from(createHash('sha256').update(token.data).digest('hex'), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return NextResponse.json({ error: 'Order link is invalid.' }, { status: 403 });
    return NextResponse.json({ order });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Order status is unavailable.';
    return NextResponse.json({ error: message }, { status: message.includes('not configured') ? 503 : 500 });
  }
}
