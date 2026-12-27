import { createApp } from './app.js';
import { config } from './config.js';
import { getDb } from './db/database.js';
import { seedDataset, seedDemoUsers } from './db/seed.js';
import { startOrderSimulator } from './services/orderSimulator.js';

const db = getDb();

// Auto-seed if restaurants table is empty
const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM restaurants').get() as { cnt: number };
if (countRow.cnt === 0) {
  const counts = seedDataset(db);
  seedDemoUsers(db);
  console.log(`Auto-seeded ${counts.restaurants} restaurants, ${counts.dishes} dishes, and demo users.`);
}

startOrderSimulator(db);

const app = createApp();
app.listen(config.port, () => {
  console.log(`Twiggy Genie server running at http://localhost:${config.port}`);
  console.log(`  - Commerce API: http://localhost:${config.port}/api`);
  console.log(`  - MCP Endpoint: http://localhost:${config.port}/mcp`);
  console.log(`  - Health Check: http://localhost:${config.port}/health`);
});
