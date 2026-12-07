# 0147 Story Arc From Turns, A Story Line And Audience Questions

Date: 2026-12-06

Status: accepted

Updates [ADR 0072](0072-use-hierarchy-independent-screenplay-analysis.md).
Plan: [0271](../../plans/active/0271-story-arc-from-turns-and-questions.md).

## Context

Screenplay Analyses scored every Scene, beat and act from 0 to 100 on
Dramatic Energy, Stakes and Character Agency, and the Story Arc compared those
scores with a hard-coded "expected cadence". The numbers could not be checked
against the page, two analysts would never agree on them, Scenes were spaced
evenly whatever their length, and the chart could not say where a story
stalls or which questions it leaves open.

## Decision

An analysis records discrete marks a writer can check and disagree with:

- **Story line.** One Cast Member, the story's central value in plain words,
  four named levels (`good`, `bad`, `worse`, `worst`, after Robert McKee's
  positive, contrary, contradictory and negation of the negation) and the
  level before the first Scene.
- **Scene turn.** For every Scene: the value at stake, its charge before and
  after (`positive` or `negative`; the same charge means nothing changes), a
  reason, an optional conflict, and the story line's level after the Scene.
- **Audience questions.** The questions the audience waits on (after Noël
  Carroll's question-and-answer model), each raised in one Scene and answered
  in the same or a later one, or never. At least one is the main question.

Criteria, `scoreByCriterion` and `expectedCriterionChanges` are removed, and
the analysis context no longer offers default criteria.

Core validates the marks (`PROJECT_DATA330`, every issue at once): the story
line's Cast Member exists, question keys are unique, there is a main question,
a question is not answered before it is raised, and an answer comes exactly
with its answering Scene.

Core also places the analysis on the film. It measures each Scene's share of
the screenplay in standard script layout (about 55 lines a page, a page a
minute, accurate only to within about 20%) and returns
`StoryArcResource.timeline`: Scene, act, beat and question spans in percent,
the open-question counts, and the notes. The notes compare beats with their
usual ranges (Syd Field and Save the Cat, with a one-point tolerance) and point
out long stretches where the story line holds, where no question is raised or
answered, and where Scenes don't turn. Core returns numbers and ids; Studio
owns every sentence and draws only what Core places.

Scenes added after the analysis are drawn as not analysed and the story line
holds through them. Questions on removed Scenes are left out and counted in a
note.

The analysis treats question, value, reason and conflict text as opaque
(ADR 0041): Core never reads it for meaning.

## Consequences

- Migration 0104 clears every saved analysis and moves the project store to
  generation 84. Old analyses can't be converted: the new marks are judgments
  only the analyst can make. Local Projects keep a copy in the pre-migration
  backup; Renku Cloud relies on Durable Object point-in-time restore.
- An older analyst skill fails validation against the new Core with clear
  issues and writes nothing. The plugin release that carries the new skill is
  cut as a required release, so Renku Cloud tells older plugins to update.
- Character Arcs are unchanged.
