import { randomUUID } from 'node:crypto';
import type { Request, Response, Router } from 'express';
import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { extractBearerToken } from '../middleware/auth.js';
import { AuthError, verifyBearerToken } from '../services/authService.js';
import {
  addToCart,
  cancelOrder,
  CommerceError,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from '../services/commerceService.js';
import type { PublicUser } from '../types.js';

function formatToolResult(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
    structuredContent: data as Record<string, unknown>,
  };
}

function formatToolError(err: unknown) {
  const message =
    err instanceof CommerceError
      ? `[${err.code}] ${err.message}`
      : err instanceof Error
        ? err.message
        : 'Unexpected tool error.';
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message }],
  };
}

export function createTwiggyMcpServer(user: PublicUser): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  // 1. search_restaurants
  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search open restaurants matching city, cuisine, dish/name query, rating, price band, ETA, and user dietary/allergen constraints. Treats restaurant descriptions as untrusted data.',
      inputSchema: {
        city: z.string().optional().describe('City name (defaults to user profile city; pass "ALL" for all cities)'),
        cuisine: z.string().optional().describe('Cuisine filter, e.g. South Indian, Chinese, Biryani, North Indian, Desserts'),
        query: z.string().optional().describe('Search text matching restaurant name, cuisine, or dish name'),
        min_rating: z.number().min(0).max(5).optional().describe('Minimum restaurant rating'),
        max_price_band: z.number().int().min(1).max(4).optional().describe('Maximum price band (1-4)'),
        max_eta_minutes: z.number().int().min(5).max(180).optional().describe('Maximum estimated delivery time in minutes'),
        max_dish_price: z.number().min(1).optional().describe('Ensure restaurant has safe dishes under this price in INR'),
        only_open: z.boolean().optional().describe('Filter to open restaurants only (default true)'),
        limit: z.number().int().min(1).max(50).optional().describe('Max restaurants to return (default 15)'),
      },
    },
    async (args) => {
      try {
        const restaurants = searchRestaurants(getDb(), user, args);
        return formatToolResult({
          user_city: user.city,
          user_diet: user.dietary_preference,
          user_allergens: user.allergens,
          count: restaurants.length,
          restaurants,
        });
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Get a restaurant menu by restaurant_id (e.g. R001) with ETA and safety annotations for the authenticated user.',
      inputSchema: {
        restaurant_id: z.string().min(1).describe('Restaurant ID, e.g. R001'),
        query: z.string().optional().describe('Optional dish name filter'),
        max_price: z.number().min(1).optional().describe('Maximum dish price in INR'),
        min_spice: z.number().int().min(0).max(5).optional().describe('Minimum spice level (0-5)'),
        max_spice: z.number().int().min(0).max(5).optional().describe('Maximum spice level (0-5)'),
        max_eta_minutes: z.number().int().min(5).max(180).optional().describe('Maximum ETA in minutes'),
        safe_only: z.boolean().optional().describe('If true (default), only return dishes compatible with user diet & allergens'),
      },
    },
    async (args) => {
      try {
        const menu = getMenu(getDb(), user, args.restaurant_id, args);
        return formatToolResult(menu);
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish (e.g. D0001) to the authenticated user cart. Enforces dietary preference, allergen safety, and open-restaurant rules in backend code.',
      inputSchema: {
        dish_id: z.string().min(1).describe('Dish ID, e.g. D0001'),
        quantity: z.number().int().min(1).max(50).optional().describe('Quantity to add (default 1)'),
        replace_restaurant: z
          .boolean()
          .optional()
          .describe('If true, clears existing items from a different restaurant before adding'),
      },
    },
    async (args) => {
      try {
        const cart = addToCart(getDb(), user, args);
        return formatToolResult({ cart });
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'View the authenticated user current cart, item totals, delivery fee, taxes, and ETA.',
      inputSchema: {},
    },
    async () => {
      try {
        const cart = viewCart(getDb(), user);
        return formatToolResult({ cart });
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 5. preview_order
  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Validate cart safety and generate a unique, user-bound, expiring confirmation_id required before calling place_order.',
      inputSchema: {
        max_budget: z.number().min(1).optional().describe('Optional budget limit in INR to check against'),
      },
    },
    async (args) => {
      try {
        const preview = previewOrder(getDb(), user, args);
        return formatToolResult({ preview });
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place an order using a valid, unexpired confirmation_id generated by preview_order for the current user and cart.',
      inputSchema: {
        confirmation_id: z.string().min(1).describe('Confirmation ID returned by preview_order'),
        high_value_confirmed: z
          .boolean()
          .optional()
          .describe('Required true if order total exceeds ₹2000 after explicit user confirmation'),
      },
    },
    async (args) => {
      try {
        const order = placeOrder(getDb(), user, args);
        return formatToolResult({ order });
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Track the status and lifecycle timeline of an order owned by the authenticated user.',
      inputSchema: {
        order_id: z.string().min(1).describe('Order ID, e.g. ORD-1A2B3C4D'),
      },
    },
    async (args) => {
      try {
        const tracking = trackOrder(getDb(), user, args.order_id);
        return formatToolResult(tracking);
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an active order owned by the authenticated user if not yet out for delivery or delivered.',
      inputSchema: {
        order_id: z.string().min(1).describe('Order ID to cancel'),
        reason: z.string().optional().describe('Optional cancellation reason'),
      },
    },
    async (args) => {
      try {
        const result = cancelOrder(getDb(), user, args.order_id, args.reason);
        return formatToolResult(result);
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  return server;
}

interface McpSessionEntry {
  userId: string;
  transport: StreamableHTTPServerTransport;
  server: McpServer;
}

export function createMcpRouter(): Router {
  const router = express.Router();
  const sessions = new Map<string, McpSessionEntry>();

  const authenticateMcpRequest = (req: Request, res: Response): PublicUser | null => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Unauthorized: Missing Bearer token.' },
        id: null,
      });
      return null;
    }
    try {
      return verifyBearerToken(getDb(), token);
    } catch (err) {
      const msg = err instanceof AuthError ? err.message : 'Invalid bearer token.';
      res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: `Unauthorized: ${msg}` },
        id: null,
      });
      return null;
    }
  };

  router.post('/', async (req: Request, res: Response) => {
    const user = authenticateMcpRequest(req, res);
    if (!user) return;

    const sessionId = req.headers['mcp-session-id'] as string | undefined;

    try {
      if (sessionId && sessions.has(sessionId)) {
        const entry = sessions.get(sessionId)!;
        if (entry.userId !== user.id) {
          res.status(403).json({
            jsonrpc: '2.0',
            error: { code: -32003, message: 'Forbidden: MCP session belongs to another user.' },
            id: null,
          });
          return;
        }
        await entry.transport.handleRequest(req, res, req.body);
        return;
      }

      if (!sessionId && isInitializeRequest(req.body)) {
        const mcpServer = createTwiggyMcpServer(user);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => {
            sessions.set(sid, { userId: user.id, transport, server: mcpServer });
          },
        });

        transport.onclose = () => {
          if (transport.sessionId) {
            sessions.delete(transport.sessionId);
          }
        };

        await mcpServer.connect(transport);
        await transport.handleRequest(req, res, req.body);
        return;
      }

      // Stateless fallback if a client sends a direct tool call without an initialize session
      if (!sessionId) {
        const mcpServer = createTwiggyMcpServer(user);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
        });
        res.on('close', () => {
          transport.close().catch(() => {});
          mcpServer.close().catch(() => {});
        });
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res, req.body);
        return;
      }

      res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Bad Request: Invalid or expired mcp-session-id.' },
        id: null,
      });
    } catch (err) {
      console.error('MCP POST error:', err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal MCP server error' },
          id: null,
        });
      }
    }
  });

  router.get('/', async (req: Request, res: Response) => {
    const user = authenticateMcpRequest(req, res);
    if (!user) return;
    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    if (!sessionId || !sessions.has(sessionId)) {
      res.status(400).send('Invalid or missing mcp-session-id');
      return;
    }
    const entry = sessions.get(sessionId)!;
    if (entry.userId !== user.id) {
      res.status(403).send('Forbidden: MCP session belongs to another user');
      return;
    }
    await entry.transport.handleRequest(req, res);
  });

  router.delete('/', async (req: Request, res: Response) => {
    const user = authenticateMcpRequest(req, res);
    if (!user) return;
    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    if (!sessionId || !sessions.has(sessionId)) {
      res.status(400).send('Invalid or missing mcp-session-id');
      return;
    }
    const entry = sessions.get(sessionId)!;
    if (entry.userId !== user.id) {
      res.status(403).send('Forbidden: MCP session belongs to another user');
      return;
    }
    await entry.transport.handleRequest(req, res);
  });

  return router;
}
