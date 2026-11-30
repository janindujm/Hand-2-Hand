// Shared by the frontend (src/config.js) and the Lambda API, so both always agree on valid items.
// Display names live in the frontend locale files (item.<id>).

export const CATEGORIES = [
  { id: 'stationery', icon: '✏️' },
  { id: 'drawing', icon: '📐' },
  { id: 'calculators', icon: '🧮' },
  { id: 'laptops', icon: '💻' },
  { id: 'project', icon: '🔧' },
  { id: 'digital', icon: '📚' },
];

export const CATALOGUE = [
  { id: 'notebook', cat: 'stationery', icon: '📓' },
  { id: 'pens', cat: 'stationery', icon: '🖊️' },
  { id: 'a4paper', cat: 'stationery', icon: '📄' },
  { id: 'files', cat: 'stationery', icon: '🗂️' },
  { id: 'drawing_set', cat: 'drawing', icon: '🧰' },
  { id: 'tsquare', cat: 'drawing', icon: '📏' },
  { id: 'drawing_board', cat: 'drawing', icon: '🖼️' },
  { id: 'set_squares', cat: 'drawing', icon: '📐' },
  { id: 'sci_calc', cat: 'calculators', icon: '🧮' },
  { id: 'graph_calc', cat: 'calculators', icon: '📈' },
  { id: 'laptop', cat: 'laptops', icon: '💻' },
  { id: 'tablet', cat: 'laptops', icon: '📱' },
  { id: 'arduino', cat: 'project', icon: '🔌' },
  { id: 'multimeter', cat: 'project', icon: '🔋' },
  { id: 'breadboard', cat: 'project', icon: '🧩' },
  { id: 'toolkit', cat: 'project', icon: '🛠️' },
];

export const ITEM_IDS = new Set(CATALOGUE.map((i) => i.id));
export const CONDITIONS = ['new', 'good', 'fair'];
