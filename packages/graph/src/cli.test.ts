import { describe, expect, it } from 'vitest'
import { run, USAGE } from './cli.js'

describe('brainbag graph bin stub', () => {
  it('prints usage on stdout with exit code 0 when called with no arguments', () => {
    const result = run([])
    expect(result.code).toBe(0)
    expect(result.stream).toBe('stdout')
    expect(result.output).toBe(USAGE)
    // Every planned subcommand of the epic is announced, even though each
    // lands in a later PR.
    expect(result.output).toContain('build')
    expect(result.output).toContain('related-to')
    expect(result.output).toContain('eval')
    expect(result.output).toContain('export')
    expect(result.output).toContain('serve-mcp')
  })

  it('prints usage on stdout with exit code 0 for --help and -h', () => {
    for (const flag of [['--help'], ['-h']]) {
      const result = run(flag)
      expect(result.code).toBe(0)
      expect(result.stream).toBe('stdout')
      expect(result.output).toBe(USAGE)
    }
  })

  it('names the unknown command on stderr with exit code 1', () => {
    const result = run(['bogus'])
    expect(result.code).toBe(1)
    expect(result.stream).toBe('stderr')
    expect(result.output).toContain('Unknown command: bogus')
    expect(result.output).toContain(USAGE)
  })
})

describe('eval', () => {
  it('parses --corpus into the eval run intent with defaults', () => {
    const result = run(['eval', '--corpus', 'some/store'])
    expect(result.code).toBe(0)
    expect(result.evalOptions).toEqual({
      corpus: 'some/store',
      gold: undefined,
      format: 'table',
      precisionFloor: 0.9,
    })
  })

  it('parses --gold, --format, and --precision-floor overrides', () => {
    const result = run([
      'eval',
      '--corpus',
      's',
      '--gold',
      'g.json',
      '--format',
      'json',
      '--precision-floor',
      '0.8',
    ])
    expect(result.evalOptions).toEqual({
      corpus: 's',
      gold: 'g.json',
      format: 'json',
      precisionFloor: 0.8,
    })
  })

  it('accepts --flag=value forms', () => {
    const result = run(['eval', '--corpus=s', '--format=json'])
    expect(result.evalOptions).toMatchObject({ corpus: 's', format: 'json' })
  })

  it('rejects a missing --corpus', () => {
    const result = run(['eval'])
    expect(result.code).toBe(1)
    expect(result.stream).toBe('stderr')
    expect(result.output).toContain('--corpus <dir> is required')
  })

  it('rejects an invalid format, floor, and stray arguments', () => {
    for (const argv of [
      ['eval', '--corpus', 's', '--format', 'yaml'],
      ['eval', '--corpus', 's', '--precision-floor', '2'],
      ['eval', '--corpus', 's', 'stray'],
    ]) {
      const result = run(argv)
      expect(result.code).toBe(1)
      expect(result.stream).toBe('stderr')
    }
  })
})
