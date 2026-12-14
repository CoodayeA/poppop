import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Browser } from 'playwright';
import type { Config } from './config';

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
 * Opens the public world in a headless Chromium and captures the screenshots that become Wick's eyes.
 * Playwright is imported lazily so test/mock runs never need a browser.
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
    if (this.browser) return this.browser;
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
        this.browser = browser;
        return browser;
      } catch (error) {
        console.warn('[poppop] eyes could not start a browser:', error instanceof Error ? error.message : String(error));
        return null;
      } finally {
        this.launching = null;
      }
    })();
    return this.launching;
  }

  async capture(): Promise<GazeCapture[]> {
    const browser = await this.getBrowser();
    if (!browser) return [];
    await mkdir(this.gazeDir, { recursive: true });
    const captures: GazeCapture[] = [];
    for (const view of VIEWS) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
      try {
        await page.goto(`${this.baseUrl}/?gaze=${encodeURIComponent(view.angle)}`, {
          waitUntil: 'domcontentloaded',
          timeout: 60_000,
        });
        await page.waitForSelector('.world-wrap[data-ready="true"]', { timeout: 45_000 });
        // Let the sky, world and gaze camera settle and a frame or two render.
        await page.waitForTimeout(3_500);
        const fileName = `gaze-${Date.now()}-${view.angle}.jpg`;
        const absolute = path.join(this.gazeDir, fileName);
        const image = await page.screenshot({ type: 'jpeg', quality: 82 });
        await writeFile(absolute, image);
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
