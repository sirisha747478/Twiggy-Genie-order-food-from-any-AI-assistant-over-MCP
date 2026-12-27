import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  CommerceError,
  getMenu,
  getRestaurantById,
  getUsualOrder,
  listUserOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from '../services/commerceService.js';
import { orderEventBus } from '../services/orderSimulator.js';
import type { DietaryPreference } from '../types.js';

export const commerceRouter = Router();

commerceRouter.use(requireAuth);

function handleCommerceError(res: any, err: unknown): void {
  if (err instanceof CommerceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  console.error('Commerce API error:', err);
  res.status(500).json({ error: 'Internal commerce server error.' });
}

// Restaurants & Menus
commerceRouter.get('/restaurants', (req: AuthenticatedRequest, res) => {
  try {
    const q = req.query;
    const restaurants = searchRestaurants(getDb(), req.user!, {
      city: typeof q.city === 'string' ? q.city : undefined,
      cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
      query: typeof q.query === 'string' ? q.query : undefined,
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_price_band: q.max_price_band ? Number(q.max_price_band) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      max_dish_price: q.max_dish_price ? Number(q.max_dish_price) : undefined,
      only_open: q.only_open === 'false' ? false : true,
      diet: typeof q.diet === 'string' ? (q.diet as DietaryPreference) : undefined,
      exclude_allergens: typeof q.exclude_allergens === 'string' ? q.exclude_allergens.split(',').filter(Boolean) : undefined,
      limit: q.limit ? Number(q.limit) : undefined,
    });
    res.json({ restaurants });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

commerceRouter.get('/restaurants/:id', (req: AuthenticatedRequest, res) => {
  try {
    const restaurant = getRestaurantById(getDb(), String(req.params.id), req.user!);
    res.json({ restaurant });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

commerceRouter.get('/restaurants/:id/menu', (req: AuthenticatedRequest, res) => {
  try {
    const q = req.query;
    const menu = getMenu(getDb(), req.user!, String(req.params.id), {
      query: typeof q.query === 'string' ? q.query : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_spice: q.min_spice ? Number(q.min_spice) : undefined,
      max_spice: q.max_spice ? Number(q.max_spice) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      safe_only: q.safe_only === 'false' ? false : true,
    });
    res.json(menu);
  } catch (err) {
    handleCommerceError(res, err);
  }
});

// Cart
commerceRouter.get('/cart', (req: AuthenticatedRequest, res) => {
  try {
    const cart = viewCart(getDb(), req.user!);
    res.json({ cart });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

const addCartSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(50).optional(),
  replace_restaurant: z.boolean().optional(),
});

commerceRouter.post('/cart/items', (req: AuthenticatedRequest, res) => {
  const parsed = addCartSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item payload.', details: parsed.error.flatten() });
    return;
  }
  try {
    const cart = addToCart(getDb(), req.user!, parsed.data);
    res.json({ cart });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

const updateCartSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

commerceRouter.patch('/cart/items/:dishId', (req: AuthenticatedRequest, res) => {
  const parsed = updateCartSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quantity payload.', details: parsed.error.flatten() });
    return;
  }
  try {
    const cart = updateCartItem(getDb(), req.user!, {
      dish_id: String(req.params.dishId),
      quantity: parsed.data.quantity,
    });
    res.json({ cart });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

commerceRouter.delete('/cart', (req: AuthenticatedRequest, res) => {
  try {
    const cart = clearCart(getDb(), req.user!);
    res.json({ cart });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

// Orders
commerceRouter.post('/orders/preview', (req: AuthenticatedRequest, res) => {
  try {
    const maxBudget = typeof req.body?.max_budget === 'number' ? req.body.max_budget : undefined;
    const preview = previewOrder(getDb(), req.user!, { max_budget: maxBudget });
    res.json({ preview });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

const placeOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  high_value_confirmed: z.boolean().optional(),
});

commerceRouter.post('/orders', (req: AuthenticatedRequest, res) => {
  const parsed = placeOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'confirmation_id is required to place an order.', details: parsed.error.flatten() });
    return;
  }
  try {
    const order = placeOrder(getDb(), req.user!, parsed.data);
    res.status(201).json({ order });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

commerceRouter.get('/orders', (req: AuthenticatedRequest, res) => {
  try {
    const orders = listUserOrders(getDb(), req.user!);
    res.json({ orders });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

commerceRouter.get('/orders/usual/recommendation', (req: AuthenticatedRequest, res) => {
  try {
    const usual = getUsualOrder(getDb(), req.user!);
    res.json({ usual });
  } catch (err) {
    handleCommerceError(res, err);
  }
});

commerceRouter.get('/orders/:id', (req: AuthenticatedRequest, res) => {
  try {
    const tracking = trackOrder(getDb(), req.user!, String(req.params.id));
    res.json(tracking);
  } catch (err) {
    handleCommerceError(res, err);
  }
});

commerceRouter.post('/orders/:id/cancel', (req: AuthenticatedRequest, res) => {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const tracking = cancelOrder(getDb(), req.user!, String(req.params.id), reason);
    res.json(tracking);
  } catch (err) {
    handleCommerceError(res, err);
  }
});

// SSE endpoint for live order status updates
commerceRouter.get('/orders/:id/stream', (req: AuthenticatedRequest, res) => {
  try {
    const orderId = String(req.params.id);
    const initial = trackOrder(getDb(), req.user!, orderId);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`event: snapshot\ndata: ${JSON.stringify(initial)}\n\n`);

    const listener = (eventPayload: unknown) => {
      res.write(`event: status\ndata: ${JSON.stringify(eventPayload)}\n\n`);
    };

    orderEventBus.on(`order:${orderId}`, listener);
    req.on('close', () => {
      orderEventBus.off(`order:${orderId}`, listener);
    });
  } catch (err) {
    handleCommerceError(res, err);
  }
});
