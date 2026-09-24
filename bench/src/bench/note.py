"""The upstream Basic Memory note shape the corpus emits.

Facts live here so both the corpus generator and every later harness stage
(adapters, gate, report) read one definition of a note. The renderer is a pure
function: same note in, same bytes out — the determinism test depends on it.
"""

from __future__ import annotations

from dataclasses import dataclass

import yaml


@dataclass(frozen=True)
class Note:
    """One note in the seeded store.

    `permalink` is the stable identifier golden answers point at; it doubles as
    the file path relative to the store root (`<permalink>.md`), which keeps
    front-matter permalink and file location from ever drifting apart.
    """

    permalink: str
    title: str
    note_type: str = "note"
    tags: tuple[str, ...] = ()
    intro: str = ""
    observations: tuple[tuple[str, str], ...] = ()
    relations: tuple[tuple[str, str], ...] = ()

    @property
    def rel_path(self) -> str:
        return f"{self.permalink}.md"


def render_markdown(note: Note) -> str:
    """Render a note to upstream-format Markdown, byte-for-byte reproducible.

    Front matter is emitted through yaml.safe_dump (sort_keys=False) so quoting
    is correct for any title and identical across runs; no timestamps are
    written because wall-clock output would break byte-identity.
    """
    front_matter = yaml.safe_dump(
        {
            "title": note.title,
            "type": note.note_type,
            "tags": list(note.tags),
            "permalink": note.permalink,
        },
        sort_keys=False,
        allow_unicode=True,
        default_flow_style=False,
        width=4096,
    ).rstrip("\n")

    parts = [f"---\n{front_matter}\n---\n", f"\n# {note.title}\n"]
    if note.intro:
        parts.append(f"\n{note.intro}\n")
    if note.observations:
        lines = "\n".join(
            f"- [{category}] {text}" for category, text in note.observations
        )
        parts.append(f"\n{lines}\n")
    if note.relations:
        lines = "\n".join(f"- {kind} [[{target}]]" for kind, target in note.relations)
        parts.append(f"\n{lines}\n")
    return "".join(parts)
