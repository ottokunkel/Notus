---
name: lesson-builder
description: >
  Build a self-contained HTML lesson page for a Notus unit. Use when the user
  says "create a lesson for <unit>", "build the lesson page", or
  "/lesson-builder <slug>". Produces `site/units/<slug>/lesson.html` and
  relies on Notus build metadata in `content/<slug>/`.
---

# Lesson builder

Build a one-page HTML lesson for a single Notus unit.

Read the source material first:

- `content/<slug>/meta.json`
- `content/<slug>/source.md`
- `site/units/<slug>/index.html` if it already exists

Write the output to:

- `site/units/<slug>/lesson.html`

## Page goals

- Teach the unit clearly from the normalized source material.
- Stay grounded in what the source actually covers.
- Produce a self-contained HTML page that matches the Notus visual language.
- Interleave practice, rather than appending a detached quiz block at the end.

## Structure

Use this seven-part spine unless the source clearly needs a different breakdown:

1. The big picture
2. Core ideas or mechanics
3. Worked example
4. Variations or alternate cases
5. Pitfalls, edge cases, or advanced angle
6. Key takeaways
7. Wrap-up question

## Practice placement

Add 4-6 practice blocks directly after the sections that introduce the tested idea.

Each problem should use:

```html
<div class="practice">
  <h3><span class="qnum">Q1</span>Prompt</h3>
  <p>Question text.</p>
  <details>
    <summary>Show solution</summary>
    <div class="soln">Step-by-step solution.</div>
  </details>
</div>
```

## Visuals

- Prefer inline SVG or lightweight tables.
- Do not depend on external images.
- Keep math in MathJax form.

## Site integration

- Use a breadcrumb back to `index.html` and the unit overview page.
- Add a prominent link to the sibling practice page if it exists or is expected.
- Keep the page self-contained: include CSS in the file, and load `../../static/chat-sidebar.css` plus `../../static/chat-sidebar.js`.

## Quality bar

- The lesson must read as a coherent teaching page, not raw notes.
- Every solution should be reproducible from the prompt.
- The page must be usable even if the normalized extraction is imperfect; note ambiguities instead of hallucinating detail.

See `references/template.html` for a starter scaffold.
