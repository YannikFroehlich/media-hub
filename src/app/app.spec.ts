import { TestBed } from '@angular/core/testing';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { App } from './app';
import { createDefaultConfig } from './core/default-config';
import { MediaHubStore } from './core/media-hub.store';
import { createShareLink } from './core/share-link';
import { WeatherService } from './core/weather.service';

describe('App', () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(undefined));
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('offers a reload once the service worker has a new version ready', async () => {
    const versionUpdates = new Subject<VersionEvent>();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SwUpdate,
          useValue: { isEnabled: true, versionUpdates, checkForUpdate: vi.fn() },
        },
      ],
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.update-toast')).toBeNull();

    versionUpdates.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old' },
      latestVersion: { hash: 'new' },
    });
    fixture.detectChanges();

    expect(compiled.querySelector('.update-toast button')?.textContent).toContain('Neu laden');
  });

  it('imports a share link only after confirmation and drops it from the address', async () => {
    const shared = createDefaultConfig();
    shared.profiles[0].groups[0].name = 'Geteilt';
    const link = await createShareLink(shared, location.href);
    history.replaceState(null, '', new URL(link).hash);

    const fixture = TestBed.createComponent(App);
    const compiled = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(compiled.querySelector('.confirm-dialog')).not.toBeNull();
    });
    expect(location.hash).toBe('');
    expect(localStorage.getItem('media-hub.config')).toBeNull();

    compiled.querySelector<HTMLButtonElement>('.confirm-actions .danger-button')?.click();
    await fixture.whenStable();

    const saved = JSON.parse(localStorage.getItem('media-hub.config') ?? '{}');
    expect(saved.profiles[0].groups[0].name).toBe('Geteilt');
  });

  it('does not render a focus glider overlay', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('.focus-glider')).toBeNull();
  });

  it('shows date and time in the header and rolls over at midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 30, 23, 59, 30));
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const chip = (fixture.nativeElement as HTMLElement).querySelector('.info-chip')!;

    expect(chip.textContent).toContain('30.11.');
    expect(chip.textContent).toContain('23:59');

    vi.advanceTimersByTime(60_000);
    fixture.detectChanges();
    expect(chip.textContent).toContain('01.12.');
    expect(chip.getAttribute('aria-label')).toContain('00:00 Uhr');
  });

  it('shows the screensaver after the idle period and hides it again on activity', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const screensaver = compiled.querySelector('.screensaver')!;

    expect(screensaver.classList.contains('is-visible')).toBe(false);

    vi.advanceTimersByTime(5 * 60 * 1000);
    fixture.detectChanges();
    expect(screensaver.classList.contains('is-visible')).toBe(true);

    document.dispatchEvent(new MouseEvent('mousemove'));
    fixture.detectChanges();
    expect(screensaver.classList.contains('is-visible')).toBe(false);
  });

  it('cycles through configured screensaver photos and skips broken ones', () => {
    vi.useFakeTimers();
    const store = TestBed.inject(MediaHubStore);
    store.updateSettings({
      ...store.settings(),
      screensaverImages: ['https://a.test/1.jpg', 'https://a.test/2.jpg', 'https://a.test/3.jpg'],
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const photo = () => compiled.querySelector<HTMLImageElement>('.screensaver-photo');

    expect(photo()).toBeNull();

    vi.advanceTimersByTime(5 * 60 * 1000);
    fixture.detectChanges();
    expect(photo()?.src).toBe('https://a.test/1.jpg');
    expect(compiled.querySelector('.screensaver.has-photo')).toBeTruthy();

    vi.advanceTimersByTime(30_000);
    fixture.detectChanges();
    expect(photo()?.src).toBe('https://a.test/2.jpg');

    photo()!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(photo()?.src).toBe('https://a.test/3.jpg');
  });

  it('opens the n-th visible shortcut with the number keys', async () => {
    const store = TestBed.inject(MediaHubStore);
    store.updateSettings({ ...store.settings(), defaultOpenBehavior: 'new-tab' });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
    expect(open).toHaveBeenCalledWith('https://www.youtube.com/', '_blank', 'noopener,noreferrer');

    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      '.search input',
    )!;
    input.value = 'radio';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
    expect(open).toHaveBeenLastCalledWith('https://www.radio.de/', '_blank', 'noopener,noreferrer');

    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }));
    expect(open).toHaveBeenCalledTimes(2);
    open.mockRestore();
  });

  it('asks for the kiosk PIN before settings or edit mode, until the screensaver locks again', async () => {
    const store = TestBed.inject(MediaHubStore);
    store.updateSettings({ ...store.settings(), kioskPin: '2580' });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const enterPin = async (digits: string) => {
      fixture.detectChanges();
      const keys = Array.from(compiled.querySelectorAll<HTMLButtonElement>('.pin-pad button'));
      for (const digit of digits) keys.find((key) => key.textContent?.trim() === digit)?.click();
      compiled.querySelector<HTMLButtonElement>('.confirm-actions .danger-button')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    compiled.querySelector<HTMLButtonElement>('.settings-toggle')?.click();
    await enterPin('1111');
    expect(compiled.querySelector('.sidepanel')).toBeNull();
    expect(store.toast()).toBe('Falsche PIN.');

    compiled.querySelector<HTMLButtonElement>('.settings-toggle')?.click();
    await enterPin('2580');
    expect(compiled.querySelector('.sidepanel')).not.toBeNull();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    // Unlocked: edit mode no longer asks.
    store.setEditMode(false);
    compiled.querySelector<HTMLButtonElement>('.edit-toggle')?.click();
    await fixture.whenStable();
    expect(compiled.querySelector('.confirm-dialog')).toBeNull();
    expect(store.editMode()).toBe(true);

    vi.useFakeTimers();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    vi.advanceTimersByTime(5 * 60 * 1000);
    vi.useRealTimers();
    expect(store.editMode()).toBe(false);

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // wake up
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
    fixture.detectChanges();
    expect(compiled.querySelector('.pin-input')).not.toBeNull();
    expect(store.editMode()).toBe(false);
  });

  it('never shows the screensaver when disabled in settings', () => {
    vi.useFakeTimers();
    const store = TestBed.inject(MediaHubStore);
    store.updateSettings({ ...store.settings(), screensaverEnabled: false });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    vi.advanceTimersByTime(5 * 60 * 1000);
    fixture.detectChanges();

    const screensaver = (fixture.nativeElement as HTMLElement).querySelector('.screensaver')!;
    expect(screensaver.classList.contains('is-visible')).toBe(false);
  });

  it('shows the current weather and forecast on the screensaver', async () => {
    const store = TestBed.inject(MediaHubStore);
    store.updateSettings({
      ...store.settings(),
      weatherEnabled: false,
      weatherLocation: 'Berlin, Deutschland',
      weatherLat: 52.5,
      weatherLon: 13.4,
    });
    vi.spyOn(TestBed.inject(WeatherService), 'getForecast').mockResolvedValue({
      temperatureC: 18,
      icon: 'fa-solid fa-cloud-sun',
      label: 'Teilweise bewölkt',
      daily: [
        { weekday: 'Di', maxC: 22, minC: 12, icon: 'fa-solid fa-sun', label: 'Klar' },
        { weekday: 'Mi', maxC: 19, minC: 10, icon: 'fa-solid fa-cloud', label: 'Bedeckt' },
      ],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.detectChanges();
    const screensaver = (fixture.nativeElement as HTMLElement).querySelector('.screensaver')!;

    expect(screensaver.textContent).toContain('18°');
    expect(screensaver.textContent).toContain('Teilweise bewölkt');
    expect(screensaver.textContent).toContain('Berlin, Deutschland');
    expect(screensaver.textContent).toContain('Heute');
    expect(screensaver.textContent).toContain('22° / 12°');
    expect(screensaver.querySelectorAll('.screensaver-forecast li')).toHaveLength(2);
    expect((fixture.nativeElement as HTMLElement).querySelector('.weather-widget')).toBeNull();
  });

  it('should render the Media Hub dashboard with the yfserver dual-logo header', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const yfMark = compiled.querySelector<HTMLAnchorElement>('.brand .yf-mark');
    expect(yfMark?.getAttribute('href')).toBe('https://my.yfserver.de');
    expect(compiled.querySelector('.brand-copy strong')?.textContent).toContain('Media Hub');
    expect(compiled.querySelectorAll('.group-card').length).toBe(4);
  });

  it('filters shortcuts to matches as the search query changes', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const input = compiled.querySelector<HTMLInputElement>('.search input')!;

    input.value = 'youtube';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const cards = compiled.querySelectorAll('.shortcut-card');
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toContain('YouTube');
    expect(compiled.querySelectorAll('.group-card')).toHaveLength(1);
  });

  it('shows a group in full when the group name itself matches the query', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const input = compiled.querySelector<HTMLInputElement>('.search input')!;

    input.value = 'streaming';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(compiled.querySelectorAll('.group-card')).toHaveLength(1);
    expect(compiled.querySelectorAll('.shortcut-card')).toHaveLength(4);
  });

  it('shows a no-results state when the query matches nothing', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const input = compiled.querySelector<HTMLInputElement>('.search input')!;

    input.value = 'asdkjhasd';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(compiled.querySelectorAll('.group-card')).toHaveLength(0);
    expect(compiled.querySelector('.empty-dashboard h1')?.textContent).toContain('Keine Treffer');
  });

  it('ignores the search filter while edit mode is active', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const input = compiled.querySelector<HTMLInputElement>('.search input')!;

    input.value = 'youtube';
    input.dispatchEvent(new Event('input'));
    TestBed.inject(MediaHubStore).toggleEditMode();
    fixture.detectChanges();

    expect(compiled.querySelectorAll('.group-card')).toHaveLength(4);
  });

  it('marks only the unreachable shortcut as broken while in edit mode', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        String(url).includes('youtube.com')
          ? Promise.reject(new Error('offline'))
          : Promise.resolve(undefined),
      ),
    );
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    TestBed.inject(MediaHubStore).toggleEditMode();
    fixture.detectChanges();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.link-broken-badge')).toBeTruthy();
    });

    const cards = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.shortcut-card'),
    );
    const youtubeCard = cards.find((card) => card.textContent?.includes('YouTube'));
    const browserCard = cards.find((card) => card.textContent?.includes('Browser'));
    expect(youtubeCard?.classList.contains('link-broken')).toBe(true);
    expect(browserCard?.classList.contains('link-broken')).toBe(false);
  });

  it('loads a website-icon tile straight from the favicon service', () => {
    const store = TestBed.inject(MediaHubStore);
    const group = store.groups()[0];
    store.upsertShortcut(group.id, { ...group.shortcuts[0], icon: { kind: 'website' } });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const img = (fixture.nativeElement as HTMLElement).querySelector<HTMLImageElement>(
      '.website-icon img',
    );
    expect(img?.src).toContain('https://www.google.com/s2/favicons?');
  });

  it('should focus the search input when the visible search field is clicked', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const search = compiled.querySelector<HTMLFormElement>('.search');
    const input = compiled.querySelector<HTMLInputElement>('.search input');

    search?.click();

    expect(document.activeElement).toBe(input);
  });

  it('should place settings beside the theme toggle and open the settings panel', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const themeToggle = compiled.querySelector('.theme-toggle');
    const settingsToggle = compiled.querySelector<HTMLButtonElement>('.settings-toggle');

    expect(themeToggle?.nextElementSibling).toBe(settingsToggle);
    settingsToggle?.click();
    fixture.detectChanges();

    expect(compiled.querySelector('aside')?.getAttribute('aria-label')).toBe('Media Hub anpassen');
    expect(compiled.querySelector('.customize-button')).toBeNull();
    expect(compiled.querySelector('.style-cards')).toBeNull();
  });

  it('should add, rename, activate and delete a dashboard profile', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('.settings-toggle')?.click();
    fixture.detectChanges();

    const findButtonByText = (root: ParentNode, text: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
        button.textContent?.includes(text),
      );

    findButtonByText(compiled, 'Profil hinzufügen')?.click();
    fixture.detectChanges();

    let rows = compiled.querySelectorAll<HTMLElement>('.profile-row');
    expect(rows).toHaveLength(2);

    const nameInput = rows[1].querySelector<HTMLInputElement>('input');
    expect(nameInput?.value).toBe('Profil 2');
    nameInput!.value = 'Wohnzimmer';
    nameInput?.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();

    let saved = JSON.parse(localStorage.getItem('media-hub.config') ?? '{}');
    expect(saved.profiles[1].name).toBe('Wohnzimmer');

    rows = compiled.querySelectorAll<HTMLElement>('.profile-row');
    findButtonByText(rows[1], 'Aktivieren')?.click();
    fixture.detectChanges();

    saved = JSON.parse(localStorage.getItem('media-hub.config') ?? '{}');
    expect(saved.activeProfileId).toBe(saved.profiles[1].id);
    expect(compiled.querySelectorAll('.group-card')).toHaveLength(4);

    rows = compiled.querySelectorAll<HTMLElement>('.profile-row');
    rows[0].querySelector<HTMLButtonElement>('.icon-button.danger')?.click();
    fixture.detectChanges();

    const confirmDialog = compiled.querySelector<HTMLElement>('.confirm-dialog');
    expect(confirmDialog).not.toBeNull();
    findButtonByText(confirmDialog!, 'Löschen')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    saved = JSON.parse(localStorage.getItem('media-hub.config') ?? '{}');
    expect(saved.profiles).toHaveLength(1);
    expect(saved.profiles[0].name).toBe('Wohnzimmer');
  });

  it('defaults to Berlin when weather/auto-theme is enabled without a location', async () => {
    const geocodeFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          results: [{ name: 'Berlin', country: 'Deutschland', latitude: 52.5, longitude: 13.4 }],
          current: { temperature_2m: 18, weather_code: 0 },
        }),
    });
    vi.stubGlobal('fetch', geocodeFetch);

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('.settings-toggle')?.click();
    fixture.detectChanges();

    compiled.querySelector<HTMLInputElement>('input[formControlName="weatherEnabled"]')?.click();
    compiled.querySelector<HTMLButtonElement>('.settings-form button[type="submit"]')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(compiled.querySelector('.form-message.error')).toBeNull();
    expect(geocodeFetch.mock.calls[0][0]).toContain(encodeURIComponent('Berlin'));
    const savedSettings = JSON.parse(localStorage.getItem('media-hub.config') ?? '{}').profiles[0]
      .settings;
    expect(savedSettings.weatherEnabled).toBe(true);
    expect(savedSettings.weatherLocation).toBe('Berlin, Deutschland');
    expect(compiled.querySelector('.weather-widget')).toBeTruthy();
  });

  it('geocodes and shows the weather widget once a location is provided', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            results: [{ name: 'Berlin', country: 'Deutschland', latitude: 52.5, longitude: 13.4 }],
            current: { temperature_2m: 18, weather_code: 0 },
          }),
      }),
    );
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('.settings-toggle')?.click();
    fixture.detectChanges();

    compiled.querySelector<HTMLInputElement>('input[formControlName="weatherEnabled"]')?.click();
    const location = compiled.querySelector<HTMLInputElement>(
      'input[formControlName="weatherLocation"]',
    );
    if (location) location.value = 'Berlin';
    location?.dispatchEvent(new Event('input', { bubbles: true }));
    compiled.querySelector<HTMLButtonElement>('.settings-form button[type="submit"]')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(compiled.querySelector('.form-message.error')).toBeNull();
    const savedSettings = JSON.parse(localStorage.getItem('media-hub.config') ?? '{}').profiles[0]
      .settings;
    expect(savedSettings.weatherEnabled).toBe(true);
    expect(savedSettings.weatherLat).toBe(52.5);
    expect(compiled.querySelector('.weather-widget')).toBeTruthy();
  });

  it('shows search suggestions while typing and supports keyboard and click selection', async () => {
    const store = TestBed.inject(MediaHubStore);
    store.updateSettings({ ...store.settings(), defaultOpenBehavior: 'new-tab' });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(['wetter heute', 'wetter morgen']),
      }),
    );

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const input = compiled.querySelector<HTMLInputElement>('.search input')!;

    input.focus();
    input.value = 'wetter';
    input.dispatchEvent(new Event('input'));

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(compiled.querySelectorAll('.search-suggest li')).toHaveLength(2);
    });
    expect(compiled.querySelector('.search.open')).toBeTruthy();

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    expect(input.value).toBe('wetter heute');
    expect(compiled.querySelector('.search-suggest li')?.getAttribute('aria-selected')).toBe(
      'true',
    );

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    fixture.detectChanges();
    expect(input.value).toBe('wetter');

    const secondOption = compiled.querySelectorAll<HTMLLIElement>('.search-suggest li')[1];
    secondOption.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(open).toHaveBeenCalledWith(
      'https://www.google.com/search?q=wetter%20morgen',
      '_blank',
      'noopener,noreferrer',
    );
    expect(compiled.querySelector('.search-suggest')).toBeNull();
    open.mockRestore();
  });

  it('closes search suggestions when pressing Escape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(['wetter heute']),
      }),
    );

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const input = compiled.querySelector<HTMLInputElement>('.search input')!;

    input.focus();
    input.value = 'wetter';
    input.dispatchEvent(new Event('input'));

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(compiled.querySelectorAll('.search-suggest li')).toHaveLength(1);
    });

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(compiled.querySelector('.search-suggest')).toBeNull();
  });
});
