export type Category = { id: string; name: string; sort_order: number };
export type MenuItem = {
  id: string;
  category_id: string;
  category_name: string;
  name: string;
  description: string;
  base_price: number;
  photo_url: string | null;
  is_available: boolean;
  is_active: boolean;
};
export type CartLine = {
  key: string;
  item: MenuItem;
  quantity: number;
  size: 'Regular' | 'Large';
  milk: 'Regular' | 'Oat' | 'Almond' | 'Soy';
  extraShot: boolean;
  syrup: 'None' | 'Vanilla' | 'Caramel' | 'Hazelnut';
  addOn: 'None' | 'Cheese' | 'Extra sauce';
  itemNote: string;
  unitPrice: number;
};
export type OrderStatus = 'received' | 'preparing' | 'ready' | 'served' | 'cancelled';
export const STATUS_LABELS: Record<OrderStatus, string> = {
  received: 'Received', preparing: 'Preparing', ready: 'Ready', served: 'Served', cancelled: 'Cancelled',
};
