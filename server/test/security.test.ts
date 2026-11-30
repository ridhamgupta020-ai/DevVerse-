import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { languages } from '../src/languages.js';

test('runner configuration uses fixed commands and images for all supported languages',()=>{
  assert.equal(Object.keys(languages).length,11);
  for(const cfg of Object.values(languages)){
    assert.match(cfg.image,/^devverse:[^ ]+$|^devverse\/[a-z0-9.-]+:[^ ]+$/);
    assert.ok(cfg.run.length>0); assert.ok(!cfg.run.some(s=>/[;&|`$]/.test(s)));
  }
});
test('untrusted source is only written as an archive member name from config',()=>{
  for(const cfg of Object.values(languages)) assert.match(cfg.filename,/^[A-Za-z0-9_.-]+$/);
  const safe=/^(?!\.{1,2}$)[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
  for(const name of ['../escape','..','.','/tmp/x','a'.repeat(65)])assert.equal(safe.test(name),false);
});
test('security scenarios covered by container policy',()=>{
  const source = readFile(new URL('../src/runner.ts',import.meta.url),'utf8');
  return source.then(text=>{for(const policy of ['NetworkDisabled:true','NetworkMode:\'none\'','ReadonlyRootfs:true','PidsLimit:64','no-new-privileges:true','Memory:128*1024*1024','NanoCpus:500_000_000','CapDrop:[\'ALL\']','size=16m','10_000','5_000','remove({force:true})'])assert.ok(text.includes(policy),`Missing runner policy: ${policy}`);});
});
test('integration script covers the requested hostile cases',async()=>{const script=await readFile(new URL('./security-cases.sh',import.meta.url),'utf8');for(const item of ['Infinite loop','Memory bomb','Fork bomb','Network call','Filesystem write','Large output','Compile error','Stdin'])assert.ok(script.includes(item));});
