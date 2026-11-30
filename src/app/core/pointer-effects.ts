/**
 * Pointer light and tilt for group and shortcut cards, written straight into CSS custom
 * properties. Both glow layers follow the same pointer event, which keeps the larger group wash
 * alive beneath shortcuts so moving between both surfaces feels seamless.
 */
export class PointerEffects {
  private groupGlowTarget: HTMLElement | null = null;
  private tiltTarget: HTMLElement | null = null;
  private pendingTilt: { target: HTMLElement; px: number; py: number } | null = null;
  private tiltRafId: number | null = null;

  update(event: MouseEvent): void {
    const eventTarget = event.target as HTMLElement | null;
    const groupTarget = eventTarget?.closest?.(
      '.group-card:not(.cdk-drag-preview)',
    ) as HTMLElement | null;
    if (groupTarget !== this.groupGlowTarget) {
      resetGroupGlow(this.groupGlowTarget);
      this.groupGlowTarget = groupTarget;
    }
    if (groupTarget) {
      updateGlowPosition(groupTarget, event, '--group-glow-x', '--group-glow-y');
    }

    const target = eventTarget?.closest?.(
      '.shortcut-card:not(.cdk-drag-preview)',
    ) as HTMLElement | null;
    if (target !== this.tiltTarget) {
      resetTilt(this.tiltTarget);
      this.tiltTarget = target;
    }
    if (!target) {
      this.pendingTilt = null;
      return;
    }

    const position = updateGlowPosition(target, event, '--glow-x', '--glow-y');
    if (!position) return;
    this.pendingTilt = { target, ...position };

    if (this.tiltRafId !== null) return;
    this.tiltRafId = requestAnimationFrame(() => {
      this.tiltRafId = null;
      this.applyTilt();
    });
  }

  reset(): void {
    if (this.tiltRafId !== null) {
      cancelAnimationFrame(this.tiltRafId);
      this.tiltRafId = null;
    }
    resetGroupGlow(this.groupGlowTarget);
    resetTilt(this.tiltTarget);
    this.groupGlowTarget = null;
    this.tiltTarget = null;
    this.pendingTilt = null;
  }

  private applyTilt(): void {
    const pending = this.pendingTilt;
    if (!pending || pending.target !== this.tiltTarget) return;
    pending.target.style.setProperty('--tilt-x', `${((0.5 - pending.py) * 14).toFixed(2)}deg`);
    pending.target.style.setProperty('--tilt-y', `${((pending.px - 0.5) * 14).toFixed(2)}deg`);
  }
}

function updateGlowPosition(
  element: HTMLElement,
  event: MouseEvent,
  xProperty: string,
  yProperty: string,
): { px: number; py: number } | null {
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
  element.style.setProperty(xProperty, `${(px * 100).toFixed(1)}%`);
  element.style.setProperty(yProperty, `${(py * 100).toFixed(1)}%`);
  return { px, py };
}

function resetGroupGlow(element: HTMLElement | null): void {
  element?.style.removeProperty('--group-glow-x');
  element?.style.removeProperty('--group-glow-y');
}

function resetTilt(element: HTMLElement | null): void {
  element?.style.removeProperty('--tilt-x');
  element?.style.removeProperty('--tilt-y');
  element?.style.removeProperty('--glow-x');
  element?.style.removeProperty('--glow-y');
}
