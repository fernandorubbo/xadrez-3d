import { harryPotterTheme } from './harryPotter.js';
import { aneisDoPoderTheme } from './aneisDoPoder.js';
import { senhorDosAneisTheme } from './senhorDosAneis.js';
import { faroesteTheme } from './faroeste.js';
import { classicoTheme } from './classico.js';

export const THEMES = [harryPotterTheme, aneisDoPoderTheme, senhorDosAneisTheme, faroesteTheme, classicoTheme];

export const DEFAULT_THEME_ID = harryPotterTheme.id;

export function getThemeById(id) {
  return THEMES.find((t) => t.id === id) || harryPotterTheme;
}

/**
 * Returns a theme copy with any per-theme piece variant options (e.g. Torre do Grifo vs. Hagrid)
 * applied to `pieces[color][type]`.
 */
export function resolveTheme(id, allThemeOptions = {}) {
  const base = getThemeById(id);
  if (!base.options?.length) return base;
  const saved = allThemeOptions?.[base.id] || {};
  const pieces = {
    w: { ...base.pieces.w },
    b: { ...base.pieces.b },
  };
  for (const opt of base.options) {
    const val = saved[opt.id] ?? opt.default;
    const choice = opt.choices.find((c) => c.value === val) || opt.choices[0];
    if (choice && opt.target) {
      pieces[opt.target.color][opt.target.type] = { ...choice.spec };
    }
  }
  return { ...base, pieces };
}

export * from './harryPotter.js';
