export function createSuite(name) {
  const result = { name, passed: 0, failed: 0, failures: [] };
  const ok = (label, condition, extra) => {
    if (condition) {
      result.passed += 1;
      console.log(`  ok   ${label}`);
    } else {
      result.failed += 1;
      result.failures.push(label);
      console.log(`  FAIL ${label}`, extra === undefined ? '' : extra);
    }
  };
  const finish = () => {
    console.log(`\n${name}: ${result.passed} passed, ${result.failed} failed`);
    if (result.failed) process.exitCode = 1;
    return result;
  };
  return { ok, finish };
}

export async function runStandalone(name, run) {
  const result = await run();
  if (result.failed) process.exitCode = 1;
  return result;
}
