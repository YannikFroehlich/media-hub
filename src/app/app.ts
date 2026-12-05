import { CdkTrapFocus } from '@angular/cdk/a11y';
import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDragPlaceholder,
  CdkDropList,
  CdkDropListGroup,
} from '@angular/cdk/drag-drop';
import { DOCUMENT } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { ConfirmService } from './core/confirm.service';
import { startGamepadNavigation } from './core/gamepad';
import { handleWebsiteIconError, handleWebsiteIconLoad, iconClass } from './core/icons';
import { MediaHubStore } from './core/media-hub.store';
import { HubGroup, MediaHubConfig, Shortcut, WeatherSnapshot } from './core/models';
import { SearchSuggestService } from './core/search-suggest.service';
import { readShareHash } from './core/share-link';
import { spatialNavigate } from './core/spatial-navigation';
import { UrlResolver } from './core/url-resolver';
import { WeatherService } from './core/weather.service';
import { WebsiteIconResolver } from './core/website-icon-resolver';
import { GroupPanel } from './panels/group-panel';
import { SettingsPanel } from './panels/settings-panel';
import { ShortcutPanel } from './panels/shortcut-panel';
import { Screensaver } from './screensaver/screensaver';

type PanelKind = 'shortcut' | 'group' | 'settings' | null;

const SCREENSAVER_IDLE_MS = 5 * 60 * 1000;
const LINK_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const LINK_CHECK_TIMEOUT_MS = 6000;
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const SUGGEST_DEBOUNCE_MS = 90;

@Component({
  selector: 'app-root',
  imports: [
    CdkDropList,
    CdkDropListGroup,
    CdkDrag,
    CdkDragHandle,
    CdkDragPlaceholder,
    CdkTrapFocus,
    ShortcutPanel,
    GroupPanel,
    SettingsPanel,
    Screensaver,
  ],
  templateUrl: './app.html',
  // Pointer/focus effects and forms-free imperative state predate signals everywhere here.
  // eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.scss',
})
export class App {
  protected readonly store = inject(MediaHubStore);
  private readonly resolver = inject(UrlResolver);
  private readonly searchSuggest = inject(SearchSuggestService);
  private readonly websiteIconResolver = inject(WebsiteIconResolver);
  private readonly weatherService = inject(WeatherService);
  protected readonly confirm = inject(ConfirmService);
  private readonly document = inject(DOCUMENT);
  // Only provided (and enabled) in production builds with the service worker registered.
  private readonly swUpdate = inject(SwUpdate, { optional: true });

  @ViewChild('searchInput') private searchInput?: ElementRef<HTMLInputElement>;
  private readonly shortcutPanel = viewChild(ShortcutPanel);
  private readonly groupPanel = viewChild(GroupPanel);
  private readonly settingsPanel = viewChild(SettingsPanel);

  protected readonly panel = signal<PanelKind>(null);
  protected readonly selectedGroupId = signal<string | null>(null);
  protected readonly selectedShortcutId = signal<string | null>(null);
  protected readonly liveMessage = signal('');
  protected readonly cursorIdle = signal(false);
  protected readonly showKeyboardHelp = signal(false);
  protected readonly screensaverActive = signal(false);
  protected readonly weatherDetailsOpen = signal(false);
  protected readonly searchQuery = signal('');
  protected readonly searchSuggestions = signal<string[]>([]);
  protected readonly selectedSuggestionIndex = signal(-1);
  protected readonly suggestionsOpen = computed(() => this.searchSuggestions().length > 0);
  private typedSearchQuery = '';
  private suggestTimer: ReturnType<typeof setTimeout> | null = null;
  private suggestBlurTimer: ReturnType<typeof setTimeout> | null = null;
  private suggestAbort: AbortController | null = null;
  protected readonly pinDigits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
  /** Kiosk lock: the PIN unlocks editing until the screensaver starts or the page reloads. */
  private readonly kioskUnlocked = signal(false);
  /** A new app version has been downloaded by the service worker and waits for a reload. */
  protected readonly updateReady = signal(false);
  protected readonly visibleGroups = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    if (!query || this.store.editMode()) return this.store.groups();
    return this.store
      .groups()
      .map((group) => {
        const groupMatches = group.name.toLowerCase().includes(query);
        const shortcuts = groupMatches
          ? group.shortcuts
          : group.shortcuts.filter((shortcut) => shortcut.name.toLowerCase().includes(query));
        return { ...group, shortcuts };
      })
      .filter((group) => group.shortcuts.length > 0);
  });
  /** Shortcuts in on-screen order, as reachable via the 1-9 keys. */
  private readonly numberedShortcuts = computed(() =>
    this.visibleGroups()
      .flatMap((group) =>
        group.shortcuts
          .filter((shortcut) => shortcut.enabled)
          .map((shortcut) => ({ group, shortcut })),
      )
      .slice(0, 9),
  );
  protected readonly weather = signal<WeatherSnapshot | null>(null);
  protected readonly headerWeather = computed(() =>
    this.store.settings().weatherEnabled ? this.weather() : null,
  );
  /** Shortcut IDs whose URL failed the last reachability check. Only populated in edit mode. */
  protected readonly brokenLinks = signal<ReadonlySet<string>>(new Set());
  protected readonly clockLabel = computed(() =>
    new Date(this.store.clockTick()).toLocaleTimeString('de-DE', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  );
  protected readonly dateLabel = computed(() =>
    new Date(this.store.clockTick()).toLocaleDateString('de-DE', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
    }),
  );
  protected readonly panelTitle = computed(() => {
    if (this.panel() === 'shortcut') {
      return this.selectedShortcutId() ? 'Verknüpfung bearbeiten' : 'Verknüpfung hinzufügen';
    }
    if (this.panel() === 'group') {
      return this.selectedGroupId() ? 'Gruppe bearbeiten' : 'Gruppe erstellen';
    }
    return 'Media Hub anpassen';
  });

  constructor() {
    this.armCursorIdleTimer();
    this.refreshWeather();
    this.refreshSunTimes();
    window.setInterval(() => this.refreshWeather(), 30 * 60 * 1000);
    window.setInterval(() => this.refreshSunTimes(), 30 * 60 * 1000);
    effect(() => (this.store.editMode() ? this.armLinkCheck() : this.disarmLinkCheck()));
    // The former favicon cache only ever held empty opaque responses; drop what it left behind.
    void globalThis.caches?.delete('media-hub-favicons-v1').catch(() => undefined);
    startGamepadNavigation(this.document);
    this.watchForUpdates();
    this.importFromShareLink();
    // Not a @HostListener: that would run change detection for the whole dashboard on every
    // pointer move, although the handler only resets the idle timer.
    const onPointerMove = () => this.armCursorIdleTimer();
    this.document.addEventListener('mousemove', onPointerMove, { passive: true });
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('mousemove', onPointerMove);
      this.cancelPendingSuggestions();
    });
  }

  // The dashboard often stays open for days on a TV, so it never navigates and the service
  // worker would never look for a new version on its own — poll and offer a reload instead.
  private watchForUpdates(): void {
    const swUpdate = this.swUpdate;
    if (!swUpdate?.isEnabled) return;
    swUpdate.versionUpdates.subscribe((event) => {
      if (event.type === 'VERSION_READY') this.updateReady.set(true);
    });
    window.setInterval(
      () => swUpdate.checkForUpdate().catch(() => undefined), // offline: try again next time
      UPDATE_CHECK_INTERVAL_MS,
    );
  }

  /** Opening a share link (`#import=…`) replaces the config, but only after a confirmation. */
  private async importFromShareLink(): Promise<void> {
    const { hash, pathname, search } = this.document.location;
    let config: MediaHubConfig | null = null;
    try {
      config = await readShareHash(hash);
      if (!config) return;
    } catch {
      // invalid link: still drop the hash below so a reload does not ask again
    }
    this.document.defaultView?.history.replaceState(null, '', pathname + search);
    if (!config) {
      this.store.notify('Der Teilen-Link ist ungültig. Es wurde nichts verändert.');
      return;
    }
    const count = config.profiles.length;
    const profiles = count === 1 ? 'das Profil' : `${count} Profile`;
    if (
      !(await this.confirm.request(
        `Die aktuelle Konfiguration durch ${profiles} aus dem Teilen-Link ersetzen?`,
        'Ersetzen',
      ))
    )
      return;
    this.store.importConfig(config);
    this.refreshAfterSettingsChange();
  }

  protected reloadForUpdate(): void {
    this.document.location.reload();
  }

  // Independent of the weather widget: auto-theme needs sunrise/sunset even if
  // "Wetter in der Kopfzeile anzeigen" is off, as long as a location is set.
  private async refreshSunTimes(): Promise<void> {
    const settings = this.store.settings();
    if (!settings.autoTheme || settings.weatherLat === null || settings.weatherLon === null) {
      this.store.setSunTimes(null);
      return;
    }
    this.store.setSunTimes(
      await this.weatherService.getSunTimes(settings.weatherLat, settings.weatherLon),
    );
  }

  private async refreshWeather(): Promise<void> {
    const settings = this.store.settings();
    if (
      (!settings.weatherEnabled && !settings.screensaverEnabled) ||
      settings.weatherLat === null ||
      settings.weatherLon === null
    ) {
      this.weather.set(null);
      return;
    }
    this.weather.set(
      await this.weatherService.getForecast(settings.weatherLat, settings.weatherLon),
    );
  }

  protected readonly iconClass = iconClass;
  protected readonly handleWebsiteIconLoad = handleWebsiteIconLoad;
  protected readonly handleWebsiteIconError = handleWebsiteIconError;

  protected dashboardIconUrl(shortcutUrl: string): string | null {
    return this.websiteIconResolver.resolve(shortcutUrl);
  }

  protected openShortcutPanel(groupId?: string, shortcut?: Shortcut, event?: Event): void {
    event?.stopPropagation();
    this.rememberTrigger(event);
    this.selectedGroupId.set(groupId ?? this.store.groups()[0]?.id ?? null);
    this.selectedShortcutId.set(shortcut?.id ?? null);
    this.panel.set('shortcut');
  }

  protected openGroupPanel(group?: HubGroup, event?: Event): void {
    event?.stopPropagation();
    this.rememberTrigger(event);
    this.selectedGroupId.set(group?.id ?? null);
    this.selectedShortcutId.set(null);
    this.panel.set('group');
  }

  protected openSettings(event?: Event): void {
    this.rememberTrigger(event);
    this.whenUnlocked(() => this.panel.set('settings'));
  }

  protected toggleEditMode(): void {
    if (this.store.editMode()) this.store.setEditMode(false);
    else this.whenUnlocked(() => this.store.setEditMode(true));
  }

  /** Runs `action` right away unless the kiosk PIN is set and not yet entered; then asks first. */
  private whenUnlocked(action: () => void): void {
    const pin = this.store.settings().kioskPin;
    if (!pin || this.kioskUnlocked()) {
      action();
      return;
    }
    this.confirm.requestPin('Bearbeitung ist gesperrt. Bitte PIN eingeben.').then((entered) => {
      if (entered === null) return;
      if (entered !== pin) {
        this.store.notify('Falsche PIN.');
        return;
      }
      this.kioskUnlocked.set(true);
      action();
    });
  }

  protected async closePanel(force = false): Promise<void> {
    if (
      !force &&
      this.activeForm()?.dirty &&
      !(await this.confirm.request('Ungespeicherte Änderungen verwerfen?', 'Verwerfen'))
    )
      return;
    this.panel.set(null);
    window.setTimeout(() => this.lastTrigger?.focus());
  }

  protected async deleteGroup(groupId: string | null): Promise<boolean> {
    const group = this.store.groups().find((item) => item.id === groupId);
    if (!group) return false;
    const count = group.shortcuts.length;
    const detail = count
      ? ` Dabei werden auch ${count} Verknüpfung${count === 1 ? '' : 'en'} entfernt.`
      : '';
    if (
      !(await this.confirm.request(`Gruppe „${group.name}“ wirklich löschen?${detail}`, 'Löschen'))
    )
      return false;
    this.store.deleteGroup(group.id);
    return true;
  }

  protected async deleteGroupFromPanel(): Promise<void> {
    if (await this.deleteGroup(this.selectedGroupId())) this.closePanel(true);
  }

  /** Settings were saved, imported, reset or switched to another profile. */
  protected refreshAfterSettingsChange(): void {
    this.armCursorIdleTimer();
    this.refreshWeather();
    this.refreshSunTimes();
  }

  protected submitSearch(explicitInput?: string): void {
    const input = explicitInput ?? this.searchInput?.nativeElement.value ?? '';
    this.closeSuggestions();
    const destination = this.resolver.resolve(
      input,
      this.store.settings().searchEngine.urlTemplate,
    );
    if (!destination) {
      if (input.trim())
        this.store.notify('Diese Adresse kann aus Sicherheitsgründen nicht geöffnet werden.');
      return;
    }
    this.navigate(destination, this.store.settings().defaultOpenBehavior);
  }

  protected handleSearchInput(value: string): void {
    this.typedSearchQuery = value;
    this.searchQuery.set(value);
    this.selectedSuggestionIndex.set(-1);
    if (!value.trim()) {
      this.closeSuggestions();
      return;
    }
    this.scheduleSuggestions(value);
  }

  protected handleSearchFocus(): void {
    if (this.suggestBlurTimer !== null) {
      window.clearTimeout(this.suggestBlurTimer);
      this.suggestBlurTimer = null;
    }
    const value = this.searchInput?.nativeElement.value ?? '';
    if (value.trim()) {
      this.typedSearchQuery = value;
      this.scheduleSuggestions(value);
    }
  }

  protected handleSearchBlur(): void {
    if (this.suggestBlurTimer !== null) window.clearTimeout(this.suggestBlurTimer);
    this.suggestBlurTimer = window.setTimeout(() => {
      this.suggestBlurTimer = null;
      this.closeSuggestions();
    }, 120);
  }

  protected handleSearchKeydown(event: KeyboardEvent): void {
    const suggestions = this.searchSuggestions();
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      const total = suggestions.length + 1; // +1 returns to the originally typed text
      const current = this.selectedSuggestionIndex();
      const next = ((current + 1 + (event.key === 'ArrowDown' ? 1 : -1) + total) % total) - 1;
      this.selectedSuggestionIndex.set(next);
      const nextText = next >= 0 ? suggestions[next] : this.typedSearchQuery;
      if (this.searchInput) this.searchInput.nativeElement.value = nextText;
      this.searchQuery.set(nextText);
      return;
    }
    if (event.key === 'Escape' && suggestions.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      this.closeSuggestions();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      this.submitSearch();
    }
  }

  protected pickSuggestion(event: MouseEvent, suggestion: string): void {
    event.preventDefault();
    if (this.searchInput) this.searchInput.nativeElement.value = suggestion;
    this.searchQuery.set(suggestion);
    this.submitSearch(suggestion);
  }

  private scheduleSuggestions(query: string): void {
    if (this.suggestTimer !== null) window.clearTimeout(this.suggestTimer);
    this.suggestTimer = window.setTimeout(() => {
      this.suggestTimer = null;
      void this.loadSuggestions(query);
    }, SUGGEST_DEBOUNCE_MS);
  }

  private async loadSuggestions(query: string): Promise<void> {
    this.suggestAbort?.abort();
    const controller = new AbortController();
    this.suggestAbort = controller;
    const results = await this.searchSuggest.fetchSuggestions(query, controller.signal);
    if (controller.signal.aborted) return;
    if (
      this.typedSearchQuery !== query ||
      this.document.activeElement !== this.searchInput?.nativeElement
    ) {
      return;
    }
    this.searchSuggestions.set(results);
    this.selectedSuggestionIndex.set(-1);
  }

  private closeSuggestions(): void {
    this.cancelPendingSuggestions();
    this.searchSuggestions.set([]);
    this.selectedSuggestionIndex.set(-1);
  }

  private cancelPendingSuggestions(): void {
    if (this.suggestTimer !== null) {
      window.clearTimeout(this.suggestTimer);
      this.suggestTimer = null;
    }
    if (this.suggestBlurTimer !== null) {
      window.clearTimeout(this.suggestBlurTimer);
      this.suggestBlurTimer = null;
    }
    this.suggestAbort?.abort();
    this.suggestAbort = null;
  }

  protected activateShortcut(group: HubGroup, shortcut: Shortcut, event: Event): void {
    if (this.store.editMode()) {
      this.openShortcutPanel(group.id, shortcut, event);
      return;
    }
    if (shortcut.url === '#settings') {
      this.openSettings(event);
      return;
    }
    const destination = this.resolver.safeHttpUrl(shortcut.url);
    if (!destination) {
      this.store.notify('Diese Verknüpfung enthält keine sichere Adresse.');
      return;
    }
    const behavior =
      shortcut.openBehavior === 'inherit'
        ? this.store.settings().defaultOpenBehavior
        : shortcut.openBehavior;
    this.navigate(destination, behavior);
  }

  protected toggleTheme(): void {
    const settings = this.store.settings();
    this.store.updateSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' });
  }

  protected dropGroup(event: CdkDragDrop<HubGroup[]>): void {
    if (!this.store.editMode() || event.previousIndex === event.currentIndex) return;
    this.store.reorderGroups(event.previousIndex, event.currentIndex);
    this.announce(this.store.toast() ?? 'Gruppe neu angeordnet.');
  }

  protected dropShortcut(event: CdkDragDrop<HubGroup>): void {
    if (!this.store.editMode()) return;
    const source = event.previousContainer.data;
    const target = event.container.data;
    if (source.id === target.id) {
      if (event.previousIndex === event.currentIndex) return;
      this.store.reorderShortcuts(target.id, event.previousIndex, event.currentIndex);
    } else {
      this.store.moveShortcutToGroup(source.id, target.id, event.previousIndex, event.currentIndex);
    }
    this.announce(this.store.toast() ?? 'Verknüpfung neu angeordnet.');
  }

  protected keyboardMoveGroup(groupId: string, event: KeyboardEvent): void {
    if (
      !this.store.editMode() ||
      !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
    )
      return;
    event.preventDefault();
    const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
    this.store.moveGroupByKeyboard(groupId, direction);
    this.announce(this.store.toast() ?? 'Gruppe neu angeordnet.');
  }

  protected keyboardMoveShortcut(groupId: string, shortcutId: string, event: KeyboardEvent): void {
    if (!this.store.editMode() || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    this.store.moveShortcutByKeyboard(groupId, shortcutId, event.key === 'ArrowLeft' ? -1 : 1);
    this.announce(this.store.toast() ?? 'Verknüpfung neu angeordnet.');
  }

  @HostListener('document:keydown', ['$event'])
  protected handleGlobalKeyboard(event: KeyboardEvent): void {
    if (this.confirm.state()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.confirm.resolve(false);
      }
      return;
    }
    if (this.screensaverActive()) {
      event.preventDefault();
      this.armCursorIdleTimer();
      return;
    }
    // Keyboard/gamepad use counts as activity too, but must not reveal the hidden cursor.
    this.armScreensaverTimer();
    const target = event.target as HTMLElement | null;
    const isTyping = target?.matches('input, textarea, select, [contenteditable="true"]');
    const isSearchFocused = target === this.searchInput?.nativeElement;
    // Escape should close either an open panel, the keyboard help overlay, or the weather popover
    if (
      event.key === 'Escape' &&
      (this.panel() || this.showKeyboardHelp() || this.weatherDetailsOpen())
    ) {
      event.preventDefault();
      if (this.panel()) this.closePanel();
      if (this.showKeyboardHelp()) this.closeKeyboardHelp();
      if (this.weatherDetailsOpen()) this.weatherDetailsOpen.set(false);
      return;
    }

    // If user is typing in an input other than the search box, or a panel/help is open,
    // do not handle global shortcuts. Allow navigation when the search input is focused.
    if ((isTyping && !isSearchFocused) || this.panel() || this.showKeyboardHelp()) return;

    if (event.key === '/') {
      event.preventDefault();
      this.searchInput?.nativeElement.focus();
      return;
    }

    // '?' opens the keyboard help overlay (Shift+/ produces '?')
    if (event.key === '?') {
      event.preventDefault();
      this.openKeyboardHelp();
      return;
    }

    // 'E' should not trigger while typing into the search input
    if (event.key.toLowerCase() === 'e' && !isSearchFocused) {
      event.preventDefault();
      this.toggleEditMode();
      return;
    }

    // 1-9 open the n-th visible shortcut. Not while typing a search query or editing.
    if (/^[1-9]$/.test(event.key) && !isSearchFocused && !this.store.editMode()) {
      const target = this.numberedShortcuts()[Number(event.key) - 1];
      if (target) {
        event.preventDefault();
        this.activateShortcut(target.group, target.shortcut, event);
      }
      return;
    }

    // Activate focused element with Enter or Space
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      const active = document.activeElement as HTMLElement | null;
      if (active?.matches && active.matches('[data-focusable]:not([disabled])')) {
        event.preventDefault();
        // Use click to trigger the element's action. For buttons this is native.
        (active as HTMLElement).click();
        return;
      }
    }

    if (
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) &&
      spatialNavigate(this.document, event.key)
    ) {
      event.preventDefault();
    }
  }

  @HostListener('document:click', ['$event'])
  protected handleGlobalClick(event: MouseEvent): void {
    if (!this.weatherDetailsOpen()) return;
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.weather-widget')) this.weatherDetailsOpen.set(false);
  }

  protected toggleWeatherDetails(): void {
    this.weatherDetailsOpen.update((value) => !value);
  }

  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private screensaverTimer: ReturnType<typeof setTimeout> | null = null;

  protected armCursorIdleTimer(): void {
    this.cursorIdle.set(false);
    if (this.idleTimer !== null) window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => this.cursorIdle.set(true), 3000);
    this.armScreensaverTimer();
  }

  private armScreensaverTimer(): void {
    this.screensaverActive.set(false);
    if (this.screensaverTimer !== null) window.clearTimeout(this.screensaverTimer);
    if (!this.store.settings().screensaverEnabled) {
      this.screensaverTimer = null;
      return;
    }
    this.screensaverTimer = window.setTimeout(() => {
      this.screensaverActive.set(true);
      // Nobody is watching any more: lock the kiosk again and leave edit mode behind it.
      this.kioskUnlocked.set(false);
      if (this.store.settings().kioskPin) this.store.setEditMode(false);
    }, SCREENSAVER_IDLE_MS);
  }

  private linkCheckTimer: ReturnType<typeof setInterval> | null = null;

  private armLinkCheck(): void {
    if (this.linkCheckTimer !== null) return;
    this.checkLinks();
    this.linkCheckTimer = window.setInterval(() => this.checkLinks(), LINK_CHECK_INTERVAL_MS);
  }

  private disarmLinkCheck(): void {
    if (this.linkCheckTimer !== null) window.clearInterval(this.linkCheckTimer);
    this.linkCheckTimer = null;
    this.brokenLinks.set(new Set());
  }

  private async checkLinks(): Promise<void> {
    const shortcuts = this.store.groups().flatMap((group) => group.shortcuts);
    const broken = await Promise.all(
      shortcuts.map(async (shortcut) => {
        const url = this.resolver.safeHttpUrl(shortcut.url);
        if (url && (await this.isReachable(url))) return null;
        return url ? shortcut.id : null;
      }),
    );
    this.brokenLinks.set(new Set(broken.filter((id): id is string => id !== null)));
  }

  // A cross-origin HEAD request only yields an opaque response (no readable status), so this
  // can only detect network-level failures (DNS, connection refused, timeout) — not a real 404.
  private async isReachable(url: string): Promise<boolean> {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), LINK_CHECK_TIMEOUT_MS);
    try {
      await fetch(url, {
        method: 'HEAD',
        mode: 'no-cors',
        cache: 'no-store',
        signal: controller.signal,
      });
      return true;
    } catch {
      return false;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  private lastTrigger: HTMLElement | null = null;

  private rememberTrigger(event?: Event): void {
    this.lastTrigger =
      event?.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : (this.document.activeElement as HTMLElement | null);
  }

  protected openKeyboardHelp(): void {
    this.showKeyboardHelp.set(true);
  }

  protected closeKeyboardHelp(): void {
    this.showKeyboardHelp.set(false);
  }

  protected toggleKeyboardHelp(): void {
    this.showKeyboardHelp.set(!this.showKeyboardHelp());
  }

  private activeForm() {
    return (this.shortcutPanel() ?? this.groupPanel() ?? this.settingsPanel())?.form ?? null;
  }

  private navigate(url: string, behavior: 'same-tab' | 'new-tab'): void {
    if (behavior === 'new-tab') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      window.location.assign(url);
    }
  }

  private announce(message: string): void {
    this.liveMessage.set('');
    window.setTimeout(() => this.liveMessage.set(message), 20);
  }
}
