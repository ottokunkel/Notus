---
name: practice-builder
description: >
  Build a self-contained HTML practice page for a Notus unit. Use when the user
  says "create practice for <unit>", "build the practice page", or
  "/practice-builder <slug>". Produces `site/units/<slug>/practice.html`.
---

# Practice builder

Build a one-page practice set for a single Notus unit.

Read:

- `content/<slug>/meta.json`
- `content/<slug>/source.md`
- `site/units/<slug>/lesson.html` if it exists

Write:

- `site/units/<slug>/practice.html`

## Goal

Create a drill page that deepens the lesson rather than duplicating it.

## Recommended structure

- Warm-ups: 4-5 short questions
- Medium: 4-6 multi-step questions
- Challenge: 3-5 harder questions

Use the source material to calibrate difficulty. If the source is introductory, keep the challenge section conceptually demanding without inventing advanced prerequisites.

## Each problem

Use:

```html
<div class="practice e|m|h" id="qN">
  <h3><span class="qnum">QN</span>Title<span class="topic">subtopic</span></h3>
  <p>Question text.</p>
  <details>
    <summary>Show solution</summary>
    <div class="soln">Full solution.</div>
  </details>
</div>
```

## Page rules

- Include breadcrumbs back to `../../index.html` and `./index.html`.
- Keep the page self-contained.
- Load `../../static/chat-sidebar.css` and `../../static/chat-sidebar.js`.
- Use MathJax-safe inline and display math.
- Make solutions explicit enough that a learner can verify the reasoning by hand.

## Quality bar

- The page should be clearly harder than the interleaved lesson practice.
- Questions must stay grounded in the source material.
- Avoid filler prompts like "reflect on what you learned" unless the unit is intentionally conceptual.

See `references/template.html` for a starter scaffold.
