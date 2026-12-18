import { NextRequest, NextResponse } from 'next/server';
import { getAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const db = getAdminClient();
    const [{ data: categoryRows, error: categoryError }, { data: itemRows, error: itemError }] = await Promise.all([
      db.from('categories').select('id,name,sort_order').order('sort_order'),
      db.from('menu_items').select('id,category_id,name,description,base_price,photo_url,is_available,is_active,categories(name)').eq('is_active', true).order('name'),
    ]);
    if (categoryError || itemError) throw categoryError ?? itemError;
    const items = (itemRows ?? []).map((row: any) => ({ ...row, category_name: row.categories?.name ?? 'Menu' }));
    let table: { id: string; table_number: number; area: string } | null = null;
    let tableValid: boolean | null = null;
    const rawTable = request.nextUrl.searchParams.get('table');
    if (rawTable !== null) {
      const number = Number(rawTable);
      if (!Number.isSafeInteger(number) || number < 1) tableValid = false;
      else {
        const { data, error } = await db.from('cafe_tables').select('id,table_number,area').eq('table_number', number).eq('is_active', true).maybeSingle();
        if (error) throw error;
        table = data;
        tableValid = Boolean(data);
      }
    }
    return NextResponse.json({ categories: categoryRows ?? [], items, table, tableValid });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Menu could not be loaded.';
    const status = message.includes('not configured') ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
