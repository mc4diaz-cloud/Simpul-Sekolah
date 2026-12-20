import express from 'express';
import path from 'node:path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { createExpressApp } from './src/server/createApp.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const { app, generateAndSendWeeklyReport, getLastReportTime } = createExpressApp();

  // Automated weekly activity report scheduler (active in long-running Node host)
  setInterval(() => {
    const lastStr = getLastReportTime();
    const last = lastStr ? new Date(lastStr).getTime() : 0;
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    if (Date.now() - last >= sevenDaysMs) {
      generateAndSendWeeklyReport().catch((err) => console.error('Weekly report cron failed:', err));
    }
  }, 6 * 60 * 60 * 1000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Simpul Sekolah server active on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
