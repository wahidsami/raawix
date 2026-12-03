import type { Page } from 'playwright';

const NON_TEXT_INPUT_TYPES = new Set([
  'submit',
  'button',
  'reset',
  'image',
  'checkbox',
  'radio',
  'hidden',
]);

/**
 * Temporarily masks populated form control values (input, textarea, select)
 * with geometry-preserving bullet glyphs during screenshot capture so personal
 * or sensitive data never leaks into screenshot artifacts while preserving exact
 * element dimensions, borders, labels, placeholders, and page layout.
 */
export async function withMaskedSensitiveInputs<T>(
  page: Page,
  fn: () => Promise<T>
): Promise<T> {
  if (!page || typeof page.evaluate !== 'function') {
    return fn();
  }
  const nonTextTypes = Array.from(NON_TEXT_INPUT_TYPES);

  await page.evaluate((skipTypes) => {
    const skipSet = new Set(skipTypes);
    const saved: Array<{ el: HTMLElement; kind: 'input' | 'textarea' | 'option'; original: string }> = [];

    document.querySelectorAll('input').forEach((input) => {
      const type = (input.getAttribute('type') || 'text').toLowerCase();
      if (skipSet.has(type)) return;
      if (input.value && input.value.length > 0) {
        saved.push({ el: input, kind: 'input', original: input.value });
        input.value = '•'.repeat(Math.min(Math.max(input.value.length, 4), 16));
      }
    });

    document.querySelectorAll('textarea').forEach((ta) => {
      if (ta.value && ta.value.length > 0) {
        saved.push({ el: ta, kind: 'textarea', original: ta.value });
        ta.value = '•'.repeat(Math.min(Math.max(ta.value.length, 6), 24));
      }
    });

    document.querySelectorAll('select').forEach((sel) => {
      const opt = sel.options[sel.selectedIndex];
      if (opt && opt.textContent && opt.textContent.trim().length > 0) {
        saved.push({ el: opt, kind: 'option', original: opt.textContent });
        opt.textContent = '•'.repeat(Math.min(Math.max(opt.textContent.trim().length, 4), 12));
      }
    });

    (window as unknown as Record<string, unknown>).__raawiMaskedInputs = saved;
  }, nonTextTypes).catch(() => {});

  try {
    return await fn();
  } finally {
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const saved = w.__raawiMaskedInputs as
        | Array<{ el: HTMLElement; kind: 'input' | 'textarea' | 'option'; original: string }>
        | undefined;
      if (Array.isArray(saved)) {
        for (const item of saved) {
          if (item.kind === 'input') {
            (item.el as HTMLInputElement).value = item.original;
          } else if (item.kind === 'textarea') {
            (item.el as HTMLTextAreaElement).value = item.original;
          } else if (item.kind === 'option') {
            item.el.textContent = item.original;
          }
        }
      }
      delete w.__raawiMaskedInputs;
    }).catch(() => {});
  }
}
