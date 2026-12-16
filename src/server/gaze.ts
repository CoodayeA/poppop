import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Browser } from 'playwright';
import type { Config } from './config';
import { atomicWriteFile } from './fs-utils';

export interface GazeCapture {
  angle: string;
  caption: string;
  filePath: string;
}

const VIEWS: { angle: string; caption: string }[] = [
  { angle: 'wide', caption: 'A wide look across the clearing.' },
  { angle: 'creature', caption: 'A closer look at the world from where you are.' },
];

/**
 * Captures screenshots of the public world from Wick/creature viewpoints.
 * Prefers a dedicated keyless Eyes sidecar service when EYES_SERVICE_URL is configured;
 * falls back to local Playwright in bare-metal development.
 */
export class GazeService {
  private browser: Browser | null = null;
  private launching: Promise<Browser | null> | null = null;
  private readonly gazeDir: string;
  private readonly baseUrl: string;

  constructor(private readonly config: Config) {
    this.gazeDir = path.resolve(config.dataDir, 'gaze');
    this.baseUrl = `http://127.0.0.1:${config.port}`;
  }

  private async getBrowser(): Promise<Browser | null> {
    if (this.browser && this.browser.isConnected()) return this.browser;
    this.browser = null;
    if (this.launching) return this.launching;
    this.launching = (async () => {
      try {
        const { chromium } = await import('playwright');
        const browser = await chromium.launch({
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
        browser.on('disconnected', () => {
          if (this.browser === browser) this.browser = null;
        });
        this.browser = browser;
        return browser;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const hint = message.includes("Executable doesn't exist")
          ? ' (run: pnpm exec playwright install — or use the Docker Compose eyes sidecar.)'
          : '';
        console.warn(`[poppop] eyes could not start a browser: ${message}${hint}`);
        return null;
      } finally {
        this.launching = null;
      }
    })();
    return this.launching;
  }

  private async captureViaSidecar(pathPrefix = ''): Promise<GazeCapture[]> {
    const controller = new AbortController();
    // Sidecar captures queue across clearings and software-GL page loads are slow; 90s was too tight.
    const timeout = setTimeout(() => controller.abort(), 600_000);
    try {
      const response = await fetch(`${this.config.eyesServiceUrl}/capture`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ angles: VIEWS.map((v) => v.angle), pathPrefix }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Eyes sidecar returned HTTP ${response.status}`);
      }
      const payload = (await response.json()) as {
        captures?: { angle?: string; caption?: string; jpegBase64?: string }[];
      };
      await mkdir(this.gazeDir, { recursive: true });
      const captures: GazeCapture[] = [];
      for (const item of payload.captures ?? []) {
        if (!item.angle || !item.jpegBase64) continue;
        const angle = item.angle === 'creature' ? 'creature' : 'wide';
        const fileName = `gaze-${Date.now()}-${angle}.jpg`;
        const absolute = path.join(this.gazeDir, fileName);
        atomicWriteFile(absolute, Buffer.from(item.jpegBase64, 'base64'));
        captures.push({
          angle,
          caption: item.caption || VIEWS.find((v) => v.angle === angle)?.caption || 'A look at the clearing.',
          filePath: path.posix.join('gaze', fileName),
        });
      }
      return captures;
    } catch (error) {
      console.warn('[poppop] eyes sidecar capture failed:', error instanceof Error ? error.message : String(error));
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  async capture(pathPrefix = ''): Promise<GazeCapture[]> {
    if (this.config.eyesServiceUrl) {
      return this.captureViaSidecar(pathPrefix);
    }
    const browser = await this.getBrowser();
    if (!browser) return [];
    await mkdir(this.gazeDir, { recursive: true });
    const captures: GazeCapture[] = [];
    for (const view of VIEWS) {
      const page = await browser.newPage({ viewport: { width: 1024, height: 640 }, deviceScaleFactor: 1 });
      try {
        await page.goto(`${this.baseUrl}${pathPrefix}/?gaze=${encodeURIComponent(view.angle)}`, {
          waitUntil: 'domcontentloaded',
          timeout: 90_000,
        });
        await page.waitForSelector('.world-wrap[data-ready="true"]', { state: 'attached', timeout: 90_000 });
        // Let the sky, world and gaze camera settle and a frame or two render.
        await page.waitForTimeout(2_000);
        const fileName = `gaze-${Date.now()}-${view.angle}.jpg`;
        const absolute = path.join(this.gazeDir, fileName);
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
        atomicWriteFile(absolute, image);
        captures.push({ angle: view.angle, caption: view.caption, filePath: path.posix.join('gaze', fileName) });
      } catch (error) {
        console.warn('[poppop] a gaze failed:', error instanceof Error ? error.message : String(error));
      } finally {
        await page.close().catch(() => undefined);
      }
    }
    return captures;
  }

  async close(): Promise<void> {
    const browser = this.browser;
    this.browser = null;
    if (browser) await browser.close().catch(() => undefined);
  }
}
