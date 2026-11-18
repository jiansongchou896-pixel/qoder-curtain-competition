// 聚合运行 P1 回归套件：node dev/check-p1.mjs
import { run as identity } from './check-p1-identity.mjs';
import { run as state } from './check-p1-state.mjs';
import { run as concurrency } from './check-p1-concurrency.mjs';
import { run as pagination } from './check-p1-pagination.mjs';
import { run as time } from './check-p1-time.mjs';
import { run as boundaries } from './check-p1-boundaries.mjs';
import { run as replay } from './check-p1-replay.mjs';

const suites = [identity, state, concurrency, pagination, time, boundaries, replay];
let passed = 0;
let failed = 0;

for (const run of suites) {
  const result = await run();
  passed += result.passed;
  failed += result.failed;
}

console.log(`\nP1 total: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
