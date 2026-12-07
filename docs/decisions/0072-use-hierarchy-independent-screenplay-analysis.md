# 0072 Use Hierarchy-Independent Screenplay Analysis

Date: 2026-08-03

Status: accepted

Decision 0073 limits current-Screenplay semantic validation to new Analysis
validation and writes. Stored Analysis history remains readable when its Scene
ids or order no longer match the current Screenplay.

Decision 0079 confirms that FDX-backed Screenplays always use the flat analysis
path. Final Draft planning paragraphs never supply source Act membership.

Decision 0147 replaces the 0–100 criterion scores with a story line, a turn
for every Scene and audience questions, and has Core place the analysis on the
film.

## Context

The previous three-act analysis stored Act and Sequence ids from the mandatory
screenplay hierarchy. Once Acts and Sequences became optional organizational
Sections, those ids could no longer define analytical ownership. Analysis must
remain meaningful for flat and differently organized screenplays.

## Decision

Screenplay Analysis derives its own structure from canonical ordered Scenes:

- exactly three `actSegments` with roles `actOne`, `actTwo`, and `actThree`;
- exactly one `sceneAnalysis` for every current Scene in order;
- optional `sceneGroups` that form another complete ordered Scene partition;
- every accepted key-beat role exactly once, with optional `sceneId` when the
  screenplay genuinely embodies that beat; and
- suggested Scenes anchored before or after exactly one current Scene.

Act segments and Scene groups are analysis-owned interpretation. Flat
Screenplays, including every FDX-backed Screenplay, derive that interpretation
without source Act membership. Exactly three canonical Renku-authored Act
Sections may supply their ordered Scene membership; other positive Act counts
are unsupported. Scores, criteria, critiques, evidence, suggestions, immutable
history, and active selection stay within Core-owned validated persistence.
CLI, HTTP, React, and Skills consume that contract without reproducing its
partition rules.

## Consequences

- Analysis works for flat Screenplays and every accepted optional Section
  arrangement.
- Reorganizing or deleting Sections does not invalidate analysis merely because
  an organizational id changed.
- Every Scene that is current when an Analysis is authored remains accounted
  for exactly once in analytical partitions and Scene analyses.
- Missing beats are represented without invented Scene placements.
- The migration preserves current critique meaning while removing Act/Sequence
  ids and duplicated Scene titles from stored analysis JSON.
