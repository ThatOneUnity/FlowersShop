import { json } from './site-files.mjs';

export const STAFF_LOGIN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const SESSION_LIFETIME = 12 * 60 * 60;
const LOGIN_WINDOW = 15 * 60;
const SESSION_COOKIE = 'lepestok_session';
const encoder = new TextEncoder();

function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function equalStrings(first, second) {
  if (first.length !== second.length) return false;
  let difference = 0;
  for (let index = 0; index < first.length; index++) {
    difference |= first.charCodeAt(index) ^ second.charCodeAt(index);
  }
  return difference === 0;
}

async function sha256(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}

async function hashStaffPassword(password, salt = hex(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 100000,
  }, key, 256);
  return salt + ':' + hex(new Uint8Array(bits));
}

function getSessionToken(request) {
  const cookies = (request.headers.get('Cookie') || '').split(';');
  const value = cookies.find((cookie) => cookie.trimStart().startsWith(SESSION_COOKIE + '='));
  const token = value?.trim().slice(SESSION_COOKIE.length + 1) || '';
  return /^[so][a-f0-9]{64}$/.test(token) ? token : '';
}

function sessionCookie(request, token, age) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Max-Age=${age}; Path=/api/admin/; HttpOnly; SameSite=Strict${secure}`;
}

async function sessionHash(token, ownerKey) {
  return sha256(token.startsWith('o') ? token + ':' + (ownerKey || '') : token);
}

export async function staffSession(request, db, ownerKey) {
  const token = getSessionToken(request);
  if (!token || (token.startsWith('o') && !ownerKey)) return null;
  const row = await db.one(`SELECT s.login, a.name FROM florist_sessions s
    LEFT JOIN florist_accounts a ON a.login = s.login
    WHERE s.token_hash = ? AND s.expires_at > ?
    AND (s.login = 'admin' OR (a.active = 1 AND a.credential_version = s.credential_version))`,
    await sessionHash(token, ownerKey), Math.floor(Date.now() / 1000));
  if (!row) return null;
  const owner = row.login === 'admin';
  return { login: row.login, name: owner ? 'Владелец' : row.name, owner };
}

export async function signIn(request, body, db, { ownerKey, ip }) {
  const login = typeof body?.login === 'string' ? body.login.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!STAFF_LOGIN.test(login) || !password || password.length > 200) {
    return json({ error: 'Введите логин и пароль.' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const ipBucket = 'ip:' + ip;
  const userBucket = ipBucket + ':' + login;
  await db.run('DELETE FROM florist_login_limits WHERE expires_at <= ?', now);
  const increment = `INSERT INTO florist_login_limits (bucket_key, attempts, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(bucket_key) DO UPDATE SET attempts = attempts + 1 RETURNING attempts`;
  const globalLimit = await db.one(increment, ipBucket, now + LOGIN_WINDOW);
  if (globalLimit.attempts > 120) return json({ error: 'Слишком много попыток. Попробуйте через 15 минут.' }, 429);
  const limit = await db.one(increment, userBucket, now + LOGIN_WINDOW);
  if (limit.attempts > 10) return json({ error: 'Слишком много попыток. Попробуйте через 15 минут.' }, 429);

  const owner = login === 'admin';
  const account = owner ? null : await db.one('SELECT name, password_hash, active, credential_version FROM florist_accounts WHERE login = ?', login);
  const expected = account?.password_hash || '0'.repeat(32) + ':' + '0'.repeat(64);
  const staffPassword = await hashStaffPassword(password, expected.split(':')[0]);
  const accepted = owner ? Boolean(ownerKey) && equalStrings(password, ownerKey)
    : Boolean(account?.active) && equalStrings(staffPassword, expected);
  if (!accepted) return json({ error: 'Неверный логин или пароль.' }, 401);

  await db.run('DELETE FROM florist_login_limits WHERE bucket_key = ?', userBucket);
  await db.run('DELETE FROM florist_sessions WHERE expires_at <= ?', now);
  const token = (owner ? 'o' : 's') + hex(crypto.getRandomValues(new Uint8Array(32)));
  await db.run('INSERT INTO florist_sessions (token_hash, login, credential_version, expires_at) VALUES (?, ?, ?, ?)',
    await sessionHash(token, ownerKey), login, account?.credential_version ?? 0, now + SESSION_LIFETIME);
  return json({ user: { login, name: owner ? 'Владелец' : account.name, owner } }, 200,
    { 'Set-Cookie': sessionCookie(request, token, SESSION_LIFETIME) });
}

export async function signOut(request, db, ownerKey) {
  const token = getSessionToken(request);
  if (token) await db.run('DELETE FROM florist_sessions WHERE token_hash = ?', await sessionHash(token, ownerKey));
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(request, '', 0) });
}

export async function manageStaff(request, body, db, user) {
  if (!user.owner) return json({ error: 'Раздел доступен владельцу.' }, 403);
  if (request.method === 'GET') {
    return json({ staff: await db.all('SELECT login, name, active FROM florist_accounts ORDER BY name, login') });
  }
  const login = typeof body?.login === 'string' ? body.login.trim().toLowerCase() : '';
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!STAFF_LOGIN.test(login) || login === 'admin') return json({ error: 'Задайте отдельный логин из 3–32 латинских букв, цифр, точек, дефисов или подчёркиваний.' }, 400);
  if (request.method === 'POST') {
    if (!name || name.length > 80 || password.length < 12 || password.length > 200) {
      return json({ error: 'Укажите имя и пароль длиной от 12 до 200 символов.' }, 400);
    }
    const created = await db.run('INSERT INTO florist_accounts (login, name, password_hash) VALUES (?, ?, ?) ON CONFLICT(login) DO NOTHING',
      login, name, await hashStaffPassword(password));
    if (!created) return json({ error: 'Этот логин уже занят.' }, 409);
    return json({ ok: true }, 201);
  }
  let changed;
  if (typeof body?.active === 'boolean' && !password) {
    changed = await db.run('UPDATE florist_accounts SET active = ?, credential_version = credential_version + 1 WHERE login = ?',
      Number(body.active), login);
  } else {
    if (password.length < 12 || password.length > 200) return json({ error: 'Задайте пароль длиной от 12 до 200 символов.' }, 400);
    changed = await db.run('UPDATE florist_accounts SET password_hash = ?, credential_version = credential_version + 1 WHERE login = ?',
      await hashStaffPassword(password), login);
  }
  return changed ? json({ ok: true }) : json({ error: 'Сотрудник не найден.' }, 404);
}
