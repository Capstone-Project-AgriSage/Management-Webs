# Presentation regression source scope

The scope assertion was introduced for UI-only work: API clients, fetching,
authorization, routing, utilities and data must remain identical to HEAD.
That remains the default behavior. Exact sidebar definitions and permission
filtering are still compared to HEAD in every mode.

A combined functional/UI audit can explicitly choose a previously frozen source
manifest using `UI_SOURCE_ANCHOR` and its independently recorded SHA-256 in
`UI_SOURCE_ANCHOR_SHA256`. The JSON entry under the repository directory name
contains `head` and `sourceHashes` (relative file paths to raw SHA-256 digests).
Files listed there must match those exact bytes; all other protected files must
still match HEAD. Missing, additional and changed protected files fail the guard.
An absent digest, altered manifest or different HEAD also fails.

Never create or refresh the anchor inside a test runner. Record its provenance
and the functional checks that establish that source state. Choosing an anchor
does not approve functional changes or image baselines; those require their own
review. The UI assertions run after the scope assertion without exemptions.

`node scripts/test-presentation-scope.mjs` exercises the default and explicit
anchor paths, including negative cases, in an isolated temporary working tree.
It reads existing Git objects and creates no commits or index changes.

The Local continuation uses the frozen `.runlogs/pull-review/source-state.json`
from the completed post-pull regression, SHA-256
`a129612263ae9bcaa6f282279dcc1f4ce3d37546f6c33d0cce07e992a336c99f`.
The associated results are in `.runlogs/pull-review/results.json`. This is a
functional source anchor, not a Golden image baseline.
