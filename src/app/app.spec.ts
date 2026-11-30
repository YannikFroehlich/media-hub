import { TestBed } from '@angular/core/testing';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { App } from './app';
import { createDefaultConfig } from './core/default-config';
import { MediaHubStore } from './core/media-hub.store';
import { createShareLink } from './core/share-link';
import { WeatherService } from './core/weather.service';

function mediaQueryList(media: string, matches: boolean): MediaQueryList {
  return {
    matches,
    media,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
  } as MediaQueryList;
}

function mockPointerRects(card: HTMLElement, group: HTMLElement): void {
  Object.defineProperty(group, 'getBoundingClientRect', {
    value: () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 400,
      bottom: 200,
      width: 400,
      height: 200,
      toJSON: () => ({}),
    }),
  });
  Object.defineProperty(card, 'getBoundingClientRect', {
    value: () => ({
      x: 10,
      y: 20,
      left: 10,
      top: 20,
      right: 210,
      bottom: 120,
      width: 200,
      height: 100,
      toJSON: () => ({}),
    }),
  });
}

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

  it('hides the fixed focus glow when the dashboard scrolls without moving focus', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const shortcut = compiled.querySelector<HTMLButtonElement>('.shortcut-card')!;
    shortcut.focus();
    fixture.detectChanges();

    expect(compiled.querySelector('.focus-glider.is-visible')).toBeTruthy();

    compiled.querySelector('.dashboard-wrap')!.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(compiled.querySelector('.focus-glider.is-visible')).toBeNull();
    expect(document.activeElement).toBe(shortcut);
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

  it('should render the Media Hub dashboard', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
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

  it('should save and apply the liquid glass visual style', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('.settings-toggle')?.click();
    fixture.detectChanges();

    const styleButtons = Array.from(
      compiled.querySelectorAll<HTMLButtonElement>('.style-cards > button'),
    );
    styleButtons.find((button) => button.textContent?.includes('Liquid Glass'))?.click();
    fixture.detectChanges();

    const groupBlur = compiled.querySelector<HTMLInputElement>(
      'input[formControlName="liquidGlassGroupBlur"]',
    );
    const shortcutBlur = compiled.querySelector<HTMLInputElement>(
      'input[formControlName="liquidGlassShortcutBlur"]',
    );
    if (groupBlur) groupBlur.value = '8';
    groupBlur?.dispatchEvent(new Event('input', { bubbles: true }));
    if (shortcutBlur) shortcutBlur.value = '4';
    shortcutBlur?.dispatchEvent(new Event('input', { bubbles: true }));
    compiled.querySelector<HTMLButtonElement>('.settings-form button[type="submit"]')?.click();
    await fixture.whenStable();

    expect(document.documentElement.getAttribute('data-style')).toBe('liquid-glass');
    const savedSettings = JSON.parse(localStorage.getItem('media-hub.config') ?? '{}').profiles[0]
      .settings;
    expect(savedSettings.visualStyle).toBe('liquid-glass');
    expect(savedSettings.liquidGlassGroupBlur).toBe(8);
    expect(savedSettings.liquidGlassShortcutBlur).toBe(4);
    expect(document.documentElement.style.getPropertyValue('--liquid-group-blur-filter')).toBe(
      'blur(8px)',
    );
    expect(document.documentElement.style.getPropertyValue('--liquid-shortcut-blur-filter')).toBe(
      'blur(4px)',
    );
    expect(compiled.querySelectorAll('.shortcut-card > [appLiquidGlass]')).toHaveLength(0);
    expect(compiled.querySelectorAll('.group-card > [appLiquidGlass]')).toHaveLength(0);
    expect(compiled.querySelectorAll('.topbar > [appLiquidGlass]')).toHaveLength(1);

    const card = compiled.querySelector('.shortcut-card') as HTMLElement;
    const group = card.closest('.group-card') as HTMLElement;
    mockPointerRects(card, group);
    card.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 95 }));

    expect(card.style.getPropertyValue('--glow-x')).toBe('');
    expect(card.style.getPropertyValue('--tilt-x')).toBe('');
    expect(group.style.getPropertyValue('--group-glow-x')).toBe('');
  });

  it('should save and apply the minimalist visual style without pointer effects', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('.settings-toggle')?.click();
    fixture.detectChanges();

    const styleButtons = Array.from(
      compiled.querySelectorAll<HTMLButtonElement>('.style-cards > button'),
    );
    styleButtons.find((button) => button.textContent?.includes('Minimalistisch'))?.click();
    compiled.querySelector<HTMLButtonElement>('.settings-form button[type="submit"]')?.click();
    await fixture.whenStable();

    expect(document.documentElement.getAttribute('data-style')).toBe('minimalist');
    const savedSettings = JSON.parse(localStorage.getItem('media-hub.config') ?? '{}').profiles[0]
      .settings;
    expect(savedSettings.visualStyle).toBe('minimalist');

    const card = compiled.querySelector('.shortcut-card') as HTMLElement;
    const group = card.closest('.group-card') as HTMLElement;
    mockPointerRects(card, group);
    card.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 95 }));

    expect(card.style.getPropertyValue('--glow-x')).toBe('');
    expect(card.style.getPropertyValue('--tilt-x')).toBe('');
    expect(group.style.getPropertyValue('--group-glow-x')).toBe('');
  });

  it('should tilt shortcuts in the Elegant 3D style', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('.settings-toggle')?.click();
    fixture.detectChanges();

    Array.from(compiled.querySelectorAll<HTMLButtonElement>('.style-cards > button'))
      .find((button) => button.textContent?.includes('Elegant 3D'))
      ?.click();
    compiled.querySelector<HTMLButtonElement>('.settings-form button[type="submit"]')?.click();
    await fixture.whenStable();
    expect(document.documentElement.getAttribute('data-style')).toBe('elegant-3d');

    const card = compiled.querySelector('.shortcut-card') as HTMLElement;
    const group = card.closest('.group-card') as HTMLElement;
    mockPointerRects(card, group);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    card.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 95 }));

    expect(card.style.getPropertyValue('--glow-x')).toBe('25.0%');
    expect(card.style.getPropertyValue('--tilt-x')).toBe('-3.50deg');
    expect(group.style.getPropertyValue('--group-glow-x')).toBe('15.0%');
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

  it('should save and apply a custom liquid glass background image', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('.settings-toggle')?.click();
    fixture.detectChanges();

    const styleButtons = Array.from(
      compiled.querySelectorAll<HTMLButtonElement>('.style-cards > button'),
    );
    styleButtons.find((button) => button.textContent?.includes('Liquid Glass'))?.click();
    fixture.detectChanges();

    const input = compiled.querySelector<HTMLInputElement>('.liquid-background-input');
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'background.png', {
      type: 'image/png',
    });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input?.dispatchEvent(new Event('change', { bubbles: true }));

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(compiled.querySelector('.background-preview')?.getAttribute('style')).toContain(
        'data:image/png;base64',
      );
    });

    compiled.querySelector<HTMLButtonElement>('.settings-form button[type="submit"]')?.click();
    await fixture.whenStable();

    const saved = JSON.parse(localStorage.getItem('media-hub.config') ?? '{}');
    expect(saved.profiles[0].settings.liquidGlassBackgroundImage).toMatch(
      /^data:image\/png;base64,/,
    );
    expect(document.documentElement.getAttribute('data-liquid-background')).toBe('custom');
    expect(document.documentElement.style.getPropertyValue('--liquid-background-image')).toContain(
      'data:image/png;base64',
    );
  });

  it('should move the shortcut and group glows together with the pointer', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const card = fixture.nativeElement.querySelector('.shortcut-card') as HTMLElement;
    const group = card.closest('.group-card') as HTMLElement;
    mockPointerRects(card, group);

    card.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 95 }));

    expect(card.style.getPropertyValue('--glow-x')).toBe('25.0%');
    expect(card.style.getPropertyValue('--glow-y')).toBe('75.0%');
    expect(group.style.getPropertyValue('--group-glow-x')).toBe('15.0%');
    expect(group.style.getPropertyValue('--group-glow-y')).toBe('47.5%');
  });

  it('saves the classic pointer-effect toggle while keeping keyboard focus available', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const card = compiled.querySelector<HTMLButtonElement>('.shortcut-card')!;
    const group = card.closest('.group-card') as HTMLElement;
    mockPointerRects(card, group);
    const movePointer = () =>
      card.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 95 }));

    movePointer();
    expect(card.style.getPropertyValue('--glow-x')).toBe('25.0%');

    compiled.querySelector<HTMLButtonElement>('.settings-toggle')!.click();
    fixture.detectChanges();
    const toggle = compiled.querySelector<HTMLInputElement>(
      'input[formControlName="classicPointerEffects"]',
    )!;
    expect(toggle.checked).toBe(true);
    toggle.click();
    compiled.querySelector<HTMLButtonElement>('.settings-form button[type="submit"]')!.click();
    await fixture.whenStable();

    const savedSettings = JSON.parse(localStorage.getItem('media-hub.config')!).profiles[0]
      .settings;
    expect(savedSettings.classicPointerEffects).toBe(false);
    expect(savedSettings.visualStyle).toBe('classic');
    expect(document.documentElement.getAttribute('data-pointer-effects')).toBe('off');
    expect(card.style.getPropertyValue('--glow-x')).toBe('');
    expect(group.style.getPropertyValue('--group-glow-x')).toBe('');

    movePointer();
    expect(card.style.getPropertyValue('--glow-x')).toBe('');
    expect(card.style.getPropertyValue('--tilt-x')).toBe('');
    expect(group.style.getPropertyValue('--group-glow-x')).toBe('');

    card.focus();
    fixture.detectChanges();
    expect(document.activeElement).toBe(card);
    expect(compiled.querySelector('.focus-glider.is-visible')).toBeTruthy();

    compiled.querySelector<HTMLButtonElement>('.settings-toggle')!.click();
    fixture.detectChanges();
    const styleButtons = Array.from(
      compiled.querySelectorAll<HTMLButtonElement>('.style-cards > button'),
    );
    styleButtons.find((button) => button.textContent?.includes('Liquid Glass'))!.click();
    fixture.detectChanges();
    expect(compiled.querySelector('input[formControlName="classicPointerEffects"]')).toBeNull();
    styleButtons.find((button) => button.textContent?.includes('Klassisch'))!.click();
    fixture.detectChanges();
    const reopenedToggle = compiled.querySelector<HTMLInputElement>(
      'input[formControlName="classicPointerEffects"]',
    )!;
    expect(reopenedToggle.checked).toBe(false);
    reopenedToggle.click();
    compiled.querySelector<HTMLButtonElement>('.settings-form button[type="submit"]')!.click();
    await fixture.whenStable();

    movePointer();
    expect(document.documentElement.getAttribute('data-pointer-effects')).toBe('on');
    expect(card.style.getPropertyValue('--glow-x')).toBe('25.0%');
    expect(group.style.getPropertyValue('--group-glow-x')).toBe('15.0%');
  });

  it('should keep the pointer glow when reduced motion is preferred', async () => {
    vi.stubGlobal('matchMedia', (query: string) =>
      mediaQueryList(query, query === '(prefers-reduced-motion: reduce)'),
    );
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const card = fixture.nativeElement.querySelector('.shortcut-card') as HTMLElement;
    const group = card.closest('.group-card') as HTMLElement;
    mockPointerRects(card, group);

    card.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 95 }));

    expect(card.style.getPropertyValue('--glow-x')).toBe('25.0%');
    expect(card.style.getPropertyValue('--glow-y')).toBe('75.0%');
    expect(group.style.getPropertyValue('--group-glow-x')).toBe('15.0%');
    expect(group.style.getPropertyValue('--group-glow-y')).toBe('47.5%');
  });

  it('should keep mouse pointer effects on a hybrid touch laptop', async () => {
    vi.stubGlobal('matchMedia', (query: string) =>
      mediaQueryList(query, query === '(hover: none), (pointer: coarse)'),
    );
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const card = fixture.nativeElement.querySelector('.shortcut-card') as HTMLElement;
    const group = card.closest('.group-card') as HTMLElement;
    mockPointerRects(card, group);

    card.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 95 }));

    expect(card.style.getPropertyValue('--glow-x')).toBe('25.0%');
    expect(group.style.getPropertyValue('--group-glow-x')).toBe('15.0%');
  });
});
