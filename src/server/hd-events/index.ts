/* Outcome events for the Halley Desk dashboard (ticket X-10; docs/outcome-events.md).

   createHdEvents puts the two halves together: the outbox the command runner writes to, and
   the background sender that delivers what is in it. main.ts calls it only when
   HD_EVENTS=on; with the setting off none of this is built. */
import type { ServerDeps } from '../contracts.js';
import type { PlatformDb } from '../db/index.js';
import { eventsCredential } from './credential.js';
import { HdOutbox } from './outbox.js';
import { HdEventsSender, type SenderOptions } from './sender.js';
import type { HdEventsSettings } from './settings.js';

export interface HdEvents {
  outbox: HdOutbox;
  sender: HdEventsSender;
}

export function createHdEvents(a: { settings: HdEventsSettings; db: PlatformDb; log: ServerDeps['log']; now: () => Date; sender?: SenderOptions }): HdEvents {
  const outbox = new HdOutbox(a.settings, a.log, a.now);
  const sender = new HdEventsSender(outbox, a.db, a.settings.url + '/v1/events', eventsCredential(a.settings), a.log, a.now, a.sender);
  return { outbox, sender };
}

export { HdOutbox, type OutcomeSink, type OutboxRow, type OutboxCounts } from './outbox.js';
export { HdEventsSender, type SenderOptions, type EventsFetch, type PassResult } from './sender.js';
export { checkHdEvents, type HdEventsSettings } from './settings.js';
export { buildEvent, keyFor, type OutcomeEvent } from './contract.js';
