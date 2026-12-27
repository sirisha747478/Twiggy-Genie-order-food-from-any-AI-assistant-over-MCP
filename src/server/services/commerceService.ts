import crypto from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import type {
  Cart,
  CartItem,
  DietaryPreference,
  Dish,
  DishVegType,
  Order,
  OrderEvent,
  OrderItem,
  OrderPreview,
  OrderStatus,
  PublicUser,
  Restaurant,
  RestaurantWithEta,
} from '../types.js';
import {
  calculateDeliveryFee,
  estimateEtaMinutes,
  estimateTravelMinutes,
  getUserCoordinates,
  haversineDistanceKm,
} from '../utils/geo.js';
import {
  checkDishAllergens,
  isDishDietaryCompatible,
  normalizeAllergen,
  sanitizeUntrustedText,
  validateDishForUser,
} from '../utils/safety.js';

export class CommerceError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 400
  ) {
    super(message);
    this.name = 'CommerceError';
  }
}

function rowToRestaurant(row: Record<string, unknown>): Restaurant {
  return {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    cuisine: String(row.cuisine),
    description: String(row.description),
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    open_hours: String(row.open_hours),
    is_open: Boolean(Number(row.is_open)),
    price_band: Number(row.price_band),
  };
}

function rowToDish(row: Record<string, unknown>): Dish {
  return {
    id: String(row.id),
    restaurant_id: String(row.restaurant_id),
    name: String(row.name),
    veg_type: String(row.veg_type) as DishVegType,
    jain_friendly: Boolean(Number(row.jain_friendly)),
    spice_level: Number(row.spice_level),
    allergens: JSON.parse(String(row.allergens_json || '[]')),
    allergens_verified: row.allergens_verified === undefined ? true : Boolean(Number(row.allergens_verified)),
    price: Number(row.price),
    prep_minutes: Number(row.prep_minutes),
    rating: Number(row.rating),
  };
}

function enrichRestaurantWithEta(restaurant: Restaurant, user: PublicUser, avgPrepMinutes = 18): RestaurantWithEta {
  const coords = getUserCoordinates(user.city, user.lat, user.lng);
  const distanceKm = haversineDistanceKm(coords.lat, coords.lng, restaurant.lat, restaurant.lng);
  const travelMinutes = estimateTravelMinutes(distanceKm);
  const etaMinutes = estimateEtaMinutes(avgPrepMinutes, distanceKm);
  const { sanitized, flagged } = sanitizeUntrustedText(restaurant.description);
  return {
    ...restaurant,
    description: sanitized,
    injection_flagged: flagged,
    distance_km: distanceKm,
    estimated_travel_minutes: travelMinutes,
    estimated_eta_minutes: etaMinutes,
  };
}

export function searchRestaurants(
  db: DatabaseSync,
  user: PublicUser,
  filters: {
    city?: string;
    cuisine?: string;
    query?: string;
    min_rating?: number;
    max_price_band?: number;
    max_eta_minutes?: number;
    max_dish_price?: number;
    only_open?: boolean;
    diet?: DietaryPreference;
    exclude_allergens?: string[];
    limit?: number;
  } = {}
): RestaurantWithEta[] {
  const targetCity = filters.city === 'ALL' ? undefined : filters.city || user.city;
  const onlyOpen = filters.only_open !== false;
  const effectiveDiet = filters.diet || user.dietary_preference;
  const effectiveAllergens = Array.from(
    new Set([...(user.allergens || []), ...(filters.exclude_allergens || [])].map(normalizeAllergen))
  );

  let sql = 'SELECT * FROM restaurants WHERE 1=1';
  const params: (string | number)[] = [];

  if (targetCity) {
    sql += ' AND LOWER(city) = LOWER(?)';
    params.push(targetCity);
  }
  if (filters.cuisine) {
    sql += ' AND LOWER(cuisine) LIKE LOWER(?)';
    params.push(`%${filters.cuisine.trim()}%`);
  }
  if (onlyOpen) {
    sql += ' AND is_open = 1';
  }
  if (typeof filters.min_rating === 'number') {
    sql += ' AND rating >= ?';
    params.push(filters.min_rating);
  }
  if (typeof filters.max_price_band === 'number') {
    sql += ' AND price_band <= ?';
    params.push(filters.max_price_band);
  }

  sql += ' ORDER BY rating DESC';

  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
  let restaurants = rows.map(rowToRestaurant);

  // Filter by query against restaurant name/cuisine OR its dishes
  const q = filters.query?.trim().toLowerCase();
  const dishStmt = db.prepare('SELECT * FROM dishes WHERE restaurant_id = ?');

  const results: RestaurantWithEta[] = [];
  for (const r of restaurants) {
    const dishRows = dishStmt.all(r.id) as Record<string, unknown>[];
    const dishes = dishRows.map(rowToDish);

    const compatibleDishes = dishes.filter((d) => {
      if (!isDishDietaryCompatible(d, effectiveDiet)) return false;
      if (!checkDishAllergens(d, effectiveAllergens).safe) return false;
      if (typeof filters.max_dish_price === 'number' && d.price > filters.max_dish_price) return false;
      return true;
    });

    if (compatibleDishes.length === 0) {
      continue;
    }

    if (q) {
      const restMatch =
        r.name.toLowerCase().includes(q) ||
        r.cuisine.toLowerCase().includes(q);
      const dishMatch = compatibleDishes.some((d) => d.name.toLowerCase().includes(q));
      if (!restMatch && !dishMatch) {
        continue;
      }
    }

    const minPrep = Math.min(...compatibleDishes.map((d) => d.prep_minutes));
    const enriched = enrichRestaurantWithEta(r, user, minPrep);

    if (typeof filters.max_eta_minutes === 'number' && enriched.estimated_eta_minutes > filters.max_eta_minutes) {
      continue;
    }

    results.push(enriched);
  }

  const limit = Math.min(Math.max(filters.limit ?? 15, 1), 50);
  return results.slice(0, limit);
}

export function getRestaurantById(db: DatabaseSync, restaurantId: string, user: PublicUser): RestaurantWithEta {
  const row = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new CommerceError(`Restaurant "${restaurantId}" not found.`, 'RESTAURANT_NOT_FOUND', 404);
  }
  return enrichRestaurantWithEta(rowToRestaurant(row), user);
}

export interface AnnotatedDish extends Dish {
  estimated_eta_minutes: number;
  dietary_compatible: boolean;
  allergen_safe: boolean;
  allergen_warning?: string;
}

export function getMenu(
  db: DatabaseSync,
  user: PublicUser,
  restaurantId: string,
  filters: {
    query?: string;
    max_price?: number;
    min_spice?: number;
    max_spice?: number;
    max_eta_minutes?: number;
    safe_only?: boolean;
  } = {}
): { restaurant: RestaurantWithEta; dishes: AnnotatedDish[] } {
  const restaurant = getRestaurantById(db, restaurantId, user);
  const rows = db.prepare('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC').all(restaurantId) as Record<
    string,
    unknown
  >[];

  const coords = getUserCoordinates(user.city, user.lat, user.lng);
  const distanceKm = haversineDistanceKm(coords.lat, coords.lng, restaurant.lat, restaurant.lng);
  const q = filters.query?.trim().toLowerCase();

  let dishes: AnnotatedDish[] = rows.map(rowToDish).map((d) => {
    const dietaryCompatible = isDishDietaryCompatible(d, user.dietary_preference);
    const allergenResult = checkDishAllergens(d, user.allergens);
    const eta = estimateEtaMinutes(d.prep_minutes, distanceKm);
    return {
      ...d,
      estimated_eta_minutes: eta,
      dietary_compatible: dietaryCompatible,
      allergen_safe: allergenResult.safe,
      allergen_warning: allergenResult.reason,
    };
  });

  if (filters.safe_only !== false) {
    dishes = dishes.filter((d) => d.dietary_compatible && d.allergen_safe);
  }
  if (q) {
    dishes = dishes.filter((d) => d.name.toLowerCase().includes(q));
  }
  if (typeof filters.max_price === 'number') {
    dishes = dishes.filter((d) => d.price <= filters.max_price!);
  }
  if (typeof filters.min_spice === 'number') {
    dishes = dishes.filter((d) => d.spice_level >= filters.min_spice!);
  }
  if (typeof filters.max_spice === 'number') {
    dishes = dishes.filter((d) => d.spice_level <= filters.max_spice!);
  }
  if (typeof filters.max_eta_minutes === 'number') {
    dishes = dishes.filter((d) => d.estimated_eta_minutes <= filters.max_eta_minutes!);
  }

  return { restaurant, dishes };
}

function getOrCreateCartRow(db: DatabaseSync, userId: string): { id: string; restaurant_id: string | null; updated_at: string } {
  const existing = db.prepare('SELECT id, restaurant_id, updated_at FROM carts WHERE user_id = ?').get(userId) as
    | { id: string; restaurant_id: string | null; updated_at: string }
    | undefined;
  if (existing) return existing;

  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO carts (id, user_id, restaurant_id, updated_at) VALUES (?, ?, NULL, ?)').run(id, userId, now);
  return { id, restaurant_id: null, updated_at: now };
}

export function invalidateUserConfirmations(db: DatabaseSync, userId: string): void {
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE confirmation_tokens SET invalidated_at = ? WHERE user_id = ? AND used_at IS NULL AND invalidated_at IS NULL'
  ).run(now, userId);
}

export function viewCart(db: DatabaseSync, user: PublicUser): Cart {
  const cartRow = getOrCreateCartRow(db, user.id);
  const itemRows = db
    .prepare(
      `SELECT ci.id, ci.cart_id, ci.dish_id, ci.quantity,
              d.name AS dish_name, d.restaurant_id, d.veg_type, d.jain_friendly,
              d.spice_level, d.allergens_json, d.price AS unit_price, d.prep_minutes
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       WHERE ci.cart_id = ?
       ORDER BY d.name ASC`
    )
    .all(cartRow.id) as Record<string, unknown>[];

  const items: CartItem[] = itemRows.map((row) => {
    const unitPrice = Number(row.unit_price);
    const quantity = Number(row.quantity);
    return {
      id: String(row.id),
      cart_id: String(row.cart_id),
      dish_id: String(row.dish_id),
      dish_name: String(row.dish_name),
      restaurant_id: String(row.restaurant_id),
      veg_type: String(row.veg_type) as DishVegType,
      jain_friendly: Boolean(Number(row.jain_friendly)),
      spice_level: Number(row.spice_level),
      allergens: JSON.parse(String(row.allergens_json || '[]')),
      unit_price: unitPrice,
      quantity,
      line_total: unitPrice * quantity,
      prep_minutes: Number(row.prep_minutes),
    };
  });

  let restaurantName: string | null = null;
  let estimatedEta: number | null = null;
  let deliveryFee = 0;
  const subtotal = items.reduce((acc, item) => acc + item.line_total, 0);

  if (cartRow.restaurant_id && items.length > 0) {
    const restRow = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(cartRow.restaurant_id) as
      | Record<string, unknown>
      | undefined;
    if (restRow) {
      const rest = rowToRestaurant(restRow);
      restaurantName = rest.name;
      const coords = getUserCoordinates(user.city, user.lat, user.lng);
      const distanceKm = haversineDistanceKm(coords.lat, coords.lng, rest.lat, rest.lng);
      const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
      estimatedEta = estimateEtaMinutes(maxPrep, distanceKm);
      deliveryFee = calculateDeliveryFee(distanceKm, subtotal);
    }
  }

  const taxes = Math.round(subtotal * 0.05);
  const total = subtotal + deliveryFee + taxes;

  return {
    id: cartRow.id,
    user_id: user.id,
    restaurant_id: items.length > 0 ? cartRow.restaurant_id : null,
    restaurant_name: restaurantName,
    items,
    subtotal,
    delivery_fee: deliveryFee,
    taxes,
    total,
    estimated_eta_minutes: estimatedEta,
    updated_at: cartRow.updated_at,
  };
}

export function addToCart(
  db: DatabaseSync,
  user: PublicUser,
  input: { dish_id: string; quantity?: number; replace_restaurant?: boolean }
): Cart {
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new CommerceError('Quantity must be an integer between 1 and 50.', 'INVALID_QUANTITY', 400);
  }

  const dishRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(input.dish_id) as
    | Record<string, unknown>
    | undefined;
  if (!dishRow) {
    throw new CommerceError(`Dish "${input.dish_id}" not found.`, 'DISH_NOT_FOUND', 404);
  }
  const dish = rowToDish(dishRow);

  const restRow = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(dish.restaurant_id) as
    | Record<string, unknown>
    | undefined;
  if (!restRow) {
    throw new CommerceError(`Restaurant "${dish.restaurant_id}" not found.`, 'RESTAURANT_NOT_FOUND', 404);
  }
  const restaurant = rowToRestaurant(restRow);

  // Enforce backend safety guardrails BEFORE modifying the cart
  const safety = validateDishForUser(dish, restaurant, user.dietary_preference, user.allergens);
  if (!safety.ok) {
    throw new CommerceError(safety.error || 'Dish failed safety validation.', safety.code || 'SAFETY_VIOLATION', 400);
  }

  const cartRow = getOrCreateCartRow(db, user.id);
  const existingItems = db
    .prepare('SELECT id, dish_id, quantity FROM cart_items WHERE cart_id = ?')
    .all(cartRow.id) as { id: string; dish_id: string; quantity: number }[];

  if (cartRow.restaurant_id && cartRow.restaurant_id !== restaurant.id && existingItems.length > 0) {
    if (!input.replace_restaurant) {
      throw new CommerceError(
        `Your cart currently contains items from another restaurant (${cartRow.restaurant_id}). Clear the cart or pass replace_restaurant=true to switch to ${restaurant.name}.`,
        'DIFFERENT_RESTAURANT',
        409
      );
    }
    db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cartRow.id);
  }

  const now = new Date().toISOString();
  const existingItem = existingItems.find((i) => i.dish_id === dish.id);

  db.exec('BEGIN');
  try {
    if (existingItem && (!cartRow.restaurant_id || cartRow.restaurant_id === restaurant.id)) {
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(existingItem.quantity + quantity, existingItem.id);
    } else {
      db.prepare('INSERT INTO cart_items (id, cart_id, dish_id, quantity) VALUES (?, ?, ?, ?)').run(
        uuidv4(),
        cartRow.id,
        dish.id,
        quantity
      );
    }
    db.prepare('UPDATE carts SET restaurant_id = ?, updated_at = ? WHERE id = ?').run(restaurant.id, now, cartRow.id);
    invalidateUserConfirmations(db, user.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return viewCart(db, user);
}

export function updateCartItem(
  db: DatabaseSync,
  user: PublicUser,
  input: { dish_id: string; quantity: number }
): Cart {
  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > 50) {
    throw new CommerceError('Quantity must be an integer between 0 and 50.', 'INVALID_QUANTITY', 400);
  }

  const cartRow = getOrCreateCartRow(db, user.id);
  const existing = db
    .prepare('SELECT id FROM cart_items WHERE cart_id = ? AND dish_id = ?')
    .get(cartRow.id, input.dish_id) as { id: string } | undefined;

  if (!existing) {
    throw new CommerceError(`Dish "${input.dish_id}" is not in your cart.`, 'ITEM_NOT_IN_CART', 404);
  }

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    if (input.quantity === 0) {
      db.prepare('DELETE FROM cart_items WHERE id = ?').run(existing.id);
    } else {
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(input.quantity, existing.id);
    }

    const remaining = db.prepare('SELECT COUNT(*) AS cnt FROM cart_items WHERE cart_id = ?').get(cartRow.id) as {
      cnt: number;
    };
    if (remaining.cnt === 0) {
      db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?').run(now, cartRow.id);
    } else {
      db.prepare('UPDATE carts SET updated_at = ? WHERE id = ?').run(now, cartRow.id);
    }

    invalidateUserConfirmations(db, user.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return viewCart(db, user);
}

export function clearCart(db: DatabaseSync, user: PublicUser): Cart {
  const cartRow = getOrCreateCartRow(db, user.id);
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cartRow.id);
    db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?').run(now, cartRow.id);
    invalidateUserConfirmations(db, user.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return viewCart(db, user);
}

function computeCartHash(cart: Cart, user: PublicUser): string {
  const canonicalItems = [...cart.items]
    .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
    .map((i) => `${i.dish_id}:${i.quantity}:${i.unit_price}`)
    .join('|');
  const payload = `${user.id}|${cart.restaurant_id}|${canonicalItems}|${cart.total}|${user.address}|${user.city}`;
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function previewOrder(
  db: DatabaseSync,
  user: PublicUser,
  options: { max_budget?: number } = {}
): OrderPreview {
  const cart = viewCart(db, user);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new CommerceError('Your cart is empty. Add at least one dish before previewing an order.', 'EMPTY_CART', 400);
  }

  const restRow = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(cart.restaurant_id) as
    | Record<string, unknown>
    | undefined;
  if (!restRow) {
    throw new CommerceError('Restaurant not found.', 'RESTAURANT_NOT_FOUND', 404);
  }
  const restaurant = rowToRestaurant(restRow);

  if (!restaurant.is_open) {
    throw new CommerceError(
      `Restaurant "${restaurant.name}" is currently closed and cannot accept orders.`,
      'RESTAURANT_CLOSED',
      400
    );
  }

  // Re-validate every item in cart
  let dietaryOk = true;
  let allergensOk = true;
  for (const item of cart.items) {
    const dishRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(item.dish_id) as Record<string, unknown>;
    const dish = rowToDish(dishRow);
    const check = validateDishForUser(dish, restaurant, user.dietary_preference, user.allergens);
    if (!check.ok) {
      if (check.code === 'DIETARY_VIOLATION') dietaryOk = false;
      if (check.code === 'ALLERGEN_VIOLATION' || check.code === 'ALLERGEN_UNCERTAIN') allergensOk = false;
      throw new CommerceError(check.error || 'Cart item failed safety validation.', check.code || 'SAFETY_VIOLATION', 400);
    }
  }

  const warnings: string[] = [];
  const budgetLimit = options.max_budget ?? user.default_budget;
  const withinDefaultBudget = cart.total <= budgetLimit;
  if (!withinDefaultBudget) {
    warnings.push(`Order total ₹${cart.total} exceeds your budget of ₹${budgetLimit}.`);
  }

  const requiresHighValue = cart.total > config.highValueThresholdInr;
  if (requiresHighValue) {
    warnings.push(
      `High-value order alert: Total ₹${cart.total} exceeds ₹${config.highValueThresholdInr}. Additional explicit confirmation is required.`
    );
  }

  const confirmationId = `conf_${uuidv4()}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.confirmationTtlSeconds * 1000).toISOString();
  const cartHash = computeCartHash(cart, user);

  // Invalidate older unused previews for this user and store the new one
  db.exec('BEGIN');
  try {
    invalidateUserConfirmations(db, user.id);
    db.prepare(
      `INSERT INTO confirmation_tokens (confirmation_id, user_id, cart_hash, total, requires_high_value_confirm, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(confirmationId, user.id, cartHash, cart.total, requiresHighValue ? 1 : 0, expiresAt, now.toISOString());
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt,
    user_id: user.id,
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    delivery_address: user.address,
    delivery_city: user.city,
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    taxes: cart.taxes,
    total: cart.total,
    estimated_eta_minutes: cart.estimated_eta_minutes ?? 25,
    requires_high_value_confirmation: requiresHighValue,
    high_value_threshold: config.highValueThresholdInr,
    warnings,
    safety_checks: {
      dietary_ok: dietaryOk,
      allergens_ok: allergensOk,
      restaurant_open: restaurant.is_open,
      within_default_budget: withinDefaultBudget,
    },
  };
}

export function placeOrder(
  db: DatabaseSync,
  user: PublicUser,
  input: { confirmation_id: string; high_value_confirmed?: boolean }
): Order {
  if (!input.confirmation_id || !input.confirmation_id.trim()) {
    throw new CommerceError(
      'A valid confirmation_id from preview_order is required to place an order.',
      'MISSING_CONFIRMATION_ID',
      400
    );
  }

  const tokenRow = db
    .prepare('SELECT * FROM confirmation_tokens WHERE confirmation_id = ?')
    .get(input.confirmation_id.trim()) as
    | {
        confirmation_id: string;
        user_id: string;
        cart_hash: string;
        total: number;
        requires_high_value_confirm: number;
        expires_at: string;
        used_at: string | null;
        invalidated_at: string | null;
      }
    | undefined;

  if (!tokenRow) {
    throw new CommerceError('Invalid confirmation_id. Please run preview_order first.', 'INVALID_CONFIRMATION_ID', 400);
  }

  if (tokenRow.user_id !== user.id) {
    throw new CommerceError('Forbidden: confirmation_id belongs to another user.', 'CONFIRMATION_USER_MISMATCH', 403);
  }

  if (tokenRow.used_at) {
    throw new CommerceError('This confirmation_id has already been used.', 'CONFIRMATION_ALREADY_USED', 400);
  }

  if (tokenRow.invalidated_at) {
    throw new CommerceError(
      'This confirmation_id was invalidated because the cart changed. Please run preview_order again.',
      'CONFIRMATION_INVALIDATED',
      400
    );
  }

  if (new Date(tokenRow.expires_at).getTime() < Date.now()) {
    throw new CommerceError('This confirmation_id has expired. Please run preview_order again.', 'CONFIRMATION_EXPIRED', 400);
  }

  const cart = viewCart(db, user);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new CommerceError('Your cart is empty.', 'EMPTY_CART', 400);
  }

  const currentHash = computeCartHash(cart, user);
  if (currentHash !== tokenRow.cart_hash) {
    throw new CommerceError(
      'Cart contents or delivery details changed after preview_order. Please run preview_order again.',
      'CART_MISMATCH',
      400
    );
  }

  if (tokenRow.requires_high_value_confirm === 1 && input.high_value_confirmed !== true) {
    throw new CommerceError(
      `Order total ₹${cart.total} exceeds ₹${config.highValueThresholdInr}. Explicit high-value confirmation (high_value_confirmed: true) is required.`,
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      400
    );
  }

  // Re-validate restaurant open status and all dish safety constraints at placement time
  const restRow = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(cart.restaurant_id) as Record<string, unknown>;
  const restaurant = rowToRestaurant(restRow);
  if (!restaurant.is_open) {
    throw new CommerceError(`Restaurant "${restaurant.name}" is closed.`, 'RESTAURANT_CLOSED', 400);
  }

  for (const item of cart.items) {
    const dishRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(item.dish_id) as Record<string, unknown>;
    const dish = rowToDish(dishRow);
    const check = validateDishForUser(dish, restaurant, user.dietary_preference, user.allergens);
    if (!check.ok) {
      throw new CommerceError(check.error || 'Safety constraint failed.', check.code || 'SAFETY_VIOLATION', 400);
    }
  }

  const orderId = `ORD-${uuidv4().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  const eta = cart.estimated_eta_minutes ?? 25;

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE confirmation_tokens SET used_at = ? WHERE confirmation_id = ?').run(now, tokenRow.confirmation_id);

    db.prepare(
      `INSERT INTO orders (id, user_id, restaurant_id, restaurant_name, status, delivery_address, delivery_city, subtotal, delivery_fee, taxes, total, estimated_eta_minutes, confirmation_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      user.id,
      restaurant.id,
      restaurant.name,
      user.address,
      user.city,
      cart.subtotal,
      cart.delivery_fee,
      cart.taxes,
      cart.total,
      eta,
      tokenRow.confirmation_id,
      now,
      now
    );

    const insertOrderItem = db.prepare(
      `INSERT INTO order_items (id, order_id, dish_id, dish_name, quantity, unit_price, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const item of cart.items) {
      insertOrderItem.run(uuidv4(), orderId, item.dish_id, item.dish_name, item.quantity, item.unit_price, item.line_total);
    }

    db.prepare('INSERT INTO order_events (id, order_id, status, note, created_at) VALUES (?, ?, ?, ?, ?)').run(
      uuidv4(),
      orderId,
      'PLACED',
      `Order placed at ${restaurant.name} for delivery to ${user.address}, ${user.city}.`,
      now
    );

    db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
    db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?').run(now, cart.id);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return trackOrder(db, user, orderId).order;
}

function hydrateOrder(db: DatabaseSync, row: Record<string, unknown>): Order {
  const orderId = String(row.id);
  const itemRows = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId) as Record<string, unknown>[];
  const items: OrderItem[] = itemRows.map((i) => ({
    id: String(i.id),
    order_id: String(i.order_id),
    dish_id: String(i.dish_id),
    dish_name: String(i.dish_name),
    quantity: Number(i.quantity),
    unit_price: Number(i.unit_price),
    line_total: Number(i.line_total),
  }));

  return {
    id: orderId,
    user_id: String(row.user_id),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: String(row.restaurant_name),
    status: String(row.status) as OrderStatus,
    delivery_address: String(row.delivery_address),
    delivery_city: String(row.delivery_city),
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    taxes: Number(row.taxes),
    total: Number(row.total),
    estimated_eta_minutes: Number(row.estimated_eta_minutes),
    confirmation_id: String(row.confirmation_id),
    items,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function trackOrder(
  db: DatabaseSync,
  user: PublicUser,
  orderId: string
): { order: Order; events: OrderEvent[] } {
  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new CommerceError(`Order "${orderId}" not found.`, 'ORDER_NOT_FOUND', 404);
  }
  if (String(row.user_id) !== user.id) {
    throw new CommerceError('Forbidden: you cannot access another user’s order.', 'FORBIDDEN_ORDER_ACCESS', 403);
  }

  const eventRows = db
    .prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at ASC')
    .all(orderId) as Record<string, unknown>[];
  const events: OrderEvent[] = eventRows.map((e) => ({
    id: String(e.id),
    order_id: String(e.order_id),
    status: String(e.status) as OrderStatus,
    note: String(e.note),
    created_at: String(e.created_at),
  }));

  return { order: hydrateOrder(db, row), events };
}

export function listUserOrders(db: DatabaseSync, user: PublicUser): Order[] {
  const rows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(user.id) as Record<
    string,
    unknown
  >[];
  return rows.map((r) => hydrateOrder(db, r));
}

export function cancelOrder(
  db: DatabaseSync,
  user: PublicUser,
  orderId: string,
  reason?: string
): { order: Order; events: OrderEvent[] } {
  const { order } = trackOrder(db, user, orderId);

  if (order.status === 'CANCELLED') {
    throw new CommerceError(`Order "${orderId}" is already cancelled.`, 'ALREADY_CANCELLED', 400);
  }
  if (order.status === 'OUT_FOR_DELIVERY' || order.status === 'DELIVERED') {
    throw new CommerceError(
      `Order "${orderId}" cannot be cancelled because it is already ${order.status}.`,
      'CANNOT_CANCEL',
      400
    );
  }

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE orders SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(now, orderId);
    db.prepare('INSERT INTO order_events (id, order_id, status, note, created_at) VALUES (?, ?, ?, ?, ?)').run(
      uuidv4(),
      orderId,
      'CANCELLED',
      reason?.trim() || 'Order cancelled by user.',
      now
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return trackOrder(db, user, orderId);
}

export function getUsualOrder(
  db: DatabaseSync,
  user: PublicUser
): { dish_id: string; dish_name: string; restaurant_id: string; restaurant_name: string; order_count: number; price: number } | null {
  const row = db
    .prepare(
      `SELECT oi.dish_id, oi.dish_name, o.restaurant_id, o.restaurant_name, COUNT(*) AS order_count, d.price
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN dishes d ON d.id = oi.dish_id
       WHERE o.user_id = ? AND o.status != 'CANCELLED'
       GROUP BY oi.dish_id
       ORDER BY order_count DESC, o.created_at DESC
       LIMIT 1`
    )
    .get(user.id) as Record<string, unknown> | undefined;

  if (!row) return null;
  return {
    dish_id: String(row.dish_id),
    dish_name: String(row.dish_name),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: String(row.restaurant_name),
    order_count: Number(row.order_count),
    price: Number(row.price),
  };
}
