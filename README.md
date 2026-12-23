# claude-projects
Location for all of my claude projects that have little to no manually written code in them


Published at https://jeffbliss.github.io/claude-projects/

## Adding a project

GitHub Pages serves the root of the `master` branch as plain static files, with no build step.

1. Put the project in its own folder, with an `index.html`: `project-name/index.html`.
2. Use relative links for its assets (`style.css`, not `/style.css`), because the site lives under `/claude-projects/`.
3. Add it to the list in the root `index.html`.
4. Merge to `master`. The project appears at `https://jeffbliss.github.io/claude-projects/project-name/`.

Projects that need a build step must commit their built output. The repository and site are public, so never commit secrets.
