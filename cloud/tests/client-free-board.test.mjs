import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../../static/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../../static/index.html',import.meta.url),'utf8');
const declarations=[...source.matchAll(/^(?:async )?function (\w+)\(/gm)];
const code=name=>{const i=declarations.findIndex(m=>m[1]===name);assert(i>=0,name);return source.slice(declarations[i].index,declarations[i+1]?.index??source.length);};
const empty=size=>Array.from({length:size},()=>Array(size).fill(0));
function client(){
 const c=vm.createContext({sandbox:null,state:{size:9,mode:'lesson',profile:{id:'p'},lesson:{id:'a'}},parkedBoards:new Map(),pendingMove:null,inspection:null,
  cancelSandboxAi(){},clearTeacherReplay(){},render(){},
  startSandbox(_a,_b,_c,size){c.sandbox={free:true,board:empty(size),baseBoard:empty(size),basePlayer:1,moves:[],profileId:c.state.profile.id,humanLevel:0,autoColor:0};}});
 vm.runInContext(['parkSandbox','openFreeBoard','sandboxCaptures','sandboxSgf'].map(code).join('\n'),c);return c;
}
test('a free board survives a visit to practice, separately for each size and learner',()=>{
 const c=client();c.openFreeBoard();c.sandbox.moves.push({x:3,y:3,color:1});c.sandbox.board[3][3]=1;c.sandbox.autoColor=2;
 c.parkSandbox();c.sandbox=null;c.state.lesson={id:'b'};c.openFreeBoard();
 assert.equal(c.sandbox.moves.length,1);assert.equal(c.sandbox.lessonId,'b');assert.equal(c.sandbox.autoColor,0);
 c.openFreeBoard(19);assert.equal(c.sandbox.board.length,19);assert.equal(c.sandbox.moves.length,0);
 c.openFreeBoard(9);assert.equal(c.sandbox.moves.length,1);
 c.parkSandbox();c.sandbox=null;c.state.profile={id:'other'};c.openFreeBoard(9);assert.equal(c.sandbox.moves.length,0);
});
test('the free board exports and counts its own moves, not the saved lesson',()=>{
 const c=client();c.openFreeBoard();
 // Black surrounds and captures the corner stone.
 c.sandbox.moves=[{x:1,y:0,color:1},{x:0,y:0,color:2},{x:0,y:1,color:1},{pass:true,color:2}];
 c.sandbox.board[0][1]=1;c.sandbox.board[1][0]=1;
 assert.equal(c.sandboxCaptures(),'黑提 1 子 · 白提 0 子');
 assert.match(c.sandboxSgf(),/SZ\[9\].*;B\[ba\];W\[aa\];B\[ab\];W\[\]\)$/);
 c.sandbox.baseBoard[8][8]=2;assert.match(c.sandboxSgf(),/AW\[ii\]/);
});
test('the menu lists learning first and the account last, and every entry explains itself',()=>{
 const menu=html.slice(html.indexOf('<dialog id="menu-drawer"'),html.indexOf('<dialog id="coach-drawer"'));
 const order=['nav-library','nav-records','nav-settings','open-ladders','open-retries','account-menu'].map(id=>menu.indexOf(`id="${id}"`));
 assert(order.every(i=>i>0));assert.deepEqual(order,[...order].sort((a,b)=>a-b));
 assert.equal((menu.match(/<small>/g)||[]).length,5);
});
