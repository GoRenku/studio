// Author through the genuine source SDK so fixtures contain usable domain documents.
export async function authorDocuments(service, input, idGenerator, scenes, cast, location, generation) {
  const sceneIds = scenes.map(({ id }) => id);
  // Generation 84 (ADR 0147) replaced criterion scores with a story line, Scene turns and audience questions.
  const turns = generation >= 84;
  const scoreByCriterion = { stakes: 80, dramaticEnergy: 75, characterAgency: 90 };
  const critique = (sceneId) => ({ synopsis: "Opaque Ω ' 雪",
    critique: { summary: 'Synthetic saved analysis.', evidence: [{ sceneId, text: 'Synthetic authored evidence Ω.' }],
      suggestions: ['Synthetic authored suggestion.'] } });
  const scored = (sceneId) => ({ ...critique(sceneId), ...(turns ? {} : { scoreByCriterion }) });
  const turned = (sceneId) => ({ ...scored(sceneId), ...(turns ? { storyLineLevel: 'bad',
    turn: { valueAtStake: "Opaque Ω ' 雪", before: 'positive', after: 'negative', reason: 'Synthetic turn reason.' } } : {}) });
  await service.writeScreenplayAnalysis({ ...input, idGenerator: idGenerator(), analysis: {
    structureModel: 'threeAct', title: 'Saved Analysis Ω', summary: 'Synthetic analysis retained across upgrades.',
    ...(turns ? {
      storyLine: { castMemberId: cast, centralValue: "Opaque Ω ' 雪", startLevel: 'good',
        levelNames: { good: 'Synthetic good', bad: 'Synthetic bad', worse: 'Synthetic worse', worst: 'Synthetic worst' } },
      audienceQuestions: [{ key: 'saved-question', question: "Opaque Ω ' 雪?", isMain: true, raisedInSceneId: sceneIds[0],
        answeredInSceneId: sceneIds[2], answer: 'Synthetic answer.' }],
    } : { criteria: Object.keys(scoreByCriterion).map((key) => ({ key, label: key, description: 'Synthetic criterion description.' })) }),
    actSegments: ['actOne', 'actTwo', 'actThree'].map((role, index) => ({ role, title: `Saved Act ${index + 1}`,
      sceneIds: [sceneIds[index]], ...scored(sceneIds[index]) })),
    keyBeats: ['hook', 'incitingIncident', 'firstPlotPoint', 'firstPinchPoint', 'midpoint', 'secondPinchPoint', 'secondPlotPoint', 'climax', 'resolution']
      .map((key, index) => { const sceneId = sceneIds[Math.floor(index / 3)]; return { key, label: key, sceneId, ...scored(sceneId) }; }),
    sceneAnalyses: sceneIds.map((sceneId) => ({ sceneId, ...turned(sceneId) })), suggestedScenes: [],
  } });
  await service.createSceneBeatsRevision({ ...input, idGenerator: idGenerator(), document: {
    sceneId: scenes[0].id, beats: [{ title: 'Saved Beat Ω', description: "Opaque ' 雪",
      narrativeDevelopment: 'Synthetic saved development.', narrativePurpose: 'Synthetic saved purpose.',
      castMemberIds: [cast], locationIds: [location], propIds: [],
      screenplayBlockIds: JSON.parse(scenes[0].blocks_json).map(({ id }) => id) }],
  } });
}
