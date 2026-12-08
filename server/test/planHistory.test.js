import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ user: { findUnique: vi.fn() }, planChange: { findMany: vi.fn() } }));
vi.mock('../lib/prisma.js', () => ({ prisma: db }));
const { createApp } = await import('../app.js');
const id = '3da104e7-75c7-4d9f-8b16-b2e129cd92db';
const headers = { Authorization: 'Bearer ' + jwt.sign({ id }, process.env.JWT_SECRET) };
db.user.findUnique.mockResolvedValue({ id });

describe('plan history', () => {
  it('requires an authenticated user', async () => {
    expect((await request(createApp()).get('/api/plan-history')).status).toBe(401);
  });
  it('rejects malformed cursors and user scope parameters', async () => {
    for (const query of ['before=0', 'before=broken', 'userId=another']) {
      expect((await request(createApp()).get('/api/plan-history?' + query).set(headers)).status).toBe(400);
    }
  });
  it('pages only the signed-in user’s rows older than the cursor', async () => {
    db.planChange.findMany.mockResolvedValue(Array.from({ length: 26 }, (_, i) => ({ id: 89 - i })));
    const result = await request(createApp()).get('/api/plan-history?before=90').set(headers);
    expect(result.status).toBe(200);
    expect(result.body.entries).toHaveLength(25);
    expect(result.body.nextCursor).toBe(65);
    expect(db.planChange.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: id, id: { lt: 90 } }, take: 26, orderBy: { id: 'desc' },
    }));
  });
});
