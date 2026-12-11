import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AppDatabase } from './db/database.js';
import authRoutes from './routes/auth.js';
import usersRoutes from './routes/users.js';
import propertiesRoutes from './routes/properties.js';
import unitsRoutes from './routes/units.js';
import tenantsRoutes from './routes/tenants.js';
import billingRoutes from './routes/billing.js';
import paymentsRoutes from './routes/payments.js';
import depositsRoutes from './routes/deposits.js';
import expensesRoutes from './routes/expenses.js';
import closingRoutes from './routes/closing.js';
import reportsRoutes from './routes/reports.js';
import auditRoutes from './routes/audit.js';
import backupRoutes from './routes/backup.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(db: AppDatabase) {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  // Attach database instance to every request
  app.use((req, _res, next) => {
    req.db = db;
    next();
  });

  app.get('/api/health', (_req, res) => {
    const health = db.checkIntegrity();
    res.json({ status: 'ok', database: health });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/properties', propertiesRoutes);
  app.use('/api/units', unitsRoutes);
  app.use('/api/tenants', tenantsRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/payments', paymentsRoutes);
  app.use('/api/deposits', depositsRoutes);
  app.use('/api/expenses', expensesRoutes);
  app.use('/api/closing', closingRoutes);
  app.use('/api/reports', reportsRoutes);
  app.use('/api/audit', auditRoutes);
  app.use('/api/backups', backupRoutes);

  // Serve built client static files in production if available
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return app;
}
