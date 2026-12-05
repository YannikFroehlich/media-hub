import { Injectable } from '@angular/core';
import { SEARCH_PREFIXES } from './url-resolver';

const MAX_SUGGESTIONS = 8;

@Injectable({ providedIn: 'root' })
export class SearchSuggestService {
  /**
   * Fetches autocomplete suggestions via the same-origin `/api/suggest` Cloudflare Pages Function.
   * Preserves Media Hub's search prefixes (e.g. `yt katzen` -> `yt katzen videos`) and skips
   * direct URLs/hostnames where web search suggestions are not useful.
   */
  async fetchSuggestions(rawInput: string, signal?: AbortSignal): Promise<string[]> {
    const trimmed = rawInput.trim();
    if (!trimmed || this.looksLikeDirectUrl(trimmed)) return [];

    let prefix = '';
    let query = trimmed;
    const prefixed = /^(\S+)\s+(.+)$/.exec(trimmed);
    const candidatePrefix = prefixed?.[1].toLowerCase() ?? '';
    if (prefixed && Object.hasOwn(SEARCH_PREFIXES, candidatePrefix)) {
      prefix = `${candidatePrefix} `;
      query = prefixed[2].trim();
      if (!query) return [];
    }

    const lang = (navigator.language || 'de').split('-')[0].toLowerCase();
    const hl = /^[a-z]{2}$/.test(lang) ? lang : 'de';
    const url = `/api/suggest?hl=${hl}&q=${encodeURIComponent(query)}`;

    try {
      const response = await fetch(url, { signal });
      if (!response?.ok) return [];
      const payload: unknown = await response.json();
      if (!Array.isArray(payload)) return [];
      const unique = new Set<string>();
      for (const item of payload) {
        if (typeof item !== 'string') continue;
        const text = item.trim();
        if (!text) continue;
        unique.add(prefix + text);
        if (unique.size >= MAX_SUGGESTIONS) break;
      }
      return Array.from(unique);
    } catch {
      return [];
    }
  }

  private looksLikeDirectUrl(value: string): boolean {
    if (/\s/.test(value)) return false;
    return (
      /^[a-z][a-z0-9+.-]*:/i.test(value) ||
      /^(localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:\/.*)?$/i.test(value) ||
      /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/.*)?$/i.test(value)
    );
  }
}
