import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLearningMap } from '../server/learning-map.mjs';
import { buildStudentMemory } from '../server/memory.mjs';
import { filterMapTopics, localKnowledgeGraph } from '../dist/learning-map-model.js';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('map preserves evidence boundaries and does not infer mastery of prerequisites', () => {
  const empty = buildStudentMemory({ questions: [], attempts: [] });
  const base = buildLearningMap(empty), edge = base.dependencies.find(e => base.topics.find(t=>t.id===e.topicId)?.grade===9);
  const memory = { ...empty, topics: [{ topicId:edge.topicId, subject:'数学', status:'稳定强项', explanation:'真实练习记录', progress:{note:'跨天练习'}, recentAttempts:[], independentQuestions:5, independentDays:3, totalAttempts:5 }] };
  const map = buildLearningMap(memory);
  assert.equal(map.topics.find(t=>t.id===edge.topicId).learning.status,'稳定强项');
  assert.equal(map.topics.find(t=>t.id===edge.prerequisiteId).learning.status,'尚未验证');
  assert.equal(buildLearningMap(empty).topics.find(t=>t.id===edge.topicId).learning.status,'尚未验证');
  assert(!JSON.stringify(map).includes('diagnostic_question'));
  assert.equal(map.subjects.filter(s=>s.available).length,1);
});

test('filters limit catalogue to grades 4–9, while local graph can reach earlier foundations', () => {
  const topic=(id,grade)=>({id,name:id,chapter:'',domain:'',grade,learning:{status:'尚未验证'}});
  const topics=[topic('a',3),topic('b',4),topic('c',7),topic('d',9)];
  const edges=[{topicId:'b',prerequisiteId:'a'},{topicId:'c',prerequisiteId:'b'},{topicId:'d',prerequisiteId:'c'},{topicId:'a',prerequisiteId:'c'}];
  assert.deepEqual(filterMapTopics(topics).map(t=>t.id),['b','c','d']);
  assert.deepEqual(filterMapTopics(topics,{grade:'7',query:'c'}).map(t=>t.id),['c']);
  const graph=localKnowledgeGraph(topics,edges,'c',2);
  assert.equal(graph.nodes.find(t=>t.id==='a').level,-2);
  assert.equal(graph.nodes.find(t=>t.id==='d').level,1);
  assert.equal(new Set(graph.nodes.map(t=>t.id)).size,graph.nodes.length);
  assert.equal(localKnowledgeGraph(topics,edges,'missing').nodes.length,0);
});

test('dense relationships remain bounded without dropping the selected topic', () => {
  const topics=Array.from({length:101},(_,i)=>({id:String(i)}));
  const edges=topics.slice(1).map(t=>({topicId:'0',prerequisiteId:t.id}));
  const graph=localKnowledgeGraph(topics,edges,'0',3);
  assert.equal(graph.nodes.length,9);assert.equal(graph.omitted,92);assert(graph.nodes.some(t=>t.id==='0'));
});

test('learning map API requires login and uses the requesting account records', {timeout:20000}, async () => {
  const dir=await mkdtemp(join(tmpdir(),'xiaozhi-map-')),root=fileURLToPath(new URL('..',import.meta.url));
  const child=spawn(process.execPath,['server/index.mjs'],{cwd:root,env:{...process.env,EDU_DATA_DIR:dir,CUIYI_SOURCE_DIR:dir,EDU_HOST:'127.0.0.1',EDU_PORT:'0',EDU_ADMIN_PHONE:'',EDU_ADMIN_INITIAL_PASSWORD:'',EDU_COOKIE_SECURE:'false',FLOVA_IMAGE_PROJECT_ID:'',LIBTV_VIDEO_ENABLED:'false'},stdio:['ignore','pipe','pipe']});
  try {
    const base=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('startup timeout')),10000);child.once('exit',()=>{clearTimeout(timer);reject(new Error('server exited before listening'));});child.stdout.on('data',chunk=>{const match=String(chunk).match(/http:\/\/127.0.0.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});});
    assert.equal((await fetch(base+'/api/learning-map')).status,401);
    const signIn=async phone=>{const response=await fetch(base+'/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({phone,password:'MapTestOnly2026'})});assert.equal(response.status,201);return {cookie:response.headers.get('set-cookie').split(';')[0],user:(await response.json()).user};};
    const accountA=await signIn('13900000101'),accountB=await signIn('13900000102');
    const cookieA=accountA.cookie,cookieB=accountB.cookie;
    const database=new DatabaseSync(join(dir,'education.sqlite'));
    database.prepare('UPDATE documents SET body=? WHERE id=?').run(JSON.stringify({questions:[],attempts:[],observations:[{topicId:'cnm_221',subject:'数学',topic:'配方法',skill:'配方法',at:new Date().toISOString()}]}),'u:'+accountA.user.id+':learning');
    // Newly registered users are initialized on their first protected data request.
    database.prepare('INSERT OR IGNORE INTO documents(id,body) VALUES(?,?)').run('u:'+accountA.user.id+':learning',JSON.stringify({questions:[],attempts:[],observations:[{topicId:'cnm_221',subject:'数学',topic:'配方法',skill:'配方法',at:new Date().toISOString()}]}));database.close();
    const a=await (await fetch(base+'/api/learning-map',{headers:{cookie:cookieA}})).json();
    const b=await (await fetch(base+'/api/learning-map',{headers:{cookie:cookieB}})).json();
    assert.equal(a.topics.length,557);assert.equal(b.topics.length,557);
    assert.equal(a.topics.find(t=>t.id==='cnm_221').learning.status,'待验证');
    assert(b.topics.every(t=>t.learning.status==='尚未验证'));
    // A query parameter may never select another student's records.
    const spoof=await (await fetch(base+'/api/learning-map?userId='+accountA.user.id,{headers:{cookie:cookieB}})).json();
    assert.deepEqual(spoof.topics,b.topics);
    const page=await (await fetch(base)).text();assert(page.includes('desktop-map-entry'));assert(page.includes('page active chat-home'));
  } finally { child.kill('SIGTERM');await new Promise(resolve=>child.exitCode!==null?resolve():child.once('exit',resolve));await rm(dir,{recursive:true,force:true}); }
});
