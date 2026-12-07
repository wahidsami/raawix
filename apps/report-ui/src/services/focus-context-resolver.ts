import { computeAccessibleDescription, computeAccessibleName, isSensitiveFormField } from '@raawi-x/core';

export interface FocusContextOptions {
  locale: 'en' | 'ar';
  detail: 'concise' | 'detailed';
  includeState?: boolean;
  includeInstructions?: boolean;
  includeErrors?: boolean;
  includeTableContext?: boolean;
}

export interface ResolvedFocusContext {
  name: string;
  role: string;
  sensitive: boolean;
  invalid: boolean;
  announcement: string;
}

const INTERACTIVE_TAGS = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY']);
const INTERACTIVE_ROLES = new Set([
  'button',
  'tab',
  'link',
  'menuitem',
  'checkbox',
  'switch',
  'radio',
  'combobox',
  'listbox',
  'option',
  'searchbox',
  'textbox',
  'slider',
  'spinbutton',
  'dialog',
  'treeitem',
]);

export function isMeaningfulFocusTarget(el: HTMLElement | null): el is HTMLElement {
  if (!el || el === document.body || el === document.documentElement) return false;
  if (el.getAttribute('aria-hidden') === 'true' || el.closest('[aria-hidden="true"]')) return false;
  if (el.getAttribute('data-voice-guidance') === 'ignore') return false;

  const role = (el.getAttribute('role') || '').toLowerCase();
  if (INTERACTIVE_ROLES.has(role)) return true;
  if (INTERACTIVE_TAGS.has(el.tagName)) {
    if (el.tagName === 'A' && !el.hasAttribute('href')) return false;
    return true;
  }
  if (/^H[1-6]$/.test(el.tagName)) return true;
  return false;
}

function resolveControlRoleKey(el: HTMLElement): string {
  const explicit = (el.getAttribute('role') || '').toLowerCase();
  if (explicit) return explicit;

  if (el.tagName === 'A') return 'link';
  if (el.tagName === 'BUTTON') return 'button';
  if (el.tagName === 'SELECT') return 'combobox';
  if (el.tagName === 'TEXTAREA') return 'textbox';
  if (/^H[1-6]$/.test(el.tagName)) return 'heading';
  if (el.tagName === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'search') return 'searchbox';
    if (type === 'range') return 'slider';
    if (type === 'submit' || type === 'button' || type === 'reset') return 'button';
    return 'textbox';
  }
  return 'control';
}

function localizeRole(roleKey: string, locale: 'en' | 'ar'): string {
  const map: Record<string, { en: string; ar: string }> = {
    button: { en: 'Button', ar: 'زر' },
    tab: { en: 'Tab', ar: 'تبويب' },
    link: { en: 'Link', ar: 'رابط' },
    menuitem: { en: 'Menu item', ar: 'عنصر قائمة' },
    checkbox: { en: 'Checkbox', ar: 'مربع اختيار' },
    switch: { en: 'Switch', ar: 'مفتاح تبديل' },
    radio: { en: 'Radio button', ar: 'زر اختيار' },
    combobox: { en: 'Selection list', ar: 'قائمة اختيار' },
    searchbox: { en: 'Search field', ar: 'حقل بحث' },
    textbox: { en: 'Text input', ar: 'حقل إدخال' },
    slider: { en: 'Slider', ar: 'شريط تمرير' },
    dialog: { en: 'Dialog', ar: 'نافذة حوار' },
    heading: { en: 'Heading', ar: 'عنوان' },
    treeitem: { en: 'Tree item', ar: 'عنصر شجري' },
    control: { en: 'Control', ar: 'عنصر تحكم' },
  };
  return (map[roleKey] || map.control)[locale];
}

function getSafeSectionOrTableContext(el: HTMLElement, includeTableContext: boolean): string {
  if (!includeTableContext) return '';

  const cell = el.closest('td, th');
  if (cell) {
    const row = cell.closest('tr');
    const table = cell.closest('table');
    if (row && table) {
      const cells = Array.from(row.children);
      const colIndex = cells.indexOf(cell);
      const headerCell = table.querySelector(`thead tr th:nth-child(${colIndex + 1})`);
      const colName = headerCell?.textContent?.trim();
      if (colName) return colName;
    }
  }

  const fieldset = el.closest('fieldset');
  const legend = fieldset?.querySelector('legend')?.textContent?.trim();
  if (legend) return legend;

  return '';
}

export function resolveFocusContext(
  el: HTMLElement | null,
  options: FocusContextOptions
): ResolvedFocusContext | null {
  if (!isMeaningfulFocusTarget(el)) return null;

  const {
    locale,
    detail,
    includeState = true,
    includeInstructions = true,
    includeErrors = true,
    includeTableContext = true,
  } = options;

  const doc = el.ownerDocument || document;
  const nameResult = computeAccessibleName(el, doc);
  const name = nameResult.name.trim();
  // Never invent an accessible name if the element has none
  if (!name) return null;

  const roleKey = resolveControlRoleKey(el);
  const roleLabel = localizeRole(roleKey, locale);

  const inputType = el.tagName === 'INPUT' ? ((el as HTMLInputElement).type || 'text').toLowerCase() : undefined;
  const sensitive = isSensitiveFormField({
    type: inputType,
    name: el.getAttribute('name') || undefined,
    id: el.id || undefined,
    label: name,
    autocomplete: el.getAttribute('autocomplete') || undefined,
  });

  const isInvalid = el.getAttribute('aria-invalid') === 'true';
  const isRequired =
    el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';
  const isDisabled =
    (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true';

  const parts: string[] = [name];

  if (detail === 'detailed' && isRequired && (roleKey === 'textbox' || roleKey === 'searchbox' || roleKey === 'combobox')) {
    parts.push(locale === 'ar' ? `${roleLabel} مطلوب` : `Required ${roleLabel.toLowerCase()}`);
  } else {
    parts.push(roleLabel);
  }

  if (includeState) {
    if (roleKey === 'tab' && el.getAttribute('aria-selected') === 'true') {
      parts.push(locale === 'ar' ? 'محدد' : 'Selected');
    }
    const expanded = el.getAttribute('aria-expanded');
    if (expanded === 'true') parts.push(locale === 'ar' ? 'موسع' : 'Expanded');
    if (expanded === 'false') parts.push(locale === 'ar' ? 'مطوي' : 'Collapsed');

    const ariaChecked = el.getAttribute('aria-checked');
    if (ariaChecked === 'true' || (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') && el.checked)) {
      parts.push(locale === 'ar' ? (roleKey === 'switch' ? 'مفعل' : 'محدد') : roleKey === 'switch' ? 'On' : 'Checked');
    } else if (ariaChecked === 'false' || (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') && !el.checked)) {
      parts.push(locale === 'ar' ? (roleKey === 'switch' ? 'معطل' : 'غير محدد') : roleKey === 'switch' ? 'Off' : 'Not checked');
    }

    const pressed = el.getAttribute('aria-pressed');
    if (pressed === 'true') parts.push(locale === 'ar' ? 'مضغوط' : 'Pressed');

    if (isDisabled) parts.push(locale === 'ar' ? 'غير متاح' : 'Disabled');
    if (isInvalid) parts.push(locale === 'ar' ? 'غير صالح' : 'Invalid');

    // Only announce safe selection/slider values — NEVER arbitrary text input or sensitive field values
    if (!sensitive) {
      if (el instanceof HTMLSelectElement && el.selectedIndex >= 0) {
        const selectedOpt = el.options[el.selectedIndex]?.text?.trim();
        if (selectedOpt) {
          parts.push(locale === 'ar' ? `الاختيار الحالي: ${selectedOpt}` : `Current selection: ${selectedOpt}`);
        }
      } else if (roleKey === 'slider') {
        const valNow = el.getAttribute('aria-valuenow') || (el as HTMLInputElement).value;
        if (valNow) {
          parts.push(locale === 'ar' ? `القيمة: ${valNow}` : `Value: ${valNow}`);
        }
      }
    }
  }

  if (detail === 'detailed') {
    const descResult = computeAccessibleDescription(el, doc, nameResult.source);
    const desc = descResult.description.trim();
    if (desc && ((isInvalid && includeErrors) || (!isInvalid && includeInstructions))) {
      parts.push(desc);
    }

    const contextLabel = getSafeSectionOrTableContext(el, includeTableContext);
    if (contextLabel && !name.includes(contextLabel)) {
      parts.push(locale === 'ar' ? `ضمن ${contextLabel}` : `In ${contextLabel}`);
    }
  }

  return {
    name,
    role: roleKey,
    sensitive,
    invalid: isInvalid,
    announcement: parts.join('. ') + '.',
  };
}
