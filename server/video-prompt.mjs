import { validateVideoBrief, validateEnglishReview, englishWords, scheduleEnglishDraft } from './video-brief.mjs';
export { validateVideoBrief, validateEnglishReview, englishWords } from './video-brief.mjs';
import { loadXiaozhiVideoSkill } from './video-skill.mjs';
import { parseVideoCommand } from './video-command.mjs';

export const VIDEO_SPEC = Object.freeze({ duration: 30, resolution: '480p', ratio: '16:9' });
export const VIDEO_BRIEF_MAX_CHARACTERS = 20000;

// Explicit requests only: asking about a video or a historical topic is not consent to generate one.
export function wantsLearningVideo(text) {
  return Boolean(parseVideoCommand(text));
}

const videoSkill = loadXiaozhiVideoSkill();
export const VIDEO_DIRECTION = videoSkill.direction;
export const ENGLISH_VIDEO_DIRECTION = videoSkill.englishDirection;
export const VIDEO_PROMPT_POLICY = videoSkill.instructions;
export const VIDEO_SKILL_INFO = Object.freeze({ name: videoSkill.name, sha256: videoSkill.sha256 });

export function inspectVideoBrief(raw, { scheduleDraft = false } = {}) {
  const source = String(raw).trim();
  const matches = [...source.matchAll(/<learning-video>([\s\S]*?)<\/learning-video>/gi)];
  let payload = matches.length === 1 ? matches[0][1] : null;
  // Only the private planning draft may normalize a single bare/fenced JSON
  // response. Never extract arbitrary braces from prose, accept two candidates,
  // repair incomplete tags, or weaken validation of stored/submitted scripts.
  if (!matches.length && scheduleDraft && !/<\/?learning-video\b/i.test(source)) {
    const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(source);
    const candidate = (fenced ? fenced[1] : source).trim();
    if (candidate.startsWith('{') && candidate.endsWith('}')) payload = candidate;
  }
  if (payload == null || matches.length > 1) return { brief: null, issue: '需要且只允许一个完整的learning-video标记' };
  if (payload.length > VIDEO_BRIEF_MAX_CHARACTERS) return { brief: null, issue: `完整视频脚本最多${VIDEO_BRIEF_MAX_CHARACTERS}字` };
  let value;
  try { value = JSON.parse(payload); } catch { return { brief: null, issue: 'learning-video内部不是合法JSON' }; }
  try { return { brief: validateVideoBrief(scheduleDraft ? scheduleEnglishDraft(value) : value), issue: '' }; }
  catch (error) { return { brief: null, issue: error.message }; }
}

export function extractVideoBrief(raw) {
  return { brief: inspectVideoBrief(raw).brief, text: String(raw).replace(/<learning-video>[\s\S]*?(?:<\/learning-video>|$)/gi, '').trim() };
}

export function buildVideoPrompt(input) {
  const brief = validateVideoBrief(input);
  if (brief.mode === 'english_roleplay') return buildEnglishPrompt(brief);
  const prompt = [
    VIDEO_DIRECTION,
    `【本片主题】${brief.title}\n【学习目标】${brief.goal}\n【必须准确的事实】\n${brief.facts.map(f => '- ' + f).join('\n')}\n【人物与场景统一设定】${brief.continuity}`,
    ...brief.scenes.map((s, i) => {
      const offset = brief.scenes.slice(0, i).reduce((sum, scene) => sum + scene.seconds, 0);
      return `【${offset}—${offset + s.seconds}秒】\n本段要说明：${s.purpose}\n起始状态：${s.start}\n动作与变化：${s.visual}\n摄影：${s.camera}\n结束与衔接：${s.end}\n环境声：${s.sound}\n画外旁白（逐字使用）：“${s.narration}”`;
    }),
    '仅生成这一条完整短片，不添加新事件、对白、结论或版本。人物场景按设定连续，时间顺序清楚。真人实拍电影质感，全程无字幕和任何画面文字。',
  ].join('\n\n');
  if (prompt.length > 3000) throw new Error('视频提示词超过Wan 3.0长度限制');
  return prompt;
}

function buildEnglishPrompt(brief) {
  if (brief.teachingVersion === 3) {
    let offset = 0;
    const prompt = [
      '30秒480p、16:9真人电影质感，两位英语母语外国成年人自然交流，标准美式发音。先正常语速完整演一遍双人对话，再稍慢讲清要点，把关键句或短语再说一次；内容短用不同的新例子扩展，不重复整段对话、不用拖音或长空白凑时长。',
      '正常台词约150—170词/分钟，有clear标记才略微清楚地读，约145词/分钟；绝不夸张慢放或拉长单词。口型与台词同步，未说话者倾听，无中文配音、第三人旁白或背景人声。',
      '按下列顺序逐字说出台词；干净画面，不生成字幕文字。底部25%供后期中英字幕；服务器会按实际音轨对齐。保持人物服装、音色、道具及站位连续，无动漫、卡通或赛璐璐。',
      `主题：${brief.title}\n目标：${brief.goal}\n统一设定：${brief.continuity}`,
      ...brief.cast.map(actor => `${actor.id}：${actor.role}；${actor.appearance}；${actor.voice}`),
      ...brief.scenes.map(scene => {
        const start = offset; offset += scene.seconds;
        return `【${start.toFixed(2)}—${offset.toFixed(2)}秒 ${scene.stage}】${scene.purpose}\n起：${scene.start}\n动作：${scene.visual}\n镜头：${scene.camera}\n收：${scene.end}\n` + scene.dialogue.map(line => `${(start + line.start).toFixed(2)}—${(start + line.end).toFixed(2)}秒 ${line.speaker}（${line.delivery === 'clear' ? '略清晰，不拖音' : '自然语速'}）：“${line.text}”；${line.action}`).join('\n');
      }),
    ].join('\n');
    if (prompt.length > 3000) throw new Error('制作提示词最多3000字，请精简镜头形容，不删关键台词');
    return prompt;
  }
  // Translation, meaning and usage are retained in the saved brief and burned
  // into subtitles by the server. They are not spoken or drawn by the provider.
  const time = seconds => Number(seconds.toFixed(3));
  const prompt = [
    '30秒，480p，16:9，真人实拍。两位英语母语外国成年人，标准美式发音，固定外貌、服装、音色、左右站位和道具；自然光线、真实人体和物理动作，无动漫、卡通或CG塑料感。',
    '先正常语速140—180词/分钟完整对话，再慢速90—110词/分钟原样重演，最后按原顺序逐词读。严格按时间窗发音，停顿放在词间；不拉长元音，不逐音节拖读。口型同步，另一人倾听，不抢话，不增加或省略台词，无中文配音、第三人旁白或配乐。',
    '输出干净画面，底部25%留白，动作居中；不生成文字。服务器后期添加中英双语字幕及逐词中文词义和用法。',
    `主题：${brief.title}\n场景：${brief.continuity}`,
    ...brief.cast.map(actor => `${actor.id}：${actor.role}；${actor.appearance}；${actor.voice}`),
    ...brief.scenes.map((scene, i) => {
      const offset = [0, 6, 15][i];
      return `【${offset}—${offset + scene.seconds}秒】${['正常对话', '慢速原样重演，切回同一情境起点', '逐词，动作对应词义'][i]}\n起：${scene.start}\n动作：${scene.visual}\n镜头：${scene.camera}\n收：${scene.end}\n环境声：${scene.sound}\n` + scene.dialogue.map(line => `${time(offset + line.start)}—${time(offset + line.end)}秒 ${line.speaker}：“${line.text}”；${line.action}`).join('\n');
    }),
  ].join('\n');
  if (prompt.length > 3000) throw new Error(`视频制作提示词有${prompt.length}字，最多3000字；保留逐字台词与动作，把场景、服装和镜头说明改为短句，删除重复修饰`);
  return prompt;
}
