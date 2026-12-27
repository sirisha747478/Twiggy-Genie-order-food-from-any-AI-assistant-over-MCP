export type DietaryPreference = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type DishVegType = 'veg' | 'egg' | 'nonveg';
export type OrderStatus = 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';

export interface User {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  dietary_preference: DietaryPreference;
  allergens: string[];
  default_budget: number;
  created_at: string;
}

export type PublicUser = Omit<User, 'password_hash'>;

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface RestaurantWithEta extends Restaurant {
  distance_km: number;
  estimated_travel_minutes: number;
  estimated_eta_minutes: number;
  injection_flagged?: boolean;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  allergens_verified?: boolean;
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface CartItem {
  id: string;
  cart_id: string;
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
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
  updated_at: string;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  user_id: string;
  restaurant_id: string;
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
  safety_checks: {
    dietary_ok: boolean;
    allergens_ok: boolean;
    restaurant_open: boolean;
    within_default_budget: boolean;
  };
}

export interface OrderItem {
  id: string;
  order_id: string;
  dish_id: string;
  dish_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  delivery_address: string;
  delivery_city: string;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  estimated_eta_minutes: number;
  confirmation_id: string;
  items: OrderItem[];
  created_at: string;
  updated_at: string;
}

export interface OrderEvent {
  id: string;
  order_id: string;
  status: OrderStatus;
  note: string;
  created_at: string;
}
