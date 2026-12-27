import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  dbPath: path.resolve(process.cwd(), process.env.DB_PATH || './twiggy_genie.db'),
  jwtSecret: process.env.JWT_SECRET || 'twiggy-genie-dev-secret-change-in-prod',
  tokenTtlSeconds: Number(process.env.TOKEN_TTL_SECONDS || 604800),
  confirmationTtlSeconds: Number(process.env.CONFIRMATION_TTL_SECONDS || 300),
  highValueThresholdInr: Number(process.env.HIGH_VALUE_THRESHOLD_INR || 2000),
  orderSimulatorIntervalMs: Number(process.env.ORDER_SIMULATOR_INTERVAL_MS || 5000),
  llmProvider: (process.env.LLM_PROVIDER || 'fallback').toLowerCase() as 'gemini' | 'openai' | 'anthropic' | 'fallback',
  llmModel: process.env.LLM_MODEL || 'gemini-2.5-flash',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
};
