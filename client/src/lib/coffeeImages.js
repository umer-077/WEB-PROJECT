export const HERO_PHOTO = '/images/hero-bar.jpg';
export const LAUNCH_ICED_LATTE_PHOTO = '/images/card-iced-latte.jpg';

const NAME_PHOTO_RULES = [
  [/tonkotsu\s*ramen/i, 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=900&q=80'],
  [/miso\s*ramen|ramen|noodle/i, 'https://images.unsplash.com/photo-1557872943-16a5ac26437e?auto=format&fit=crop&w=900&q=80'],
  [/dim\s*sum/i, 'https://images.unsplash.com/photo-1563245372-f21724e3856d?auto=format&fit=crop&w=900&q=80'],
  [/dumpling|gyoza/i, 'https://images.unsplash.com/photo-1496116218417-1a781b1c416c?auto=format&fit=crop&w=900&q=80'],
  [/sushi/i, 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?auto=format&fit=crop&w=900&q=80'],
  [/fried\s*rice/i, 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=900&q=80'],
  [/kashmiri|pink\s*tea/i, 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=900&q=80'],
  [/masala\s*chai/i, 'https://images.unsplash.com/photo-1561336313-0bd5e0b27ec8?auto=format&fit=crop&w=900&q=80'],
  [/chai|tea/i, 'https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=900&q=80'],
  [/matcha|green\s*tea/i, 'https://images.unsplash.com/photo-1515823064-d6e0c04616a7?auto=format&fit=crop&w=900&q=80'],
  [/crispy\s*chicken\s*burger|zinger/i, 'https://images.unsplash.com/photo-1606755962773-d324e0a13086?auto=format&fit=crop&w=900&q=80'],
  [/burger|smash/i, 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80'],
  [/panini|wrap/i, 'https://images.unsplash.com/photo-1509722747041-616f39b57569?auto=format&fit=crop&w=900&q=80'],
  [/sandwich|club/i, 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=900&q=80'],
  [/pasta|alfredo|penne|lasagna|spaghetti/i, 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?auto=format&fit=crop&w=900&q=80'],
  [/avocado|egg\s*toast|omelette|shakshuka|paratha/i, 'https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=900&q=80'],
  [/pancake|french\s*toast|waffle/i, 'https://images.unsplash.com/photo-1567620905732-2d1ec7ab7445?auto=format&fit=crop&w=900&q=80'],
  [/fries|nuggets|rings|mozzarella/i, 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=900&q=80'],
  [/garlic\s*bread|salad|coleslaw/i, 'https://images.unsplash.com/photo-1619535860434-ba1d8fa12536?auto=format&fit=crop&w=900&q=80'],
  [/butter\s*croissant/i, '/images/hero-croissants.jpg'],
  [/croissant|danish|muffin/i, 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=900&q=80'],
  [/cinnamon\s*roll|swirl/i, 'https://images.unsplash.com/photo-1509365465985-25d11c17e812?auto=format&fit=crop&w=900&q=80'],
  [/cheesecake/i, 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=900&q=80'],
  [/brownie|cake|pastry|cookie/i, 'https://images.unsplash.com/photo-1564355808539-22fda35bed7e?auto=format&fit=crop&w=900&q=80'],
  [/oreo/i, 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=900&q=80'],
  [/milkshake|shake|smoothie|lassi/i, 'https://images.unsplash.com/photo-1568901839119-631418a3910d?auto=format&fit=crop&w=900&q=80'],
  [/lemonade|orange\s*juice/i, 'https://images.unsplash.com/photo-1621263764928-df1444c5e859?auto=format&fit=crop&w=900&q=80'],
  [/mint\s*margarita|cooler|mojito|lime/i, 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=900&q=80'],
  [/iced\s*spanish\s*latte/i, '/images/launch-iced-latte.jpg'],
  [/cold\s*brew/i, '/images/hero-table.jpg'],
  [/iced\s*latte|iced\s*coffee/i, '/images/card-iced-latte.jpg'],
  [/vienna|affogato/i, '/images/card-vienna.jpg'],
  [/irish\s*coffee|signature\s*mocha|cafe\s*mocha|white\s*chocolate\s*mocha|iced\s*mocha/i, '/images/card-irish.jpg'],
  [/macchiato|caramel|cappuccino/i, '/images/card-macchiato.jpg'],
  [/flat\s*white|cortado|pistachio/i, '/images/card-flat-white.jpg'],
  [/lungo|pour\s*over|filter\s*coffee|french\s*press/i, '/images/hero-table.jpg'],
  [/americano|decaf/i, '/images/card-americano.jpg'],
  [/espresso/i, '/images/card-espresso.jpg'],
  [/latte|cafe\s*au\s*lait/i, '/images/card-house-latte.jpg'],
];

const CATEGORY_PHOTO_FALLBACKS = [
  [/ramen|asian/i, 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=900&q=80'],
  [/tea|chai/i, 'https://images.unsplash.com/photo-1571934811356-5cc061b6821f?auto=format&fit=crop&w=900&q=80'],
  [/sandwich|burger|wrap|panini/i, 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80'],
  [/pasta/i, 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?auto=format&fit=crop&w=900&q=80'],
  [/breakfast|side/i, 'https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=900&q=80'],
  [/bakery|dessert/i, '/images/hero-croissants.jpg'],
  [/cooler|shake|cold\s*drink/i, 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=900&q=80'],
  [/iced\s*coffee/i, '/images/card-iced-latte.jpg'],
  [/milk[-\s]*based\s*coffee/i, '/images/card-house-latte.jpg'],
  [/hot\s*coffee|classic\s*coffee/i, '/images/card-espresso.jpg'],
  [/specialty\s*coffee/i, '/images/card-irish.jpg'],
  [/sweet\s*coffee/i, '/images/card-vienna.jpg'],
];

export function matchReferenceCoffeePhoto(name = '', category = '') {
  const itemText = String(name || '');
  for (const [pattern, path] of NAME_PHOTO_RULES) {
    if (pattern.test(itemText)) return path;
  }
  const catText = String(category || '');
  for (const [pattern, path] of CATEGORY_PHOTO_FALLBACKS) {
    if (pattern.test(catText)) return path;
  }
  return '/images/card-house-latte.jpg';
}

export function resolveMenuPhoto(item, category = '') {
  const explicit = item?.imageUrl || item?.image || item?.photo || '';
  if (explicit && (explicit.startsWith('/images/') || explicit.startsWith('https://'))) return explicit;
  return matchReferenceCoffeePhoto(item?.name, category || item?.categoryName || '');
}

export function resolveFavoritePhoto(favoriteName = '') {
  return matchReferenceCoffeePhoto(favoriteName, '');
}
