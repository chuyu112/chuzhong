import { filterMapTopics, localKnowledgeGraph, mapStatusTone } from './learning-map-model.js';

export function setupLearningMap({ root, api, onAsk, agentName }) {
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; };
  const button = (text, action, className = '') => { const b = el('button', className, text); b.type = 'button'; b.onclick = action; return b; };
  const select = (label, items) => { const box = el('label', 'lm-field', label), s = el('select'); s.setAttribute('aria-label', label); items.forEach(([v, t]) => s.add(new Option(t, v))); box.append(s); return { box, input: s }; };
  const badge = status => el('span', `lm-badge lm-${mapStatusTone(status)}`, status);
  const gradeName = n => ({ 1: '一', 2: '二', 3: '三', 4: '四', 5: '五', 6: '六', 7: '七', 8: '八', 9: '九' })[n] + '年级';
  let data, selected, subject = 'math', depth = 2, zoom = 1, request = 0, filters = { grade: '', query: '', status: '' };
  let list, graph, detail, counter, subjects, scope, tools, feedback;
  const shell = () => {
    root.replaceChildren();
    const head = el('div', 'lm-heading'), title = el('div');
    title.append(el('p', 'lm-eyebrow', '把知识连起来'), el('h1', '', '我的学习地图'), el('p', 'lm-subtitle', '看看学过的，也找到下一小步。'));
    head.append(title, button('刷新记录', refresh, 'secondary')); root.append(head);
    subjects = el('div', 'lm-subjects'); subjects.setAttribute('aria-label', '学科'); root.append(subjects);
    scope = el('p', 'lm-scope'); feedback = el('p', 'lm-feedback'); feedback.setAttribute('role', 'status'); root.append(scope, feedback);
    const layout = el('div', 'lm-layout'), side = el('aside', 'lm-side');
    const search = el('input'); search.type = 'search'; search.placeholder = '搜索知识点或章节'; search.setAttribute('aria-label', '搜索知识点或章节'); search.value = filters.query;
    search.oninput = () => { filters.query = search.value; renderList(); };
    const grade = select('年级', [['', '四至九年级'], ...[4,5,6,7,8,9].map(n => [String(n), gradeName(n)])]); grade.input.value = filters.grade;
    grade.input.onchange = () => { filters.grade = grade.input.value; renderList(); };
    const status = select('学习记录', [['', '全部状态'], ...['尚未验证', '证据不足', '待验证', '需要巩固', '初步掌握', '稳定强项', '等待复测', '继续观察'].map(s => [s,s])]); status.input.value = filters.status;
    status.input.onchange = () => { filters.status = status.input.value; renderList(); };
    const filterRow = el('div', 'lm-filters'); filterRow.append(grade.box, status.box);
    counter = el('p', 'lm-counter'); counter.setAttribute('aria-live', 'polite'); list = el('div', 'lm-list');
    side.append(search, filterRow, counter, list);
    const center = el('div', 'lm-center'); tools = el('div', 'lm-tools');
    const layers = select('前置层数', [['1','1 层'],['2','2 层'],['3','3 层']]); layers.input.value = String(depth);
    layers.input.onchange = () => { depth = Number(layers.input.value); renderGraph(); };
    const zoomBar = el('div', 'lm-zoom');
    for (const [text, label, change] of [['−','缩小图谱',-.15], ['＋','放大图谱',.15], ['复位','恢复图谱大小',0]]) {
      const b = button(text, () => { zoom = change ? Math.min(1.6, Math.max(.6, zoom + change)) : 1; renderGraph(); }); b.setAttribute('aria-label', label); zoomBar.append(b);
    }
    tools.append(layers.box, zoomBar); graph = el('div', 'lm-graph'); graph.tabIndex = 0; graph.setAttribute('aria-label', '知识关系图，可滚动并用方向键移动');
    const legend = el('div', 'lm-legend');
    ['尚未验证', '待验证', '需要巩固', '初步掌握', '稳定强项', '等待复测'].forEach(s => legend.append(badge(s)));
    center.append(tools, graph, legend, el('p', 'lm-graph-note', '箭头从基础指向后续知识；实线为重要基础，虚线为辅助基础。点击节点继续探索。'));
    detail = el('aside', 'lm-detail'); detail.setAttribute('aria-label', '知识点详情'); layout.append(side, center, detail); root.append(layout);
    const credits = el('details', 'lm-credits'); credits.append(el('summary', '', '资料来源与使用说明'));
    const sourceLink = el('a', '', 'cn-math-taxonomy'); sourceLink.href = 'https://github.com/xiaoyang111222/cn-math-taxonomy'; sourceLink.target = '_blank'; sourceLink.rel = 'noopener noreferrer';
    const credit = el('p'); credit.append('知识分类参考 ', sourceLink, '，采用 CC BY-NC 4.0。当前资料为待教研审核的研发版本，关系仅供教学定位，不代表能力结论。商业使用需另行取得授权或替换。');
    credits.append(credit); root.append(credits);
  };
  function choose(id) { selected = id; renderList(); renderGraph(); renderDetail(); }
  function renderList() {
    list.replaceChildren();
    if(!data)return;
    if (subject !== 'math') { counter.textContent = '该学科地图正在建设'; return; }
    const rows = filterMapTopics(data.topics, filters); counter.textContent = `${rows.length} 个知识点`;
    if (!rows.length) { list.append(el('p', 'lm-empty', '没有符合条件的知识点，试试换个关键词或筛选。')); return; }
    const chapters = new Map(); rows.forEach(t => { const key = `${gradeName(t.grade)} · ${t.chapter}`; if (!chapters.has(key)) chapters.set(key, []); chapters.get(key).push(t); });
    for (const [label, topics] of chapters) {
      const group = el('details', 'lm-chapter'); group.open = !!filters.query || topics.some(t => t.id === selected);
      group.append(el('summary', '', `${label} · ${topics.length}`));
      topics.forEach(t => { const b = button('', () => choose(t.id), 'lm-topic' + (t.id === selected ? ' is-selected' : '')); b.setAttribute('aria-pressed', String(t.id === selected)); b.append(el('span', '', t.name), badge(t.learning.status)); group.append(b); }); list.append(group);
    }
  }
  const svgNode = (name, attrs, text) => { const n = document.createElementNS('http://www.w3.org/2000/svg', name); Object.entries(attrs || {}).forEach(([k,v]) => n.setAttribute(k,String(v))); if(text !== undefined)n.textContent=text; return n; };
  function renderGraph() {
    const hadGraphFocus=graph.contains(document.activeElement)&&document.activeElement!==graph;
    graph.replaceChildren(); if(!data)return; tools.hidden = subject !== 'math';
    if(subject !== 'math') { graph.append(el('div','lm-empty','这门学科的学习地图还在整理。现在可以回到聊天，继续提问。')); return; }
    const local = localKnowledgeGraph(data.topics, data.dependencies, selected, depth);
    if(!local.nodes.length) { graph.append(el('div','lm-empty','从左侧选一个知识点，看看它和哪些知识相连。')); return; }
    const levels = [...new Set(local.nodes.map(n=>n.level))].sort((a,b)=>a-b), columns = levels.map(level => local.nodes.filter(n=>n.level===level));
    const height = Math.max(360, Math.max(...columns.map(c=>c.length))*116+70), width = levels.length*246+36, positions = new Map();
    const svg = svgNode('svg', { viewBox:`0 0 ${width} ${height}`, width:width*zoom, height:height*zoom, role:'group', 'aria-label':'当前知识点的前置与后续关系' });
    const defs = svgNode('defs'), marker = svgNode('marker', {id:'lm-arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto-start-reverse'});
    marker.append(svgNode('path',{d:'M 0 0 L 10 5 L 0 10 z',class:'lm-arrow'})); defs.append(marker); svg.append(defs);
    columns.forEach((nodes,col) => { svg.append(svgNode('text',{x:col*246+130,y:30,'text-anchor':'middle',class:'lm-column-title'}, levels[col]===0?'正在探索':levels[col]>0?'接下来会用到':`前置基础 · ${-levels[col]} 层`)); nodes.forEach((t,i)=>positions.set(t.id,{x:col*246+24,y:55+(height-70-nodes.length*108)/2+i*108})); });
    for(const edge of local.edges) { const a=positions.get(edge.prerequisiteId), b=positions.get(edge.topicId), start=a.x+206, end=b.x; const path=svgNode('path',{d:`M ${start} ${a.y+42} C ${(start+end)/2} ${a.y+42}, ${(start+end)/2} ${b.y+42}, ${end} ${b.y+42}`,class:`lm-edge ${edge.strength==='soft'?'is-soft':''}`,'marker-end':'url(#lm-arrow)'}); path.append(svgNode('title',{},edge.reason||'知识关联')); svg.append(path); }
    local.nodes.forEach(t=>{ const p=positions.get(t.id), g=svgNode('g',{transform:`translate(${p.x},${p.y})`,class:`lm-node lm-${mapStatusTone(t.learning.status)} ${t.id===selected?'is-current':''}`,role:'button',tabindex:0,'data-topic-id':t.id,'aria-label':`${t.name}，${t.learning.status}`,'aria-pressed':String(t.id===selected)});
      g.append(svgNode('rect',{width:206,height:84,rx:14}),svgNode('title',{},`${t.name} · ${gradeName(t.grade)} · ${t.learning.status}`));
      const chars=Array.from(t.name), lines=[chars.slice(0,13).join(''),chars.slice(13,25).join('')+(chars.length>25?'…':'')].filter(Boolean);
      lines.forEach((line,i)=>g.append(svgNode('text',{x:14,y:25+i*20,class:'lm-node-name'},line)));
      g.append(svgNode('text',{x:14,y:71,class:'lm-node-status'},`${gradeName(t.grade)} · ${t.learning.status}`)); g.onclick=()=>choose(t.id); g.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(t.id);}}; svg.append(g);
    }); graph.append(svg);
    if(local.omitted)graph.append(el('p','lm-graph-note',`关联较多，已收起 ${local.omitted} 个分支；右侧可查看直接关联的全部知识点。`));
    const focusPosition=positions.get(selected);
    graph.scrollLeft=Math.max(0,(focusPosition.x+103)*zoom-graph.clientWidth/2);
    graph.scrollTop=Math.max(0,(focusPosition.y+42)*zoom-graph.clientHeight/2);
    if(hadGraphFocus)svg.querySelector('[data-topic-id="'+selected+'"]')?.focus({preventScroll:true});
  }
  function renderDetail() {
    detail.replaceChildren();
    if(!data)return;
    if(subject!=='math') { detail.append(el('h2','',`${subject}学习地图`),el('p','','将按小学四至六年级和初中各年级逐步建设。小学相关内容按科学课程组织。')); detail.append(button(`问问${agentName()}`,()=>onAsk(''),'primary')); return; }
    const t=data.topics.find(t=>t.id===selected); if(!t){detail.append(el('p','lm-empty','选中知识点后，这里显示说明、学习记录和下一步。'));return;}
    detail.append(el('p','lm-eyebrow',`${gradeName(t.grade)}${t.semester||''} · ${t.domain}`),el('h2','',t.name),badge(t.learning.status),el('p','',t.description));
    const actions=el('div','lm-actions');
    actions.append(button(`让${agentName()}讲讲`,()=>onAsk(`我想理解数学知识点“${t.name}”（${gradeName(t.grade)}）。请先讲清楚思路和一个例子，再让我试一步。`),'primary'));
    if(t.practiceAvailable) actions.append(button('练一道试试',()=>onAsk(`请围绕数学知识点“${t.name}”（${gradeName(t.grade)}）选一道适合我的练习，让我先独立试试，暂时不要给提示和答案。`),'secondary'));
    detail.append(actions,el('h3','','学会后，我能做到'));
    const criteria=el('ul');t.criteria.forEach(c=>criteria.append(el('li','',c)));detail.append(criteria,el('h3','','我的学习依据'),el('p','',t.learning.explanation));
    if(t.learning.lastAt)detail.append(el('p','lm-meta',`最近作答：${new Date(t.learning.lastAt).toLocaleDateString('zh-CN')}`));
    if(t.learning.evidence.length){const history=el('details');history.append(el('summary','','查看最近作答'));const rows=el('ul');t.learning.evidence.forEach(a=>rows.append(el('li','',`${new Date(a.at).toLocaleDateString('zh-CN')} · ${a.correct?'答对':'待调整'} · ${{none:'独立作答',hint:'提示后作答',solution:'看过解答',unknown:'提示情况未记录'}[a.support]||'提示情况未记录'}`)));history.append(rows);detail.append(history);}
    const relate=(title,edges,key)=>{detail.append(el('h3','',title));if(!edges.length){detail.append(el('p','lm-meta','暂未收录关联。'));return;}edges.forEach(e=>{const other=data.topics.find(n=>n.id===e[key]);if(!other)return;const b=button('',()=>choose(other.id),'lm-relation');b.append(el('strong','',other.name),el('small','',e.strength==='soft'?'辅助基础':'重要基础'));if(e.reason)b.append(el('span','',e.reason));detail.append(b);});};
    relate('可以先看看',data.dependencies.filter(e=>e.topicId===t.id),'prerequisiteId');relate('接下来会用到',data.dependencies.filter(e=>e.prerequisiteId===t.id),'topicId');
  }
  function render() {
    subjects.replaceChildren(); data.subjects.forEach(s=>{const b=button(s.name+(!s.available?' · 建设中':''),()=>{subject=s.id;render();},'lm-subject'+(subject===s.id?' is-selected':''));b.setAttribute('aria-pressed',String(subject===s.id));subjects.append(b);});
    scope.textContent=subject==='math'?'小学四至六年级 · 初中一至三年级｜关联图可回溯更早的数学基础。':'学科入口已预留，当前尚未接入这门学科的知识图谱与诊断。';
    if(subject==='math'&&!selected)selected=data.topics.find(t=>t.grade===9&&t.name.includes('二次函数'))?.id||data.topics.find(t=>t.grade>=4)?.id;
    renderList();renderGraph();renderDetail();
  }
  async function refresh() {
    const ticket=++request; shell(); feedback.textContent='正在读取学习记录…';
    try { const result=await api('/api/learning-map'); if(ticket!==request)return;data=result;feedback.textContent='';render(); }
    catch(error) {if(ticket!==request)return;feedback.textContent='学习地图暂时未能加载，请点击“刷新记录”重试。';}
  }
  return { refresh };
}
