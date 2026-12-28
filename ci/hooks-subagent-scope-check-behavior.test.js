const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process'),helper=require('./test-helper');
console.log('\n[2e] Subagent scope reminder...');
function run(payload){return spawnSync(process.execPath,[path.join(helper.hooksDir,'subagent-scope-check.js')],{input:JSON.stringify(payload),encoding:'utf8'});}
run({session_id:helper.SESSION_ID,tool_name:'Task',hook_event_name:'PreToolUse',tool_input:{}});
const scopeFile=helper.tempFile('.mechanism-test-scope.tmp');fs.writeFileSync(scopeFile,'unexpected change');
const result=run({session_id:helper.SESSION_ID,tool_name:'Task',hook_event_name:'PostToolUse',tool_input:{}});
helper.check('2e. Scope drift is reported without blocking',result.status===0&&result.stderr.includes(path.basename(scopeFile)),`exit=${result.status}, stderr=${result.stderr.slice(0,300)}`);
fs.unlinkSync(scopeFile);

// Three subagents at the same time: each change is reported once, by the next one that ends.
const task=(event)=>run({session_id:helper.SESSION_ID+'_burst',tool_name:'Task',hook_event_name:event,tool_input:{}});
for(let i=0;i<3;i+=1)task('PreToolUse');
const [one,two]=['one','two'].map(name=>helper.tempFile(`.mechanism-test-burst-${name}.tmp`));
const named=(r,file)=>r.stderr.includes(path.basename(file));
fs.writeFileSync(one,'x');const first=task('PostToolUse'),second=task('PostToolUse');
fs.writeFileSync(two,'x');const third=task('PostToolUse');
helper.check('2e. A batch reports every change once and none twice',named(first,one)&&!named(second,one)&&!named(second,two)&&named(third,two)&&!named(third,one),[first,second,third].map(r=>r.stderr.slice(0,200)).join(' | '));
for(const file of [one,two])fs.unlinkSync(file);
helper.finish();
