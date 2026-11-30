import { describe, expect, it } from 'vitest';
import { eventEnd, googleCalendarUrl, icsOf } from './calendar';

const event = {
  id: 'tuni-75902',
  title: 'Surukonferenssi, 2027',
  start: '2027-04-22T05:30:00.000Z',
  end: '2027-04-23T12:00:00.000Z',
  place: 'Tampere-talo',
  url: 'https://tuni.fi/fi/tau/ajankohtaista/surukonferenssi-2027',
};

describe('calendar', () => {
  it('writes an event with a reminder an hour before', () => {
    const ics = icsOf(event, 'Starts soon');
    expect(ics).toContain('DTSTART:20270422T053000Z');
    expect(ics).toContain('DTEND:20270423T120000Z');
    expect(ics).toContain('SUMMARY:Surukonferenssi\\, 2027');
    expect(ics).toContain('TRIGGER:-PT1H');
    expect(ics.split('\r\n').every((line) => line.length <= 75)).toBe(true);
  });

  it('gives events without an end two hours', () => {
    expect(eventEnd({ ...event, end: undefined }) - Date.parse(event.start)).toBe(2 * 3600 * 1000);
  });

  it('links to Google Calendar', () => {
    expect(googleCalendarUrl(event)).toContain('dates=20270422T053000Z%2F20270423T120000Z');
  });
});
