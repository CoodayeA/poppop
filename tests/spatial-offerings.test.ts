import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import { addOffering, getOfferingImage, listOfferings, markOfferingsSeen } from '../src/server/repos/visitors';
import { buildApp } from '../src/server/server';
import { makeRuntime } from './helpers';

describe('spatial photo offerings & PopPop taste verdicts', () => {
  it('stores drop coordinates and image data, omits raw imageData from list payloads, and assigns a taste verdict when seen', () => {
    const db = openMemoryDb();
    const img = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const created = addOffering(db, {
      visitorName: 'cody',
      item: 'colored_ink',
      body: 'Found this by the pond!',
      ipHash: 'test-hash',
      dropX: 3.5,
      dropZ: -2.25,
      imageData: img,
    });

    expect(created.dropX).toBe(3.5);
    expect(created.dropZ).toBe(-2.25);
    expect(created.hasPhoto).toBe(true);
    expect(created.imageData).toBeUndefined();
    expect(created.verdict).toBeUndefined();

    markOfferingsSeen(db, [created.id]);
    const list = listOfferings(db, 10);
    expect(list).toHaveLength(1);
    expect(['kept', 'remixed', 'pondered']).toContain(list[0].verdict);
    expect(list[0].verdictNote).toBeTruthy();
    expect(list[0].hasPhoto).toBe(true);
    expect(list[0].imageData).toBeUndefined();
    expect(list[0].seenAt).toBeTruthy();
    expect(list[0].dropX).toBe(3.5);
    expect(getOfferingImage(db, created.id)).toBe(img);
  });

  it('accepts a ~100 KB photo offering without 413, keeps /api/world lean, and serves immutable image bytes', async () => {
    const { runtime, config } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const rawBytes = Buffer.alloc(72_000, 0xab);
      const imageData = `data:image/jpeg;base64,${rawBytes.toString('base64')}`; // ~96 KB base64
      const res = await app.inject({
        method: 'POST',
        url: '/api/offerings',
        headers: { origin: config.publicUrl, 'content-type': 'application/json' },
        payload: JSON.stringify({ item: 'pebble', name: 'cody', body: 'A photo!', dropX: 2.5, dropZ: -1.5, imageData }),
      });
      expect(res.statusCode).toBe(201);
      const created = res.json() as { id: number; hasPhoto?: boolean; imageData?: string };
      expect(created.hasPhoto).toBe(true);
      expect(created.imageData).toBeUndefined();

      // Snapshot should NOT embed the 96 KB base64 string
      const worldRes = await app.inject({ method: 'GET', url: '/api/world' });
      expect(worldRes.statusCode).toBe(200);
      expect(worldRes.body.length).toBeLessThan(60_000);

      // Dedicated image endpoint serves decoded bytes with immutable caching
      const imgRes = await app.inject({ method: 'GET', url: `/api/offerings/${created.id}/image` });
      expect(imgRes.statusCode).toBe(200);
      expect(imgRes.headers['content-type']).toBe('image/jpeg');
      expect(imgRes.headers['cache-control']).toContain('immutable');
      expect(imgRes.rawPayload.length).toBe(rawBytes.length);
    } finally {
      await app.close();
      runtime.stop();
    }
  });
});
