import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './server/app.js';
import { ensureD1Schema, getD1Database, setCloudflareEnv } from './server/d1.js';
import { createLocalDevCloudflareEnv } from './server/localDev.js';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  let localEnv = undefined;
  if (!getD1Database()) {
    localEnv = await createLocalDevCloudflareEnv();
    setCloudflareEnv(localEnv);
    await ensureD1Schema(localEnv);
  }

  // Mount REST API routes under /api
  app.use('/api', createApiRouter(localEnv));

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Menu Maker server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
