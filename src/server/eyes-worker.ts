import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Browser } from 'playwright';

const PORT = Number(process.env.EYES_PORT || 3001);
const HOST = process.env.EYES_HOST || '0.0.0.0';
const TARGET_URL = (process.env.EYES_TARGET_URL || 'http://poppop:3000').replace(/\/$/, '');

const DEFAULT_CAPTIONS: Record<string, string> = {
  wide: 'A wide look across the clearing.',
  creature: 'A closer look at the world from where you are.',
};

let browser: Browser | null = null;
let launching: Promise<Browser> | null = null;

async function getBrowser(): Promise<Browser> {
  if (browser && browser.isConnected()) return browser;
  browser = null;
  if (launching) return launching;
  launching = (async () => {
    try {
      const { chromium } = await import('playwright');
      const instance = await chromium.launch({
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--ignore-gpu-blocklist',
          '--disable-gpu-sandbox',
        ],
      });
      instance.on('disconnected', () => {
        if (browser === instance) browser = null;
      });
      browser = instance;
      return instance;
    } finally {
      launching = null;
    }
  })();
  return launching;
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 32 * 1024) throw new Error('Payload too large');
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}

/** Serializes captures across clearings: one Chromium cannot take many simultaneous screenshots sanely. */
let captureChain: Promise<unknown> = Promise.resolve();

async function handleCapture(body: Record<string, unknown>) {
  const run = () => handleCaptureIsolated(body);
  const result = captureChain.then(run, run);
  captureChain = result.catch(() => undefined);
  return result;
}

async function handleCaptureIsolated(body: Record<string, unknown>) {
  const rawAngles = Array.isArray(body.angles) ? body.angles : ['wide', 'creature'];
  const angles = rawAngles
    .filter((a): a is string => a === 'wide' || a === 'creature')
    .slice(0, 2);
  if (angles.length === 0) angles.push('wide', 'creature');

  const pathPrefix =
    typeof body.pathPrefix === 'string' && /^\/[a-zA-Z0-9/_-]*$/.test(body.pathPrefix)
      ? body.pathPrefix.replace(/\/$/, '')
      : '';

  const instance = await getBrowser();
  const captures: { angle: string; caption: string; jpegBase64: string }[] = [];
  for (const angle of angles) {
    const page = await instance.newPage({ viewport: { width: 1024, height: 640 }, deviceScaleFactor: 1 });
    try {
      await page.goto(`${TARGET_URL}${pathPrefix}/?gaze=${encodeURIComponent(angle)}`, {
        waitUntil: 'domcontentloaded',
        timeout: 90_000,
      });
      // Software-GL rendering is slow to first frame; "attached" (React mounted the ready canvas)
      // is the reliable readiness signal — visibility checks flake under swiftshader layout churn.
      await page.waitForSelector('.world-wrap[data-ready="true"]', { state: 'attached', timeout: 90_000 });
      await page.waitForTimeout(2_000);
      // A live RAF loop under software GL starves screenshot capture (it never sees a stable
      // frame). Freeze future frames, let one present, then shoot; fall back to CDP capture.
      let image: Buffer | null = null;
      await page
        .evaluate(() => {
          window.requestAnimationFrame = () => 0;
        })
        .catch(() => undefined);
      await page.waitForTimeout(300);
      try {
        const cdp = await page.context().newCDPSession(page);
        try {
          const shot = (await Promise.race([
            cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 82, fromSurface: false }),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('cdp capture timeout')), 60_000)),
          ])) as { data: string };
          image = Buffer.from(shot.data, 'base64');
        } finally {
          await cdp.detach().catch(() => undefined);
        }
      } catch {
        image = null;
      }
      if (!image) {
        image = await page.screenshot({ type: 'jpeg', quality: 82, timeout: 60_000, animations: 'disabled' });
      }
      captures.push({
        angle,
        caption: DEFAULT_CAPTIONS[angle] ?? 'A look at the clearing.',
        jpegBase64: image.toString('base64'),
      });
    } catch (error) {
      console.warn('[eyes] capture failed for', angle, error instanceof Error ? error.message : String(error));
    } finally {
      await page.close().catch(() => undefined);
    }
  }
  return captures;
}

const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, { ok: true, connected: Boolean(browser?.isConnected()) });
    return;
  }
  if (req.method === 'POST' && req.url === '/capture') {
    try {
      const body = await readBody(req);
      const captures = await handleCapture(body);
      sendJson(res, 200, { captures });
    } catch (error) {
      sendJson(res, 500, { error: error instanceof Error ? error.message : 'Capture failed' });
    }
    return;
  }
  sendJson(res, 404, { error: 'Not found' });
});

async function shutdown(signal: string) {
  console.log(`[eyes] ${signal} received, closing`);
  const active = browser;
  browser = null;
  if (active) await active.close().catch(() => undefined);
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

server.listen(PORT, HOST, () => {
  console.log(`[eyes] listening on http://${HOST}:${PORT}, targeting ${TARGET_URL}`);
});
