# Repository layout

This is a monorepo of independent projects. Every project lives in its own subdirectory of the repository root.

- Put a new project in a new top-level folder with its own `index.html`, for example `world-cities/index.html`. Never add project files to the repository root or to another project's folder.
- Keep everything a project needs (code, styles, data, build scripts) inside its folder. Projects don't share code or assets.
- When working on one project, leave the other projects' folders alone.
- The root holds only what covers the whole repository: this file, `README.md`, `.nojekyll`, and `index.html`, the landing page that links to each project.
- `README.md` explains how to add a project to the landing page and how GitHub Pages publishes it.

# Commits

- Never add a `Claude-Session` line or any other session link to commit messages or pull request descriptions.
- Keep the `Co-Authored-By` line that credits Claude.
