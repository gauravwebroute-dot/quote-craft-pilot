import test from 'node:test';
import assert from 'node:assert/strict';
import { odooCall } from './odooCrossCheck.js';
import { createQuoteStore } from '../lib/quoteStoreSupabase.js';

test('Odoo HTML response gives a readable error', async () => {
  const realFetch = globalThis.fetch;
  process.env.ODOO_URL = 'https://example.odoo.com';
  globalThis.fetch = async () => new Response('<!DOCTYPE html><html></html>', { status: 200 });
  try {
    await assert.rejects(() => odooCall('common', 'version', []), /Odoo returned a web page instead of data/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Supabase HTML error body gives a readable error', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('<!DOCTYPE html><html><title>526</title></html>', { status: 526 });
  try {
    const store = createQuoteStore({ url: 'https://x.supabase.co', key: 'k' });
    const fn = Object.values(store).find((f) => typeof f === 'function');
    await assert.rejects(() => store.getCurrentDraftSequenceId?.() ?? fn(), (e) => !/<!DOCTYPE/i.test(e.message));
  } finally {
    globalThis.fetch = realFetch;
  }
});
