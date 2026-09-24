---
title: "Semantic search"
description: "Hybrid search is on by default; the reranker is off — here is the toggle for each."
order: 8
source: "README § Semantic search"
---

basic-memory's hybrid search — full-text plus vector, FastEmbed embeddings —
is **on by default** when its semantic dependencies are available. They ship
in the standard install, so the default install gets semantic recall: the
right note surfaces even when keywords don't match.

## Toggling search

```bash
export BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=true   # or false to disable
```

The embedding model downloads on first use.

## Reranking: off by default

Cross-encoder reranking improves result quality and costs latency plus a
first-run model download, so it is **off by default**. To turn it on:

```bash
export BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=true
export BASIC_MEMORY_RERANKER_ENABLED=true
```

The default reranker is `jinaai/jina-reranker-v1-tiny-en`; a LiteLLM-hosted
reranker is also supported.

## Intel Mac note

FastEmbed needs an ONNX Runtime pin there (`onnxruntime<1.24`) or the OpenAI
embedding provider — see the platform table in the
[upstream semantic-search guide](https://github.com/basicmachines-co/basic-memory/blob/main/docs/semantic-search.md),
which also documents the full configuration surface.

## Fully offline start

Semantic search and reranking download their models on first use; disable
both for a strictly offline start ([Limitations](/docs/limitations#first-use-model-downloads)).
