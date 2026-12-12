/**
 * 研墨输入的前置整理（第一阶段稳定性修复，2026-12-12）。纯函数，网页与小程序共用。
 *
 * Codex 实测：在研墨里说「明天下午三点到四点在图书馆开摄影社例会。明晚八点前提交摄影作业。」只得到一条「明提交摄影作业」。
 * 根因有三：
 * 1. 前端没填参照日期时传 reference_date: null，后端规则按“转发通知”处理，拒绝换算「明天」——但这是用户自己说的话，
 *    「明天」就是相对今天；
 * 2. 两句混在一起交给规则提取时，「明晚」被拆坏，标题残留「明」、截止丢失（单句各自提取都正确）；
 * 3. 后端的警告原样显示，含 reference_date 等字段名。
 * 这里把“自己说的话”和“转发的通知”分开：自己说的话按今天换算、按句拆开逐句提取再合并；转发的通知保持原样，
 * 缺参照日时给出「按今天算」「选择通知日期」两个快捷入口。
 */

const NOTICE_MARKERS = /【|】|通知|各位|同学们|全体|特此|附件|报名方式|联系人|主办|承办|〔|（盖章）|^\s*[一二三四五六七八九十]+、/m;

/** 'spoken'：研墨里自己说的一两句话；'notice'：粘贴 / 转发的通知。 */
export function inputKind(text) {
  const value = String(text || '').trim();
  if (!value) return 'spoken';
  if (NOTICE_MARKERS.test(value)) return 'notice';
  if ([...value].length > 160) return 'notice';
  if ((value.match(/\n/g) || []).length >= 3) return 'notice';
  return 'spoken';
}

/** 北京时间的今天，YYYY-MM-DD。 */
export function beijingToday(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}

/**
 * 发给提取接口的参照日期：用户选了就用用户选的；自己说的话默认按今天；转发的通知不替用户猜（返回 null，
 * 由后端提示，前端再给「按今天算」「选择通知日期」）。basis 说明依据，界面上要让用户看得见。
 */
export function referenceFor(text, chosen, now = Date.now()) {
  if (chosen) return { date: chosen, basis: 'chosen' };
  if (inputKind(text) === 'spoken') return { date: beijingToday(now), basis: 'today' };
  return { date: null, basis: 'none' };
}

/** 自己说的话按句拆开（句号、问号、叹号、分号、换行）；只有一句或是通知时原样返回。 */
export function splitSpoken(text) {
  const value = String(text || '').trim();
  if (inputKind(value) !== 'spoken') return [value];
  const parts = value.replace(/([。！？!?；;])/g, '$1\n').split(/\n+/).map(part => part.trim().replace(/^[，,、\s]+/, '')).filter(part => part.replace(/[。！？!?；;，,\s]/g, '').length >= 2);
  return parts.length >= 2 ? parts : [value];
}

const RELATIVE_WORD = /今天|明天|后天|大后天|今晚|明晚|明早|明天上午|下周|本周|这周|周[一二三四五六日天]|星期/;

/** 后端警告里有字段名或内部术语的，换成人话；其余原样（已是中文提示）。 */
export function friendlyWarning(warning) {
  const text = String(warning || '');
  if (/相对日期基于用户指定参照日/.test(text)) return ''; // 参照日已在界面上写明（按今天 / 你选的日期），不再重复
  if (/reference_date|参照日/.test(text) && /相对日期|缺少|未采纳/.test(text)) {
    const word = (text.match(/「([^」]+)」/) || [])[1];
    return `「${word || '明天'}」要按哪一天算？可以按今天算，也可以选这条通知发出的日期。`;
  }
  if (/additionalProperties|schema|\bnull\b|Traceback|[A-Za-z_]+_at\b|[a-z]+_[a-z_]+/.test(text)) return '有一处信息没能自动读出，已保留原文，可以在笔墨里补上。';
  return text;
}

/** 这批警告里是否在等一个参照日期（据此显示「按今天算」「选择通知日期」）。 */
export function needsReferenceDate(warnings = []) {
  return warnings.some(w => /reference_date|参照日/.test(String(w)) && /相对日期|缺少|未采纳/.test(String(w)));
}

/** 提交失败的原因，换成能读懂、能行动的话；不把接口字段名、HTTP 细节或堆栈露给用户。 */
export function friendlyError(error) {
  const message = String(error?.message || error || '');
  if (!message) return '这次没处理完，输入内容仍在，可以再发一次。';
  if (/reference_date|参照日/.test(message)) return '这条里的「明天」「下周」等要按哪一天算还不清楚：可以按今天算，或选择通知日期后再发。';
  if (/additionalProperties|schema|must (?:be|have|NOT)|is not valid|JSON|Traceback|Unexpected token|undefined|null/.test(message)) return '服务这次返回的结果没能读懂，输入内容仍在，可以再发一次；多次失败请换成「默认」模式。';
  return message;
}

/**
 * 逐句提取的结果合并成一次导入：同一个来源（整段原话），事项各自保留；某句什么也没识别出，就放进 unrecognized，
 * 让界面保留原句并给出补写入口，不静默丢掉。
 */
export function mergeExtractions(text, pieces) {
  const first = pieces.find(piece => piece.result?.source)?.result.source;
  const source = first ? { ...first, text } : null;
  const retag = item => source ? ({ ...item, source_id: source.id, evidence: (item.evidence || []).map(entry => ({ ...entry, source_id: source.id })) }) : item;
  const tasks = [];
  const events = [];
  const warnings = [];
  const unrecognized = [];
  for (const { part, result } of pieces) {
    const found = (result?.tasks?.length || 0) + (result?.events?.length || 0);
    if (!found) { unrecognized.push(part); continue; }
    tasks.push(...result.tasks.map(retag));
    events.push(...result.events.map(retag));
    for (const warning of result.warnings || []) if (!warnings.includes(warning)) warnings.push(warning);
  }
  return { source, tasks, events, warnings, unrecognized, mode: pieces[0]?.result?.mode || 'rules' };
}

/**
 * 规则提取偶尔把相对日期拆坏，标题前残留一个「明 / 今 / 后」（如「明提交摄影作业」）。只在导入时清理，
 * 用户亲手改过的标题不经过这里，因此不会被覆盖。
 */
export function cleanImportedTitle(title) {
  const value = String(title || '').trim();
  // 只在残字后面紧跟一个动作时才清：「明提交摄影作业」→「提交摄影作业」；「明德楼值班」「今晨跑步」不动。
  const cleaned = value.replace(/^(?:明|今|后|昨)(?=(?:提交|上交|交|写|做|完成|去|开会|参加|准备|复习|预习|打卡|报名|填|买|取|还|看|读|背|练|整理|发|回复|联系))/, '').replace(/^(?:晚上|早上|上午|下午|中午)?(?:\d{1,2}|[一二三四五六七八九十]{1,3})点(?:半|\d{1,2}分?)?(?:前|之前|以前)/, '').trim();
  return cleaned.length >= 2 ? cleaned : value;
}

export function hasRelativeWord(text) {
  return RELATIVE_WORD.test(String(text || ''));
}
