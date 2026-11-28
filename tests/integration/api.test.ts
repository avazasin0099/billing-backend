import request from 'supertest';
import { createApp } from '../../src/app';
import { initSequelize } from '../../src/config/database';
import { initializeDatabaseModels } from '../../src/database/associations';
import { seedDatabase } from '../../src/database/seed';

let app: any;

beforeAll(async () => {
  await initSequelize();
  initializeDatabaseModels();
  // The bootstrap seed only creates the owner login + an empty shop (no demo products/staff),
  // so each test creates the data it needs below.
  await seedDatabase();
  app = createApp();
});

describe('Bill Pro Integration Tests', () => {
  let token: string;
  let shopId: string;
  let sampleItemId: string;
  let customerId: string;
  let invoiceId: string;

  const auth = () => ({ Authorization: `Bearer ${token}`, 'X-Shop-Id': shopId });

  describe('1. Health and Authentication', () => {
    it('GET /api/v1/health should return UP status', async () => {
      const res = await request(app).get('/api/v1/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('UP');
    });

    it('POST /api/v1/auth/login should authenticate owner and return token', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ identifier: 'admin@billpro.local', password: 'Admin@1234' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.tokens.accessToken).toBeDefined();

      token = res.body.data.tokens.accessToken;
      shopId = res.body.data.shop.id;
    });

    it('POST /api/v1/auth/pin-login should authenticate cashier via PIN', async () => {
      const staff = await request(app)
        .post('/api/v1/staff')
        .set(auth())
        .send({ name: 'Counter Cashier', email: 'cashier@test.local', password: 'Cashier@1', pin: '3456', role: 'CASHIER' });
      expect([200, 201]).toContain(staff.status);

      const res = await request(app).post('/api/v1/auth/pin-login').send({ pin: '3456', shopId });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('CASHIER');
    });
  });

  describe('2. Catalog and Items', () => {
    beforeAll(async () => {
      const item = await request(app)
        .post('/api/v1/items')
        .set(auth())
        .send({ name: 'Basmati Rice 1kg', purchasePrice: 30, sellingPrice: 50, mrp: 60, gstRate: 5, openingStock: 100 });
      expect([200, 201]).toContain(item.status);

      const customer = await request(app)
        .post('/api/v1/parties/customers')
        .set(auth())
        .send({ name: 'Ravi Kumar', phone: '9876543210' });
      expect([200, 201]).toContain(customer.status);
      customerId = customer.body.data.id;
    });

    it('GET /api/v1/items should list items in the shop', async () => {
      const res = await request(app).get('/api/v1/items').set(auth());

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      sampleItemId = res.body.data[0].id;
    });

    it('GET /api/v1/items?search= should filter items (case-insensitive)', async () => {
      const hit = await request(app).get('/api/v1/items').query({ search: 'basmati' }).set(auth());
      expect(hit.status).toBe(200);
      expect(hit.body.data.length).toBe(1);

      const miss = await request(app).get('/api/v1/items').query({ search: 'no-such-product' }).set(auth());
      expect(miss.status).toBe(200);
      expect(miss.body.data.length).toBe(0);
    });

    it('GET /api/v1/inventory/summary should return stock valuation', async () => {
      const res = await request(app).get('/api/v1/inventory/summary').set(auth());

      expect(res.status).toBe(200);
      expect(res.body.data.totalStockUnits).toBeGreaterThan(0);
    });
  });

  describe('3. Invoicing and Split Payment Flow', () => {
    it('POST /api/v1/invoices should create invoice with split payment and deduct stock', async () => {
      const itemBefore = await request(app).get(`/api/v1/items/${sampleItemId}`).set(auth());
      const stockBefore = Number(itemBefore.body.data.currentStock);

      const itemSellingPrice = Number(itemBefore.body.data.sellingPrice);
      const totalBill = itemSellingPrice * 2;
      const cashPart = Math.floor(totalBill / 2);
      const upiPart = totalBill - cashPart;

      const invoicePayload = {
        customerId,
        invoiceDate: '2026-10-25',
        items: [{ itemId: sampleItemId, quantity: 2, discountAmount: 0 }],
        payments: [
          { paymentMethod: 'CASH', amount: cashPart },
          { paymentMethod: 'UPI', amount: upiPart, transactionReference: 'UPI123456' },
        ],
      };

      const res = await request(app).post('/api/v1/invoices').set(auth()).send(invoicePayload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.invoiceNumber).toMatch(/^INV\//);
      expect(res.body.data.lines.length).toBe(1);
      invoiceId = res.body.data.id;

      const itemAfter = await request(app).get(`/api/v1/items/${sampleItemId}`).set(auth());
      expect(Number(itemAfter.body.data.currentStock)).toBe(stockBefore - 2);
    });

    it('POST /api/v1/invoices should reject a quantity above available stock', async () => {
      const res = await request(app)
        .post('/api/v1/invoices')
        .set(auth())
        .send({
          items: [{ itemId: sampleItemId, quantity: 100000 }],
          payments: [{ paymentMethod: 'CASH', amount: 1 }],
        });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Insufficient stock/);
    });

    it('GET /api/v1/payments should list payments with customer details', async () => {
      const res = await request(app).get('/api/v1/payments').set(auth());

      expect(res.status).toBe(200);
      const list = Array.isArray(res.body.data) ? res.body.data : res.body.data.payments;
      expect(list.length).toBeGreaterThan(0);
      expect(list[0].customer?.name).toBe('Ravi Kumar');
    });

    it('POST /api/v1/invoices/:id/returns should issue a credit note and restore stock', async () => {
      const before = await request(app).get(`/api/v1/items/${sampleItemId}`).set(auth());

      const res = await request(app)
        .post(`/api/v1/invoices/${invoiceId}/returns`)
        .set(auth())
        .send({ items: [{ itemId: sampleItemId, quantity: 1, reason: 'Damaged' }], refundMode: 'LEDGER_CREDIT', notes: 'Damaged' });

      expect([200, 201]).toContain(res.status);

      const after = await request(app).get(`/api/v1/items/${sampleItemId}`).set(auth());
      expect(Number(after.body.data.currentStock)).toBe(Number(before.body.data.currentStock) + 1);
    });
  });

  describe('4. Reports and Financial Statements', () => {
    it('GET /api/v1/reports/sales should return sales aggregate with payment methods', async () => {
      const res = await request(app).get('/api/v1/reports/sales').set(auth());

      expect(res.status).toBe(200);
      expect(res.body.data.totalInvoices).toBeGreaterThan(0);
      expect(res.body.data.paymentMethodTotals.CASH).toBeGreaterThanOrEqual(20);
      expect(res.body.data.paymentMethodTotals.UPI).toBeGreaterThanOrEqual(36);
    });

    it('GET /api/v1/reports/gst should provide GSTR breakdown', async () => {
      const res = await request(app).get('/api/v1/reports/gst').set(auth());

      expect(res.status).toBe(200);
      expect(res.body.data.summary.totalInvoices).toBeGreaterThan(0);
    });
  });
});
