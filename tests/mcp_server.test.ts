import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { initSchema, setDbForTesting } from '../src/server/db/database.js';
import { seedDataset } from '../src/server/db/seed.js';
import { signupUser } from '../src/server/services/authService.js';

describe('Twiggy MCP Server (Streamable HTTP /mcp)', () => {
  let db: DatabaseSync;
  let server: any;
  let baseUrl: string;
  let token: string;

  beforeAll(async () => {
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    initSchema(db);
    seedDataset(db);
    setDbForTesting(db);

    const signup = signupUser(db, {
      email: 'mcp@test.in',
      name: 'MCP Client',
      password: 'Password123!',
      city: 'Bengaluru',
      dietary_preference: 'veg',
      allergens: ['peanut'],
    });
    token = signup.token;

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    setDbForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('rejects unauthenticated requests to /mcp with 401', async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'initialize', id: 1 }),
    });
    expect(res.status).toBe(401);
  });

  it('connects with real MCP SDK StreamableHTTPClientTransport, lists 8 tools, and executes full order flow', async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });
    const client = new Client({ name: 'vitest-mcp-client', version: '1.0.0' }, { capabilities: {} });
    await client.connect(transport);

    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ]);

    // 1. search_restaurants
    const searchRes: any = await client.callTool({ name: 'search_restaurants', arguments: { city: 'Bengaluru', limit: 3 } });
    expect(searchRes.isError).toBeFalsy();
    expect(searchRes.structuredContent.restaurants.length).toBeGreaterThan(0);

    // 2. get_menu on R001
    const menuRes: any = await client.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R001' } });
    expect(menuRes.isError).toBeFalsy();

    // 3. add_to_cart with D0005 (safe veg)
    const addRes: any = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0005', quantity: 1 } });
    expect(addRes.isError).toBeFalsy();

    // 4. view_cart
    const cartRes: any = await client.callTool({ name: 'view_cart', arguments: {} });
    expect(cartRes.structuredContent.cart.items).toHaveLength(1);

    // 5. preview_order
    const prevRes: any = await client.callTool({ name: 'preview_order', arguments: {} });
    const confirmationId = prevRes.structuredContent.preview.confirmation_id;
    expect(confirmationId).toMatch(/^conf_/);

    // 6. place_order
    const placeRes: any = await client.callTool({
      name: 'place_order',
      arguments: { confirmation_id: confirmationId },
    });
    const orderId = placeRes.structuredContent.order.id;
    expect(orderId).toMatch(/^ORD-/);

    // 7. track_order
    const trackRes: any = await client.callTool({ name: 'track_order', arguments: { order_id: orderId } });
    expect(trackRes.structuredContent.order.status).toBe('PLACED');

    // 8. cancel_order
    const cancelRes: any = await client.callTool({ name: 'cancel_order', arguments: { order_id: orderId } });
    expect(cancelRes.structuredContent.order.status).toBe('CANCELLED');

    await client.close();
  });
});
