# Contributing to Lumina

## Branching & PR workflow

All new work goes on a feature branch — never commit directly to `main`.

```
git checkout -b feat/my-feature
# ... make changes, commit ...
git push origin feat/my-feature
gh pr create --base main --title "feat: my feature"
```

Branch naming:

- `feat/<slug>` — new feature
- `fix/<slug>` — bug fix
- `refactor/<slug>` — refactor with no behaviour change
- `chore/<slug>` — tooling, deps, config

## Commit messages

Plain sentence explaining **why**, not a line-by-line changelog of what.

```
feat: add histogram drag to adjust exposure and blacks

Dragging inside the histogram zones adjusts the matching tone slider
in real time, matching Lightroom's interaction model.
```

Types: `feat`, `fix`, `refactor`, `style`, `perf`, `test`, `chore`, `docs`

## PR checklist

- [ ] Branch is up to date with `main`
- [ ] TypeScript compiles (`npm run build`)
- [ ] Tests pass (`npm test`)
- [ ] UI changes verified in the browser at desktop and mobile widths
- [ ] No `console.log` left in production paths
- [ ] No large binary files committed (`src-tauri/target/` is gitignored — keep it that way)

## Large file rule

`src-tauri/target/` and any other build output must never be committed.
GitHub hard-rejects files over 100 MB. The `.gitignore` already covers this;
don't force-add anything from those directories.

## Releases

Releases are tagged on `main` using annotated tags:

```
git tag -a v0.7-feature-name <commit> -m "Short description"
git push origin --tags
```
