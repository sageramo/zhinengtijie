/**
 * 问道（v4）：每天从 arXiv 的新文章里挑一篇值得读的。
 *
 * 服务器只给一池公开的论文，不知道是谁在看；挑哪篇完全在本机算：
 *   主题匹配（标题 ×3、摘要 ×1，词频取饱和）+ 你点过「读了 / 以后读 / 不感兴趣」学到的词权重 + 新鲜度，
 *   再用 MMR 去掉互相重复的，留一篇主推、两篇备选。每篇都写明是因为哪几个词被挑出来的。
 */
import { DAY, clamp, recordsOf } from './life-core.js';

/** 方向：选几个就关心几个。cats 是要去 arXiv 哪几栏看，words 是英文关键词。 */
export const FIELDS = [
  { id: 'embodied', name: '具身智能与 VLA', cats: ['cs.RO', 'cs.CV'], words: ['vision-language-action', 'vla', 'embodied', 'manipulation', 'robot foundation model', 'dexterous', 'whole-body', 'humanoid', 'imitation', 'diffusion policy'] },
  { id: 'vision3d', name: '三维视觉', cats: ['cs.CV', 'cs.RO'], words: ['3d', 'gaussian splatting', 'point cloud', 'reconstruction', 'depth', 'slam', 'pose', 'scene understanding', 'nerf', 'occupancy'] },
  { id: 'robotlearning', name: '机器人学习', cats: ['cs.RO', 'cs.LG'], words: ['reinforcement learning', 'sim-to-real', 'world model', 'policy', 'locomotion', 'teleoperation', 'demonstration', 'grasp', 'offline rl', 'generalization'] },
  { id: 'multirobot', name: '多机器人与群体智能', cats: ['cs.MA', 'cs.RO'], words: ['multi-robot', 'multi-agent', 'swarm', 'collective', 'coordination', 'decentralized', 'cooperative', 'consensus', 'formation', 'communication'] },
  { id: 'control', name: '控制与规划', cats: ['eess.SY', 'cs.RO'], words: ['model predictive control', 'mpc', 'motion planning', 'trajectory optimization', 'stability', 'lyapunov', 'safety', 'control barrier', 'optimal control', 'adaptive'] },
  { id: 'networks', name: '复杂网络与传播', cats: ['cs.SI', 'physics.soc-ph'], words: ['network', 'spreading', 'diffusion', 'cascade', 'community', 'epidemic', 'influence', 'higher-order', 'synchronization', 'opinion'] },
  { id: 'agents', name: '大模型智能体', cats: ['cs.AI', 'cs.CL'], words: ['agent', 'tool use', 'planning', 'reasoning', 'memory', 'alignment', 'benchmark', 'multi-agent', 'retrieval', 'long-horizon'] },
  { id: 'human', name: '人机交互', cats: ['cs.HC'], words: ['human-ai', 'interaction', 'user study', 'interface', 'wellbeing', 'personal informatics', 'visualization', 'accessibility', 'trust'] },
];
export const fieldOf = id => FIELDS.find(field => field.id === id) || null;
/** topics 里存的是方向编号或自己写的英文词。 */
export function wants(topics) {
  const fields = topics.map(fieldOf).filter(Boolean);
  const own = topics.filter(topic => !fieldOf(topic)).map(topic => topic.toLowerCase());
  const tally = new Map(); for (const field of fields) field.cats.forEach((cat, i) => tally.set(cat, (tally.get(cat) || 0) + 2 - i));
  const cats = [...tally].sort((a, b) => b[1] - a[1]).map(([cat]) => cat).slice(0, 4);
  const words = new Map(); for (const field of fields) for (const word of field.words) words.set(word, Math.max(words.get(word) || 0, 1)); for (const word of own) words.set(word, 1.8);
  return { cats: cats.length ? cats : own.length ? ['cs.AI', 'cs.LG', 'cs.RO', 'cs.CV'] : [], words };
}

const STOP = new Set('a an the of for and or in on to with from by via at is are be as we our using use based towards toward through into its can how what when that this new approach method methods learning model models'.split(' '));
export const tokens = text => [...new Set(String(text || '').toLowerCase().replace(/[^a-z0-9\- ]+/g, ' ').split(/\s+/).filter(word => word.length > 2 && !STOP.has(word)))];
const count = (text, word) => { const pattern = new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|es)?(?=$|[^a-z0-9])`, 'g'); return (text.match(pattern) || []).length; };
const LIKE = { read: 1, later: 0.6, skip: -1 };
/** 从反馈里学词的偏好：对数几率，加平滑，再按证据多少收缩，几次点击不会把口味带偏。 */
export function taste(life) {
  const good = new Map(); const bad = new Map(); let goods = 0; let bads = 0;
  for (const record of recordsOf(life, 'read')) {
    const value = LIKE[record.data.verdict] ?? 0; const into = value > 0 ? good : bad;
    if (value > 0) goods += value; else bads -= value;
    for (const word of tokens(record.data.title)) into.set(word, (into.get(word) || 0) + Math.abs(value));
  }
  const out = new Map();
  for (const word of new Set([...good.keys(), ...bad.keys()])) {
    const g = good.get(word) || 0; const b = bad.get(word) || 0;
    out.set(word, (Math.log((g + 0.5) / (goods + 1)) - Math.log((b + 0.5) / (bads + 1))) * ((g + b) / (g + b + 3)));
  }
  return out;
}
export function rank(papers, { life, topics, now = Date.now() }) {
  const { words } = wants(topics); const liked = taste(life);
  const seen = new Set(recordsOf(life, 'read').map(record => record.data.ref).filter(Boolean));
  return papers.filter(paper => paper?.id && !seen.has(paper.id)).map(paper => {
    const title = paper.title.toLowerCase(); const body = (paper.summary || '').toLowerCase(); const why = []; let match = 0;
    for (const [word, weight] of words) { const hits = 3 * count(title, word) + count(body, word); if (hits) { const value = weight * hits / (hits + 2); match += value; why.push({ word, value }); } }
    let learned = 0; for (const word of tokens(paper.title)) learned += liked.get(word) || 0;
    const age = Math.max(0, (now - Date.parse(paper.published)) / DAY) || 0;
    return { ...paper, score: match + clamp(learned, -1.5, 1.5) + 0.8 * Math.exp(-age / 5), why: why.sort((a, b) => b.value - a.value).slice(0, 3).map(item => item.word) };
  }).sort((a, b) => b.score - a.score || (a.id < b.id ? 1 : -1));
}
const overlap = (a, b) => { const [x, y] = [new Set(tokens(a.title)), new Set(tokens(b.title))]; const both = [...x].filter(word => y.has(word)).length; return both / Math.max(1, Math.min(x.size, y.size)); };
/** 主推一篇、备选两篇，彼此不要太像。 */
export function choose(papers, options, n = 3) {
  const pool = rank(papers, options).slice(0, 40); const picked = [];
  while (picked.length < n && pool.length) {
    const top = pool[0].score || 1; let best = 0; let value = -Infinity;
    pool.forEach((paper, i) => { const v = 0.75 * paper.score / Math.abs(top) - 0.25 * Math.max(0, ...picked.map(other => overlap(paper, other))) * 2; if (v > value) { value = v; best = i; } });
    picked.push(pool.splice(best, 1)[0]);
  }
  return picked;
}
/** 摘要的前两句，读之前先知道它在说什么。 */
export const gist = (text, max = 320) => { const clean = String(text || '').replace(/\s+/g, ' ').trim(); const two = clean.match(/^.*?[.!?](?=\s[A-Z]).*?[.!?](?=\s[A-Z]|$)/)?.[0] || clean; return two.length > max ? `${two.slice(0, max).replace(/\s\S*$/, '')}…` : two; };
