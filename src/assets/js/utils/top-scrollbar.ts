export function setupSyncedTopScrollbar(container: HTMLElement, label: string): () => void {
  const table = container.querySelector('table');
  const parent = container.parentElement;
  if (!table || !parent) return () => {};

  const wrapper = document.createElement('div');
  wrapper.className = 'scrollbar-top-wrapper';
  wrapper.tabIndex = 0;
  wrapper.setAttribute('role', 'group');
  wrapper.setAttribute('aria-label', label);

  const inner = document.createElement('div');
  inner.className = 'scrollbar-top-inner';
  wrapper.appendChild(inner);
  parent.insertBefore(wrapper, container);

  const syncWidth = (): void => {
    inner.style.width = `${Math.max(table.scrollWidth, table.offsetWidth)}px`;
  };
  syncWidth();

  wrapper.addEventListener('scroll', () => {
    if (container.scrollLeft !== wrapper.scrollLeft) {
      container.scrollLeft = wrapper.scrollLeft;
    }
  });
  container.addEventListener('scroll', () => {
    if (wrapper.scrollLeft !== container.scrollLeft) {
      wrapper.scrollLeft = container.scrollLeft;
    }
  });

  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(syncWidth);
    observer.observe(table);
    observer.observe(container);
  } else {
    window.addEventListener('resize', syncWidth);
  }

  return () => {
    observer?.disconnect();
    window.removeEventListener('resize', syncWidth);
    wrapper.remove();
  };
}
