import test from "node:test";
import assert from "node:assert/strict";
import {storyDocument,storyFromDocument} from "../src/story-document.js";

const card = {family:"voice", label:"VO 旁白", meta:"Speaker 1  01:00:05:00 → 01:00:08:00",
  body:"第一  行\n\nSecond line </p> &amp; <img src=x>",notes:"Make a cut\n淡出"};
const story = [{section:"Opening & credits"},{script:[],instructions:[card]}, {section:"End"}, {script:[card],instructions:[]}];

test("Clean Docs export omits the backup and counts only script rows",()=>{
  const doc = storyDocument(story,"A < B");
  assert.doesNotMatch(doc.fragment,/TRANSCRIBER-PROJECT|<img|<button/);
  assert.match(doc.fragment,/A &lt; B/);
  assert.match(doc.fragment,/第一&nbsp; 行/);
  assert.match(doc.fragment,/&lt;\/p&gt; &amp;amp; &lt;img src=x&gt;/);
  assert.equal(doc.fragment.match(/colspan="2"/g).length,2);
  assert.equal(doc.fragment.match(/<tr>/g).length,5);
  assert.match(doc.markdown,/### 2\n/);
  assert.doesNotMatch(doc.markdown,/### 3/);
  assert.ok(doc.plain.includes(card.body));
  assert.equal(storyFromDocument(doc.html),null);
});

test("Optional restore data preserves literal tags, entities, notes and linked IDs",()=>{
  const rows = [{id:"row",cards:[{...card,cueRefs:["abc"]}]}];
  const doc = storyDocument(story,"",rows);
  for(const value of [doc.fragment,doc.html,doc.plain,doc.markdown]) {
    assert.deepEqual(storyFromDocument(value),rows);
  }
  assert.equal(storyFromDocument("TRANSCRIBER-PROJECT-V1:{"),null);
});
