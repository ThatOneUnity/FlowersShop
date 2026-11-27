(() => {
  const { flowers } = globalThis.Lepestok;
  const priceText = (price) => price.toLocaleString('ru-RU') + ' ֏';
  const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
  const orderLink = (id) => 'order.html?bouquet=' + encodeURIComponent(id);

  async function fetchCatalog() {
    const response = await fetch('/api/catalog', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Не удалось загрузить каталог.');
    const { products } = await response.json();
    return products;
  }

  function showCatalogPrice(products, container) {
    if (!products.length) return;
    const minimum = products.reduce((min, { price }) => Math.min(min, price), Infinity);
    const multiplePrices = products.some(({ price }) => price !== minimum);
    container.querySelector('[data-catalog-min]').textContent = (multiplePrices ? 'от ' : '') + priceText(minimum);
    container.hidden = false;
  }

  async function mountHome() {
    const status = document.querySelector('#preview-status');
    try {
      const products = await fetchCatalog();
      showCatalogPrice(products, document.querySelector('#hero-price'));
      document.querySelector('#preview-bouquets').innerHTML = products.slice(0, 3).map((item) => `
        <a class="preview-card" href="${orderLink(item.id)}"><img src="${escape(item.image)}" alt="" width="460" height="460" loading="lazy"><span>${escape(item.name)} <b aria-hidden="true">↗</b></span></a>`).join('');
      if (!products.length) status.textContent = 'Букеты скоро появятся.';
      else status.hidden = true;
    } catch {
      status.textContent = 'Каталог сейчас недоступен.';
    }
  }

  async function mountCatalog() {
    const grid = document.querySelector('#bouquets');
    const status = document.querySelector('#catalog-status');
    const message = document.querySelector('#catalog-message');
    const filters = [...document.querySelectorAll('[data-filter]')];
    let bouquets;
    try {
      bouquets = await fetchCatalog();
    } catch {
      message.textContent = 'Не удалось загрузить букеты. Обновите страницу.';
      return;
    }
    showCatalogPrice(bouquets, document.querySelector('#catalog-price'));
    const cards = bouquets.map((bouquet) => {
      const card = document.createElement('article');
      card.className = 'bouquet-card';
      card.innerHTML = `
        <img class="bouquet-image" src="${escape(bouquet.image)}" alt="" width="506" height="506" loading="lazy">
        <div class="bouquet-body"><div><h2>${escape(bouquet.name)}</h2><p>${escape(bouquet.notes)}</p><p class="product-price"><strong>${priceText(bouquet.price)}</strong> за 4 недели</p></div>
          <a class="button outline" href="${orderLink(bouquet.id)}" aria-label="Выбрать букет «${escape(bouquet.name)}»">Выбрать <span aria-hidden="true">↗</span></a>
        </div>`;
      return card;
    });
    grid.append(...cards);
    message.hidden = cards.length !== 0;
    message.textContent = 'В этой категории пока нет букетов.';

    for (const button of filters) {
      button.addEventListener('click', () => {
        for (const filter of filters) filter.setAttribute('aria-pressed', String(filter === button));
        cards.forEach((card, index) => {
          card.hidden = button.dataset.filter !== 'all' && button.dataset.filter !== bouquets[index].group;
        });
        const visible = cards.filter((card) => !card.hidden).length;
        status.textContent = `Букетов: ${visible}`;
        message.hidden = visible !== 0;
      });
    }
  }

  async function mountOrder() {
    const form = document.querySelector('#order-form');
    const select = form.elements.bouquet;
    const error = document.querySelector('#form-error');
    const summaryImage = document.querySelector('#summary-image');
    const summaryTitle = document.querySelector('#summary-title');
    const summaryPrice = document.querySelector('#summary-price');
    const button = form.querySelector('button[type="submit"]');
    const tomorrow = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Yerevan' })
      .format(new Date(Date.now() + 24 * 60 * 60 * 1000));
    let submission;
    let bouquets = [];

    const selection = new URLSearchParams(location.search).get('bouquet');
    form.elements.date.min = tomorrow;
    document.querySelector('#flower-chips').innerHTML = flowers.map(([id, name]) =>
      `<label><input type="checkbox" name="flowers" value="${id}"><span>${name}</span></label>`,
    ).join('');

    function updateSummary() {
      const bouquet = bouquets.find(({ id }) => id === select.value);
      summaryImage.hidden = !bouquet;
      if (bouquet) summaryImage.src = bouquet.image;
      else summaryImage.removeAttribute('src');
      summaryTitle.textContent = bouquet?.name || 'Выберите букет';
      summaryPrice.textContent = bouquet ? priceText(bouquet.price) : '—';
      button.disabled = !bouquet;
    }

    function setOptions(products, preferred) {
      bouquets = products;
      const fallback = products.find(({ id }) => id === 'seasonal')?.id ?? products[0]?.id;
      select.replaceChildren(...products.map(({ id, name }) => new Option(name, id)));
      if (!products.length) select.add(new Option('Нет доступных букетов', ''));
      select.value = products.some(({ id }) => id === preferred) ? preferred : fallback ?? '';
      updateSummary();
    }

    function showError(message) {
      error.textContent = message;
      error.hidden = !message;
    }

    try {
      setOptions(await fetchCatalog(), selection);
      if (!bouquets.length) showError('Сейчас нет доступных букетов.');
      else if (selection && select.value !== selection) showError('Этот букет больше недоступен. Выберите другой.');
    } catch {
      select.replaceChildren(new Option('Каталог недоступен', ''));
      showError('Не удалось загрузить каталог. Обновите страницу.');
      return;
    }
    select.addEventListener('change', updateSummary);

    const phone = form.elements.phone;
    function validatePhone() {
      const value = phone.value.trim();
      const digits = value.replace(/\D/g, '').length;
      phone.setCustomValidity(value && (!/^\+?[0-9\s()-]+$/.test(value) || digits < 7 || digits > 15)
        ? 'Укажите номер телефона из 7–15 цифр.' : '');
    }
    phone.addEventListener('input', validatePhone);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      validatePhone();
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      const fields = Object.fromEntries(data);
      fields.flowers = data.getAll('flowers');
      fields.consent = data.has('consent');
      const bouquet = bouquets.find(({ id }) => id === fields.bouquet);
      if (!bouquet) return;
      fields.expectedPrice = bouquet.price;
      const signature = JSON.stringify(fields);
      if (submission?.signature !== signature) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        const key = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        submission = { signature, key };
      }
      select.disabled = true;
      button.disabled = true;
      button.replaceChildren('Отправляем…');
      error.hidden = true;
      try {
        if (location.protocol === 'file:') throw new Error('Откройте сайт через сервер, чтобы отправить заявку.');
        const response = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...fields, key: submission.key }),
        });
        const result = await response.json();
        if (response.status === 409 && result.product) {
          setOptions(bouquets.map((item) => item.id === result.product.id ? result.product : item), bouquet.id);
        }
        if (response.status === 409 && result.unavailable) {
          setOptions(bouquets.filter((item) => item.id !== bouquet.id));
        }
        if (!response.ok || !result.id) throw new Error(result.error || 'Не удалось отправить заявку. Попробуйте снова.');
        document.querySelector('.checkout').hidden = true;
        document.querySelector('#order-number').textContent = result.id;
        document.querySelector('#success').hidden = false;
        document.querySelector('#success-title').focus();
        form.reset();
      } catch (failure) {
        error.textContent = failure instanceof TypeError
          ? 'Сервер недоступен. Проверьте соединение и попробуйте снова.'
          : failure.message;
        error.hidden = false;
      } finally {
        select.disabled = false;
        button.disabled = !bouquets.some(({ id }) => id === select.value);
        button.innerHTML = 'Отправить заявку <span aria-hidden="true">↗</span>';
      }
    });
  }

  if (document.body.dataset.page === 'home') mountHome();
  if (document.body.dataset.page === 'catalog') mountCatalog();
  if (document.body.dataset.page === 'order') mountOrder();
})();
