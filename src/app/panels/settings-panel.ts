import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, OnInit, inject, output, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { PROFILE_LIMIT, SCREENSAVER_IMAGE_LIMIT, parseExport } from '../core/config-schema';
import { ConfirmService } from '../core/confirm.service';
import { createDefaultProfile } from '../core/default-config';
import { MediaHubStore } from '../core/media-hub.store';
import { initYfComponents } from '../core/yf-components';
import { DisplayMode, ExportEnvelope } from '../core/models';
import { createShareLink } from '../core/share-link';
import { UrlResolver } from '../core/url-resolver';
import { WeatherService } from '../core/weather.service';

@Component({
  selector: 'app-settings-panel',
  imports: [ReactiveFormsModule],
  templateUrl: './settings-panel.html',
  host: { style: 'display: contents' },
})
export class SettingsPanel implements OnInit {
  constructor() {
    initYfComponents();
  }

  protected readonly store = inject(MediaHubStore);
  private readonly resolver = inject(UrlResolver);
  private readonly weatherService = inject(WeatherService);
  private readonly confirm = inject(ConfirmService);
  private readonly document = inject(DOCUMENT);

  /** Emits when the panel wants to close; `true` skips the unsaved-changes check. */
  readonly closed = output<boolean>();
  /** Emits after the active settings changed, so App can refresh weather, timers and effects. */
  readonly applied = output<void>();

  private readonly importInput = viewChild<ElementRef<HTMLInputElement>>('importInput');

  protected readonly profileLimit = PROFILE_LIMIT;
  protected readonly error = signal<string | null>(null);
  /** `qr` is null when the link holds more data than a QR code can. */
  protected readonly share = signal<{
    link: string;
    qr: { size: number; path: string } | null;
  } | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    theme: ['dark' as 'dark' | 'light'],
    displayMode: ['standard' as DisplayMode],
    defaultOpenBehavior: ['same-tab' as 'same-tab' | 'new-tab'],
    searchName: ['', [Validators.required, Validators.maxLength(32)]],
    searchTemplate: ['', Validators.required],
    showSubtitle: [true],
    showKeyboardHint: [true],
    autoTheme: [false],
    highContrast: [false],
    screensaverEnabled: [true],
    screensaverImages: [''],
    weatherEnabled: [false],
    weatherLocation: [''],
    kioskPin: [''],
  });

  ngOnInit(): void {
    this.resetForm();
  }

  protected resetForm(): void {
    const settings = this.store.settings();
    this.form.reset({
      theme: settings.theme,
      displayMode: settings.displayMode,
      defaultOpenBehavior: settings.defaultOpenBehavior,
      searchName: settings.searchEngine.name,
      searchTemplate: settings.searchEngine.urlTemplate,
      showSubtitle: settings.showSubtitle,
      showKeyboardHint: settings.showKeyboardHint,
      autoTheme: settings.autoTheme,
      highContrast: settings.highContrast,
      screensaverEnabled: settings.screensaverEnabled,
      screensaverImages: settings.screensaverImages.join('\n'),
      weatherEnabled: settings.weatherEnabled,
      weatherLocation: settings.weatherLocation,
      kioskPin: settings.kioskPin,
    });
    this.error.set(null);
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    const placeholders = value.searchTemplate.match(/\{query\}/g)?.length ?? 0;
    const testUrl = this.resolver.safeHttpUrl(value.searchTemplate.replace('{query}', 'test'));
    if (placeholders !== 1 || !testUrl) {
      this.error.set(
        'Die Suchvorlage benötigt genau einen {query}-Platzhalter und eine HTTP(S)-Adresse.',
      );
      return;
    }
    const imageLines = value.screensaverImages
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const screensaverImages = imageLines.map((line) => this.resolver.normalizeHttpUrl(line));
    if (screensaverImages.includes(null) || screensaverImages.length > SCREENSAVER_IMAGE_LIMIT) {
      this.error.set(
        `Bildschirmschoner-Bilder: höchstens ${SCREENSAVER_IMAGE_LIMIT} HTTP(S)-Adressen, eine pro Zeile.`,
      );
      return;
    }
    const kioskPin = value.kioskPin.trim();
    if (!/^(\d{4,8})?$/.test(kioskPin)) {
      this.error.set('Die Kiosk-PIN muss aus 4 bis 8 Ziffern bestehen.');
      return;
    }
    const settings = this.store.settings();
    let weatherLocation = settings.weatherLocation;
    let weatherLat = settings.weatherLat;
    let weatherLon = settings.weatherLon;
    if (value.weatherEnabled || value.autoTheme) {
      const geocoded = await this.weatherService.geocode(value.weatherLocation.trim() || 'Berlin');
      if (!geocoded) {
        this.error.set('Standort konnte nicht gefunden werden.');
        return;
      }
      weatherLocation = geocoded.name;
      weatherLat = geocoded.lat;
      weatherLon = geocoded.lon;
    }
    this.store.updateSettings({
      theme: value.theme,
      displayMode: value.displayMode,
      defaultOpenBehavior: value.defaultOpenBehavior,
      searchEngine: { name: value.searchName.trim(), urlTemplate: value.searchTemplate.trim() },
      showSubtitle: value.showSubtitle,
      showKeyboardHint: value.showKeyboardHint,
      autoTheme: value.autoTheme,
      highContrast: value.highContrast,
      screensaverEnabled: value.screensaverEnabled,
      screensaverImages: screensaverImages as string[],
      weatherEnabled: value.weatherEnabled,
      weatherLocation,
      weatherLat,
      weatherLon,
      kioskPin,
    });
    this.applied.emit();
    this.closed.emit(true);
  }

  protected exportConfig(): void {
    const envelope: ExportEnvelope = {
      format: 'media-hub-config',
      exportVersion: 1,
      exportedAt: new Date().toISOString(),
      config: this.store.config(),
    };
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = this.document.createElement('a');
    anchor.href = url;
    anchor.download = `media-hub-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    this.store.notify('Konfiguration wurde exportiert.');
  }

  protected async createShareLink(): Promise<void> {
    const link = await createShareLink(this.store.config(), this.document.baseURI);
    const { encode } = await import('uqr');
    let qr = null;
    try {
      const { data, size } = encode(link, { border: 2 });
      const path = data
        .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
        .join('');
      qr = { size, path };
    } catch {
      // too long for a QR code; the link itself still works
    }
    this.share.set({ link, qr });
  }

  protected async copyShareLink(link: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      this.store.notify('Link wurde kopiert.');
    } catch {
      this.store.notify('Kopieren nicht möglich. Markiere den Link und kopiere ihn manuell.');
    }
  }

  protected chooseImport(): void {
    this.importInput()?.nativeElement.click();
  }

  protected async importConfig(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) {
      this.error.set('Die Importdatei darf höchstens 1 MB groß sein.');
      return;
    }
    try {
      const parsed = parseExport(JSON.parse(await file.text()));
      if (
        !(await this.confirm.request(
          `Die aktuelle Konfiguration durch ${parsed.config.profiles.length} importierte Profile ersetzen?`,
          'Ersetzen',
        ))
      )
        return;
      this.store.importConfig(parsed.config);
      this.afterConfigReplaced();
    } catch {
      this.error.set(
        'Die Datei ist keine gültige Media-Hub-Konfiguration. Es wurde nichts verändert.',
      );
    }
  }

  protected async resetHub(): Promise<void> {
    if (
      !(await this.confirm.request(
        'Media Hub wirklich auf die Startkonfiguration zurücksetzen?',
        'Zurücksetzen',
      ))
    )
      return;
    this.store.reset();
    this.afterConfigReplaced();
  }

  protected addProfile(): void {
    const profiles = this.store.profiles();
    if (profiles.length >= this.profileLimit) return;
    this.store.addProfile(
      createDefaultProfile(crypto.randomUUID(), `Profil ${profiles.length + 1}`),
    );
  }

  protected async activateProfile(id: string): Promise<void> {
    if (id === this.store.activeProfileId()) return;
    if (
      this.form.dirty &&
      !(await this.confirm.request('Ungespeicherte Änderungen verwerfen?', 'Verwerfen'))
    )
      return;
    this.store.switchProfile(id);
    this.afterConfigReplaced();
  }

  protected renameProfile(id: string, name: string): void {
    this.store.renameProfile(id, name);
  }

  protected async deleteProfile(id: string, name: string): Promise<void> {
    if (!(await this.confirm.request(`Profil „${name}“ wirklich löschen?`, 'Löschen'))) return;
    this.store.deleteProfile(id);
    this.afterConfigReplaced();
  }

  /** The active settings were swapped out from under the form: re-sync both sides. */
  private afterConfigReplaced(): void {
    this.applied.emit();
    this.resetForm();
  }
}
