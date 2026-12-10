// Checks categoryOf() from public/categories.js against expected categories.
const fs = require('node:fs');
const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'public', 'categories.js'), 'utf8');
const { categoryOf, CATEGORY_ORDER } = new Function(`${src}; return { categoryOf, CATEGORY_ORDER };`)();

const cases = {
  'Leche': 'Lácteos y huevos', 'Pan de molde': 'Panadería', 'Huevos': 'Lácteos y huevos',
  'Plátanos': 'Frutas y verduras', 'Tomates': 'Frutas y verduras', 'Aceite de oliva': 'Despensa',
  'Café': 'Desayuno y dulces', 'Yogures naturales': 'Lácteos y huevos', 'Pechuga de pollo': 'Carne',
  'Arroz': 'Despensa', 'Pasta': 'Despensa', 'Detergente': 'Limpieza y hogar',
  'Papel higiénico': 'Higiene y cuidado', 'Manzanas': 'Frutas y verduras', 'Queso': 'Charcutería y quesos',
  'Atún en lata': 'Despensa', 'Cebollas': 'Frutas y verduras', 'Agua': 'Bebidas', 'Galletas': 'Desayuno y dulces',
  'Jabón de manos': 'Higiene y cuidado',
  // tricky ones
  'yogur de fresa': 'Lácteos y huevos', 'Zumo de naranja': 'Bebidas', 'helado de chocolate': 'Congelados',
  'Pasta de dientes': 'Higiene y cuidado', 'guisantes congelados': 'Congelados', 'Patatas fritas': 'Desayuno y dulces',
  'patatas': 'Frutas y verduras', 'Tomate frito': 'Despensa', 'Pan rallado': 'Despensa', 'Judías verdes': 'Frutas y verduras',
  'jamon york': 'Charcutería y quesos', 'Bolsas de basura': 'Limpieza y hogar', 'aguacates': 'Frutas y verduras',
  'Salsa de tomate': 'Despensa', 'Leche de avena': 'Lácteos y huevos', 'Bebida de avena': 'Lácteos y huevos',
  'Coca-Cola Zero': 'Bebidas', 'Crema de cacao': 'Desayuno y dulces', 'Gel de ducha': 'Higiene y cuidado',
  'Pañales': 'Higiene y cuidado', 'Pienso gato': 'Mascotas', 'Limones': 'Frutas y verduras', 'nueces': 'Desayuno y dulces',
  'cosa rara': 'Otros', 'Salmón': 'Pescado y marisco', 'salchichas': 'Carne', 'Té verde': 'Desayuno y dulces',
  'tomates cherry': 'Frutas y verduras', 'Maíz en lata': 'Despensa', 'Pizza': 'Congelados',
};

let fail = 0;
for (const [name, want] of Object.entries(cases)) {
  const got = categoryOf(name);
  if (got !== want) { fail++; console.log(`FAIL ${name}: got ${got}, want ${want}`); }
}
for (const want of new Set(Object.values(cases))) if (!CATEGORY_ORDER.includes(want)) console.log(`unknown category ${want}`);
console.log(fail ? `${fail} failed of ${Object.keys(cases).length}` : `ALL ${Object.keys(cases).length} PASS`);
process.exitCode = fail ? 1 : 0;
