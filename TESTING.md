# Tests

See [the shared AgriSage testing guide](../Backend-Agrisage/TESTING.md).
This repository owns [its selection manifest](testing/plan.json). From `Capstone`:

```powershell
python Backend-Agrisage/scripts/testing/run.py --repo Management-Webs
python Backend-Agrisage/scripts/testing/run.py --repo Management-Webs --tier smoke
python Backend-Agrisage/scripts/testing/run.py --repo Management-Webs --paths src/features/debt/DebtPage.tsx --plan
```

Default is Targeted Regression. Full has 73 intercepted/pure Web scripts;
coordinated real-API journeys remain separate. Every script is selected once
even across overlapping areas. Keep type checking (`npx tsc -b --pretty false`),
build and lint after frontend source changes; Vite alone does not type-check.
Local fixtures do not certify provider or Dev behavior.

Source icons/images participate in impact selection; generated QA artifacts do
not. Rename detection selects both old and new business areas. Manifest/CI edits
schedule shared selection checks once, without repeating unaffected journeys.
