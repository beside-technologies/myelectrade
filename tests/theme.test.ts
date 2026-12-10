import { describe, expect, it } from 'vitest';
import { resolveTheme } from '../src/lib/theme.ts';

describe('Device / Light / Dark theme resolver', () => {
  it('follows system preference in auto mode and honors explicit light/dark choices', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });
});
