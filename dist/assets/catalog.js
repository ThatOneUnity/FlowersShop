globalThis.Lepestok = Object.freeze({
  bouquets: Object.freeze([
    { id: 'pink', name: 'Розовое утро', notes: 'Розы, гвоздики и свежая зелень', group: 'soft' },
    { id: 'tulips', name: 'Коралловые тюльпаны', notes: 'Тюльпаны, герберы и ранункулюсы', group: 'bright' },
    { id: 'sun', name: 'Солнечный день', notes: 'Ромашки, мимоза и кремовые акценты', group: 'bright' },
    { id: 'lilac', name: 'Сиреневый сад', notes: 'Эустомы, белые ромашки и зелень', group: 'soft' },
    { id: 'peach', name: 'Тёплый персик', notes: 'Кустовые розы, тюльпаны и эвкалипт', group: 'soft' },
    { id: 'seasonal', name: 'Выбор флориста', notes: 'Сезонный букет по вашим предпочтениям', group: 'seasonal' },
  ]),
  flowers: Object.freeze([
    ['roses', 'Розы'], ['tulips', 'Тюльпаны'], ['daisies', 'Ромашки'],
    ['carnations', 'Гвоздики'], ['lisianthus', 'Эустомы'], ['ranunculus', 'Ранункулюсы'],
  ]),
  palettes: Object.freeze({
    bouquet: 'Как на фото букета', soft: 'Нежные и пастельные', bright: 'Яркие и насыщенные',
    white: 'Белые и кремовые', florist: 'На выбор флориста',
  }),
  price: 20000,
  weeks: 4,
});
