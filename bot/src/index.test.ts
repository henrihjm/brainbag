import { describe, expect, it } from 'vitest';
import { VERSION } from './index.js';

// Placeholder smoke test: proves the lint -> typecheck -> test pipeline
// end to end until the first real module (vault API) lands.
describe('bot entry', () => {
  it('exposes the current version', () => {
    expect(VERSION).toBe('0.0.1');
  });
});
