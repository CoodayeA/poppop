import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import { addOffering, listOfferings, markOfferingsSeen } from '../src/server/repos/visitors';

describe('spatial photo offerings & PopPop taste verdicts', () => {
  it('stores drop coordinates and image data, and assigns a taste verdict when seen', () => {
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
    expect(created.imageData).toBe(img);
    expect(created.verdict).toBeUndefined();

    markOfferingsSeen(db, [created.id]);
    const list = listOfferings(db, 10);
    expect(list).toHaveLength(1);
    expect(['kept', 'remixed', 'pondered']).toContain(list[0].verdict);
    expect(list[0].verdictNote).toBeTruthy();
    expect(list[0].imageData).toBe(img);
    expect(list[0].dropX).toBe(3.5);
  });
});
