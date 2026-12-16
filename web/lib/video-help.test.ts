import { describe, expect, it } from 'vitest';
import { HELP_VIDEOS, parseVtt, videosForPath } from './video-help';

const ids = (p: string) => videosForPath(p).map((v) => v.id);

describe('videosForPath', () => {
  it('shows videos for the page, exact match wins over nested', () => {
    expect(ids('/candidates')).toEqual(['add-candidate', 'archive']);
    expect(ids('/candidates/3f2a')).toEqual(['candidate-card']);
    expect(ids('/vacancies/abc')).toEqual(['pipeline']);
    expect(ids('/vacancies/new')).toEqual(['add-vacancy']);
    expect(ids('/tasks?x=1')).toEqual(['my-day']);
    expect(ids('/')).toEqual(['overview']);
    expect(ids('/profile')).toEqual([]);
  });
  it('has unique ids', () => {
    expect(new Set(HELP_VIDEOS.map((v) => v.id)).size).toBe(HELP_VIDEOS.length);
  });
});

describe('parseVtt', () => {
  it('reads cues', () => {
    const cues = parseVtt('WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500\nПерший <b>рядок</b>\n\n00:01:02.000 --> 00:01:04.000 align:center\nДругий\nрядок\n');
    expect(cues).toEqual([
      { start: 1, end: 3.5, text: 'Перший рядок' },
      { start: 62, end: 64, text: 'Другий рядок' },
    ]);
  });
});
