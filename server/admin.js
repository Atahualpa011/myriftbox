import { RequestError } from './store.js';

const pageSize = 25;

export function installAdmin(app, guard, store, config) {
  app.get('/admin', guard);
  app.use('/api/admin', guard);

  app.post('/api/admin/query', (req, res) => {
    const { view = 'accounts', q = '', page = 1 } = req.body ?? {};
    if (!['accounts', 'leads'].includes(view) || typeof q !== 'string' || q.length > 100
        || !Number.isInteger(page) || page < 1 || page > 999999) {
      throw new RequestError(400, 'Revisá los filtros del panel.');
    }
    const excluded = view === 'leads' ? config.adminGoogleSubject : null;
    const data = store.adminAccounts(q.trim(), excluded, pageSize, (page - 1) * pageSize);
    res.json({
      ...data, page, pageSize, accessExpiresAt: res.locals.adminUntil,
      summary: store.adminSummary(config.adminGoogleSubject),
    });
  });
}
