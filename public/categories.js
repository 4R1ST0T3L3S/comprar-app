'use strict';
// Groups products by keyword, in the order you walk a typical Spanish supermarket.
// Keywords are written in singular; plurals (-s / -es) and accents are matched automatically.
// When several keywords match, the one that starts first wins, because in Spanish the main noun
// comes first ("yogur de fresa", "zumo de naranja"); on a tie the longest wins ("pasta de dientes"
// beats "pasta"). A few modifiers ("congelado", "en lata") override everything.

const CATEGORIES = [
  ['Frutas y verduras', [
    'fruta', 'verdura', 'plátano', 'banana', 'manzana', 'pera', 'naranja', 'mandarina', 'limón', 'lima', 'uva',
    'fresa', 'fresón', 'melón', 'sandía', 'piña', 'kiwi', 'mango', 'aguacate', 'melocotón', 'nectarina', 'ciruela',
    'cereza', 'albaricoque', 'higo', 'granada', 'frambuesa', 'arándano', 'papaya', 'coco',
    'tomate', 'lechuga', 'cebolla', 'cebolleta', 'ajo', 'patata', 'zanahoria', 'pimiento', 'pepino', 'calabacín',
    'berenjena', 'brócoli', 'coliflor', 'col', 'repollo', 'espinaca', 'acelga', 'judía verde', 'puerro', 'apio',
    'champiñón', 'seta', 'calabaza', 'rúcula', 'canónigo', 'ensalada', 'perejil', 'cilantro', 'albahaca',
    'hierbabuena', 'jengibre', 'boniato', 'alcachofa', 'espárrago', 'remolacha', 'rábano', 'guisante',
  ]],
  ['Panadería', [
    'pan', 'barra', 'baguette', 'pan de molde', 'chapata', 'panecillo', 'bollo', 'croissant', 'cruasán',
    'pan tostado', 'biscote', 'pico', 'regañá', 'colín', 'empanada',
  ]],
  ['Carne', [
    'carne', 'pollo', 'pechuga', 'muslo', 'contramuslo', 'alita', 'pavo', 'ternera', 'cerdo', 'lomo', 'solomillo',
    'chuleta', 'costilla', 'filete', 'hamburguesa', 'salchicha', 'carne picada', 'cordero', 'conejo', 'secreto',
    'presa', 'panceta', 'bacon', 'beicon', 'albóndiga', 'morcilla', 'butifarra', 'entrecot',
  ]],
  ['Pescado y marisco', [
    'pescado', 'salmón', 'merluza', 'bacalao', 'atún', 'bonito', 'sardina', 'boquerón', 'dorada', 'lubina',
    'gamba', 'langostino', 'mejillón', 'almeja', 'calamar', 'sepia', 'pulpo', 'rape', 'emperador', 'trucha',
    'surimi', 'palito de cangrejo', 'marisco', 'anchoa', 'caballa', 'lenguado', 'gallo',
  ]],
  ['Charcutería y quesos', [
    'jamón', 'jamón york', 'jamón serrano', 'fiambre', 'embutido', 'chorizo', 'salchichón', 'fuet',
    'mortadela', 'salami', 'queso', 'loncha', 'sobrasada', 'paté', 'cecina', 'pavo en loncha', 'lomo embuchado',
  ]],
  ['Lácteos y huevos', [
    'leche', 'yogur', 'nata', 'mantequilla', 'margarina', 'huevo', 'kéfir', 'natilla', 'flan', 'cuajada',
    'bebida de avena', 'bebida de soja', 'bebida de almendra', 'bebida vegetal', 'batido', 'requesón', 'petit suisse',
  ]],
  ['Despensa', [
    'arroz', 'pasta', 'macarrón', 'espagueti', 'spaghetti', 'fideo', 'tallarín', 'lasaña', 'harina', 'azúcar',
    'sal', 'aceite', 'aceite de oliva', 'vinagre', 'legumbre', 'lenteja', 'garbanzo', 'alubia', 'judía',
    'tomate frito', 'tomate triturado', 'conserva', 'en lata', 'especia', 'pimienta', 'orégano', 'pimentón',
    'comino', 'caldo', 'pan rallado', 'salsa', 'mayonesa', 'ketchup', 'mostaza', 'aceituna', 'maíz', 'levadura',
    'tortilla de trigo', 'sopa', 'puré', 'cuscús', 'quinoa', 'atún en aceite', 'atún claro',
  ]],
  ['Desayuno y dulces', [
    'café', 'té', 'infusión', 'manzanilla', 'cacao', 'cola cao', 'colacao', 'cereal', 'avena', 'copos de avena',
    'galleta', 'magdalena', 'bizcocho', 'mermelada', 'miel', 'chocolate', 'crema de cacao', 'nocilla', 'nutella',
    'gominola', 'chuche', 'snack', 'patatas fritas', 'palomita', 'fruto seco', 'almendra', 'nuez', 'nueces',
    'cacahuete', 'pipa', 'barrita', 'turrón', 'donut', 'napolitana', 'cápsula',
  ]],
  ['Congelados', [
    'congelado', 'congelada', 'helado', 'pizza', 'croqueta', 'empanadilla', 'hielo', 'varitas de merluza',
    'lasaña congelada', 'nugget', 'san jacobo', 'polo',
  ]],
  ['Bebidas', [
    'agua', 'refresco', 'coca cola', 'cocacola', 'coca-cola', 'fanta', 'cerveza', 'vino', 'zumo', 'gaseosa',
    'tónica', 'aquarius', 'nestea', 'sidra', 'cava', 'bebida', 'isotónica', 'red bull', 'tinto de verano',
  ]],
  ['Limpieza y hogar', [
    'detergente', 'suavizante', 'lejía', 'friegasuelos', 'lavavajillas', 'fregona', 'bayeta', 'estropajo',
    'bolsa de basura', 'papel de cocina', 'papel de aluminio', 'papel film', 'servilleta', 'limpiacristales',
    'amoniaco', 'quitagrasas', 'ambientador', 'insecticida', 'pila', 'bombilla', 'jabón lavavajillas',
    'limpiador', 'mopa', 'escoba', 'guante', 'vela', 'cerilla', 'mechero',
  ]],
  ['Higiene y cuidado', [
    'papel higiénico', 'gel', 'gel de ducha', 'champú', 'acondicionador', 'jabón', 'jabón de manos', 'desodorante',
    'pasta de dientes', 'dentífrico', 'cepillo de dientes', 'colutorio', 'enjuague', 'compresa', 'tampón',
    'salvaslip', 'maquinilla', 'cuchilla', 'espuma de afeitar', 'crema hidratante', 'crema de manos',
    'crema corporal', 'crema facial', 'crema solar', 'colonia', 'toallita', 'pañal',
    'bastoncillo', 'algodón', 'tirita', 'protector solar', 'hilo dental', 'pañuelo', 'clínex', 'kleenex',
    'esponja', 'laca', 'gomina', 'cuchillas',
  ]],
  ['Mascotas', [
    'pienso', 'comida de perro', 'comida de gato', 'comida para perro', 'comida para gato', 'arena', 'arena de gato',
    'premio para perro', 'snack para perro',
  ]],
];

const OTHER_CATEGORY = 'Otros';
const MODIFIERS = ['congelado', 'congelada', 'en lata', 'en conserva'];

function normalizeText(text) {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

// Each word of a keyword may take a plural ending: "judia verde" also matches "judias verdes".
const KEYWORD_RULES = CATEGORIES.flatMap(([category, words]) => words.map(word => {
  const norm = normalizeText(word);
  const pattern = norm.split(' ').map(w => `${w}(?:s|es)?`).join(' ');
  return {
    category,
    length: norm.length,
    modifier: MODIFIERS.includes(norm),
    re: new RegExp(`(?:^| )${pattern}(?: |$)`),
  };
}));

function categoryOf(name) {
  const text = normalizeText(name);
  let best = null;
  for (const rule of KEYWORD_RULES) {
    const match = rule.re.exec(text);
    if (!match) continue;
    const start = rule.modifier ? -1 : match.index;
    if (!best || start < best.start || (start === best.start && rule.length > best.rule.length)) best = { rule, start };
  }
  return best ? best.rule.category : OTHER_CATEGORY;
}

const CATEGORY_ORDER = [...CATEGORIES.map(([category]) => category), OTHER_CATEGORY];
