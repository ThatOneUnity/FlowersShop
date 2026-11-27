(() => {
  const form = document.querySelector('#admin-form');
  const key = document.querySelector('#admin-key');
  const status = document.querySelector('#admin-status');
  const container = document.querySelector('#admin-orders');
  const { bouquets, flowers, palettes } = globalThis.Lepestok;
  const flowerNames = Object.fromEntries(flowers);
  const dates = new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Yerevan',
  });
  const button = form.querySelector('button');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    button.disabled = true;
    status.textContent = 'Загружаем заявки…';
    container.replaceChildren();
    try {
      const response = await fetch('/api/admin/orders', {
        headers: { Authorization: `Bearer ${key.value.trim()}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Заявки временно недоступны.');
      status.textContent = result.orders.length ? `Найдено заявок: ${result.orders.length}` : 'Заявок пока нет.';
      for (const order of result.orders) {
        const item = document.createElement('article');
        const title = document.createElement('h2');
        title.textContent = `${order.id} · ${order.name}`;
        const details = document.createElement('dl');
        const rows = [
          ['Заявка от', dates.format(new Date(order.createdAt))], ['Телефон', order.phone], ['Адрес', order.address],
          ['Первая доставка', order.date], ['Букет', bouquets.find(({ id }) => id === order.bouquet)?.name],
          ['Оттенки', palettes[order.palette]], ['Цветы', order.flowers.map((id) => flowerNames[id]).join(', ')],
          ['Комментарий', order.comment], ['Сумма', `${order.price.toLocaleString('ru-RU')} ֏`],
        ];
        for (const [label, value] of rows) {
          if (!value) continue;
          const term = document.createElement('dt');
          const definition = document.createElement('dd');
          term.textContent = label;
          definition.textContent = value;
          details.append(term, definition);
        }
        item.append(title, details);
        container.append(item);
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
})();
