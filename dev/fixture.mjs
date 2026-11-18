// 本地无凭证 fixture：用内存数据跑 functions/routes.mjs 的真实路由。
// 只用于开发期验证，不参与部署（dev/ 与 schema.sql 都在 dist/ 和 functions/ 之外）。
// 身份仅通过显式 dev actor 注入；路由本身从不读取身份头或客户端 role。
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { application } from '../functions/routes.mjs';
import { createPlatformActorResolver } from '../functions/identity.mjs';

export class BackendError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const clone = value => JSON.parse(JSON.stringify(value));

// 线上 SDK 严格校验 select 列名列表：逗号后带空格会被判 database_invalid_operation。
const SELECT_COLUMNS = /^[a-z_][a-z0-9_]*(,[a-z_][a-z0-9_]*)*$/;

function chain(table, store) {
  const state = {
    filters: [],
    order: [],
    limit: 200,
    invalidSelect: false,
  };
  const api = {
    select(columns) {
      if (
        columns !== '*' &&
        typeof columns === 'string' &&
        !SELECT_COLUMNS.test(columns)
      ) {
        state.invalidSelect = true;
      }
      state.columns = columns;
      return api;
    },
    eq(column, value) {
      state.filters.push(row => row[column] === value);
      return api;
    },
    order(column, options) {
      state.order.push({ column, descending: options?.ascending === false });
      return api;
    },
    limit(value) {
      state.limit = value;
      return api;
    },
    insert(row) {
      state.mode = 'insert';
      state.values = clone(row);
      return api;
    },
    update(patch) {
      state.mode = 'update';
      state.patch = clone(patch);
      return api;
    },
    then(resolve, reject) {
      if (state.invalidSelect) {
        resolve({
          data: null,
          error: { code: 'database_invalid_operation', status: 400 },
        });
        return;
      }
      let data;
      let error = null;
      if (state.mode === 'insert') {
        if (store.some(row => row.id === state.values.id)) {
          data = null;
          error = { code: 'duplicate_key', status: 409 };
        } else {
          const row = clone(state.values);
          store.push(row);
          data = [clone(row)];
        }
      } else {
        let result = store.filter(row => state.filters.every(test => test(row)));
        if (state.mode === 'update') {
          result = result.map(row => {
            Object.assign(row, clone(state.patch));
            return row;
          });
        }
        for (const { column, descending } of [...state.order].reverse()) {
          result = result.slice().sort((left, right) => {
            // PostgreSQL timestamptz 按时间点排序，不按 +08:00/Z 字符串字典序。
            const a = column.endsWith('_at') ? Date.parse(left[column]) : String(left[column] ?? '');
            const b = column.endsWith('_at') ? Date.parse(right[column]) : String(right[column] ?? '');
            return (a < b ? -1 : a > b ? 1 : 0) * (descending ? -1 : 1);
          });
        }
        data = result.slice(0, state.limit).map(row => clone(row));
      }
      if (data && state.columns && state.columns !== '*') {
        const columns = state.columns.split(',');
        data = data.map(row =>
          Object.fromEntries(columns.map(column => [column, row[column]])),
        );
      }
      Promise.resolve().then(() => ({ data, error })).then(resolve, reject);
    },
  };
  return api;
}

export function memoryDb(seed) {
  const stores = new Map(
    Object.entries(seed).map(([name, rows]) => [name, clone(rows)]),
  );
  return {
    from: table => {
      if (!stores.has(table)) throw new Error(`unknown table ${table}`);
      return chain(table, stores.get(table));
    },
    dump: () => Object.fromEntries(stores),
  };
}

// 仅 dev：actor key -> 平台 user_id -> app.identities 映射，走与生产相同的范围推导。
export function createDevActorResolver({ db }) {
  return createPlatformActorResolver({
    db, BackendError, ingressVerified: true, // 仅内存依赖，绝不用于生产入口。
    requireUser(ctx) {
      if (!ctx.devActor) throw new BackendError('login_required', 401);
      return { id: `local-${ctx.devActor}` };
    },
  });
}

export function fixture({ db, now, limits, resolver }) {
  const resolveActor = resolver || createDevActorResolver({ db });
  const handle = application({ db, BackendError, resolveActor, now, limits });
  const invoke = async request => {
    // 与 functions/index.ts 一致：路由抛出的 BackendError 要翻译成错误响应。
    try {
      return await handle({ request, devActor: request.devActor ?? null });
    } catch (error) {
      const status = error instanceof BackendError ? error.status : 500;
      if (!(error instanceof BackendError)) console.error(error);
      return Response.json(
        { error: error?.code ?? 'internal_error' },
        { status },
      );
    }
  };
  return {
    db,
    invoke,
    async request(method, url, body, options = {}) {
      const request = new Request(`https://demo.example${url}`, {
        method,
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(options.headers ?? {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      request.devActor = options.actor ?? null;
      const response = await invoke(request);
      if (response.status >= 400) {
        return {
          status: response.status,
          body: await response.json().catch(() => null),
        };
      }
      return { status: response.status, body: await response.json() };
    },
  };
}

export { BackendError as FixtureBackendError };

// 直接运行时起一个本地 API 服务，供 vite 代理或手工探测。
// 这是 dev 专供入口：默认 dev admin；可用 x-dev-actor 切换内存身份。
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DEV_API_PORT || 18000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DEV_API_PORT must be a valid TCP port');
  }
  const { seed: seedRows } = await import('./seed.mjs');
  const api = fixture({ db: memoryDb(seedRows) });
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
      duplex: 'half',
    });
    request.devActor = req.headers['x-dev-actor'] || 'admin';
    const response = await api.invoke(request);
    res.writeHead(response.status, { 'content-type': 'application/json' });
    res.end(await response.text());
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`fixture function on http://127.0.0.1:${port} (dev actor: admin)`);
  });
}
