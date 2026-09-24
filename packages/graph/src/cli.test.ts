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
