(() => {
  const byId = (id) => document.getElementById(id);
  const statuses = globalThis.LepestokStatuses;
  const { bouquets, flowers, palettes } = globalThis.Lepestok;
  const flowerNames = Object.fromEntries(flowers);
  const bouquetNames = Object.fromEntries(bouquets.map(({ id, name }) => [id, name]));
  const views = {
    orders: ['Заявки', 'Подписки, статусы и ответственные флористы.'],
    calendar: ['Календарь доставок', 'Еженедельные доставки и напоминания по Еревану.'],
    archive: ['Архив', 'Выполненные подписки, отправленные в архив.'],
    products: ['Товары', 'Букеты, цены и фотографии в каталоге.'],
    staff: ['Команда', 'Аккаунты флористов и доступ к кабинету.'],
  };
  const reminderNames = { overdue: 'Просрочено', today: 'Сегодня', upcoming: 'Ближайшие 7 дней' };
  const dialog = byId('order-dialog');
  const filters = byId('filters');
  const dayFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const fullDateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'full', timeZone: 'UTC' });
  const timeFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Yerevan' });
  const yerevanDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Yerevan' });
  const dateObject = (value) => new Date(value + 'T00:00:00Z');
  const asISO = (value) => value.toISOString().slice(0, 10);
  const offsetDate = (value, days) => asISO(new Date(dateObject(value).getTime() + days * 86400000));
  const humanDay = (value) => dayFormat.format(dateObject(value));
  const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const option = (value, label, selected = false) => `<option value="${safe(value)}"${selected ? ' selected' : ''}>${safe(label)}</option>`;
  const pill = (value, label = statuses[value]) => `<span class="pill ${safe(value)}">${safe(label)}</span>`;
  const shortOrder = (id) => `<button type="button" class="row-open" data-order="${safe(id)}">${safe(id)}</button>`;
  const statusOptions = Object.entries(statuses);
  const productEditor = globalThis.LepestokProductEditor({ api, reload: () => loadView() });

  let user = null;
  let view = 'orders';
  let page = 1;
  let loadId = 0;
  let openingId = 0;
  let order = null;
  let assignees = [];
  let saving = false;
  let selectedDay = yerevanDate.format(new Date());
  let month = selectedDay.slice(0, 7) + '-01';
  let reminder = '';
  let calendar = null;

  filters.elements.status.insertAdjacentHTML('beforeend', statusOptions.map(([value, name]) => option(value, name)).join(''));

  function showMessage(id, message = '') {
    const target = byId(id);
    target.textContent = message;
    target.hidden = !message;
  }

  async function api(path, method = 'GET', data) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    let response;
    let result;
    try {
      response = await fetch('/api/admin/' + path, {
        method, signal: controller.signal,
        ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
      });
      result = await response.json();
    } catch (error) {
      if (controller.signal.aborted) throw new Error('Сервер не ответил за 8 секунд. Попробуйте ещё раз.');
      if (!response) throw new Error('Не удалось связаться с сервером. Проверьте, запущен ли сайт.');
      throw new Error('Сервер вернул неожиданный ответ. Проверьте, запущен ли сервер из новой папки сайта.');
    } finally {
      window.clearTimeout(timer);
    }
    if (!response.ok) {
      const message = response.status === 404 && path === 'session'
        ? 'Кабинет недоступен. Проверьте, запущен ли сервер из новой папки сайта.'
        : result?.error || 'Сервер временно недоступен.';
      const error = new Error(message);
      error.status = response.status;
      if (response.status === 401 && path !== 'login' && user) showLogin('Войдите снова, чтобы продолжить.');
      throw error;
    }
    return result;
  }

  function showLogin(message = '') {
    user = null;
    order = null;
    calendar = null;
    assignees = [];
    loadId++;
    openingId++;
    if (dialog.open) dialog.close();
    for (const id of ['order-rows', 'detail-body', 'agenda-list', 'staff-rows', 'calendar-grid', 'stats', 'reminder-bar']) byId(id).replaceChildren();
    byId('staff-form').reset();
    productEditor.reset();
    filters.reset();
    byId('mine-calendar').checked = false;
    reminder = '';
    byId('cabinet').hidden = true;
    byId('startup').hidden = true;
    byId('login-screen').hidden = false;
    byId('login-form').reset();
    byId('login-submit').disabled = false;
    showMessage('login-error', message);
  }

  function enter(nextUser) {
    if (!nextUser || typeof nextUser.login !== 'string') {
      throw new Error('Сервер вернул неожиданный ответ. Проверьте, запущен ли сервер из новой папки сайта.');
    }
    user = nextUser;
    byId('profile-name').textContent = user.name;
    byId('staff-link').hidden = !user.owner;
    byId('products-link').hidden = !user.owner;
    byId('login-screen').hidden = true;
    byId('startup').hidden = true;
    byId('cabinet').hidden = false;
    loadView(true);
  }

  byId('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button');
    showMessage('login-error');
    submit.disabled = true;
    try {
      const data = await api('login', 'POST', Object.fromEntries(new FormData(form)));
      enter(data.user);
      form.reset();
    } catch (error) {
      showMessage('login-error', error.message);
    } finally { submit.disabled = false; }
  });
  byId('logout').addEventListener('click', async () => {
    try { await api('logout', 'POST', {}); showLogin(); } catch (error) { showMessage('page-error', error.message); }
  });

  async function loadView(change = false, background = false) {
    if (!user) return;
    const current = ++loadId;
    const requested = location.hash.slice(1);
    const ownerView = requested === 'staff' || requested === 'products';
    const next = Object.hasOwn(views, requested) && (!ownerView || user.owner) ? requested : 'orders';
    if (next !== view || change) {
      page = 1;
      filters.reset();
      byId('calendar-grid').replaceChildren();
      byId('agenda-list').replaceChildren();
      byId('order-rows').replaceChildren();
      byId('orders-empty').hidden = true;
      if (next === 'staff') byId('staff-rows').replaceChildren();
      if (next !== 'products' || view !== 'products') productEditor.reset();
      view = next;
    }
    const isOrders = view === 'orders' || view === 'archive';
    byId('order-view').hidden = !isOrders;
    byId('order-view').toggleAttribute('data-archive', view === 'archive');
    byId('calendar-view').hidden = view !== 'calendar';
    byId('staff-view').hidden = view !== 'staff';
    byId('products-view').hidden = view !== 'products';
    byId('stats').hidden = view === 'archive';
    filters.elements.status.closest('label').hidden = view === 'archive';
    for (const link of byId('navigation').querySelectorAll('[data-view]')) {
      if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    byId('page-title').textContent = views[view][0];
    byId('page-description').textContent = views[view][1];
    if (!background) {
      showMessage('page-error');
      byId('refresh').disabled = true;
    }
    try {
      if (isOrders) {
        const query = new URLSearchParams({ view, page });
        for (const name of ['q', 'status', 'assignment']) query.set(name, filters.elements[name].value);
        const data = await api('orders?' + query);
        if (current !== loadId) return;
        if (data.total && page > Math.ceil(data.total / data.pageSize)) {
          page = Math.ceil(data.total / data.pageSize);
          return loadView();
        }
        renderOrders(data);
      } else if (view === 'calendar') {
        const weekDay = (dateObject(month).getUTCDay() + 6) % 7;
        const start = offsetDate(month, -weekDay);
        const query = new URLSearchParams({ start, end: offsetDate(start, 41),
          assignment: byId('mine-calendar').checked ? 'mine' : '' });
        const result = await api('calendar?' + query);
        if (current !== loadId) return;
        calendar = { ...result, start };
        renderCalendar();
      } else if (view === 'products') {
        const result = await api('products');
        if (current === loadId) productEditor.render(result.products);
      } else {
        const result = await api('staff');
        if (current !== loadId) return;
        renderStaff(result.staff);
      }
    } catch (error) {
      if (current === loadId && !background) showMessage('page-error', error.message);
    } finally {
      if (current === loadId) byId('refresh').disabled = false;
    }
  }

  function renderOrders(data) {
    const counts = Object.fromEntries(data.stats.filter((row) => !row.archived).map((row) => [row.status, row.total]));
    byId('stats').innerHTML = statusOptions.map(([value, name]) => `<button type="button" class="stat" data-status="${value}" aria-pressed="${filters.elements.status.value === value}">${pill(value, name)}<strong>${counts[value] || 0}</strong></button>`).join('');
    const today = yerevanDate.format(new Date());
    byId('order-rows').innerHTML = data.orders.map((row) => {
      const next = row.status === 'rejected' ? null : row.deliveries.find(({ doneAt }) => !doneAt);
      const delivered = row.deliveries.filter(({ doneAt }) => doneAt).length;
      return `<tr>
        <td>${shortOrder(row.id)}<small>${safe(timeFormat.format(new Date(row.createdAt)))}</small>${row.archivedAt ? `<small>В архиве с ${safe(timeFormat.format(new Date(row.archivedAt)))}</small>` : ''}</td>
        <td><strong>${safe(row.name)}</strong><small>${safe(row.bouquetName || bouquetNames[row.bouquet] || row.bouquet)}</small></td>
        <td>${next ? safe(humanDay(next.date)) : '—'}<small>${next && next.date < today ? 'Просрочено · ' : ''}${delivered} из 4 доставлено</small></td>
        <td>${pill(row.status)}</td><td>${safe(row.assignee?.name || '—')}</td>
        <td><button class="btn quiet small" type="button" data-order="${safe(row.id)}" aria-label="Открыть ${safe(row.id)}">Открыть</button></td>
      </tr>`;
    }).join('');
    byId('orders-empty').hidden = data.orders.length !== 0;
    const pageTotal = Math.max(1, Math.ceil(data.total / data.pageSize));
    byId('page-count').textContent = `Заявок: ${data.total} · страница ${page} из ${pageTotal}`;
    byId('prev-page').disabled = page <= 1;
    byId('next-page').disabled = page >= pageTotal;
  }

  function renderCalendar() {
    const { start, today, deliveries, reminders } = calendar;
    const monthName = monthFormat.format(dateObject(month));
    byId('month-title').textContent = monthName[0].toUpperCase() + monthName.slice(1);
    byId('reminder-bar').innerHTML = Object.entries(reminderNames).map(([kind, name]) => {
      const total = reminders.find((item) => item.kind === kind)?.total || 0;
      const color = kind === 'overdue' ? 'overdue' : kind === 'today' ? 'accepted' : 'delivering';
      return `<button type="button" class="stat" data-reminder="${kind}" aria-pressed="${reminder === kind}">${pill(color, name)}<strong>${total}</strong></button>`;
    }).join('');
    const byDate = new Map();
    for (const item of deliveries) {
      if (!byDate.has(item.date)) byDate.set(item.date, []);
      byDate.get(item.date).push(item);
    }
    byId('calendar-grid').innerHTML = Array.from({ length: 42 }, (_, index) => {
      const date = offsetDate(start, index);
      const items = byDate.get(date) || [];
      const done = items.filter(({ doneAt }) => doneAt).length;
      const planned = items.length - done;
      const selected = !reminder && date === selectedDay;
      const label = `${fullDateFormat.format(dateObject(date))}. Доставок: ${items.length}`;
      return `<button class="calendar-day${date.slice(0, 7) === month.slice(0, 7) ? '' : ' outside'}" type="button" data-day="${date}" aria-pressed="${selected}" aria-label="${safe(label)}"${date === today ? ' aria-current="date"' : ''}>
        <span class="day-number">${Number(date.slice(-2))}</span><span class="day-summary" aria-hidden="true">${planned ? `<span><i class="${date < today ? 'dot-late' : 'dot-plan'}"></i>${planned}</span>` : ''}${done ? `<span><i class="dot-done"></i>${done}</span>` : ''}</span>
      </button>`;
    }).join('');
    const items = reminder ? reminders.filter((item) => item.kind === reminder) : byDate.get(selectedDay) || [];
    byId('agenda-title').textContent = reminder ? reminderNames[reminder] : humanDay(selectedDay);
    const total = items[0]?.total ?? items.length;
    byId('agenda-meta').textContent = total > items.length ? `Показано ${items.length} из ${total}. Остальные доступны по датам.` : `Доставок: ${total}`;
    byId('agenda-list').innerHTML = items.length ? items.map((item) => {
      const flag = item.doneAt ? pill('completed', 'Доставлено')
        : item.date < today ? pill('overdue', 'Просрочено') : pill('accepted', 'Запланировано');
      return `<article class="agenda-item">${shortOrder(item.id)}<p><strong>${safe(item.name)}</strong> · букет ${item.week} из 4</p>
        <p>${safe(item.address)}</p><p>${reminder ? safe(humanDay(item.date)) + ' · ' : ''}${safe(item.assignee || 'Без ответственного')}</p>${flag}</article>`;
    }).join('') : '<p class="empty">Доставок в этом списке нет.</p>';
  }

  function shiftMonth(amount) {
    const next = dateObject(month);
    next.setUTCMonth(next.getUTCMonth() + amount);
    month = asISO(next);
    selectedDay = month;
    reminder = '';
    loadView();
  }

  function renderStaff(staff) {
    byId('staff-rows').innerHTML = staff.length ? staff.map((person) => `
      <article class="staff-item">
        <div><strong>${safe(person.name)}</strong><br><small>${safe(person.login)} · ${person.active ? 'Доступ открыт' : 'Доступ закрыт'}</small></div>
        <div class="staff-actions">
          <button class="btn quiet small" type="button" data-staff-state="${safe(person.login)}" data-active="${!person.active}">${person.active ? 'Закрыть доступ' : 'Открыть доступ'}</button>
          <details><summary>Сменить пароль</summary><form data-staff-password="${safe(person.login)}"><input name="password" type="password" aria-label="Новый пароль" minlength="12" maxlength="200" autocomplete="new-password" placeholder="От 12 символов" required><button class="btn quiet small" type="submit">Сохранить</button></form></details>
        </div>
      </article>`).join('') : '<p class="muted">Сотрудников пока нет.</p>';
  }

  async function changeStaff(form, body, method, control) {
    showMessage('page-error');
    if (control) control.disabled = true;
    try {
      await api('staff', method, body);
      form?.reset();
      await loadView();
    } catch (error) { showMessage('page-error', error.message); }
    finally { if (control) control.disabled = false; }
  }

  function field(label, value, wide = false) {
    return `<div${wide ? ' class="wide"' : ''}><dt>${safe(label)}</dt><dd>${safe(value || '—')}</dd></div>`;
  }

  function renderDetail() {
    if (!order) return;
    const row = order;
    const archived = Boolean(row.archivedAt);
    const today = yerevanDate.format(new Date());
    const editable = !archived;
    byId('detail-title').textContent = row.id;
    const currentAssignee = row.assignee?.login || '';
    const people = [...assignees];
    if (row.assignee && !people.some(({ login }) => login === currentAssignee)) people.push(row.assignee);
    const statusControl = editable && row.status !== 'completed' ? `
      <form class="detail-control" data-change="status"><label>Статус<select name="value">${statusOptions.filter(([id]) => id !== 'completed').map(([id, name]) => option(id, name, row.status === id)).join('')}</select></label><button class="btn quiet small" type="submit">Сохранить</button></form>` : '';
    const assignControl = editable ? `
      <form class="detail-control" data-change="assign"><label>Ответственный<select name="value">${option('', 'Без ответственного', !currentAssignee)}${people.map(({ login, name }) => option(login, name, login === currentAssignee)).join('')}</select></label><button class="btn quiet small" type="submit">Назначить</button></form>` : '';
    const archiveAction = archived ? '<button class="btn quiet" type="button" data-action="restore">Вернуть из архива</button>'
      : row.status === 'completed' ? '<button class="btn primary" type="button" data-action="archive">В архив</button>' : '';
    const deliveries = row.deliveries.map((delivery) => {
      const canMark = editable && (delivery.doneAt || row.status !== 'rejected');
      const canReschedule = editable && !delivery.doneAt && row.status !== 'rejected';
      const flag = delivery.doneAt ? pill('completed', 'Доставлено') : row.status === 'rejected' ? pill('rejected', 'Отменено')
        : delivery.date < today ? pill('overdue', 'Просрочено') : pill('accepted', 'Запланировано');
      return `<article class="delivery-row"><header><div><strong>Букет ${delivery.week} из 4</strong> · ${safe(humanDay(delivery.date))}</div>${flag}</header>
        ${delivery.doneAt ? `<small>Отмечено ${safe(timeFormat.format(new Date(delivery.doneAt)))}</small>` : ''}
        ${canMark ? `<div class="detail-actions"><button class="btn quiet small" type="button" data-action="delivery" data-week="${delivery.week}" data-value="${!delivery.doneAt}">${delivery.doneAt ? 'Снять отметку' : 'Отметить доставленным'}</button></div>` : ''}
        ${canReschedule ? `<form class="detail-control" data-change="reschedule" data-week="${delivery.week}"><label>Дата доставки<input name="value" type="date" min="${today}" value="${safe(delivery.date)}" required></label><button class="btn quiet small" type="submit">Перенести</button></form>` : ''}</article>`;
    }).join('');
    const history = [{ time: row.createdAt, actor: 'Сайт', text: 'Заявка оформлена' }, ...row.history].reverse();
    byId('detail-body').innerHTML = `
      <section class="surface detail-section"><h3>Клиент и подписка</h3>${pill(row.status)} ${archived ? pill('', 'В архиве') : ''}
        <dl class="detail-summary">
          ${field('Имя', row.name)}${field('Телефон', row.phone)}
          ${field('Адрес', row.address, true)}${field('Букет', row.bouquetName || bouquetNames[row.bouquet] || row.bouquet)}
          ${field('Оттенки', palettes[row.palette])}${field('Цветы', row.flowers.map((id) => flowerNames[id] || id).join(', '))}
          ${field('Сумма', row.price.toLocaleString('ru-RU') + ' ֏')}
          ${field('Ответственный', row.assignee?.name)}${field('Первая дата из заявки', humanDay(row.date))}
          ${field('Комментарий клиента', row.comment, true)}
        </dl>${statusControl}${assignControl}${archiveAction ? '<div class="detail-actions">' + archiveAction + '</div>' : ''}
      </section>
      <section class="surface detail-section"><h3>График доставок</h3>${deliveries}</section>
      <section class="surface detail-section"><h3>История и заметки</h3>
        ${editable ? '<form class="stack" data-change="note"><label>Внутренняя заметка <textarea name="value" rows="2" maxlength="1000" required></textarea></label><div><button type="submit" class="btn quiet small">Добавить заметку</button></div></form>' : ''}
        <ol class="history">${history.map((entry) => `<li><small>${safe(entry.actor)}${entry.login && entry.login !== 'admin' ? ' · ' + safe(entry.login) : ''} · ${safe(timeFormat.format(new Date(entry.time)))}</small><p>${safe(entry.text)}</p></li>`).join('')}</ol>
      </section>`;
  }

  async function openOrder(id) {
    const current = ++openingId;
    order = null;
    byId('detail-title').textContent = id;
    byId('detail-body').innerHTML = '<p class="muted">Загружаем заявку…</p>';
    showMessage('detail-error');
    if (!dialog.open) dialog.showModal();
    try {
      const [data, team] = await Promise.all([api('orders/' + id), api('assignees')]);
      if (current !== openingId || !dialog.open) return;
      order = data.order;
      assignees = team.staff;
      renderDetail();
    } catch (error) {
      if (current === openingId && dialog.open) {
        byId('detail-body').replaceChildren();
        showMessage('detail-error', error.message);
      }
    }
  }

  async function changeOrder(action, value, week) {
    if (!order || saving) return;
    const { id, revision } = order;
    const current = openingId;
    saving = true;
    const controls = byId('detail-body').querySelectorAll('button, input, select, textarea');
    for (const control of controls) control.disabled = true;
    showMessage('detail-error');
    try {
      const result = await api('orders/' + id, 'PATCH', { revision, action, value, week });
      if (current === openingId && dialog.open) {
        order = result.order;
        renderDetail();
        byId('detail-title').setAttribute('tabindex', '-1');
        byId('detail-title').focus({ preventScroll: true });
      }
      loadView();
    } catch (error) {
      if (current !== openingId || !dialog.open) return;
      if (error.status === 409) await openOrder(id);
      if (dialog.open) showMessage('detail-error', error.message);
    } finally {
      saving = false;
      for (const control of controls) control.disabled = false;
    }
  }

  filters.addEventListener('submit', (event) => { event.preventDefault(); page = 1; loadView(); });
  filters.addEventListener('change', (event) => {
    if (event.target.tagName === 'SELECT') { page = 1; loadView(); }
  });
  byId('prev-page').addEventListener('click', () => { page--; loadView(); });
  byId('next-page').addEventListener('click', () => { page++; loadView(); });
  byId('refresh').addEventListener('click', () => loadView());
  byId('prev-month').addEventListener('click', () => shiftMonth(-1));
  byId('next-month').addEventListener('click', () => shiftMonth(1));
  byId('today').addEventListener('click', () => {
    selectedDay = yerevanDate.format(new Date());
    month = selectedDay.slice(0, 7) + '-01';
    reminder = '';
    loadView();
  });
  byId('mine-calendar').addEventListener('change', () => loadView());
  byId('close-detail').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { openingId++; order = null; byId('detail-body').replaceChildren(); });
  byId('staff-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    changeStaff(form, Object.fromEntries(new FormData(form)), 'POST', event.submitter);
  });
  byId('staff-rows').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    changeStaff(form, { login: form.dataset.staffPassword, password: form.elements.password.value }, 'PATCH', event.submitter);
  });
  byId('detail-body').addEventListener('submit', (event) => {
    event.preventDefault();
    const { change, week } = event.target.dataset;
    changeOrder(change, event.target.elements.value.value, week ? Number(week) : undefined);
  });

  document.addEventListener('click', (event) => {
    const control = event.target.closest('button[data-order], button[data-day], button[data-status], button[data-reminder], button[data-staff-state], button[data-action]');
    if (!control) return;
    const { order, day, status, staffState, active, action, value, week } = control.dataset;
    if (order) openOrder(order);
    if (day) {
      selectedDay = day;
      reminder = '';
      renderCalendar();
      byId('calendar-grid').querySelector('[aria-pressed="true"]')?.focus();
    }
    if (status) {
      filters.elements.status.value = filters.elements.status.value === status ? '' : status;
      page = 1;
      loadView();
    }
    if (control.dataset.reminder) {
      const kind = control.dataset.reminder;
      reminder = reminder === kind ? '' : kind;
      renderCalendar();
      byId('reminder-bar').querySelector(`[data-reminder="${kind}"]`)?.focus();
    }
    if (staffState) changeStaff(null, { login: staffState, active: active === 'true' }, 'PATCH', control);
    if (action) changeOrder(action, value === 'true', week ? Number(week) : undefined);
  });
  window.addEventListener('hashchange', () => loadView(true));
  window.setInterval(() => { if (user && !document.hidden && !dialog.open && view !== 'staff' && view !== 'products') loadView(false, true); }, 60000);

  api('session').then(({ user }) => enter(user)).catch((error) => showLogin(error.status === 401 ? '' : error.message));
})();
