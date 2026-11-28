export const packages = [
  { name: 'Starter', setup: 2500, monthly: 250 },
  { name: 'Business', setup: 4500, monthly: 450 },
  { name: 'Infinity', setup: 7500, monthly: 750 },
];
export const extras = [
  { id: 'shop', en: 'Online store', af: 'Aanlyn winkel', price: 3500 },
  { id: 'copy', en: 'Copywriting', af: 'Kopieskryfwerk', price: 1200 },
  { id: 'brand', en: 'Brand starter kit', af: 'Handelsmerkbeginpakket', price: 1800 },
];

export function calculateQuote(plan, selected) {
  if (!Number.isInteger(plan) || !packages[plan] || !Array.isArray(selected) || selected.length > extras.length ||
      new Set(selected).size !== selected.length || selected.some(id => !extras.some(item => item.id === id))) return null;
  const { name, setup, monthly } = packages[plan];
  return { package: name, setup: setup + extras.filter(item => selected.includes(item.id)).reduce((sum, item) => sum + item.price, 0),
    monthly, extras: [...selected], currency: 'ZAR' };
}
