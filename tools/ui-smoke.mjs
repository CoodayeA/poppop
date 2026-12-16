#!/usr/bin/env node
/**
 * Browser smoke test for the PopPop clearing UI.
 *
 * Usage:
 *   BASE_URL=http://localhost:3199 pnpm smoke:ui
 *   BASE_URL=https://poppop.itsmecody.com pnpm smoke:ui
 *
 * Env:
 *   PLAYWRIGHT_CHANNEL=chrome   Browser channel (default chrome; set empty to use bundled chromium)
 *   SMOKE_SHOTS=/path          Optional directory for screenshots
 *   SMOKE_REPORT=/path.json    Optional path for the JSON report
 */
import { chromium } from 'playwright';
import { gzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const BASE = (process.env.BASE_URL || 'http://localhost:3199').replace(/\/$/, '');
const SHOTS = process.env.SMOKE_SHOTS || '';
const REPORT = process.env.SMOKE_REPORT || '';
const CHANNEL = process.env.PLAYWRIGHT_CHANNEL === undefined ? 'chrome' : process.env.PLAYWRIGHT_CHANNEL || undefined;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const report = { base: BASE, ranAt: new Date().toISOString(), checks: [], failures: [], metrics: {} };
const failures = report.failures;

function check(name, condition, detail = '') {
  const ok = Boolean(condition);
  report.checks.push({ name, ok, detail });
  console.log(`${ok ? '  ok ' : ' FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

function attachErrorCapture(page, label) {
  const errors = [];
  const warnings = [];
  page.on('pageerror', (err) => errors.push(`${label} pageerror: ${err.message}`));
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') errors.push(`${label} console.error: ${text}`);
    if (msg.type() === 'warning') warnings.push(text);
  });
  return { errors, warnings };
}

async function dismissIntro(page) {
  const intro = page.locator('.intro-backdrop');
  if ((await intro.count()) > 0) {
    const button = intro.locator('.intro-btn');
    if ((await button.count()) > 0) {
      await button.click({ timeout: 5000 });
      await intro.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
    }
  }
}

async function waitForScene(page) {
  await page.waitForSelector('.world-wrap[data-ready="true"]', { timeout: 45000 });
  await page.waitForFunction(() => {
    const wrap = document.querySelector('.world-wrap');
    return Boolean(wrap && wrap.getAttribute('data-scene') === 'ready' && wrap.querySelector('canvas'));
  }, undefined, { timeout: 10000 });
}

async function tapMetrics(page, selector) {
  return page.locator(selector).evaluateAll((nodes) =>
    nodes
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { label: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) };
      }),
  );
}

const browser = await chromium.launch({
  channel: CHANNEL,
  headless: true,
  args: ['--use-gl=angle', '--enable-gpu'],
});

try {
  // ---------------------------------------------------------------- desktop
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const cap = attachErrorCapture(page, 'desktop');
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await waitForScene(page);
    await dismissIntro(page);
    await page.waitForTimeout(400);
    await shot(page, 'desktop-main');

    const stats = await page.evaluate(() => {
      const wrap = document.querySelector('.world-wrap');
      return {
        hasCanvas: Boolean(wrap?.querySelector('canvas')),
        ready: wrap?.getAttribute('data-ready'),
        scene: wrap?.getAttribute('data-scene'),
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        dockMoreDisplay: document.querySelector('.dock-more') ? getComputedStyle(document.querySelector('.dock-more')).display : null,
      };
    });
    check('desktop scene ready implies canvas', stats.hasCanvas && stats.ready === 'true' && stats.scene === 'ready', JSON.stringify(stats));
    check('desktop has no horizontal overflow', stats.scrollW <= stats.innerW + 1, `${stats.scrollW} vs ${stats.innerW}`);
    check('desktop shows full dock (no More button)', stats.dockMoreDisplay === 'none', String(stats.dockMoreDisplay));
    check('desktop console clean', cap.errors.length === 0, cap.errors.slice(0, 3).join(' | '));
    check(
      'desktop no Three.js deprecation warnings',
      !cap.warnings.some((w) => /deprecated|PCFSoftShadowMap/i.test(w)),
      cap.warnings.slice(0, 2).join(' | '),
    );
    const firstLoad = await page.evaluate(() => {
      const entries = performance.getEntriesByType('resource').map((e) => ({
        name: e.name.split('/').pop(),
        initiator: e.initiatorType,
        transfer: e.transferSize || 0,
        decoded: e.decodedBodySize || 0,
      }));
      const total = (list) => list.reduce((sum, e) => sum + e.transfer, 0);
      return {
        resources: entries.length,
        transferBytes: total(entries),
        decodedBytes: entries.reduce((sum, e) => sum + e.decoded, 0),
        jsBytes: total(entries.filter((e) => /\.js$/.test(e.name))),
        cssBytes: total(entries.filter((e) => /\.css$/.test(e.name))),
        fontBytes: total(entries.filter((e) => /\.woff2?$/.test(e.name))),
        fontFiles: entries.filter((e) => /\.woff2?$/.test(e.name)),
      };
    });
    report.metrics.firstLoad = firstLoad;
    console.log(`  info first load: ${firstLoad.resources} resources, ${firstLoad.transferBytes} B transferred (${firstLoad.jsBytes} js, ${firstLoad.cssBytes} css, ${firstLoad.fontBytes} fonts)`);
    const italic = firstLoad.fontFiles.find((f) => /italic/.test(f.name));
    check(
      'desktop italic font uses the compact wght subset (<= 62 KB)',
      Boolean(italic) && italic.decoded > 0 && italic.decoded <= 62000,
      italic ? `${italic.name} ${italic.decoded} B` : 'no italic font loaded',
    );
    await ctx.close();
  }

  // ---------------------------------------------------------------- phone 390px
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const cap = attachErrorCapture(page, 'phone');
    const libRequests = [];
    page.on('request', (req) => {
      if (/\/library(?:\?|$)/.test(new URL(req.url()).pathname + new URL(req.url()).search)) libRequests.push(req.url());
    });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await waitForScene(page);
    await dismissIntro(page);
    await page.waitForTimeout(400);
    await shot(page, 'phone-main');

    const layout = await page.evaluate(() => {
      const bar = document.querySelector('.bottom-bar');
      const actions = document.querySelector('.action-buttons');
      const masthead = document.querySelector('.masthead');
      const details = document.querySelector('.masthead-details');
      const visible = (sel) => Array.from(document.querySelectorAll(sel)).filter((el) => {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      });
      return {
        innerW: window.innerWidth,
        innerH: window.innerHeight,
        docScrollW: document.documentElement.scrollWidth,
        barScrollW: bar?.scrollWidth ?? 0,
        barClientW: bar?.clientWidth ?? 0,
        actionsScrollW: actions?.scrollWidth ?? 0,
        actionsClientW: actions?.clientWidth ?? 0,
        actionRect: actions ? actions.getBoundingClientRect().toJSON() : null,
        dockButtons: visible('.action-buttons .btn').map((el) => {
          const r = el.getBoundingClientRect();
          return { text: (el.textContent || '').trim(), left: r.left, right: r.right, w: r.width, h: r.height };
        }),
        mastheadH: masthead?.getBoundingClientRect().height ?? 0,
        detailsDisplay: details ? getComputedStyle(details).display : null,
        presenceDisplay: document.querySelector('.presence') ? getComputedStyle(document.querySelector('.presence')).display : null,
        hasCreature: Boolean(document.querySelector('.masthead .creature-title')),
      };
    });
    report.metrics.phoneLayout = layout;
    check('phone has no horizontal document overflow', layout.docScrollW <= layout.innerW + 1, `${layout.docScrollW} vs ${layout.innerW}`);
    check('phone dock fits viewport', layout.actionsScrollW <= layout.actionsClientW + 1 && layout.barScrollW <= layout.barClientW + 1, `${layout.actionsScrollW}/${layout.actionsClientW} bar ${layout.barScrollW}/${layout.barClientW}`);
    check(
      'phone primary dock actions are inside the viewport',
      layout.dockButtons.length >= 4 && layout.dockButtons.every((b) => b.left >= -0.5 && b.right <= layout.innerW + 0.5 && b.h >= 44),
      JSON.stringify(layout.dockButtons),
    );
    check('phone presence chip is visible', layout.presenceDisplay !== 'none', String(layout.presenceDisplay));

    if (layout.hasCreature) {
      check('phone masthead starts collapsed', layout.detailsDisplay === 'none', String(layout.detailsDisplay));
      check('phone collapsed masthead is compact', layout.mastheadH <= layout.innerH * 0.3, `${Math.round(layout.mastheadH)}px of ${layout.innerH}px`);
      const toggle = page.locator('.masthead-toggle');
      await toggle.click();
      await page.waitForTimeout(150);
      const expanded = await page.locator('.masthead-details').evaluate((el) => getComputedStyle(el).display);
      check('phone masthead expands on toggle', expanded !== 'none', expanded);
      await shot(page, 'phone-expanded');
      await toggle.click();
      await page.waitForTimeout(150);
    }

    // More sheet: every secondary action reachable, sound toggles, Escape closes.
    const more = page.locator('.dock-more');
    check('phone More button is visible', (await more.isVisible()) && (await more.boundingBox())?.height >= 44);
    await more.click();
    await page.waitForSelector('.more-sheet-list', { timeout: 5000 });
    await page.waitForTimeout(400);
    await shot(page, 'phone-more');
    const sheetRect = await page.locator('.modal-sheet').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, innerH: window.innerHeight, scrollH: el.scrollHeight, clientH: el.clientHeight };
    });
    check('phone More sheet fits viewport', sheetRect.top >= -1 && sheetRect.bottom <= sheetRect.innerH + 1, JSON.stringify(sheetRect));
    const moreTexts = await page.locator('.more-sheet-item').allTextContents();
    const soundItem = page.locator('.more-sheet-item').filter({ hasText: /Sound|Muted/ });
    check('More sheet lists secondary actions', moreTexts.length >= 4 && (await soundItem.count()) === 1, moreTexts.join(', '));
    const beforeSound = await page.locator('.more-sheet-item').filter({ hasText: /Sound|Muted/ }).getAttribute('title');
    await soundItem.click();
    await page.waitForSelector('.more-sheet-list', { state: 'detached', timeout: 5000 }).catch(() => undefined);
    const afterSound = await page.locator('.action-buttons .dock-secondary[aria-pressed]').getAttribute('aria-pressed');
    check('Sound toggle works from More sheet', afterSound === 'true' || afterSound === 'false', `${beforeSound} -> aria-pressed=${afterSound}`);
    await more.click();
    await page.waitForSelector('.more-sheet-list', { timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.more-sheet-list', { state: 'detached', timeout: 5000 });
    check('Escape closes More sheet', true);

    // Field notes sheet + tap targets.
    if (layout.hasCreature) {
      check('library is not fetched until Field Notes Mind opens', libRequests.length === 0, libRequests.join(', '));
      const libraryResponse = page
        .waitForResponse((r) => r.url().endsWith('/api/library') && r.request().method() === 'GET', { timeout: 5000 })
        .catch(() => null);
      await page.locator('.dock-notes').click();
      await page.waitForSelector('.panel.open', { timeout: 5000 });
      const libRes = await libraryResponse;
      await page.waitForTimeout(400);
      await shot(page, 'phone-panel');
      check('Field Notes lazily fetches /api/library on Mind', libRes !== null && libRes.status() === 200, libRes ? `${libRes.status()} ${libRes.url()}` : 'no response');
      const panel = await page.evaluate(() => {
        const el = document.querySelector('.panel');
        const r = el?.getBoundingClientRect();
        const body = document.querySelector('.tab-body');
        return {
          top: r?.top ?? 0,
          bottom: r?.bottom ?? 0,
          height: r?.height ?? 0,
          innerH: window.innerHeight,
          tabsScroll: document.querySelector('.tabs')?.scrollWidth ?? 0,
          tabsClient: document.querySelector('.tabs')?.clientWidth ?? 0,
          mastheadVisibility: document.querySelector('.masthead') ? getComputedStyle(document.querySelector('.masthead')).visibility : null,
          libraryState: document.querySelector('.library-list') ? 'list' : document.querySelector('.tab-body .empty-note')?.textContent ?? '',
          bodyText: body ? body.textContent?.slice(0, 80) : '',
        };
      });
      report.metrics.phonePanel = panel;
      check('phone Field Notes sheet fits viewport', panel.bottom <= panel.innerH + 1 && panel.top >= -1, JSON.stringify(panel));
      check('phone masthead hidden behind Field Notes', panel.mastheadVisibility === 'hidden', String(panel.mastheadVisibility));
      const panelTargets = await tapMetrics(page, '.panel-close, .tab');
      check(
        'phone panel tap targets >= 40px (close >= 44px)',
        panelTargets.length > 0 && panelTargets.every((t) => t.h >= 40) && (await tapMetrics(page, '.panel-close')).every((t) => t.w >= 44 && t.h >= 44),
        JSON.stringify(panelTargets.slice(0, 4)),
      );
      await page.locator('.panel-close').click();
      await page.waitForTimeout(350);
    }

    const targets = await tapMetrics(page, '.bottom-bar .btn, .top-nav .nav-pill, .tool-button');
    check(
      'phone primary tap targets >= 44px',
      targets.length > 0 && targets.every((t) => t.h >= 44),
      targets.filter((t) => t.h < 44).map((t) => `${t.label}:${t.w}x${t.h}`).join(', ') || `${targets.length} targets`,
    );
    check('phone console clean', cap.errors.length === 0, cap.errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- small phone 320px
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const cap = attachErrorCapture(page, 'small');
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(600);

    const intro = page.locator('.intro-backdrop');
    if ((await intro.count()) > 0) {
      await shot(page, 'small-intro');
      const metrics = await page.evaluate(() => {
        const card = document.querySelector('.intro-card')?.getBoundingClientRect();
        const btn = document.querySelector('.intro-btn')?.getBoundingClientRect();
        const scroll = document.querySelector('.intro-scroll');
        return {
          innerH: window.innerHeight,
          cardTop: card?.top ?? 0,
          cardBottom: card?.bottom ?? 0,
          btnTop: btn?.top ?? 0,
          btnBottom: btn?.bottom ?? 0,
          scrollH: scroll?.scrollHeight ?? 0,
          scrollClientH: scroll?.clientHeight ?? 0,
        };
      });
      report.metrics.smallIntro = metrics;
      check('320px intro card fits viewport', metrics.cardTop >= 0 && metrics.cardBottom <= metrics.innerH + 1, JSON.stringify(metrics));
      check('320px intro CTA visible above fold', metrics.btnTop >= 0 && metrics.btnBottom <= metrics.innerH + 1, JSON.stringify(metrics));
      await page.locator('.intro-btn').click({ timeout: 5000 });
      await page.waitForTimeout(300);
      check('320px intro CTA clickable', (await intro.count()) === 0);
    } else {
      check('320px intro card fits viewport', true, 'intro already dismissed');
    }
    await waitForScene(page);
    await page.waitForTimeout(300);
    await shot(page, 'small-main');
    const smallMasthead = await page.evaluate(() => {
      const masthead = document.querySelector('.masthead');
      const details = document.querySelector('.masthead-details');
      const toggle = document.querySelector('.masthead-toggle');
      const tr = toggle?.getBoundingClientRect();
      return {
        hasCreature: Boolean(document.querySelector('.masthead .creature-title')),
        mastheadH: masthead?.getBoundingClientRect().height ?? 0,
        innerH: window.innerHeight,
        detailsDisplay: details ? getComputedStyle(details).display : null,
        toggleSize: tr ? [Math.round(tr.width), Math.round(tr.height)] : null,
      };
    });
    check(
      '320px masthead collapsed, compact, and toggle is a >=44px target',
      !smallMasthead.hasCreature || (smallMasthead.detailsDisplay === 'none' && smallMasthead.mastheadH <= smallMasthead.innerH * 0.3 && smallMasthead.toggleSize?.every((n) => n >= 44)),
      JSON.stringify(smallMasthead),
    );
    const small = await page.evaluate(() => {
      const actions = document.querySelector('.action-buttons');
      const bar = document.querySelector('.bottom-bar');
      return {
        innerW: window.innerWidth,
        docScrollW: document.documentElement.scrollWidth,
        actionsScrollW: actions?.scrollWidth ?? 0,
        actionsClientW: actions?.clientWidth ?? 0,
        barScrollW: bar?.scrollWidth ?? 0,
        barClientW: bar?.clientWidth ?? 0,
        buttons: Array.from(document.querySelectorAll('.action-buttons .btn')).filter((el) => el.getBoundingClientRect().width > 0).map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent?.trim(), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) };
        }),
      };
    });
    report.metrics.smallLayout = small;
    check('320px dock fits viewport', small.actionsScrollW <= small.actionsClientW + 1 && small.docScrollW <= small.innerW + 1, JSON.stringify(small));
    check('320px dock buttons fit and are >=44px tall', small.buttons.every((b) => b.w >= 44 && b.h >= 44 && b.right <= small.innerW + 1), JSON.stringify(small.buttons));
    check('320px console clean', cap.errors.length === 0, cap.errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------- payload
  {
    const res = await fetch(`${BASE}/api/world`);
    const text = await res.text();
    const raw = Buffer.byteLength(text);
    const gz = gzipSync(Buffer.from(text)).length;
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    report.metrics.payload = { status: res.status, rawBytes: raw, gzipBytes: gz, hasLibraryKey: Boolean(parsed && 'library' in parsed), eyesEnabled: parsed?.eyesEnabled };
    check('world snapshot excludes library', parsed !== null && !('library' in parsed), `${raw} raw / ${gz} gz`);
    check('world snapshot payload budget', raw <= 70000 && gz <= 25000, `${raw} raw / ${gz} gz`);
  }
} finally {
  await browser.close();
}

console.log('');
console.log(`Smoke finished: ${report.checks.filter((c) => c.ok).length}/${report.checks.length} checks passed, ${failures.length} failed.`);
if (REPORT) writeFileSync(REPORT, JSON.stringify(report, null, 2));
if (failures.length > 0) {
  console.error('Failures:\n' + failures.map((f) => ` - ${f}`).join('\n'));
  process.exit(1);
}
