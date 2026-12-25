export const defaultMenuOptions = Object.freeze({
  sizes: Object.freeze([{ name: 'Regular', priceDelta: 0 }, { name: 'Large', priceDelta: 150 }]),
  milks: Object.freeze([{ name: 'Regular', priceDelta: 0 }, { name: 'Oat', priceDelta: 100 }, { name: 'Almond', priceDelta: 100 }, { name: 'Soy', priceDelta: 80 }]),
  syrups: Object.freeze([{ name: 'None', price: 0 }, { name: 'Vanilla', price: 80 }, { name: 'Caramel', price: 80 }, { name: 'Hazelnut', price: 80 }]),
  addOns: Object.freeze([{ name: 'None', price: 0 }, { name: 'Cheese', price: 120 }, { name: 'Extra sauce', price: 50 }]),
  extraShotPrice: 150,
});

export function cloneDefaultMenuOptions() {
  return {
    sizes: defaultMenuOptions.sizes.map(option => ({ ...option })),
    milks: defaultMenuOptions.milks.map(option => ({ ...option })),
    syrups: defaultMenuOptions.syrups.map(option => ({ ...option })),
    addOns: defaultMenuOptions.addOns.map(option => ({ ...option })),
    extraShotPrice: defaultMenuOptions.extraShotPrice,
  };
}

const coffeeCategories = new Set(['hot-coffee', 'iced-coffee', 'milk-based-coffee', 'specialty-coffee']);
const beverageCategories = new Set([...coffeeCategories, 'tea-and-chai', 'coolers-and-shakes', 'cold-drinks-and-shakes']);
const addOnCategories = new Set([
  'ramen-and-asian',
  'sandwiches-and-burgers',
  'breakfast-and-sides',
  'sandwiches',
  'burgers',
  'wraps-and-paninis',
  'pasta',
  'breakfast',
  'sides',
]);

export function menuOptionsForCategory(slug) {
  const options = cloneDefaultMenuOptions();
  if (!beverageCategories.has(slug)) options.sizes = [];
  if (!coffeeCategories.has(slug) && slug !== 'tea-and-chai') options.milks = [];
  if (!coffeeCategories.has(slug)) {
    options.syrups = [];
    options.extraShotPrice = null;
  }
  if (!addOnCategories.has(slug)) options.addOns = [];
  return options;
}
