export const CATEGORY_NAMES = [
  'Hot coffee', 'Iced coffee', 'Milk based coffee', 'Specialty coffee',
  'Tea and chai', 'Sandwiches', 'Burgers', 'Wraps and paninis', 'Pasta',
  'Breakfast', 'Desserts and bakery', 'Cold drinks and shakes', 'Sides',
];

export const ORDER_STAGES = ['Received', 'Preparing', 'Ready', 'Served'];

export function localDateString(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export const ROLE_LABELS = {
  owner: 'Owner', manager: 'Manager', cashier: 'Cashier', kitchen: 'Kitchen',
  Owner: 'Owner', Manager: 'Manager', Cashier: 'Cashier', Kitchen: 'Kitchen',
};

export const CUSTOMER_STATUSES = ['Received', 'Preparing', 'Ready', 'Served'];

export function money(amount) {
  const value = Number(amount || 0);
  return `Rs ${value.toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
}

export function idOf(value) {
  return String(value?._id || value?.id || '');
}

export function categoryName(category) {
  if (typeof category === 'string') return category;
  return category?.name || category?.title || '';
}

export function statusLabel(value) {
  const raw = String(value || 'Received').toLowerCase().replaceAll('_', ' ');
  return raw.replace(/\b\w/g, (letter) => letter.toUpperCase());
}
