import express from 'express';
import path from 'node:path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { createExpressApp } from './src/server/createApp.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const { app, generateAndSendWeeklyReport, getLastReportTimeHydrated, getKnownSchoolIds } =
    createExpressApp();

  // Automated weekly activity report scheduler across all school tenants (active in long-running Node host)
  setInterval(async () => {
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    try {
      const schoolIds = await getKnownSchoolIds();
      for (const schoolId of schoolIds) {
        try {
          const lastStr = await getLastReportTimeHydrated(schoolId);
          const last = lastStr ? new Date(lastStr).getTime() : 0;
          if (Date.now() - last >= sevenDaysMs) {
            await generateAndSendWeeklyReport(undefined, schoolId);
          }
        } catch (err) {
          console.error(`Weekly report cron failed for school "${schoolId}":`, err);
        }
      }
    } catch (err) {
      console.error('Weekly report cron tenant lookup failed:', err);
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
