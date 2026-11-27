// Shrinks garment blocks that are wider than the printable page so no column is clipped.
// Runs on "beforeprint", undone on "afterprint". The on-screen view is untouched otherwise.

const PRINTABLE_WIDTH = 1047; // A4 landscape content width at 96dpi (277mm), matches .content in print CSS

function fit() {
  reset();
  document.body.classList.add('printing');
  document.querySelectorAll('.option').forEach((block) => {
    const blockRect = block.getBoundingClientRect();
    const available = Math.min(block.offsetWidth, PRINTABLE_WIDTH);
    let natural = available;
    block.querySelectorAll('table.grid').forEach((table) => {
      const r = table.getBoundingClientRect();
      const inset = r.left - blockRect.left; // option padding + po-block border, same on the right
      natural = Math.max(natural, Math.ceil(table.offsetWidth + inset * 2));
    });
    if (natural <= available) return;

    const scale = available / natural;
    block.style.width = `${natural}px`;
    const height = block.offsetHeight; // measured at the widened width
    block.style.transform = `scale(${scale})`;
    block.style.transformOrigin = 'top left';
    // A transform doesn't change layout size, so pull following content up / in by the shrink amount.
    block.style.marginBottom = `${-height * (1 - scale)}px`;
    block.style.marginRight = `${-natural * (1 - scale)}px`;
    block.dataset.printScaled = '1';
  });
}

function reset() {
  document.body.classList.remove('printing');
  document.querySelectorAll('.option[data-print-scaled]').forEach((block) => {
    block.style.width = '';
    block.style.transform = '';
    block.style.transformOrigin = '';
    block.style.marginBottom = '';
    block.style.marginRight = '';
    delete block.dataset.printScaled;
  });
}

export function installPrintFit() {
  window.addEventListener('beforeprint', fit);
  window.addEventListener('afterprint', reset);
}
