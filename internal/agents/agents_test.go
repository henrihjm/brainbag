package agents

import (
	"errors"
	"strings"
	"testing"
)

func TestComposeContextIncludesQuestionAndNotes(t *testing.T) {
	notes := []Note{
		{Title: "house renovation", Permalink: "projects/house-renovation", Content: "Kitchen decision: matte black fixtures."},
		{Title: "weekly digest 2026-09", Permalink: "digests/weekly-2026-09", Content: "Shipped the CLI spec."},
	}
	ctx := ComposeContext("what did I decide about the kitchen?", notes)

	if !strings.Contains(ctx, "what did I decide about the kitchen?") {
		t.Errorf("context missing the question:\n%s", ctx)
	}
	for _, want := range []string{"house renovation", "projects/house-renovation", "matte black fixtures", "weekly digest 2026-09"} {
		if !strings.Contains(ctx, want) {
			t.Errorf("context missing %q:\n%s", want, ctx)
		}
	}
	// The grounding instruction is the anti-hallucination contract.
	if !strings.Contains(ctx, "do not invent facts") {
		t.Errorf("context missing the no-invention instruction:\n%s", ctx)
	}
}

func TestComposeContextEmptyStore(t *testing.T) {
	ctx := ComposeContext("any question?", nil)
	if !strings.Contains(ctx, "returned no relevant notes") {
		t.Errorf("empty store must say so plainly:\n%s", ctx)
	}
}

func TestComposeContextToleratesMissingTitle(t *testing.T) {
	ctx := ComposeContext("q", []Note{{Permalink: "notes/untitled"}})
	if !strings.Contains(ctx, "notes/untitled") {
		t.Errorf("context should fall back to the permalink as the title:\n%s", ctx)
	}
}

func TestPickAgentPrefersClaudeThenCodex(t *testing.T) {
	found := map[string]bool{"claude": true, "codex": true}
	look := func(name string) (string, error) {
		if found[name] {
			return "/usr/bin/" + name, nil
		}
		return "", errors.New("not found")
	}
	a, ok := PickAgent(look)
	if !ok || a.Binary != "claude" {
		t.Errorf("PickAgent() = %v, %v; want claude first", a, ok)
	}

	delete(found, "claude")
	a, ok = PickAgent(look)
	if !ok || a.Binary != "codex" {
		t.Errorf("PickAgent() = %v, %v; want codex fallback", a, ok)
	}

	delete(found, "codex")
	if _, ok := PickAgent(look); ok {
		t.Error("PickAgent() with no agents must report false")
	}
}

func TestPromptArgv(t *testing.T) {
	claude := Agent{Binary: "claude", Mode: "-p"}
	if got := claude.PromptArgv("hello"); got[0] != "-p" || got[1] != "hello" {
		t.Errorf("claude PromptArgv = %v, want [-p hello]", got)
	}
	codex := Agent{Binary: "codex", Mode: "exec"}
	if got := codex.PromptArgv("hello"); got[0] != "exec" || got[1] != "hello" {
		t.Errorf("codex PromptArgv = %v, want [exec hello]", got)
	}
}
