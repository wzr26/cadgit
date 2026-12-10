/**
 * Điểm vào của server.
 *
 * Cấu hình sai thì thoát với thông báo nêu **tên biến** (không in giá trị).
 */

import { createApp } from './app.js';
import { loadConfig, loadEnvFiles, ConfigError } from './config.js';
import { createPool } from './db.js';

loadEnvFiles();

let config;
try {
  config = loadConfig();
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

const pool = createPool(config);
const app = createApp(config, pool);

const server = app.listen(config.port, () => {
  console.log(`cadgit server nghe tai http://127.0.0.1:${config.port}`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`nhan ${signal}, dang dong server...`);
  server.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
