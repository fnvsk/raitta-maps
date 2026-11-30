import { describe, expect, it } from 'vitest';
// @ts-expect-error untyped JS module
import { hubsDetails, parseIcs, tuniDates, tuniPlace } from '../../server/api/_student-sources.mjs';

describe('student event sources', () => {
  it('reads tuni dates and places', () => {
    const dates = tuniDates('Konferenssi. 22.4.2027 8.30 – 23.4.2027 15.00');
    expect(new Date(dates.start).toISOString()).toBe('2027-04-22T05:30:00.000Z');
    expect(new Date(dates.end).toISOString()).toBe('2027-04-23T12:00:00.000Z');
    const html = '<span class="visually-hidden">Sijainti</span><span class="no-link">Kalevantie 4, 33100 Tampere</span></div></div><div class="x"><span class="y">Päätalo</span>';
    expect(tuniPlace(html)).toEqual({ address: 'Kalevantie 4, 33100 Tampere', place: 'Päätalo, Kalevantie 4, 33100 Tampere' });
  });

  it('reads HUBS event pages', () => {
    const details = hubsDetails('<h1>Race</h1><p>TAMK, HUBS-tilat C1 | 24.11.2026 | 13:00-16:00</p>');
    expect(new Date(details.start).toISOString()).toBe('2026-11-24T11:00:00.000Z');
    expect(details.place).toContain('HUBS-tilat C1');
  });

  it('expands weekly events and skips past ones', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:a',
      'DTSTART;TZID=Europe/Helsinki:20261201T120000',
      'DTEND;TZID=Europe/Helsinki:20261201T130000',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'SUMMARY:MathBoost',
      'LOCATION:C2-03',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:b',
      'DTSTART:20200101T100000Z',
      'SUMMARY:Old',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const events = parseIcs(ics, Date.parse('2026-11-30T00:00:00Z'));
    expect(events.map((e: { title: string }) => e.title)).toEqual(['MathBoost', 'MathBoost', 'MathBoost']);
    expect(new Date(events[1].start).toISOString()).toBe('2026-12-08T10:00:00.000Z');
  });
});
