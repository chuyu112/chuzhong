export function filterMapTopics(topics, { grade = '', query = '', status = '' } = {}) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return topics.filter(t => t.grade >= 4 && t.grade <= 9 && (!grade || t.grade === Number(grade)) &&
    (!status || t.learning.status === status) && words.every(w => `${t.name} ${t.chapter} ${t.domain}`.toLowerCase().includes(w)));
}

export function localKnowledgeGraph(topics, dependencies, focusId, depth = 2) {
  const byId = new Map(topics.map(t => [t.id, t]));
  if (!byId.has(focusId)) return { nodes: [], edges: [], omitted: 0 };
  const levels = new Map([[focusId, 0]]), cap = 8;
  let frontier = [focusId], omitted = 0;
  for (let d = 1; d <= Math.max(1, Math.min(3, Number(depth) || 1)); d++) {
    const candidates = [...new Set(dependencies.filter(e => frontier.includes(e.topicId)).map(e => e.prerequisiteId))].filter(id => byId.has(id) && !levels.has(id));
    frontier = candidates.slice(0, cap); omitted += Math.max(0, candidates.length - cap);
    frontier.forEach(id => levels.set(id, -d));
  }
  const next = [...new Set(dependencies.filter(e => e.prerequisiteId === focusId).map(e => e.topicId))].filter(id => byId.has(id) && !levels.has(id));
  next.slice(0, cap).forEach(id => levels.set(id, 1)); omitted += Math.max(0, next.length - cap);
  return {
    nodes: [...levels].map(([id, level]) => ({ ...byId.get(id), level })),
    edges: dependencies.filter(e => levels.has(e.topicId) && levels.has(e.prerequisiteId)), omitted,
  };
}

export function mapStatusTone(status) {
  return ({ '稳定强项': 'strong', '初步掌握': 'growing', '需要巩固': 'practice', '等待复测': 'review', '待验证': 'observe', '继续观察': 'observe' })[status] || 'unknown';
}
