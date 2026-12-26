/**
 * Regression tests for the Sprint-1 hardening fixes:
 *  - offline sync: legacy non-UUID ids, per-event isolation, retry of FAILED events, idempotency
 *  - cashier price overrides in offline sync are flagged for review
 *  - request validation on write endpoints
 *  - shop settings mass-assignment protection + settings merge
 *  - PIN login issues a refresh token that actually works
 */
import request from 'supertest';
import { createApp } from '../../src/app';
import { initSequelize } from '../../src/config/database';
import { initializeDatabaseModels, Invoice, Shop, SyncEvent } from '../../src/database/associations';
import { seedDatabase } from '../../src/database/seed';
import { moveShopImagesOutOfSettings } from '../../src/database/ensure-schema';

let app: any;
let ownerToken: string;
let shopId: string;
let itemId: string;
let cashierToken: string;
let cashierRefresh: string;

const auth = (token: string) => ({ Authorization: `Bearer ${token}`, 'X-Shop-Id': shopId });

beforeAll(async () => {
  await initSequelize();
  initializeDatabaseModels();
  await seedDatabase();
  app = createApp();

  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: 'admin@billpro.local', password: 'Admin@1234' });
  expect(login.status).toBe(200);
  ownerToken = login.body.data.tokens.accessToken;
  shopId = login.body.data.shop.id;

  const item = await request(app)
    .post('/api/v1/items')
    .set(auth(ownerToken))
    .send({ name: 'Test Soap', purchasePrice: 20, sellingPrice: 50, mrp: 55, gstRate: 18, openingStock: 100 });
  expect([200, 201]).toContain(item.status);
  itemId = item.body.data.id;

  const staff = await request(app)
    .post('/api/v1/staff')
    .set(auth(ownerToken))
    .send({ name: 'Counter One', email: 'cashier1@test.local', password: 'Cashier@1', pin: '5678', role: 'CASHIER' });
  expect([200, 201]).toContain(staff.status);

  const pin = await request(app).post('/api/v1/auth/pin-login').send({ pin: '5678', shopId });
  expect(pin.status).toBe(200);
  cashierToken = pin.body.data.tokens.accessToken;
  cashierRefresh = pin.body.data.tokens.refreshToken;
});

describe('Shop stamp owner name', () => {
  it("returns the owner's name with the shop on sign-in, PIN sign-in and settings", async () => {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'admin@billpro.local', password: 'Admin@1234' });
    expect(login.body.data.shop.ownerName).toBe('Administrator');

    // A cashier's PIN sign-in still gets the OWNER's name (the stamp is the shop's, not the cashier's).
    const pin = await request(app).post('/api/v1/auth/pin-login').send({ pin: '5678', shopId });
    expect(pin.body.data.shop.ownerName).toBe('Administrator');

    const settings = await request(app).get('/api/v1/staff/settings').set(auth(cashierToken));
    expect(settings.status).toBe(200);
    expect(settings.body.data.ownerName).toBe('Administrator');
  });
});

describe('Auth', () => {
  it('PIN-login refresh token can be used to refresh the session', async () => {
    const res = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: cashierRefresh });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeDefined();
  });
});

describe('Request validation', () => {
  it('rejects an invoice with a negative quantity', async () => {
    const res = await request(app)
      .post('/api/v1/invoices')
      .set(auth(ownerToken))
      .send({ items: [{ itemId, quantity: -2 }], payments: [{ paymentMethod: 'CASH', amount: 100 }] });
    expect(res.status).toBe(400);
  });

  it('rejects an invoice with a non-numeric payment amount', async () => {
    const res = await request(app)
      .post('/api/v1/invoices')
      .set(auth(ownerToken))
      .send({ items: [{ itemId, quantity: 1 }], payments: [{ paymentMethod: 'CASH', amount: 'abc' }] });
    expect(res.status).toBe(400);
  });

  it('rejects an unknown payment method', async () => {
    const res = await request(app)
      .post('/api/v1/invoices')
      .set(auth(ownerToken))
      .send({ items: [{ itemId, quantity: 1 }], payments: [{ paymentMethod: 'BITCOIN', amount: 59 }] });
    expect(res.status).toBe(400);
  });

  it('rejects CREDIT as a manual payment method', async () => {
    const res = await request(app)
      .post('/api/v1/payments')
      .set(auth(ownerToken))
      .send({ invoiceId: '00000000-0000-4000-8000-000000000000', paymentMethod: 'CREDIT', amount: 10 });
    expect(res.status).toBe(400);
  });

  it('rejects a zero-amount expense', async () => {
    const res = await request(app)
      .post('/api/v1/expenses')
      .set(auth(ownerToken))
      .send({ category: 'Tea', amount: 0, paymentMethod: 'CASH' });
    expect(res.status).toBe(400);
  });

  it('rejects a staff member with an invalid role', async () => {
    const res = await request(app)
      .post('/api/v1/staff')
      .set(auth(ownerToken))
      .send({ name: 'Bad Role', email: 'bad@test.local', password: 'Secret@12', role: 'SUPERADMIN' });
    expect(res.status).toBe(400);
  });

  it('still accepts a valid POS invoice', async () => {
    const res = await request(app)
      .post('/api/v1/invoices')
      .set(auth(ownerToken))
      .send({ items: [{ itemId, quantity: 1 }], payments: [{ paymentMethod: 'CASH', amount: 50 }] });
    expect(res.status).toBe(201);
  });
});

describe('Offline sync', () => {
  const syncEvent = (id: string, payload: any) => ({ id, eventType: 'CREATE_INVOICE', entityName: 'Invoice', entityId: id, payload });

  it('accepts legacy non-UUID event ids and device ids, and is idempotent on retry', async () => {
    const event = syncEvent('off-1712345678-abc1234', {
      invoiceDate: '2026-11-01',
      items: [{ itemId, quantity: 1, unitPrice: 50 }],
      payments: [{ paymentMethod: 'CASH', amount: 50 }],
    });

    const first = await request(app)
      .post('/api/v1/sync/events')
      .set(auth(cashierToken))
      .set('X-Device-Id', 'browser-client')
      .send({ events: [event] });
    expect(first.status).toBe(200);
    expect(first.body.data.results[0]).toMatchObject({ id: event.id, status: 'PROCESSED' });

    const before = await Invoice.count({ where: { shopId } });
    const second = await request(app)
      .post('/api/v1/sync/events')
      .set(auth(cashierToken))
      .set('X-Device-Id', 'browser-client')
      .send({ events: [event] });
    expect(second.body.data.results[0].status).toBe('PROCESSED');
    expect(await Invoice.count({ where: { shopId } })).toBe(before); // no double-post
  });

  it('isolates a bad event so the rest of the batch still syncs', async () => {
    const bad = syncEvent('bad-event-1', { items: [{ itemId: 'not-a-uuid', quantity: 1 }] });
    const good = syncEvent('11111111-1111-4111-8111-111111111111', {
      items: [{ itemId, quantity: 1 }],
      payments: [{ paymentMethod: 'UPI', amount: 59 }],
    });

    const res = await request(app).post('/api/v1/sync/events').set(auth(cashierToken)).send({ events: [bad, good] });
    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.data.results.map((r: any) => [r.id, r]));
    expect(byId['bad-event-1'].status).toBe('FAILED');
    expect(byId[good.id].status).toBe('PROCESSED');
  });

  it('retries a FAILED event when it is sent again (instead of returning FAILED forever)', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    // Fails: balance left unpaid with no customer.
    const failing = await request(app)
      .post('/api/v1/sync/events')
      .set(auth(cashierToken))
      .send({ events: [syncEvent(id, { items: [{ itemId, quantity: 1 }], payments: [] })] });
    expect(failing.body.data.results[0].status).toBe('FAILED');

    // Same event id, corrected payload → must now be processed.
    const retried = await request(app)
      .post('/api/v1/sync/events')
      .set(auth(cashierToken))
      .send({ events: [syncEvent(id, { items: [{ itemId, quantity: 1 }], payments: [{ paymentMethod: 'CASH', amount: 59 }] })] });
    expect(retried.body.data.results[0].status).toBe('PROCESSED');
    expect(await SyncEvent.count({ where: { shopId } })).toBeGreaterThan(0);
  });

  it('flags a cashier price override in an offline bill for manager review', async () => {
    const res = await request(app)
      .post('/api/v1/sync/events')
      .set(auth(cashierToken))
      .send({
        events: [
          syncEvent('33333333-3333-4333-8333-333333333333', {
            items: [{ itemId, quantity: 1, unitPrice: 1 }],
            payments: [{ paymentMethod: 'CASH', amount: 1 }],
          }),
        ],
      });
    expect(res.body.data.results[0].status).toBe('PROCESSED');

    const conflicts = await request(app).get('/api/v1/sync/conflicts').set(auth(ownerToken));
    expect(conflicts.status).toBe(200);
    expect(conflicts.body.data.some((c: any) => c.conflictType === 'PRICE_OVERRIDE_BY_CASHIER')).toBe(true);
  });

  it('does not let a cashier read sync conflicts', async () => {
    const res = await request(app).get('/api/v1/sync/conflicts').set(auth(cashierToken));
    expect(res.status).toBe(403);
  });
});

describe('Invoice line notes (model / IMEI / serial no.)', () => {
  it('saves a per-line description and returns it on the invoice', async () => {
    const res = await request(app)
      .post('/api/v1/invoices')
      .set(auth(ownerToken))
      .send({
        items: [{ itemId, quantity: 1, description: '  IMEI 356938035643809, Model X1  ' }],
        payments: [{ paymentMethod: 'CASH', amount: 50 }],
      });
    expect(res.status).toBe(201);
    expect(res.body.data.lines[0].description).toBe('IMEI 356938035643809, Model X1');
  });

  it('rejects a line note longer than 500 characters', async () => {
    const res = await request(app)
      .post('/api/v1/invoices')
      .set(auth(ownerToken))
      .send({ items: [{ itemId, quantity: 1, description: 'x'.repeat(501) }], payments: [{ paymentMethod: 'CASH', amount: 50 }] });
    expect(res.status).toBe(400);
  });
});

describe('Shop settings', () => {
  it('ignores protected columns and merges (not replaces) the settings JSON', async () => {
    const before = await Shop.findByPk(shopId);
    const res = await request(app)
      .patch('/api/v1/staff/settings')
      .set(auth(ownerToken))
      .send({
        name: 'Renamed Shop',
        businessId: '00000000-0000-4000-8000-000000000000',
        stateCode: '07',
        isActive: false,
        settings: { invoicePrefix: 'BILL', businessType: 'hacked' },
      });
    expect(res.status).toBe(200);

    const after = await Shop.findByPk(shopId);
    expect(after!.name).toBe('Renamed Shop');
    expect(after!.businessId).toBe(before!.businessId);
    expect(after!.stateCode).toBe(before!.stateCode);
    expect(after!.isActive).toBe(true);
    expect(after!.settings.invoicePrefix).toBe('BILL');
    expect(after!.settings.taxInclusiveDefault).toBe(before!.settings.taxInclusiveDefault); // preserved
    expect(after!.settings.businessType).toBeUndefined(); // unknown key not accepted
  });

  it('saves and removes the invoice stamp and signature images', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    let res = await request(app)
      .patch('/api/v1/staff/settings')
      .set(auth(ownerToken))
      .send({ settings: { invoiceStamp: png, invoiceSignature: png } });
    expect(res.status).toBe(200);
    expect(res.body.data.settings.invoiceStamp).toBe(png); // returned inside settings
    let shop = await Shop.unscoped().findByPk(shopId);
    expect(shop!.invoiceImages!.invoiceStamp).toBe(png); // stored in their own column
    expect(shop!.invoiceImages!.invoiceSignature).toBe(png);
    expect(shop!.settings.invoiceStamp).toBeUndefined(); // not in the settings JSON

    res = await request(app)
      .patch('/api/v1/staff/settings')
      .set(auth(ownerToken))
      .send({ settings: { invoiceSignature: '' } });
    expect(res.status).toBe(200);
    shop = await Shop.unscoped().findByPk(shopId);
    expect(shop!.invoiceImages!.invoiceSignature).toBeUndefined();
    expect(shop!.invoiceImages!.invoiceStamp).toBe(png); // untouched key kept

    // GET returns them inside settings; default shop queries (login, billing) do not load them.
    const get = await request(app).get('/api/v1/staff/settings').set(auth(ownerToken));
    expect(get.body.data.settings.invoiceStamp).toBe(png);
    expect((await Shop.findByPk(shopId))!.invoiceImages).toBeUndefined();
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'admin@billpro.local', password: 'Admin@1234' });
    expect(login.body.data.shop.settings.invoiceStamp).toBeUndefined();
    // ...but sign-in tells which images exist, and which version, so a device can tell if
    // its cached copy is still current.
    expect(login.body.data.shop.settings.invoiceImageVersions.invoiceStamp).toMatch(/^[0-9a-f]{12}$/);
    expect(login.body.data.shop.settings.invoiceImageVersions.invoiceSignature).toBeUndefined();
  });

  it('lets only the owner change the stamp or signature', async () => {
    const png2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const added = await request(app)
      .post('/api/v1/staff')
      .set(auth(ownerToken))
      .send({ name: 'Floor Manager', email: 'manager1@test.local', password: 'Manager@1', role: 'MANAGER' });
    expect([200, 201]).toContain(added.status);
    const mgr = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'manager1@test.local', password: 'Manager@1' });
    expect(mgr.status).toBe(200);
    const mgrAuth = { Authorization: `Bearer ${mgr.body.data.tokens.accessToken}`, 'X-Shop-Id': shopId };
    const current = (await request(app).get('/api/v1/staff/settings').set(auth(ownerToken))).body.data.settings;

    const forged = await request(app)
      .patch('/api/v1/staff/settings')
      .set(mgrAuth)
      .send({ settings: { invoiceSignature: png2 } });
    expect(forged.status).toBe(403);

    // The settings form sends the images back unchanged: that is allowed.
    const same = await request(app)
      .patch('/api/v1/staff/settings')
      .set(mgrAuth)
      .send({ settings: { invoiceTagline: 'By manager', invoiceStamp: current.invoiceStamp ?? '', invoiceSignature: current.invoiceSignature ?? '' } });
    expect(same.status).toBe(200);
    expect(same.body.data.settings.invoiceTagline).toBe('By manager');
  });

  it('moves a logo kept in the old settings JSON into its own column', async () => {
    const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const shop = await Shop.unscoped().findByPk(shopId);
    await shop!.update({ settings: { ...shop!.settings, invoiceLogo: logo }, invoiceImages: { ...(shop!.invoiceImages || {}), invoiceLogo: undefined } });
    await moveShopImagesOutOfSettings();
    const after = await Shop.unscoped().findByPk(shopId);
    expect(after!.settings.invoiceLogo).toBeUndefined();
    expect(after!.invoiceImages!.invoiceLogo).toBe(logo);
    await moveShopImagesOutOfSettings(); // idempotent
    expect((await Shop.unscoped().findByPk(shopId))!.invoiceImages!.invoiceLogo).toBe(logo);
  });

  it('rejects a data URL with padding in the middle', async () => {
    const res = await request(app)
      .patch('/api/v1/staff/settings')
      .set(auth(ownerToken))
      .send({ settings: { invoiceStamp: 'data:image/png;base64,====AAAA' } });
    expect(res.status).toBe(400);
  });

  it('rejects a stamp or signature that is not an image data URL', async () => {
    for (const key of ['invoiceStamp', 'invoiceSignature']) {
      const res = await request(app)
        .patch('/api/v1/staff/settings')
        .set(auth(ownerToken))
        .send({ settings: { [key]: 'https://example.com/sign.png' } });
      expect(res.status).toBe(400);
    }
  });
});
