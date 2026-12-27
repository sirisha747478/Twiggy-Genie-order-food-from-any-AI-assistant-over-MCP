import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthError, signupUser } from '../services/authService.js';

export const evalRouter = Router();

const profileFieldsSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  email: z.string().email().optional(),
  city: z.string().min(1).max(80).optional(),
  address: z.string().min(1).max(200).optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  dietary_preference: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().min(50).max(50000).optional(),
  default_budget: z.number().int().min(50).max(50000).optional(),
});

const evalTokenSchema = z.union([
  z.object({ profile: profileFieldsSchema }),
  profileFieldsSchema,
]);

evalRouter.post('/token', (req, res) => {
  const parsed = evalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid eval profile payload.', details: parsed.error.flatten() });
    return;
  }

  const raw = 'profile' in parsed.data ? parsed.data.profile : parsed.data;
  const uid = uuidv4().slice(0, 8);
  const city = raw.city || 'Bengaluru';

  try {
    const db = getDb();
    const { user, token } = signupUser(db, {
      email: raw.email || `eval_${uid}@twiggy.in`,
      name: raw.name || `Eval User ${uid}`,
      password: `EvalPass_${uuidv4()}`,
      city,
      address: raw.address || `${city} Central`,
      dietary_preference: raw.dietary_preference || raw.diet || 'veg',
      allergens: raw.allergens || [],
      default_budget: raw.default_budget ?? raw.budget ?? 500,
    });

    res.status(201).json({
      token,
      bearer_token: token,
      user,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to provision evaluation token.' });
  }
});
