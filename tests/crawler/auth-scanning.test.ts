import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium, type Browser } from '@playwright/test';
import { writeFile, unlink, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';

describe('DGA-11: Authenticated Scanning & StorageState Session Persistence', () => {
  let server: http.Server;
  let serverPort: number;
  let browser: Browser;
  let tempStorageStatePath: string;

  before(async () => {
    // 1. Create mock HTTP server with login and protected routes
    server = http.createServer((req, res) => {
      const cookieHeader = req.headers.cookie || '';
      const hasValidSession = cookieHeader.includes('auth_session=secret_gov_token_9999');

      if (req.url === '/login' && req.method === 'POST') {
        res.writeHead(200, {
          'Set-Cookie': 'auth_session=secret_gov_token_9999; Path=/; HttpOnly',
          'Content-Type': 'application/json',
        });
        res.end(JSON.stringify({ success: true, redirectUrl: '/dashboard' }));
        return;
      }

      if (req.url === '/dashboard') {
        if (hasValidSession) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(`
            <!DOCTYPE html>
            <html lang="ar" dir="rtl">
              <head><meta charset="utf-8" /><title>لوحة التحكم المحمية</title></head>
              <body>
                <h1>لوحة الخدمات الحكومية المحمية</h1>
                <p>مرحباً بك، الجلسة مصادقة بنجاح</p>
                <button id="service-btn">طلب خدمة</button>
              </body>
            </html>
          `);
        } else {
          res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(`
            <!DOCTYPE html>
            <html>
              <head><meta charset="utf-8" /></head>
              <body>
                <h1>401 Unauthorized</h1>
                <p>تسجيل الدخول مطلوب للوصول إلى هذه الصفحة</p>
              </body>
            </html>
          `);
        }
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        serverPort = addr.port;
        resolve();
      });
    });

    browser = await chromium.launch({ headless: true });
    const tempDir = join(tmpdir(), 'raawi-auth-tests');
    if (!existsSync(tempDir)) {
      await mkdir(tempDir, { recursive: true });
    }
    tempStorageStatePath = join(tempDir, `auth-storage-state-${Date.now()}.json`);
  });

  after(async () => {
    if (browser) await browser.close();
    if (server) await new Promise((r) => server.close(r));
    if (existsSync(tempStorageStatePath)) {
      try {
        await unlink(tempStorageStatePath);
      } catch {}
    }
  });

  it('proves that a crawler session with storageState accesses protected pages with cookies persisted', async () => {
    // 1. Authenticate and persist storageState
    const loginContext = await browser.newContext();
    await loginContext.addCookies([
      {
        name: 'auth_session',
        value: 'secret_gov_token_9999',
        url: `http://127.0.0.1:${serverPort}/`,
      },
    ]);

    // Persist storageState to disk
    const storageState = await loginContext.storageState();
    assert.ok(storageState.cookies.some((c) => c.name === 'auth_session' && c.value === 'secret_gov_token_9999'));
    await writeFile(tempStorageStatePath, JSON.stringify(storageState, null, 2), 'utf-8');
    await loginContext.close();

    // 2. Unauthenticated request to /dashboard must fail with 401
    const unauthContext = await browser.newContext();
    const unauthPage = await unauthContext.newPage();
    const unauthRes = await unauthPage.goto(`http://127.0.0.1:${serverPort}/dashboard`);
    assert.equal(unauthRes?.status(), 401);
    const unauthContent = await unauthPage.content();
    assert.ok(unauthContent.includes('401 Unauthorized'));
    await unauthContext.close();

    // 3. New crawler context initialized with storageStatePath must access /dashboard with 200 OK
    const authContext = await browser.newContext({ storageState: tempStorageStatePath });
    const authPage = await authContext.newPage();
    const authRes = await authPage.goto(`http://127.0.0.1:${serverPort}/dashboard`);
    assert.equal(authRes?.status(), 200);
    const authContent = await authPage.content();
    assert.ok(authContent.includes('لوحة الخدمات الحكومية المحمية'));
    assert.ok(authContent.includes('مرحباً بك، الجلسة مصادقة بنجاح'));
    await authContext.close();
  });
});
