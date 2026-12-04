// Drive variant adapted from Beautiful UI's MIT LoadingState. See THIRD_PARTY_NOTICES.md.
export function activity(container: HTMLElement) {
  const grid = document.createElement('span');
  grid.className = 'pixel-grid';
  grid.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 9; i++) {
    const dot = document.createElement('i');
    dot.style.animationDelay = `${(i % 3 + Math.abs(Math.floor(i / 3) - 1)) * 90}ms`;
    grid.append(dot);
  }
  container.prepend(grid);
}
