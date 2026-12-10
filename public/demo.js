'use strict';
// Demo lists (links with #k=demo-..., at least 20 characters like any list key): the app behaves as if it were connected, starting with a
// typical shopping list. Everything stays on this phone and nothing is sent anywhere, so the app
// can be tried without the database.

const DEMO_ITEMS = [ // name, quantity, store, ticked how many hours ago
  ['Leche', 6, 'lidl'], ['Huevos', 1, 'mercadona'], ['Pan de molde', 1, 'mercadona'],
  ['Plátanos', 1, 'mercadona'], ['Tomates', 1, ''], ['Pechuga de pollo', 2, 'mercadona'],
  ['Yogures naturales', 1, 'lidl'], ['Aceite de oliva', 1, 'mercadona'], ['Arroz', 2, 'dia'],
  ['Papel higiénico', 1, 'mercadona'], ['Detergente', 1, 'consum'],
  ['Café', 1, 'lidl', 1], ['Manzanas', 1, '', 2], ['Agua', 2, 'mercadona', 3],
];
const DEMO_HISTORY = [['Queso', 1, 'mercadona'], ['Jamón serrano', 1, ''], ['Pasta', 2, 'dia'], ['Atún', 1, 'lidl'], ['Cerveza', 1, ''], ['Lechuga', 1, ''], ['Galletas', 1, 'consum']];

function demoConnect() {
  if (!server.at) { // first visit: fill in the example list
    const now = Date.now();
    const product = ([name, qty, store], uses) => ({ key: normalizeText(name), name, qty, store: store || null, uses, category: null });
    server = {
      items: DEMO_ITEMS.map(([name, qty, store, hoursAgo], i) => ({
        id: newId(), name, qty, store: store || null, createdAt: now - (DEMO_ITEMS.length - i) * 60000,
        boughtAt: hoursAgo ? now - hoursAgo * 3600000 : null,
      })),
      history: [...DEMO_ITEMS.map(p => product(p, 3)), ...DEMO_HISTORY.map(p => product(p, 1))],
      v: 0,
    };
  }
  received(server);
}

// Plays the database's part: every change is accepted (flush() then adds it to the saved list).
function demoSend() {
  return Promise.resolve(new Response('{}'));
}
