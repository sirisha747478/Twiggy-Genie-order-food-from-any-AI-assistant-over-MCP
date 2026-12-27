import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import type { DietaryPreference, PublicUser, User } from '../types.js';
import { CITY_CENTERS } from '../utils/geo.js';
import { normalizeAllergen } from '../utils/safety.js';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function rowToUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    password_hash: String(row.password_hash),
    address: String(row.address),
    city: String(row.city),
    lat: row.lat !== null && row.lat !== undefined ? Number(row.lat) : null,
    lng: row.lng !== null && row.lng !== undefined ? Number(row.lng) : null,
    dietary_preference: String(row.dietary_preference) as DietaryPreference,
    allergens: JSON.parse(String(row.allergens_json || '[]')),
    default_budget: Number(row.default_budget),
    created_at: String(row.created_at),
  };
}

export function toPublicUser(user: User): PublicUser {
  const { password_hash: _, ...pub } = user;
  return pub;
}

export class AuthError extends Error {
  constructor(
    message: string,
    public statusCode: number = 401
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export function signupUser(
  db: DatabaseSync,
  input: {
    email: string;
    name: string;
    password: string;
    address?: string;
    city?: string;
    dietary_preference?: DietaryPreference;
    allergens?: string[];
    default_budget?: number;
  }
): { user: PublicUser; token: string } {
  const email = input.email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    throw new AuthError('An account with this email already exists.', 409);
  }

  const city = input.city?.trim() || 'Bengaluru';
  const center = CITY_CENTERS[city] || CITY_CENTERS.Bengaluru;
  const userId = uuidv4();
  const passwordHash = bcrypt.hashSync(input.password, 10);
  const now = new Date().toISOString();
  const allergens = (input.allergens || []).map(normalizeAllergen).filter(Boolean);

  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, address, city, lat, lng, dietary_preference, allergens_json, default_budget, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    email,
    input.name.trim(),
    passwordHash,
    input.address?.trim() || `${city} Central`,
    city,
    center.lat,
    center.lng,
    input.dietary_preference || 'veg',
    JSON.stringify(allergens),
    input.default_budget ?? 500,
    now
  );

  const user = getUserById(db, userId)!;
  const token = issueBearerToken(db, userId);
  return { user, token };
}

export function loginUser(
  db: DatabaseSync,
  email: string,
  password: string
): { user: PublicUser; token: string } {
  const normalizedEmail = email.trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail) as
    | Record<string, unknown>
    | undefined;

  if (!row) {
    throw new AuthError('Invalid email or password.', 401);
  }

  const user = rowToUser(row);
  const valid = bcrypt.compareSync(password, user.password_hash);
  if (!valid) {
    throw new AuthError('Invalid email or password.', 401);
  }

  const token = issueBearerToken(db, user.id);
  return { user: toPublicUser(user), token };
}

export function issueBearerToken(db: DatabaseSync, userId: string): string {
  const jti = uuidv4();
  const token = jwt.sign({ sub: userId, jti }, config.jwtSecret, {
    expiresIn: config.tokenTtlSeconds,
  });
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.tokenTtlSeconds * 1000).toISOString();

  db.prepare(
    'INSERT INTO auth_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(hashToken(token), userId, expiresAt, now.toISOString());

  return token;
}

export function verifyBearerToken(db: DatabaseSync, token: string): PublicUser {
  let payload: { sub?: string };
  try {
    payload = jwt.verify(token, config.jwtSecret) as { sub?: string };
  } catch {
    throw new AuthError('Invalid or expired bearer token.', 401);
  }

  if (!payload.sub) {
    throw new AuthError('Malformed token payload.', 401);
  }

  const tokenRow = db
    .prepare('SELECT user_id, expires_at FROM auth_tokens WHERE token_hash = ?')
    .get(hashToken(token)) as { user_id: string; expires_at: string } | undefined;

  if (!tokenRow) {
    throw new AuthError('Token has been revoked or does not exist.', 401);
  }

  if (new Date(tokenRow.expires_at).getTime() < Date.now()) {
    throw new AuthError('Bearer token has expired.', 401);
  }

  const user = getUserById(db, tokenRow.user_id);
  if (!user) {
    throw new AuthError('User associated with token not found.', 401);
  }

  return user;
}

export function getUserById(db: DatabaseSync, userId: string): PublicUser | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return toPublicUser(rowToUser(row));
}

export function updateUserProfile(
  db: DatabaseSync,
  userId: string,
  updates: {
    name?: string;
    address?: string;
    city?: string;
    lat?: number | null;
    lng?: number | null;
    dietary_preference?: DietaryPreference;
    allergens?: string[];
    default_budget?: number;
  }
): PublicUser {
  const current = getUserById(db, userId);
  if (!current) {
    throw new AuthError('User not found.', 404);
  }

  const nextCity = updates.city?.trim() || current.city;
  let nextLat = updates.lat !== undefined ? updates.lat : current.lat;
  let nextLng = updates.lng !== undefined ? updates.lng : current.lng;
  if (updates.city && updates.city !== current.city && updates.lat === undefined && updates.lng === undefined) {
    const center = CITY_CENTERS[nextCity] || CITY_CENTERS.Bengaluru;
    nextLat = center.lat;
    nextLng = center.lng;
  }

  const nextAllergens =
    updates.allergens !== undefined
      ? updates.allergens.map(normalizeAllergen).filter(Boolean)
      : current.allergens;

  db.prepare(
    `UPDATE users SET
       name = ?,
       address = ?,
       city = ?,
       lat = ?,
       lng = ?,
       dietary_preference = ?,
       allergens_json = ?,
       default_budget = ?
     WHERE id = ?`
  ).run(
    updates.name?.trim() || current.name,
    updates.address?.trim() || current.address,
    nextCity,
    nextLat,
    nextLng,
    updates.dietary_preference || current.dietary_preference,
    JSON.stringify(nextAllergens),
    updates.default_budget ?? current.default_budget,
    userId
  );

  return getUserById(db, userId)!;
}
