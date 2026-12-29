import { readFileSync } from 'node:fs';
import { bankTopicCount } from './math-question-bank.mjs';
import { supportsMathPractice } from './math-practice.mjs';

const curriculum = JSON.parse(readFileSync(new URL('../vendor/cn-math-taxonomy/curriculum.json', import.meta.url), 'utf8'));

// Curriculum edges describe learning relationships, never evidence of mastery.
export function buildLearningMap(memory) {
  const records = new Map(memory.topics.filter(t => t.topicId && t.subject === '数学').map(t => [t.topicId, t]));
  return {
    source: { name: 'cn-math-taxonomy', url: curriculum.source, version: curriculum.commit, license: curriculum.license, reviewStatus: curriculum.reviewStatus },
    updatedAt: memory.updatedAt,
    subjects: [{ id: 'math', name: '数学', available: true }, ...['语文', '英语', '科学', '生物', '化学', '道法', '物理', '历史', '地理'].map(name => ({ id: name, name, available: false }))],
    topics: curriculum.topics.map(t => {
      const record = records.get(t.id);
      return {
        id: t.id, name: t.name, subject: 'math', grade: t.grade, semester: t.semester,
        chapter: t.chapter, domain: t.domain, description: t.description, criteria: t.mastery_criteria || [],
        practiceAvailable: supportsMathPractice(t.id) || bankTopicCount(t.id) > 0,
        learning: record ? {
          status: record.status, explanation: record.explanation, independentQuestions: record.independentQuestions,
          independentDays: record.independentDays, totalAttempts: record.totalAttempts, lastAt: record.lastAt,
          nextReviewAt: record.nextReviewAt, progress: record.progress.note,
          evidence: record.recentAttempts.map(a => ({ at: a.at, correct: a.correct, support: a.support })),
        } : { status: '尚未验证', explanation: '还没有这个知识点的作答记录。未测试不代表不会。', evidence: [] },
      };
    }),
    dependencies: curriculum.dependencies,
  };
}
