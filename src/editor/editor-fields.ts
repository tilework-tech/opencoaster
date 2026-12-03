import { element } from '../ui/dom';

export type Choice = readonly [value: string, label: string];

export function field(label: string, control: HTMLElement): HTMLLabelElement {
  control.dataset.editorField = label;
  const row = element('label', 'editor-field');
  row.append(element('span', undefined, label), control);
  return row;
}

export function select(choices: readonly Choice[], value: string): HTMLSelectElement {
  const control = element('select');
  for (const [key, label] of choices) {
    const option = element('option', undefined, label);
    option.value = key;
    control.append(option);
  }
  control.value = value;
  return control;
}

export function choice(
  label: string,
  choices: readonly Choice[],
  value: string,
  update: (value: string) => void,
): HTMLLabelElement {
  const control = select(choices, value);
  control.addEventListener('change', () => update(control.value));
  return field(label, control);
}

export function numberField(
  label: string,
  value: number | undefined,
  update: (value: number) => void,
  min: number,
  max?: number,
  step = 1,
): HTMLLabelElement {
  const control = element('input');
  control.type = 'number';
  control.min = String(min);
  if (max !== undefined) control.max = String(max);
  control.step = String(step);
  control.value = value === undefined ? '' : String(value);
  control.addEventListener('change', () => update(control.valueAsNumber));
  return field(label, control);
}

export function check(label: string, checked: boolean, update: (checked: boolean) => void) {
  const control = element('input');
  control.type = 'checkbox';
  control.checked = checked;
  control.dataset.editorField = label;
  control.addEventListener('change', () => update(control.checked));
  const row = element('label', 'editor-check');
  row.append(control, label);
  return row;
}

export function group(label: string, ...children: HTMLElement[]): HTMLElement {
  const section = element('fieldset', 'editor-group');
  section.append(element('legend', undefined, label), ...children);
  return section;
}
