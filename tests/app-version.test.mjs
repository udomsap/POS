import test from 'node:test';
import assert from 'node:assert/strict';
import {isNewerBuild,versionReloadUrl} from '../lib/app-version.ts';

test('a refreshed current build does not ask for another refresh',()=>{
  assert.equal(isNewerBuild('1792053255165','1792053255165'),false);
});
test('an older cached response never becomes an update notification',()=>{
  assert.equal(isNewerBuild('1792053255165','1792039096814'),false);
});
test('an actual later deployment is detected against the loaded app version',()=>{
  assert.equal(isNewerBuild('1792039096814','1792053255165'),true);
});
test('invalid or missing responses do not trigger a reload prompt',()=>{
  for(const value of [undefined,null,{},'bad','',1792053255165,'999999999999999999999'])assert.equal(isNewerBuild('1792039096814',value),false);
});
test('updating bypasses the old document URL and preserves existing parameters',()=>{
  const href=versionReloadUrl('https://wannabun.scp99skulchai.chatgpt.site/?v=29#history','1792053255165');
  const url=new URL(href);
  assert.equal(url.origin,'https://wannabun.scp99skulchai.chatgpt.site');
  assert.equal(url.searchParams.get('v'),'29');
  assert.equal(url.searchParams.get('_app'),'1792053255165');
  assert.equal(url.hash,'#history');
  assert.equal(isNewerBuild(url.searchParams.get('_app'),'1792053255165'),false);
});
