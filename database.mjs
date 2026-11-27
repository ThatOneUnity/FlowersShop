export const insertOrder = `INSERT INTO orders (id, submission_key, created_at, details)
  SELECT ?, ?, ?, json_set(?, '$.price', price, '$.bouquetName', name) FROM products WHERE id = ? AND active = 1 AND price = ?
  ON CONFLICT(submission_key) DO NOTHING`;
export const findOrder = 'SELECT id, details FROM orders WHERE submission_key = ?';

export function makeDatabase({ run, one, all }) {
  return { run, one, all,
    add: (...args) => run(insertOrder, ...args),
    find: (key) => one(findOrder, key),
  };
}
