"""brainbag — store binding for the multi-store knowledge layer.

`brainbag use [store]` binds the current repository to a named basic-memory
project (the "store"), creating the store when missing; `brainbag status`
prints the scope stack any MCP client in this repository resolves to.

Binding and scope-stack semantics come from the Multi-store mental model
blueprint (art_zQbf6tIH): a store is an upstream basic-memory project, the
personal store is the default project (`main`), and every scope stack ends
with it.
"""

__version__ = "0.1.0"
