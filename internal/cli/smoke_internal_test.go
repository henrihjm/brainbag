package cli

import (
	"testing"

	"github.com/henrihjm/brainbag/internal/smoke"
)

// resolveSmokeVersion precedence: explicit flag, recorded state, tested
// constant (internal test — the function is unexported).
func TestResolveSmokeVersion(t *testing.T) {
	cases := []struct {
		name         string
		flagVersion  string
		stateVersion string
		want         string
	}{
		{"flag wins", "1.0.0", "2.0.0", "1.0.0"},
		{"state next", "", "2.0.0", "2.0.0"},
		{"fallback last", "", "", smoke.FallbackBasicMemoryVersion},
	}
	for _, tc := range cases {
		if got := resolveSmokeVersion(tc.flagVersion, tc.stateVersion); got != tc.want {
			t.Fatalf("%s: resolveSmokeVersion = %q, want %q", tc.name, got, tc.want)
		}
	}
}
