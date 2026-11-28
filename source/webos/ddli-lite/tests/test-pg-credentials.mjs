import {randomBytes} from 'node:crypto';

if (!process.env.AITAB_TEST_PG_PASSWORD) {
  process.env.AITAB_TEST_PG_PASSWORD = randomBytes(24).toString('hex');
}

export const testPgPassword = process.env.AITAB_TEST_PG_PASSWORD;
export const testPgPasswordUrl = encodeURIComponent(testPgPassword);
