export type DietaryPreference = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export interface User {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  dietary_preference: DietaryPreference;
  allergens: string[];
  default_budget: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  estimated_eta_minutes: number;
  injection_flagged?: boolean;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  estimated_eta_minutes: number;
  dietary_compatible: boolean;
  allergen_safe: boolean;
  allergen_warning?: string;
}

export interface CartItem {
  id: string;
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface Cart {
  id: string;
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  estimated_eta_minutes: number | null;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  restaurant_name: string;
  delivery_address: string;
  delivery_city: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  estimated_eta_minutes: number;
  requires_high_value_confirmation: boolean;
  high_value_threshold: number;
  warnings: string[];
}

export interface Order {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  delivery_address: string;
  delivery_city: string;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  estimated_eta_minutes: number;
  items: { id: string; dish_id: string; dish_name: string; quantity: number; unit_price: number; line_total: number }[];
  created_at: string;
}

export interface OrderEvent {
  id: string;
  order_id: string;
  status: string;
  note: string;
  created_at: string;
}

const TOKEN_KEY = 'twiggy_genie_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  signup: (payload: Record<string, unknown>) =>
    request<{ user: User; token: string }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (email: string, password: string) =>
    request<{ user: User; token: string }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  me: () => request<{ user: User; token: string }>('/api/auth/me'),
  updateProfile: (payload: Record<string, unknown>) =>
    request<{ user: User }>('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
  searchRestaurants: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
    return request<{ restaurants: Restaurant[] }>(`/api/restaurants?${qs.toString()}`);
  },
  getMenu: (restaurantId: string, safeOnly = true) =>
    request<{ restaurant: Restaurant; dishes: Dish[] }>(`/api/restaurants/${restaurantId}/menu?safe_only=${safeOnly}`),
  getCart: () => request<{ cart: Cart }>('/api/cart'),
  addToCart: (dish_id: string, quantity = 1, replace_restaurant = false) =>
    request<{ cart: Cart }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id, quantity, replace_restaurant }),
    }),
  updateCartItem: (dish_id: string, quantity: number) =>
    request<{ cart: Cart }>(`/api/cart/items/${dish_id}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),
  clearCart: () => request<{ cart: Cart }>('/api/cart', { method: 'DELETE' }),
  previewOrder: () => request<{ preview: OrderPreview }>('/api/orders/preview', { method: 'POST', body: JSON.stringify({}) }),
  placeOrder: (confirmation_id: string, high_value_confirmed?: boolean) =>
    request<{ order: Order }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, high_value_confirmed }),
    }),
  listOrders: () => request<{ orders: Order[] }>('/api/orders'),
  trackOrder: (orderId: string) => request<{ order: Order; events: OrderEvent[] }>(`/api/orders/${orderId}`),
  cancelOrder: (orderId: string) => request<{ order: Order; events: OrderEvent[] }>(`/api/orders/${orderId}/cancel`, { method: 'POST', body: JSON.stringify({}) }),
  getUsual: () => request<{ usual: { dish_id: string; dish_name: string; restaurant_name: string; price: number } | null }>('/api/orders/usual/recommendation'),
  resetChat: () => request<{ ok: boolean }>('/api/chat/reset', { method: 'POST', body: JSON.stringify({}) }),
};

export async function streamChat(
  message: string,
  handlers: {
    onToolCall?: (data: { tool: string; args: unknown }) => void;
    onToolResult?: (data: { tool: string; duration_ms: number; error?: string }) => void;
    onCartUpdate?: (cart: Cart) => void;
    onDone?: (data: { reply: string; tool_calls: any[]; mode: string; provider: string; last_order_id?: string }) => void;
    onError?: (err: string) => void;
  }
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, stream: true }),
  });

  if (!res.ok || !res.body) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `Chat failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() || '';

    for (const chunk of chunks) {
      const lines = chunk.split('\n');
      let eventName = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event: ')) eventName = line.slice(7).trim();
        if (line.startsWith('data: ')) dataStr += line.slice(6);
      }
      if (!dataStr) continue;
      const parsed = JSON.parse(dataStr);
      if (eventName === 'tool_call') handlers.onToolCall?.(parsed);
      else if (eventName === 'tool_result') handlers.onToolResult?.(parsed);
      else if (eventName === 'cart_update') handlers.onCartUpdate?.(parsed.cart);
      else if (eventName === 'done') handlers.onDone?.(parsed);
      else if (eventName === 'error') handlers.onError?.(parsed.error);
    }
  }
}
