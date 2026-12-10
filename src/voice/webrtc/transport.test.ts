/* Rooms of the WebRTC transport: one per call, torn down at the end. */
import { describe, expect, it } from 'vitest';
import { createTransport, DuplicateRoomError, LoopbackTransport } from './transport.js';

describe('WebRTC transport', () => {
  it('opens one room per call and tears it down when the call ends', async () => {
    const t = new LoopbackTransport();
    const a = await t.createRoom('C1');
    const b = await t.createRoom('C2');
    expect(a.open).toBe(true);
    expect(a.id).not.toBe(b.id);
    expect(t.active()).toBe(2);
    expect(t.room('C1')?.id).toBe(a.id);
    await a.close();
    expect(a.open).toBe(false);
    expect(t.room('C1')).toBeUndefined();
    expect(t.active()).toBe(1);
    // closing twice is safe
    await a.close();
    expect(t.active()).toBe(1);
  });

  it('refuses a second room for the same call', async () => {
    const t = new LoopbackTransport();
    await t.createRoom('C1');
    await expect(t.createRoom('C1')).rejects.toBeInstanceOf(DuplicateRoomError);
    expect(t.active()).toBe(1);
  });

  it('hands the browser a join token and closes every room on shutdown', async () => {
    const t = new LoopbackTransport();
    /* a long call id: a short one such as 'C9' turns up inside the random token by chance
       about once in 130 runs, which made this test fail at random */
    const callId = 'call-20261210-renewal-0009';
    const room = await t.createRoom(callId);
    expect(room.token).toMatch(/^loopback-join-[\w-]{32}$/);
    expect(room.token).not.toContain(callId);
    expect(room.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    await t.close();
    expect(t.active()).toBe(0);
    expect(t.rooms()).toEqual([]);
    await expect(t.createRoom('C10')).rejects.toThrow(/closed/);
  });

  it('gives every room its own unguessable token, even for the same call id', async () => {
    const t = new LoopbackTransport();
    const first = await t.createRoom('C1');
    await first.close();
    const again = await t.createRoom('C1');
    expect(again.token).not.toBe(first.token);
    expect((await new LoopbackTransport().createRoom('C1')).token).not.toBe(again.token);
  });

  it('selects the loopback transport by default and refuses unknown servers', () => {
    expect(createTransport(undefined).name).toBe('loopback');
    expect(createTransport('loopback').name).toBe('loopback');
    expect(() => createTransport('livekit')).toThrow(/not configured/);
  });
});
