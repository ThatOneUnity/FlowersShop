(() => {
  const { bouquets, flowers } = globalThis.Lepestok;

  function mountCatalog() {
    const grid = document.querySelector('#bouquets');
    const status = document.querySelector('#catalog-status');
    const filters = [...document.querySelectorAll('[data-filter]')];
    const cards = bouquets.map((bouquet) => {
      const card = document.createElement('article');
      card.className = 'bouquet-card';
      card.innerHTML = `
        <img class="bouquet-image" src="assets/${bouquet.id}.jpg" alt="${bouquet.name}" width="506" height="506">
        <div class="bouquet-body"><div><h2>${bouquet.name}</h2><p>${bouquet.notes}</p></div>
          <a class="button outline" href="order.html?bouquet=${bouquet.id}" aria-label="Выбрать букет «${bouquet.name}»">Выбрать <span aria-hidden="true">↗</span></a>
        </div>`;
      return card;
    });
    grid.append(...cards);

    for (const button of filters) {
      button.addEventListener('click', () => {
        for (const filter of filters) filter.setAttribute('aria-pressed', String(filter === button));
        cards.forEach((card, index) => {
          card.hidden = button.dataset.filter !== 'all' && button.dataset.filter !== bouquets[index].group;
        });
        status.textContent = `Букетов: ${cards.filter((card) => !card.hidden).length}`;
      });
    }
  }

  function mountOrder() {
    const form = document.querySelector('#order-form');
    const select = form.elements.bouquet;
    const error = document.querySelector('#form-error');
    const summaryImage = document.querySelector('#summary-image');
    const summaryTitle = document.querySelector('#summary-title');
    const tomorrow = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Yerevan' })
      .format(new Date(Date.now() + 24 * 60 * 60 * 1000));
    let submission;

    for (const bouquet of bouquets) select.add(new Option(bouquet.name, bouquet.id));
    const selection = new URLSearchParams(location.search).get('bouquet');
    select.value = bouquets.some((bouquet) => bouquet.id === selection) ? selection : 'seasonal';
    form.elements.date.min = tomorrow;
    document.querySelector('#flower-chips').innerHTML = flowers.map(([id, name]) =>
      `<label><input type="checkbox" name="flowers" value="${id}"><span>${name}</span></label>`,
    ).join('');

    function updateSummary() {
      const bouquet = bouquets.find(({ id }) => id === select.value);
      summaryImage.src = `assets/${bouquet.id}.jpg`;
      summaryImage.alt = bouquet.name;
      summaryTitle.textContent = bouquet.name;
    }
    updateSummary();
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
      const signature = JSON.stringify(fields);
      if (submission?.signature !== signature) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        const key = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        submission = { signature, key };
      }
      const button = form.querySelector('button[type="submit"]');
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
        button.disabled = false;
        button.innerHTML = 'Отправить заявку <span aria-hidden="true">↗</span>';
      }
    });
  }

  if (document.body.dataset.page === 'catalog') mountCatalog();
  if (document.body.dataset.page === 'order') mountOrder();
})();
