---
title: Native SwiftUI over cross-platform
type: decision
tags: [ios, architecture]
permalink: native-swiftui-over-cross-platform
created: 2026-09-01
modified: 2026-09-01
---
## Context
The Companion app will want Android eventually, and cross-platform frameworks promise one codebase for both. Priya has shipped with two of them and with SwiftUI, and her capture-open benchmark is unforgiving.

## Decision
- [decision] Build the Companion app in native SwiftUI and accept the later Android rewrite

## Consequences
Capture opens in under three seconds and there is no bridge layer to debug at midnight. The Android port is a real future cost — we are buying speed now and paying width later.

- relates_to [[companion-ios-app]]
- relates_to [[priya-sharma]]
