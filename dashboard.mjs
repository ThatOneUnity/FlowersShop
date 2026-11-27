import './dist/assets/order-status.js';
import { STAFF_LOGIN } from './staff.mjs';
import { json } from './site-files.mjs';

export const dateInYerevan = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Yerevan' });
const orderStatuses = globalThis.LepestokStatuses;
const dashboardPageSize = 20;
const statusColumn = "COALESCE(json_extract(workflow, '$.status'), 'pending')";
const archiveColumn = "json_extract(workflow, '$.archivedAt')";
const assigneeColumn = "json_extract(workflow, '$.assignee.login')";

function isISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function addDays(value, count) {
  return new Date(Date.parse(value + 'T00:00:00Z') + count * 86400000).toISOString().slice(0, 10);
}

function readWorkflow(row) {
  if (row.workflow) return JSON.parse(row.workflow);
  const { date } = JSON.parse(row.details);
  const deliveries = [1, 2, 3, 4].map((week) => ({ week, date: addDays(date, (week - 1) * 7), doneAt: null }));
  return { status: 'pending', deliveries, assignee: null, archivedAt: null, history: [] };
}

function orderData(row, detailed = false) {
  const details = JSON.parse(row.details);
  const { history, ...workflow } = readWorkflow(row);
  const { name, phone, bouquet, bouquetName, date } = details;
  return {
    id: row.id, createdAt: row.created_at, revision: row.revision,
    ...(detailed ? details : { name, phone, bouquet, bouquetName, date }),
    ...workflow, ...(detailed ? { history } : {}),
  };
}

function globSearch(value) {
  return '*' + [...value].map((char) => {
    if ('*?[]'.includes(char)) return '[' + char + ']';
    const lower = char.toLowerCase();
    const upper = char.toUpperCase();
    return lower !== upper && upper.length === 1 ? '[' + lower + upper + ']' : char;
  }).join('') + '*';
}

function orderFilters(params, user) {
  const archived = params.get('view') === 'archive';
  const status = params.get('status');
  const assignment = params.get('assignment');
  const search = (params.get('q') || '').trim().slice(0, 120);
  const conditions = [archiveColumn + (archived ? ' IS NOT NULL' : ' IS NULL')];
  const args = [];
  if (status && Object.hasOwn(orderStatuses, status)) {
    conditions.push(statusColumn + ' = ?');
    args.push(status);
  }
  if (assignment === 'mine') {
    conditions.push(assigneeColumn + ' = ?');
    args.push(user.login);
  } else if (assignment === 'unassigned') {
    conditions.push(assigneeColumn + ' IS NULL');
  }
  if (search) {
    const columns = ['id', "json_extract(details, '$.name')", "json_extract(details, '$.phone')", "json_extract(details, '$.address')"];
    const matches = columns.map((column) => column + ' GLOB ?');
    args.push(...columns.map(() => globSearch(search)));
    const digits = search.replace(/\D/g, '');
    if (digits && /^[+0-9 ().-]+$/.test(search)) {
      matches.push(`replace(replace(replace(replace(replace(json_extract(details, '$.phone'), ' ', ''), '-', ''), '(', ''), ')', ''), '+', '') GLOB ?`);
      args.push('*' + digits + '*');
    }
    conditions.push('(' + matches.join(' OR ') + ')');
  }
  return { where: 'WHERE ' + conditions.join(' AND '), args };
}

export async function orderList(params, db, user) {
  const { where, args } = orderFilters(params, user);
  const page = Math.min(1000000, Math.max(1, Number.parseInt(params.get('page'), 10) || 1));
  const columns = 'id, created_at, details, workflow, revision';
  const [count, rows, stats] = await Promise.all([
    db.one('SELECT COUNT(*) AS total FROM orders ' + where, ...args),
    db.all(`SELECT ${columns} FROM orders ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      ...args, dashboardPageSize, (page - 1) * dashboardPageSize),
    db.all(`SELECT ${statusColumn} AS status, ${archiveColumn} IS NOT NULL AS archived, COUNT(*) AS total
      FROM orders GROUP BY status, archived`),
  ]);
  return json({ orders: rows.map((row) => orderData(row)), total: count.total, page, pageSize: dashboardPageSize, stats });
}

export async function deliveryCalendar(params, db, user) {
  const start = params.get('start');
  const end = params.get('end');
  if (!isISODate(start) || !isISODate(end) || end < start || end > addDays(start, 47)) {
    return json({ error: 'Выберите период до 48 дней.' }, 400);
  }
  const assignee = params.get('assignment') === 'mine' ? user.login : null;
  const today = dateInYerevan.format(new Date());
  const base = `WITH weeks(n) AS (VALUES (1), (2), (3), (4)),
    deliveries AS (
      SELECT id, json_extract(details, '$.name') AS name, json_extract(details, '$.address') AS address,
        ${statusColumn} AS status, json_extract(workflow, '$.assignee.name') AS assignee,
        ${assigneeColumn} AS assignee_login, weeks.n AS week,
        CASE WHEN workflow IS NULL THEN date(json_extract(details, '$.date'), '+' || ((weeks.n - 1) * 7) || ' days')
             ELSE json_extract(workflow, '$.deliveries[' || (weeks.n - 1) || '].date') END AS delivery_date,
        json_extract(workflow, '$.deliveries[' || (weeks.n - 1) || '].doneAt') AS done_at
      FROM orders CROSS JOIN weeks
    )`;
  const fields = 'id, name, address, status, assignee, week, delivery_date AS date, done_at AS doneAt';
  const [rows, reminders] = await Promise.all([
    db.all(`${base} SELECT ${fields}
      FROM deliveries WHERE delivery_date BETWEEN ? AND ? AND (status <> 'rejected' OR done_at IS NOT NULL)
      AND (? IS NULL OR assignee_login = ?) ORDER BY delivery_date, done_at IS NOT NULL, id, week`, start, end, assignee, assignee),
    db.all(`${base}, reminder_items AS (
      SELECT ${fields}, CASE WHEN delivery_date < ? THEN 'overdue' WHEN delivery_date = ? THEN 'today' ELSE 'upcoming' END AS kind
      FROM deliveries WHERE done_at IS NULL AND status <> 'rejected' AND delivery_date <= ?
      AND (? IS NULL OR assignee_login = ?)
    ), ranked AS (
      SELECT *, COUNT(*) OVER (PARTITION BY kind) AS total,
        ROW_NUMBER() OVER (PARTITION BY kind ORDER BY date, id, week) AS position
      FROM reminder_items
    ) SELECT * FROM ranked WHERE position <= 25 ORDER BY date, id, week`, today, today, addDays(today, 7), assignee, assignee),
  ]);
  return json({ deliveries: rows, reminders, today });
}

async function eventText(workflow, body, user, db, now) {
  switch (body.action) {
    case 'status': {
      const next = body.value;
      if (!Object.hasOwn(orderStatuses, next) || next === 'completed' || workflow.status === 'completed') break;
      if (next === workflow.status) return { message: '' };
      const previous = orderStatuses[workflow.status];
      workflow.status = next;
      return { message: `Статус: «${previous}» → «${orderStatuses[next]}»` };
    }
    case 'assign': {
      const login = body.value;
      if (login === '') {
        if (!workflow.assignee) return { message: '' };
        workflow.assignee = null;
        return { message: 'Ответственный снят' };
      }
      if (typeof login !== 'string' || !STAFF_LOGIN.test(login)) break;
      if (workflow.assignee?.login === login) return { message: '' };
      const row = login === user.login ? { login, name: user.name } : login === 'admin' ? { login, name: 'Владелец' }
        : await db.one('SELECT login, name FROM florist_accounts WHERE login = ? AND active = 1', login);
      if (!row) return { error: 'Активный сотрудник не найден.' };
      workflow.assignee = row;
      return { message: `Назначен ответственный: ${row.name}` };
    }
    case 'note': {
      const note = typeof body.value === 'string' ? body.value.trim() : '';
      if (!note || note.length > 1000) break;
      return { message: note, note: true };
    }
    case 'reschedule':
    case 'delivery': {
      const delivery = workflow.deliveries.find(({ week }) => week === body.week);
      if (!delivery) break;
      if (body.action === 'reschedule') {
        if (delivery.doneAt || workflow.status === 'rejected' || !isISODate(body.value) || body.value < dateInYerevan.format(new Date())) break;
        const previous = workflow.deliveries[delivery.week - 2];
        const next = workflow.deliveries[delivery.week];
        if ((previous && body.value <= previous.date) || (next && body.value >= next.date)) {
          return { error: 'Дата должна быть между соседними доставками.' };
        }
        if (delivery.date === body.value) return { message: '' };
        const oldDate = delivery.date;
        delivery.date = body.value;
        return { message: `Доставка №${delivery.week}: ${oldDate} → ${delivery.date}` };
      }
      if (typeof body.value !== 'boolean' || (body.value && workflow.status === 'rejected')) break;
      if (Boolean(delivery.doneAt) === body.value) return { message: '' };
      delivery.doneAt = body.value ? now : null;
      let suffix = '';
      if (workflow.deliveries.every(({ doneAt }) => doneAt)) {
        workflow.status = 'completed';
        suffix = '. Подписка выполнена';
      } else if (workflow.status === 'completed') {
        workflow.status = 'accepted';
        suffix = '. Подписка возвращена в работу';
      }
      return { message: `Доставка №${delivery.week} ${body.value ? 'выполнена' : 'снова отмечена как запланированная'}${suffix}` };
    }
    case 'archive':
      if (workflow.status !== 'completed') return { error: 'В архив можно отправить выполненную подписку.' };
      workflow.archivedAt = now;
      return { message: 'Подписка отправлена в архив' };
    case 'restore':
      if (!workflow.archivedAt) return { message: '' };
      workflow.archivedAt = null;
      return { message: 'Подписка возвращена из архива' };
  }
  return { error: 'Проверьте данные и текущий статус заявки.' };
}

export async function adminOrder(request, db, user, id, body) {
  const row = await db.one('SELECT id, created_at, details, workflow, revision FROM orders WHERE id = ?', id);
  if (!row) return json({ error: 'Заявка не найдена.' }, 404);
  if (request.method === 'GET') return json({ order: orderData(row, true) });
  const conflict = () => json({ error: 'Коллега уже изменил эту заявку. Данные обновлены, проверьте их и повторите действие.' }, 409);
  if (!Number.isInteger(body?.revision) || body.revision !== row.revision) return conflict();
  const workflow = readWorkflow(row);
  if (workflow.archivedAt && body.action !== 'restore') return json({ error: 'Сначала верните заявку из архива.' }, 400);
  const now = new Date().toISOString();
  const result = await eventText(workflow, body, user, db, now);
  if (result.error) return json({ error: result.error }, 400);
  if (!result.message) return json({ order: orderData(row, true) });
  workflow.history.push({ time: now, actor: user.name, login: user.login, text: result.message, kind: result.note ? 'note' : body.action });
  const stored = JSON.stringify(workflow);
  const updated = await db.run('UPDATE orders SET workflow = ?, revision = revision + 1 WHERE id = ? AND revision = ?',
    stored, id, row.revision);
  if (!updated) return conflict();
  return json({ order: orderData({ ...row, workflow: stored, revision: row.revision + 1 }, true) });
}
