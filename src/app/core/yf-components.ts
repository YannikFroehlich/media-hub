import { ElementRef, afterNextRender, inject } from '@angular/core';

interface YFComponentsApi {
  init(root: Element): void;
}

/**
 * YFComponents (`yf-components.js`, a global script from angular.json) only enhances what is in
 * the DOM when it starts, so panels call this in their constructor to enhance their own
 * `.yf-select` fields once rendered. Missing in unit tests, where the native controls stay.
 */
export function initYfComponents(): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef);
  afterNextRender(() =>
    (window as { YFComponents?: YFComponentsApi }).YFComponents?.init(host.nativeElement),
  );
}
