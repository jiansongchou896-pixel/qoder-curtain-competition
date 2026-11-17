// 本地无凭证 fixture：用内存数据跑 functions/routes.mjs 的真实路由。
// 只用于开发期验证，不参与部署（dev/ 与 schema.sql 都在 dist/ 和 functions/ 之外）。
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { application } from '../functions/routes.mjs';

class BackendError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const clone = value => JSON.parse(JSON.stringify(value));

// 线上 SDK 严格校验 select 列名列表：逗号后带空格会被判 database_invalid_operation。
// 本地替身按同样规则拒绝，避免带空格的列表在 fixture 里悄悄通过。
const SELECT_COLUMNS = /^[a-z_][a-z0-9_]*(,[a-z_][a-z0-9_]*)*$/;

function chain(table, store) {
  const state = { filters: [], order: null, limit: 200 };
  const api = {
    select(columns) {
      if (columns !== '*' && typeof columns === 'string' && !SELECT_COLUMNS.test(columns)) {
        state.invalidSelect = true;
      }
      return api;
    },
    eq(column, value) {
      state.filters.push(row => row[column] === value);
      return api;
    },
    order(column, options) {
      state.order = { column, descending: options?.ascending === false };
      return api;
    },
    limit(value) {
      state.limit = value;
      return api;
    },
    insert(row) {
      store.push(clone(row));
      api._written = [clone(row)];
      return api;
    },
    update(patch) {
      state.patch = patch;
      return api;
    },
    then(resolve) {
      if (state.invalidSelect) {
        resolve({
          data: null,
          error: { code: 'database_invalid_operation', status: 400 },
        });
        return;
      }
      let result = store.filter(row => state.filters.every(test => test(row)));
      if (state.patch) {
        result = result.map(row => {
          Object.assign(row, clone(state.patch));
          return row;
        });
      }
      if (state.order) {
        const { column, descending } = state.order;
        result = result.slice().sort((a, b) => {
          const left = String(a[column] ?? '');
          const right = String(b[column] ?? '');
          return descending ? right.localeCompare(left) : left.localeCompare(right);
        });
      }
      const data = clone(api._written ?? result).slice(0, state.limit);
      api._written = null;
      resolve({ data, error: null });
    },
  };
  return api;
}

export function memoryDb(seed) {
  const stores = new Map(Object.entries(seed).map(([name, rows]) => [name, clone(rows)]));
  return {
    from: table => {
      if (!stores.has(table)) throw new Error(`unknown table ${table}`);
      return chain(table, stores.get(table));
    },
    dump: () => Object.fromEntries(stores),
  };
}

export function fixture({ db }) {
  const handle = application({ db, BackendError });
  const invoke = async request => {
    // 与 functions/index.ts 一致：路由抛出的 BackendError 要翻译成错误响应。
    try {
      return await handle({ request });
    } catch (error) {
      const status = error instanceof BackendError ? error.status : 500;
      if (!(error instanceof BackendError)) console.error(error);
      return Response.json({ error: error?.code ?? 'internal_error' }, { status });
    }
  };
  return {
    db,
    invoke,
    async request(method, url, body) {
      const request = new Request(`https://demo.example${url}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const response = await invoke(request);
      if (response.status >= 400) {
        return { status: response.status, body: await response.json().catch(() => null) };
      }
      return { status: response.status, body: await response.json() };
    },
  };
}

export { BackendError };

// 直接运行时起一个本地 API 服务，供 vite 代理或手工探测。
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { seed: seedRows } = await import('./seed.mjs');
  const api = fixture({ db: memoryDb(seedRows) });
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = new Request(`http://127.0.0.1:8000${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
      duplex: 'half',
    });
    const response = await api.invoke(request);
    res.writeHead(response.status, { 'content-type': 'application/json' });
    res.end(await response.text());
  });
  server.listen(8000, '127.0.0.1', () => {
    console.log('fixture function on http://127.0.0.1:8000');
  });
}
