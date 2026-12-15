export function idOf(result: { lastInsertRowid: number | bigint }): number {
  return Number(result.lastInsertRowid);
}
