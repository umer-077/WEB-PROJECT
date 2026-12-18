import { createHash, randomBytes, randomInt } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminClient } from '@/lib/supabase/admin';

const lineSchema = z.object({
  id: z.string().uuid(), quantity: z.number().int().min(1).max(30),
  size: z.enum(['Regular','Large']), milk: z.enum(['Regular','Oat','Almond','Soy']),
  extraShot: z.boolean(), syrup: z.enum(['None','Vanilla','Caramel','Hazelnut']),
  addOn: z.enum(['None','Cheese','Extra sauce']), itemNote: z.string().trim().max(160).default(''),
});
const orderSchema = z.object({
  customerName: z.string().trim().min(2).max(70),
  phone: z.string().trim().min(7).max(24).regex(/^[+()\d\s-]+$/, 'Enter a valid phone number.'),
  tableNumber: z.number().int().positive().nullable(),
  paymentMethod: z.enum(['pay_at_counter','online_placeholder']),
  orderNote: z.string().trim().max(300).default(''),
  items: z.array(lineSchema).min(1).max(40),
});
const additions: Record<string, number> = { 'size:Large':150, 'milk:Oat':100, 'milk:Almond':100, 'milk:Soy':80, 'extraShot:true':150, 'syrup:Vanilla':80, 'syrup:Caramel':80, 'syrup:Hazelnut':80, 'addOn:Cheese':120, 'addOn:Extra sauce':50 };

export async function POST(request: NextRequest) {
  try {
    const parsed = orderSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check your order details.' }, { status: 400 });
    const input = parsed.data;
    const db = getAdminClient();
    const ids = [...new Set(input.items.map((item) => item.id))];
    const { data: menu, error: menuError } = await db.from('menu_items').select('id,name,base_price,is_available,is_active').in('id', ids);
    if (menuError) throw menuError;
    const menuById = new Map((menu ?? []).map((item) => [item.id, item]));
    if (menuById.size !== ids.length) return NextResponse.json({ error: 'One or more menu items are no longer available.' }, { status: 409 });
    let tableId: string | null = null;
    if (input.tableNumber !== null) {
      const { data: table, error } = await db.from('cafe_tables').select('id').eq('table_number', input.tableNumber).eq('is_active', true).maybeSingle();
      if (error) throw error;
      if (!table) return NextResponse.json({ error: 'That table number is not valid. Please ask a team member for help.' }, { status: 400 });
      tableId = table.id;
    }
    const itemRows = input.items.map((line) => {
      const item = menuById.get(line.id)!;
      if (!item.is_active || !item.is_available) throw new Error(`${item.name} just sold out. Remove it and try again.`);
      const selected = { size: line.size, milk: line.milk, extraShot: line.extraShot, syrup: line.syrup, addOn: line.addOn };
      const optionPrice = Object.entries(selected).reduce((sum, [key, value]) => sum + (additions[`${key}:${value}`] ?? 0), 0);
      const unitPrice = Number(item.base_price) + optionPrice;
      return { menu_item_id: item.id, item_name: item.name, quantity: line.quantity, unit_price: unitPrice, line_total: unitPrice * line.quantity, selected_options: selected, item_note: line.itemNote };
    });
    const subtotal = itemRows.reduce((sum, row) => sum + row.line_total, 0);
    const { data: settings } = await db.from('cafe_settings').select('tax_percent').eq('id', 1).maybeSingle();
    const taxAmount = Math.round(subtotal * Number(settings?.tax_percent ?? 0) / 100);
    const orderNumber = `BH-${new Date().toISOString().slice(2,10).replaceAll('-','')}-${randomInt(1000,9999)}`;
    const accessToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(accessToken).digest('hex');
    const { data: customer, error: customerError } = await db.from('customers').upsert({ name: input.customerName, phone: input.phone }, { onConflict: 'phone' }).select('id').single();
    if (customerError) throw customerError;
    const { data: order, error: orderError } = await db.from('orders').insert({
      order_number: orderNumber, customer_id: customer.id, table_id: tableId,
      customer_name: input.customerName, customer_phone: input.phone,
      order_type: tableId ? 'table' : 'walk_in', status: 'received', payment_method: input.paymentMethod,
      subtotal, tax_amount: taxAmount, total: subtotal + taxAmount, order_note: input.orderNote, access_token_hash: tokenHash,
    }).select('id').single();
    if (orderError) throw orderError;
    const { error: linesError } = await db.from('order_items').insert(itemRows.map((row) => ({ ...row, order_id: order.id })));
    if (linesError) {
      await db.from('orders').delete().eq('id', order.id);
      throw linesError;
    }
    return NextResponse.json({ id: order.id, orderNumber, accessToken, total: subtotal + taxAmount }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'We could not place your order. Please try again.';
    const status = message.includes('not configured') ? 503 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
