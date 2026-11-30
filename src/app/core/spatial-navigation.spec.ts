import { spatialNavigate } from './spatial-navigation';

function tile(left: number, top: number, attrs = ''): HTMLButtonElement {
  document.body.insertAdjacentHTML('beforeend', `<button data-focusable ${attrs}></button>`);
  const element = document.body.lastElementChild as HTMLButtonElement;
  // jsdom has no layout: fake visibility and a 100×100 box at the given position.
  Object.defineProperty(element, 'offsetParent', { value: document.body });
  element.getBoundingClientRect = () =>
    ({ left, top, width: 100, height: 100, right: left + 100, bottom: top + 100 }) as DOMRect;
  return element;
}

describe('spatialNavigate', () => {
  afterEach(() => (document.body.innerHTML = ''));

  it('moves to the nearest tile in the arrow direction by position, not DOM order', () => {
    const below = tile(120, 120);
    const origin = tile(0, 0);
    const right = tile(120, 0);
    origin.focus();

    expect(spatialNavigate(document, 'ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(right);

    expect(spatialNavigate(document, 'ArrowDown')).toBe(true);
    expect(document.activeElement).toBe(below);
  });

  it('stays put at the edge and focuses the first tile when nothing is focused', () => {
    const first = tile(0, 0);
    tile(120, 0, 'disabled');

    expect(spatialNavigate(document, 'ArrowLeft')).toBe(true);
    expect(document.activeElement).toBe(first);

    expect(spatialNavigate(document, 'ArrowRight')).toBe(false);
    expect(document.activeElement).toBe(first);
  });
});
