// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { runCli, realDeps } from './cli.js'

const code = await runCli(process.argv.slice(2), realDeps())
process.exit(code)
