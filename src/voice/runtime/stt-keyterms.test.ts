import { describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import type { AddressInfo } from 'node:net';
import type { DialogueInput } from '../../core/types.js';
import { SarvamSpeechToText } from '../providers/sarvam/stt.js';
import { sttKeyterms } from './native.js';

const customer = {
  no: 'HD-MOT-2026-00102', name: 'Meenakshi Raman', nameTa: 'மீனாட்சி', nameByLang: { hi: 'मीनाक्षी' }, phone: '+919876543210',
  agent: 'Arun Kumar', vehicle: 'Maruti Swift', reg: 'TN09AB1234', ins: 'A',
  quotes: [{ ins: 'B', cover: 'Own damage for Swift', hl: 'Raman family discount', hlByLang: { hi: 'रमन छूट' } }],
  agreed: { ins: 'C' },
};
const input = {
  policy: customer,
  rules: { brokerName: 'Halley Brokers', agentName: 'Ria', insurers: { A: 'Insurer Alpha', B: 'Insurer Beta', C: 'Insurer Gamma' } },
} as unknown as DialogueInput;

describe('speech recognition keyterms', () => {
  it('puts only fixed domain words in the realtime WebSocket address, never customer data', async () => {
    const server = new WebSocketServer({ port: 0 });
    await new Promise<void>((r) => server.once('listening', () => r()));
    const addresses: string[] = [];
    server.on('connection', (_s, req) => addresses.push(req.url!));
    const stt = new SarvamSpeechToText({ apiKey: 'test-key', baseUrl: 'http://127.0.0.1:' + (server.address() as AddressInfo).port });
    const stream = stt.openStream({ encoding: 'mulaw', sampleRate: 8000 }, { langHint: 'hi', keyterms: sttKeyterms(input) });
    try {
      await stream.ready;
      await new Promise((r) => setTimeout(r, 50));
      expect(addresses.length).toBeGreaterThan(0);
      for (const address of addresses) {
        const url = new URL(address, 'ws://x');
        expect(url.searchParams.get('keyterms')).toBe('Halley Brokers,Ria,Insurer Alpha,Insurer Beta,Insurer Gamma');
        const whole = decodeURIComponent(address.replace(/\+/g, ' ')).toLowerCase();
        for (const secret of ['meenakshi', 'raman', 'மீனாட்சி', 'मीनाक्षी', 'swift', 'maruti', 'arun', '9876543210', 'tn09ab1234', '00102', 'रमन']) {
          expect(whole).not.toContain(secret);
        }
      }
    } finally {
      stream.close();
      server.close();
    }
  });
});
