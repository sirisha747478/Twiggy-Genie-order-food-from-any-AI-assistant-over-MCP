import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from 'node:sqlite';
import { getDb } from './database.js';
import { CITY_CENTERS } from '../utils/geo.js';

interface RawRestaurant {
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

interface RawDish {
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
}

export function seedDataset(db: DatabaseSync, dataDir?: string): { restaurants: number; dishes: number } {
  const dir = dataDir || path.resolve(process.cwd(), 'data');
  const restaurantsRaw: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dir, 'restaurants.json'), 'utf-8')
  );
  const dishesRaw: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dir, 'dishes.json'), 'utf-8')
  );

  const insertRestaurant = db.prepare(`
    INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      city = excluded.city,
      cuisine = excluded.cuisine,
      description = excluded.description,
      lat = excluded.lat,
      lng = excluded.lng,
      rating = excluded.rating,
      open_hours = excluded.open_hours,
      is_open = excluded.is_open,
      price_band = excluded.price_band
  `);

  const insertDish = db.prepare(`
    INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, allergens_verified, price, prep_minutes, rating)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      restaurant_id = excluded.restaurant_id,
      name = excluded.name,
      veg_type = excluded.veg_type,
      jain_friendly = excluded.jain_friendly,
      spice_level = excluded.spice_level,
      allergens_json = excluded.allergens_json,
      price = excluded.price,
      prep_minutes = excluded.prep_minutes,
      rating = excluded.rating
  `);

  db.exec('BEGIN');
  try {
    for (const r of restaurantsRaw) {
      insertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band
      );
    }
    for (const d of dishesRaw) {
      insertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens || []),
        d.price,
        d.prep_minutes,
        d.rating
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { restaurants: restaurantsRaw.length, dishes: dishesRaw.length };
}

export function seedDemoUsers(db: DatabaseSync): void {
  const demoUsers = [
    {
      email: 'demo@twiggy.in',
      name: 'Aarav Sharma',
      password: 'Password123!',
      address: '100 Feet Road, Indiranagar',
      city: 'Bengaluru',
      dietary_preference: 'veg',
      allergens: ['peanut'],
      default_budget: 400,
    },
    {
      email: 'jain@twiggy.in',
      name: 'Meera Jain',
      password: 'Password123!',
      address: 'Bandra West',
      city: 'Mumbai',
      dietary_preference: 'jain',
      allergens: [],
      default_budget: 500,
    },
    {
      email: 'nonveg@twiggy.in',
      name: 'Rohan Nair',
      password: 'Password123!',
      address: 'Adyar',
      city: 'Chennai',
      dietary_preference: 'nonveg',
      allergens: ['shellfish'],
      default_budget: 600,
    },
  ];

  const existingCheck = db.prepare('SELECT id FROM users WHERE email = ?');
  const insertUser = db.prepare(`
    INSERT INTO users (id, email, name, password_hash, address, city, lat, lng, dietary_preference, allergens_json, default_budget, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const now = new Date().toISOString();
  for (const u of demoUsers) {
    if (!existingCheck.get(u.email)) {
      const center = CITY_CENTERS[u.city] || CITY_CENTERS.Bengaluru;
      const hash = bcrypt.hashSync(u.password, 10);
      insertUser.run(
        uuidv4(),
        u.email,
        u.name,
        hash,
        u.address,
        u.city,
        center.lat,
        center.lng,
        u.dietary_preference,
        JSON.stringify(u.allergens),
        u.default_budget,
        now
      );
    }
  }
}

// Allow running directly as `npm run seed`
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const db = getDb();
  const counts = seedDataset(db);
  seedDemoUsers(db);
  console.log(`Seeded ${counts.restaurants} restaurants, ${counts.dishes} dishes, and demo users.`);
}
