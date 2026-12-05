import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchSuggestService } from './search-suggest.service';

describe('SearchSuggestService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches and deduplicates up to 8 suggestions from /api/suggest', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve([
          'wetter heute',
          'wetter morgen',
          'wetter heute',
          '',
          42,
          'wetter 3',
          'wetter 4',
          'wetter 5',
          'wetter 6',
          'wetter 7',
          'wetter 8',
          'wetter 9',
        ]),
    });
    vi.stubGlobal('fetch', fetchMock);
    const service = TestBed.inject(SearchSuggestService);

    const results = await service.fetchSuggestions('wetter');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/^\/api\/suggest\?hl=[a-z]{2}&q=wetter$/);
    expect(results).toEqual([
      'wetter heute',
      'wetter morgen',
      'wetter 3',
      'wetter 4',
      'wetter 5',
      'wetter 6',
      'wetter 7',
      'wetter 8',
    ]);
  });

  it('preserves search prefixes such as yt on returned suggestions', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(['katzen videos', 'katzen lustig']),
    });
    vi.stubGlobal('fetch', fetchMock);
    const service = TestBed.inject(SearchSuggestService);

    const results = await service.fetchSuggestions('yt katzen');

    expect(fetchMock.mock.calls[0][0]).toContain('q=katzen');
    expect(results).toEqual(['yt katzen videos', 'yt katzen lustig']);
  });

  it('skips network calls for blank input and direct URLs', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const service = TestBed.inject(SearchSuggestService);

    expect(await service.fetchSuggestions('   ')).toEqual([]);
    expect(await service.fetchSuggestions('https://example.com')).toEqual([]);
    expect(await service.fetchSuggestions('github.com')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns an empty list on network errors or non-OK responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const service = TestBed.inject(SearchSuggestService);
    expect(await service.fetchSuggestions('wetter')).toEqual([]);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    expect(await service.fetchSuggestions('wetter')).toEqual([]);
  });
});
