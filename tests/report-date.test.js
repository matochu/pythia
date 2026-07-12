import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { reportDate } = require('../fixture/report-date.js');

// reportDate must use local calendar components (getFullYear, getMonth, getDate),
// not UTC ISO slicing, so Europe/Madrid keeps the expected 2026-07-06 local day.
const originalTz = process.env.TZ;

try {
  process.env.TZ = 'Europe/Madrid';
  assert.equal(reportDate(new Date(2026, 6, 6)), '2026-07-06');
} finally {
  if (originalTz === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = originalTz;
  }
}
