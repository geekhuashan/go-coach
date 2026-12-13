import {boardFor,coord,group,play} from './rules.mjs';

const columns='ABCDEFGHJ';
const point=name=>[columns.indexOf(name[0]),9-Number(name.slice(1))];
const points=names=>names.trim().split(/\s+/).map(point);

function lesson({number,concept,title,prompt,hint,black,white,targets,lines,preparation}) {
  const targetPoints=points(targets);
  const value={
    id:`foundation-${concept==='ladder'?'ladder':'make-ladder'}-${String(number).padStart(2,'0')}`,
    title,prompt,hint,concept,skill:'capture',difficulty:number<=2?2:3,
    size:9,to_play:1,sequence:true,
    source:{kind:'original',title:'基础闯关',problem:String(number)},
    stones:[...points(black).map(([x,y])=>({x,y,color:1})),...points(white).map(([x,y])=>({x,y,color:2}))],
    objective:{kind:'capture',targets:targetPoints},
    marks:targetPoints.map(([x,y])=>({x,y,label:'▲'})),
    tree:{children:[]},
  };
  for(const line of lines) {
    let node=value.tree;
    for(const move of points(line)) {
      let child=node.children.find(item=>item.move[0]===move[0]&&item.move[1]===move[1]);
      if(!child){child={move,children:[]};node.children.push(child);}
      node=child;
    }
  }
  function explain(node,board,depth) {
    for(const child of node.children) {
      const color=depth%2===0?1:2,result=play(board,...child.move,color);
      const remaining=targetPoints.find(([x,y])=>result.board[y][x]===2);
      const liberties=remaining?group(result.board,...remaining).liberties.length:0;
      const place=coord(...child.move);
      if(!remaining)child.explanation=`黑棋在${place}填上最后一口气，把▲所在的白棋整块提掉。`;
      else if(preparation&&depth===0)child.explanation=preparation;
      else if(color===1)child.explanation=`黑棋下${place}，${result.captured?`先提掉${result.captured}颗白子，` : ''}让▲这块白棋只剩${liberties}口气。继续打吃，不给它停下来接应的机会。`;
      else if(result.captured)child.explanation=`白棋在${place}提掉${result.captured}颗黑子。别急着提回去：先数▲这块白棋，现在有${liberties}口气，再找下一次打吃。`;
      else if(group(result.board,...remaining).stones.some(([x,y])=>x===child.move[0]&&y===child.move[1]))child.explanation=`白棋向${place}逃跑，连在一起的白棋共有${liberties}口气。看整块棋的气，不要只看新下的一颗。`;
      else child.explanation=`白棋改下${place}，没有救▲这块白棋。它仍只剩${liberties}口气，黑棋下一手就能提掉。`;
      explain(child,result.board,depth+1);
    }
  }
  explain(value.tree,boardFor(value),0);
  return value;
}

export const ladderLessons=[
  lesson({
    number:1,concept:'ladder',title:'追向前面的黑棋',
    prompt:'黑先。把▲白子一口气一口气地追向E5的黑棋，最后提掉整块。',
    hint:'先从右边打吃。白棋逃一步，你就再紧一口气，看看前面的黑棋能帮什么忙。',
    black:'B7 C8 B6 E5',white:'C7',targets:'C7',
    lines:['D7 C6 C5 D6 E6 D5 D4'],
  }),
  lesson({
    number:2,concept:'ladder',title:'两颗白子一起追',
    prompt:'黑先。▲是连在一起的两颗白子。用征吃把整块追向E4的黑棋。',
    hint:'两颗白子共用气。每打吃一次，重新数整块棋的气。',
    black:'A7 B8 B6 C8 E4',white:'B7 C7',targets:'B7 C7',
    lines:['D7 C6 C5 D6 E6 D5 D4 E5 F5'],
  }),
  lesson({
    number:3,concept:'ladder',title:'弯着的三颗也能征',
    prompt:'黑先。三颗▲白子弯成一块。连续打吃，借F4黑棋把它们全部提掉。',
    hint:'白棋的形状弯了，数气的方法没变。沿着阶梯追，别让它一下多出三口气。',
    black:'A7 B6 A8 B9 C8 F4',white:'B8 B7 C7',targets:'B8 B7 C7',
    lines:['D7 C6 C5 D6 E6 D5 D4 E5 F5 E4 E3'],
  }),
  lesson({
    number:4,concept:'ladder',title:'避开白棋的接应',
    prompt:'黑先。G6有一颗白棋等着接应。选对打吃方向，提掉C7的▲白子。',
    hint:'先把两条逃跑路线在心里走一走。让白棋朝F3黑棋跑，别把它赶向G6。',
    black:'B7 C8 B6 D8 F3',white:'C7 G6',targets:'C7',
    lines:['D7 C6 C5 D6 E6 D5 D4 E5 F5 E4 E3 F4 G4'],
  }),
  lesson({
    number:5,concept:'ladder',title:'一直追到棋盘边',
    prompt:'黑先。把四颗▲白子整块征吃。前面没有黑棋帮忙，要算到棋盘边。',
    hint:'第一次打吃后，有两种能吃的追法。每步都保持打吃，到边上还要算清最后的转弯。',
    black:'A8 B9 C8 A7 A6 B5',white:'B8 B7 C7 B6',targets:'B8 B7 C7 B6',
    lines:[
      'D7 C6 D6 C5 C4 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 G2 F1 E1 G1 H1',
      'D7 C6 D6 C5 C4 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 G2 F1 G1 E1 D1',
      'D7 C6 D6 C5 C4 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 F1 G2 H2 G1 H1',
      'D7 C6 C5 D6 E6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 H2 G1 F1 H1 J1',
      'D7 C6 C5 D6 E6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 H2 G1 H1 F1 E1',
      'D7 C6 C5 D6 E6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 G1 H2 J2 H1 J1',
      'D7 C6 C5 D6 E6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 G1 H2 H1 J2 J3 A1 J1',
    ],
  }),
  lesson({
    number:1,concept:'make_ladder',title:'先送一颗，再追左边',
    prompt:'黑先。▲白子还不能随便追。先在白棋中间送一颗，白提后再制造征吃。',
    hint:'试试C6。白棋若在C5提子，先封住B7；它连回C6后，再沿左边追。',
    preparation:'黑棋先下C6打吃，自己也只剩一口气。这颗黑子可以送：先逼白棋提子，再封住出口，制造征吃。',
    black:'B8 C8 D7 E6 B5 C4',white:'C7 B6 D6',targets:'C7',
    lines:[
      'C6 C5 B7 C6 D5 A6 A7 A5 A4',
      'C6 C5 B7 C6 D5 A6 A5 A7 A8',
      'C6 B7 A7 A6 A5',
      'C6 B7 A7 C5 A6 C6 D5',
      'C6 B7 A6 A7 A8',
      'C6 B7 A6 C5 A7 C6 D5',
      'C6 C5 B7 C6 A6 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 G2 F1 E1 G1 H1',
      'C6 C5 B7 C6 A6 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 G2 F1 G1 E1 D1',
      'C6 C5 B7 C6 A6 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 F1 G2 H2 G1 H1',
      'C6 C5 B7 C6 A6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 H2 G1 F1 H1 J1',
      'C6 C5 B7 C6 A6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 H2 G1 H1 F1 E1',
      'C6 C5 B7 C6 A6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 G1 H2 J2 H1 J1',
      'C6 C5 B7 C6 A6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 G1 H2 H1 J2 J3 A1 J1',
    ],
  }),
  lesson({
    number:2,concept:'make_ladder',title:'白提一子，黑封右口',
    prompt:'黑先。先让白棋提走一颗黑子，再把▲所在的白棋征吃。',
    hint:'C6是准备手。白若D6提子，黑先占D7，等白连回C6再向左追。',
    preparation:'黑棋先在C6打吃，也把自己送进白棋中间。白棋可以提走它；黑棋要趁这个机会封住另一边。',
    black:'C8 B7 E7 E6 B5 C4',white:'C7 B6 C5',targets:'C7',
    lines:[
      'C6 D6 D7 C6 D5 A6 A7 A5 A4',
      'C6 D6 D7 C6 D5 A6 A5 A7 A8',
      'C6 D7 D8 D6 D5 C6 A6',
      'C6 D7 D6 D8 E8 D9 C9 E9 F9',
      'C6 D7 D6 D8 E8 D9 E9 C9 B9',
      'C6 D7 D6 D8 D9 E8 F8 E9 F9',
      'C6 D6 D7 C6 A6 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 G2 F1 E1 G1 H1',
      'C6 D6 D7 C6 A6 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 G2 F1 G1 E1 D1',
      'C6 D6 D7 C6 A6 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 F1 G2 H2 G1 H1',
      'C6 D6 D7 C6 A6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 H2 G1 F1 H1 J1',
      'C6 D6 D7 C6 A6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 H2 G1 H1 F1 E1',
      'C6 D6 D7 C6 A6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 G1 H2 J2 H1 J1',
      'C6 D6 D7 C6 A6 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 G1 H2 H1 J2 J3 A1 J1',
    ],
  }),
  lesson({
    number:3,concept:'make_ladder',title:'两颗目标，先送后封',
    prompt:'黑先。两颗▲白子连在一起。先送一子，再封出口，做出能连续打吃的棋形。',
    hint:'先C6。白B6提子后占D7，白连回C6时，再找靠左边的征吃。',
    preparation:'黑棋先在C6打吃两颗▲白子，允许白棋从B6提走这一子。先手准备的目的是等白提后封住D7。',
    black:'C9 B8 D8 B7 E7 A6 E6 C4',white:'C7 C8 D6 C5',targets:'C7 C8',
    lines:[
      'C6 B6 D7 C6 D5 B5 A5 B4 B3 A4 A3',
      'C6 B6 D7 C6 D5 B5 B4 A5 A4',
      'C6 D7 D5',
      'C6 B6 D7 C6 B5 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 G2 F1 E1 G1 H1',
      'C6 B6 D7 C6 B5 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 G2 F1 G1 E1 D1',
      'C6 B6 D7 C6 B5 D5 E5 D4 D3 E4 F4 E3 E2 F3 G3 F2 F1 G2 H2 G1 H1',
      'C6 B6 D7 C6 B5 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 H2 G1 F1 H1 J1',
      'C6 B6 D7 C6 B5 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 H2 G1 H1 F1 E1',
      'C6 B6 D7 C6 B5 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 G1 H2 J2 H1 J1',
      'C6 B6 D7 C6 B5 D5 D4 E5 F5 E4 E3 F4 G4 F3 F2 G3 H3 G2 G1 H2 H1 J2 J3 A1 J1',
    ],
  }),
  lesson({
    number:4,concept:'make_ladder',title:'挤进去，把白棋赶向上边',
    prompt:'黑先。在三块白棋中间送一颗，白提后制造征吃，最后提掉▲所在的白棋。',
    hint:'先D7。白D6提子后，黑先占B7；白连回D7，再看上边的征吃路线。',
    preparation:'黑棋在D7打吃，同时送出这一子。白若D6提子，黑棋就有机会先封B7，再把连回来的白棋征吃。',
    black:'C8 E8 B6 C6 E6 D5',white:'C7 D8 E7',targets:'C7',
    lines:[
      'D7 D6 B7 D7 F7 D9 C9 E9 F9',
      'D7 D6 B7 D7 F7 D9 E9 C9 B9',
      'D7 B7 B8 A7 A8 A6 A5',
      'D7 B7 B8 A7 A8 D6 A6 D7 F7 D9 C9 E9 F9',
      'D7 B7 B8 A7 A8 D6 A6 D7 F7 D9 E9 C9 B9',
      'D7 B7 B8 A7 A6 A8 A9',
      'D7 B7 B8 A7 A6 D6 A8 D7 F7 D9 C9 E9 F9',
      'D7 B7 B8 A7 A6 D6 A8 D7 F7 D9 E9 C9 B9',
      'D7 B7 B8 D6 A7 D7 F7 D9 C9 E9 F9',
      'D7 B7 B8 D6 A7 D7 F7 D9 E9 C9 B9',
    ],
  }),
  lesson({
    number:5,concept:'make_ladder',title:'白棋晚一点提，也要算清',
    prompt:'黑先。先送子制造征吃。白棋可能先逃几步，才回来提黑子；两种应法都要会追。',
    hint:'先D7。白若D8提子，就先占C6；白若先逃C6，继续打吃，留心它随时回D8提子。',
    preparation:'黑棋先在D7打吃并送出一子。白可以马上D8提子，也可以先逃；要把两种应法都算到，再决定后面的追法。',
    black:'D9 C8 B7 E6 D5',white:'C7 E7 D6',targets:'C7',
    lines:[
      'D7 D8 C6 D7 F7 E8 F8 E9 F9',
      'D7 D8 C6 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 B6 C5 C4 B5 A5 B4 B3 A4 A3',
      'D7 C6 B6 C5 C4 B5 A5 B4 B3 D8 A4 D7 F7 E8 F8 E9 F9',
      'D7 C6 B6 C5 C4 B5 A5 B4 B3 D8 A4 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 B6 C5 C4 B5 A5 D8 B4 D7 F7 E8 F8 E9 F9',
      'D7 C6 B6 C5 C4 B5 A5 D8 B4 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 B6 C5 C4 B5 B4 A5 A6 A4 A3',
      'D7 C6 B6 C5 C4 B5 B4 A5 A6 D8 A4 D7 F7 E8 F8 E9 F9',
      'D7 C6 B6 C5 C4 B5 B4 A5 A6 D8 A4 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 B6 C5 C4 B5 B4 A5 A4 A6 A7',
      'D7 C6 B6 C5 C4 B5 B4 A5 A4 D8 A6 D7 F7 E8 F8 E9 F9',
      'D7 C6 B6 C5 C4 B5 B4 A5 A4 D8 A6 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 B6 C5 C4 B5 B4 D8 A5 D7 F7 E8 F8 E9 F9',
      'D7 C6 B6 C5 C4 B5 B4 D8 A5 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 B6 C5 C4 D8 B5 D7 F7 E8 F8 E9 F9',
      'D7 C6 B6 C5 C4 D8 B5 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 B6 D8 C5 D7 F7 E8 F8 E9 F9',
      'D7 C6 B6 D8 C5 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 C5 B6 A6 B5 B4 A5 A4',
      'D7 C6 C5 B6 A6 B5 B4 D8 A5 D7 F7 E8 F8 E9 F9',
      'D7 C6 C5 B6 A6 B5 B4 D8 A5 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 C5 B6 A6 D8 B5 D7 F7 E8 F8 E9 F9',
      'D7 C6 C5 B6 A6 D8 B5 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 C5 B6 B5 A6 A7 A5 A4',
      'D7 C6 C5 B6 B5 A6 A7 D8 A5 D7 F7 E8 F8 E9 F9',
      'D7 C6 C5 B6 B5 A6 A7 D8 A5 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 C5 B6 B5 A6 A5 A7 A8',
      'D7 C6 C5 B6 B5 A6 A5 D8 A7 D7 F7 E8 F8 E9 F9',
      'D7 C6 C5 B6 B5 A6 A5 D8 A7 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 C5 B6 B5 D8 A6 D7 F7 E8 F8 E9 F9',
      'D7 C6 C5 B6 B5 D8 A6 D7 F7 E8 E9 F8 G8 F9 G9',
      'D7 C6 C5 D8 B6 D7 F7 E8 F8 E9 F9',
      'D7 C6 C5 D8 B6 D7 F7 E8 E9 F8 G8 F9 G9',
    ],
  }),
];
