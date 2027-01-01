#!/usr/bin/env python3
"""Chinese author notes for the end of each accepted GGG variation.

Key: whitespace-normalised original comment. {A} is replaced by the board
coordinate the SGF labels A. Comments that say nothing beyond "Correct" are
omitted. A comment without a translation fails the build.
"""
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(ROOT), str(ROOT/'scripts')]
import import_gogameguru as sgf

PLAIN = {'correct', 'also correct', 'this is also correct', 'correct. this is also possible'}
ZH = {
"Also correct. Playing this move at A is usually better style because it leaves less bad aji (potential for bad things to happen) on the outside.": "这样也对。最后一手下在 {A} 更干净，外面留下的隐患更少。",
"Correct. It's a ko.": "结果是打劫。",
"Correct, it's a ko.": "结果是打劫。",
"Correct. It's a bent four in the corner: http://senseis.xmp.net/?BentFourInTheCorner": "这是“盘角曲四”，按规则白棋是死棋。",
"Correct. It's a bent four in the corner (http://senseis.xmp.net/?BentFourInTheCorner).": "这是“盘角曲四”，按规则白棋是死棋。",
"Correct. Even if White connects at A next, she'll lose the capturing race because it's 'one eye vs no eye'.": "白棋就算接在 {A}，对杀也赢不了。黑棋有眼，白棋没眼，这叫“有眼杀无眼”。",
"Correct, if Black ignores A, White can play at B.": "黑棋要是不理 {A}，白棋还可以下在 {B}。",
"Correct, Black could also play A at B to live with one more point.": "{A} 这手改下 {B} 也能活，还多一目。",
"Correct, but White just gives away two points by playing this way.": "白棋这样应，只是白送两目。",
"Also correct. Playing A at B is better style though because White might play C as a ko threat later. If you ignore the ko threat, would you rather lose two stones or three?": "这样也对。{A} 改下 {B} 更好，因为白棋以后可能拿 {C} 当劫材，那时损失会小一点。",
"Correct. Now both groups are alive in seki.": "两边谁也不能先动手，双方都活，这叫双活。",
"Correct. If White plays A, Black can just play B (or atari at C in some situations). White can't make two eyes.": "白棋下 {A}，黑棋就下 {B}，有时也可以在 {C} 打吃。白棋做不出两只眼。",
"Correct. Now Black's alive in seki. If White tries to play A or B, Black can capture and make two eyes.": "黑棋双活。白棋下 {A} 或 {B}，黑棋都能提子，再做出两只眼。",
"Correct. This is the best shape, because it gives Black the best potential for making eyes later. A and B are miai for Black now. If White tries to play A-C, Black D captures White's stones.": "这个棋形做眼最容易。{A} 和 {B} 黑棋总能下到一个。白棋要是从 {A} 走到 {C}，黑棋下 {D} 就能吃掉它们。",
"Correct. White has one eye and one false eye.": "白棋一只真眼，一只假眼，活不了。",
"Correct. Now, even if White captures the four stones, it won't be possible to make two eyes.": "白棋就算提掉这四颗黑子，也做不出两只眼。",
"Correct. Black wins the capturing race.": "黑棋对杀获胜。",
"Correct. Black captures the cutting stones.": "黑棋吃掉了把自己切开的白子。",
"Correct. Black captured the cutting stones.": "黑棋吃掉了把自己切开的白子。",
"Correct. Black lives with two eyes.": "黑棋做出两只眼，活了。",
"Correct. If White plays at A Black can capture at B. If White plays at B, Black connects at A, so Black's alive with two eyes.": "白棋下 {A}，黑棋就在 {B} 提。白棋下 {B}，黑棋就在 {A} 接上。怎么走都有两只眼。",
"Correct. White can't cut at A because she'll atari herself.": "白棋不敢断在 {A}，那样会把自己走成只剩一口气。",
"Correct A and B are miai for Black now.": "{A} 和 {B} 两个点，黑棋总能下到一个。",
"Correct. A and B are miai for Black now.": "{A} 和 {B} 两个点，黑棋总能下到一个。",
"Correct. A and B are miai for Black.": "{A} 和 {B} 两个点，黑棋总能下到一个。",
"Correct. A and B are still miai for Black.": "{A} 和 {B} 两个点，黑棋还是总能下到一个。",
"Correct. A and B are still miai.": "{A} 和 {B} 两个点，黑棋还是总能下到一个。",
"Correct. A and B are miai next.": "{A} 和 {B} 两个点，黑棋总能下到一个。",
"Correct. A and B are miai.": "{A} 和 {B} 两个点，黑棋总能下到一个。",
"Correct. A and B are miai Black.": "{A} 和 {B} 两个点，黑棋总能下到一个。",
"Correct. A and B are miai for Black next.": "{A} 和 {B} 两个点，黑棋总能下到一个。",
"Correct. Next A and B are miai for Black.": "{A} 和 {B} 两个点，黑棋总能下到一个。",
"Correct. White only has two liberties and all of Black's groups have more than that. No matter what White does next, Black can atari.": "白棋只有两口气，黑棋每一块都比它多。白棋接下来怎么走，黑棋都能打吃。",
"Correct. Now White doesn't have enough liberties to atari at A.": "白棋气不够，不能在 {A} 打吃。",
"Correct. Black doesn't have to start this sort of ko immediately. It might be better to leave it as a time bomb. If White defends, Black will get to play two moves in a row somewhere else.": "这种劫不用马上打，可以先留着。白棋要是补一手，黑棋等于在别处连下两手。",
"Correct. It's not best though.": "这样也行，但不是最好的走法。",
"Correct. White doesn't have enough liberties to atari at A or B, so Black will win the capturing race.": "白棋气不够，{A} 和 {B} 都不能打吃，所以黑棋对杀获胜。",
"Correct, but not the best. White has one more liberty.": "这样也对，但白棋多了一口气，不是最好。",
"Correct. Even if White plays at A next, Black's still alive in seki: http://senseis.xmp.net/?seki": "白棋就算接着下 {A}，黑棋也是双活。",
"Correct. Black lives in seki.": "黑棋双活。",
"Correct. Black is alive in seki.": "黑棋双活。",
"Correct. Black can break out into the center. Black shouldn't rush to exchange A for B, because that makes White stronger and removes other possible options, like Black C, or Black D.": "黑棋能冲到中间去。别急着用 {A} 换白棋 {B}，那会帮白棋变强，也会失去 {C}、{D} 这些选择。",
"Correct. There's still a potential ko in the corner, but it's usually fairly light for Black.": "角上还留着一个劫，不过黑棋输了损失也不大。",
"Correct. Black A will be a useful forcing move later.": "黑棋以后下 {A}，白棋必须应，很有用。",
"Correct. White A will be captured.": "{A} 的白子会被吃掉。",
"Also correct. This is possible, but there's a slightly better way for Black to play.": "这样也行，黑棋还有稍好一点的走法。",
"Correct. Even if White plays at A now, the groups at A and B are in a temporary seki, but because White's outside stones will eventually be captured, White's dead.": "白棋就算下 {A}，{A} 和 {B} 两块棋也只是暂时双活。外面的白子早晚被吃，所以白棋还是死棋。",
"Correct. The result is favorable for Black.": "这个结果对黑棋有利。",
"Correct. It's better for Black.": "这个结果对黑棋有利。",
"Correct. The result is good for Black.": "这个结果对黑棋有利。",
"Correct. White needs one more move at M3.": "白棋还得在 M3 补一手。",
"Correct. Black has sente.": "黑棋还保住了先手。",
"Correct. It's a kind of joseki.": "这是一种定式的走法。",
"Correct. White needs to answer at S7.": "白棋需要在 S7 应一手。",
"Correct. It's a ko and this is the best solution for Black because he takes the ko first.": "结果是打劫，而且黑棋先提劫，这是黑棋最好的结果。",
"Correct. White's dead. Sometimes in actual games, White can play like this instead of fighting the ko. For example if there's a capturing race involving Black's surrounding stones, White might consider this variation. Locally White is dead, but her shape has a lot of liberties.": "白棋死了。实战里白棋有时会这样走来避开打劫，因为这个棋形气很长，外面有对杀时用得上。",
"Correct. If the ladder favors White, Black can play the tesuji at A instead of playing atari at T4.": "如果征子对白棋有利，黑棋可以改用 {A} 的手筋，不在 T4 打吃。",
"Correct. White should defend with A next, so Black can take sente.": "白棋接下来该在 {A} 补，黑棋得到先手。",
"Correct. It's a ko, but Black should exchange of A for B as a ko threat.": "结果是打劫。黑棋可以用 {A} 换 {B}，当作一个劫材。",
"Correct. It's a ko. If White connects at A, Black can continue with the atari at B.": "结果是打劫。白棋接在 {A}，黑棋可以继续在 {B} 打吃。",
"Correct. This result is very good for Black because White made a mistake.": "白棋走错了，所以黑棋结果特别好。",
"Correct. Black can also tenuki now, but this move is quite big. Black can play at A next.": "黑棋现在也可以去别处，不过这手挺大。下一步还能下 {A}。",
"Correct. Black can play around A or B later.": "黑棋以后可以在 {A} 或 {B} 附近继续走。",
"Also correct. Playing like this can sometimes be ok for Black, but in general you probably don't want to allow White to develop so much outside influence.": "这样有时也可以，不过会让白棋外面变得很厚，一般不太划算。",
"Correct. White should defend at A next, but Black can still attach at B later.": "白棋该在 {A} 补，黑棋以后还能在 {B} 靠。",
"Correct. White should defend at A next.": "白棋接下来该在 {A} 补。",
"Correct. White's marked stones are captured.": "圈出的这块白棋被吃掉了。",
"Correct. It's a seki.": "结果是双活，谁也不能先动手。",
"Also correct and it's still a ko. However, this variation loses some points compared to the best solution.": "这样也对，还是打劫，但比最好的走法亏几目。",
"Correct. It's a net.": "这是枷吃，白棋被罩住了。",
"Also correct. White may still peep at A later to create a ladder elsewhere on the board, so usually it's better to play as in the main variation.": "这样也对。白棋以后还能在 {A} 刺一手来引征，所以通常主要变化更好。",
"Correct, ko is the best result for Black.": "打劫就是黑棋最好的结果。",
"Correct. Ko is the best result for Black.": "打劫就是黑棋最好的结果。",
"Correct. Ko is the best solution.": "打劫就是最好的结果。",
"Correct. This ko is the best result for both.": "打劫是双方最好的结果。",
"Correct, White shouldn't play A.": "白棋不该下 {A}。",
"Correct, White shouldn't play A. ": "白棋不该这样走。",
"Also correct, but playing the last move at A would be better.": "这样也对，最后一手下在 {A} 更好。",
"Also correct. The main solution is slightly better in this case.": "这样也对，主要变化稍好一点。",
"Correct, White's three stones are paralysed.": "这三颗白子动不了了。",
"Correct. Black 7 is the vital point. Now Black can fight.": "黑7 是要点，黑棋可以作战了。",
"Correct. White can still fight, but Black is developing nicely.": "白棋还能作战，不过黑棋已经舒展开了。",
"Correct. Black got a better result than expected because White tried too hard to resist.": "白棋抵抗过头，黑棋得到了更好的结果。",
"Correct. Black's tesuji at H5 means this ladder doesn't work anymore.": "有了黑棋 H5 的手筋，白棋的征子不成立了。",
"Correct. There's no ladder this way either.": "这个方向白棋也征不掉黑棋。",
"Correct. White can capture two stones at A next, but the corner was already alive, so those two stones weren't very important. After A, Black should play B and keep C as a ko threat. If White plays C, Black D is fine.": "白棋能在 {A} 吃两颗子，不过角上已经活了，这两颗子不重要。白 {A} 后黑棋下 {B}，把 {C} 留作劫材。白棋下 {C}，黑棋应 {D} 就好。",
"Correct. This move (A) is sente because Black can play B next.": "{A} 这手是先手，因为黑棋下一步可以下 {B}。",
"Correct. This is even worse for White, because there's still a capturing race at the bottom (whoever plays A will win), and White's bottom right group has been damaged. If White plays B now, Black can just play C. A and D will be miai for Black next.": "白棋更吃亏。下边还有对杀，谁先下 {A} 谁赢，右下的白棋也受了伤。白棋下 {B}，黑棋就下 {C}，之后 {A} 和 {D} 总能下到一个。",
"Also correct, Black's last move could also be at A.": "这样也对，最后一手也可以下在 {A}。",
"Also correct. Black made some unnecessary exchanges. It's better to play with a lighter touch to preserve more opportunities for later.": "这样也对，但有些交换没有必要，留着以后更有机会。",
"Also correct, but there's a slightly better way. You'd prefer to keep Black A on the board instead of Black B if possible, because there's more aji in Black A.": "这样也对，但有更好的走法。能留下 {A} 的黑子比留下 {B} 更好，以后还有利用的机会。",
"Correct. Black can make a ko.": "黑棋可以走成打劫。",
"Correct. White is dead.": "白棋死了。",
"Correct. White's dead.": "白棋死了。",
"Correct. White's dead now.": "白棋死了。",
"Correct. If White plays A next, Black B through F is good for Black. White's cutting stones are very short on liberties so Black can fight.": "白棋要是下 {A}，黑棋从 {B} 走到 {F}，结果很好。切开黑棋的白子气很紧，黑棋可以作战。",
"Correct. White can still attack like this (starting with A), but Black's forced White to sacrifice two stones, so Black's right side group has become a lot stronger. It nearly has two eyes already.": "白棋还能从 {A} 开始进攻，但黑棋已经逼它弃掉两颗子，右边的黑棋变强了，差不多有两只眼。",
"Correct. White's caught in a ladder.": "白棋被征吃了。",
"Correct. White still has to live with A, so Black will get to play B as well, which further damages White's outside stones.": "白棋还得在 {A} 做活，黑棋又能下到 {B}，外面的白子更难受。",
"Correct. If White struggles like an octopus in a kettle, Black's loose enclosure will be solidified naturally. You should note the relationship between Black's stones (A, 3 and 5).": "白棋越挣扎，黑棋松松的包围圈就越结实。注意看 {A}、黑3 和黑5 怎样互相配合。",
"Correct. White's stones are split in two and Black A and B are miai next.": "白棋被切成两块，{A} 和 {B} 黑棋总能下到一个。",
"Correct. This is even better for Black than the main variation, because it's harder for White to make eyes now.": "这样比主要变化更好，白棋更难做眼了。",
"Also correct. Compared to the main variation, this one is second best. White will think about playing at A when Black plays 1 (see the variation).": "这样也对，不过是第二好的走法。黑1 之后，白棋可能会想下 {A}。",
"Correct. Black could also tenuki now because A also lives.": "黑棋现在去别处也行，因为 {A} 也能做活。",
"Correct. White's stones are captured.": "白子被吃掉了。",
"Correct. Black's stones are connected.": "黑棋连上了。",
"Correct. Black can capture White's three stones.": "黑棋能吃掉三颗白子。",
"Correct. A and B are miai for Black. White's is dead.": "{A} 和 {B} 两个点，黑棋总能下到一个，白棋死了。",
"Correct. It looks like White has a lot of eyespace, but White will eventually be forced to connect at A and B, so it's only a three point eye. White's dead.": "白棋看起来地方很大，可最后得在 {A} 和 {B} 接上，只剩一只三格的眼，所以是死棋。",
"Correct. Now Black can escape into the center.": "黑棋可以逃到中间去了。",
"Correct Locally Black has lots more ko threats, starting with A. After Black wins the ko, White's outside stones will be very thin.": "黑棋在这里劫材很多，可以从 {A} 开始。打赢劫以后，外面的白子会很薄。",
"Correct It's not easy for White to answer this move. Black can still start a ko at A after forcing here.": "白棋很难应这一手。黑棋先逼一下，以后还能在 {A} 开劫。",
"Correct. If Black doesn't have enough ko threats, Black can just play here too.": "劫材不够的时候，黑棋也可以这样走。",
"Correct. White's three stones in the center are isolated.": "中间三颗白子被孤立了。",
"Correct Black can develop smoothly by pressing White like this.": "黑棋这样压过去，自己就走顺了。",
"Correct If White extends to A, Black just keeps extending to B and so on. Black's corner's already alive.": "白棋长到 {A}，黑棋就跟着长到 {B}。角上的黑棋已经活了。",
"Correct. White will continue with A or B, but this result is satisfactory for Black. Later Black can push through with C.": "白棋会继续下 {A} 或 {B}，不过黑棋满意，以后还能从 {C} 冲出去。",
"Correct, but note that White can still connect under by playing A next, so Black shouldn't have ataried on the first line. Black would prefer to atari at B later instead.": "这样也对，但白棋还能从 {A} 渡过。黑棋不该在一路打吃，以后在 {B} 打吃更好。",
"Correct. White will continue with A or B, but this result is satisfactory for Black.": "白棋会继续下 {A} 或 {B}，不过黑棋满意。",
"Correct. Exchanging A for B could be better for Black in this case, because now Black has two ko threats in the bottom left (starting with C).": "先用 {A} 换 {B} 可能更好，黑棋在左下就多了两个劫材，从 {C} 开始。",
"Also correct. The exchange of A for B is unnecessary though, and probably more helpful for White at this time.": "这样也对，但 {A} 换 {B} 没有必要，现在反而帮了白棋。",
"Correct. After White recaptures the ko at A (ko threat first), Black can play B, White C, Black D. It's a one step ko in Black's favor.": "白棋找到劫材、在 {A} 提回以后，黑 {B}、白 {C}、黑 {D}。这是对黑棋有利的紧劫。",
"Also correct, but there's a better move.": "这样也对，但还有更好的一手。",
"Correct. A and B are miai for Black, so White's cutting stones are captured.": "{A} 和 {B} 两个点，黑棋总能下到一个，切开黑棋的白子被吃掉了。",
"Correct. Now White has to fight a ko for life at A. White can't get enough liberties to avoid the ko. If White B, Black C (and White can't play at E), White 1, Black D (and White still can't play at E. In both cases it's still a ko. If White C, Black captures some stones with F and it's still ko.": "白棋只能在 {A} 打劫求活。白棋下 {B}，黑棋应 {C}。白棋下 {C}，黑棋在 {F} 提子。白棋气不够，都躲不开这个劫。",
"Correct, Black was able to kill without ko, because White made a mistake.": "白棋走错了，黑棋不用打劫就能净杀。",
"Correct. Black can leave the atari at A as a ko threat.": "{A} 的打吃可以留着当劫材。",
"Correct. However, the atari at A isn't necessary.": "这样也对，不过 {A} 的打吃没有必要。",
"Correct, White should fight the ko in the main variation.": "白棋该走主要变化里的打劫。",
"Correct. White should fight the ko instead.": "白棋本来该选打劫。",
"Also correct. White should fight the ko instead.": "这样也对。白棋本来该选打劫。",
"Correct. White should have accepted the ko instead.": "白棋本来该接受打劫。",
"Correct. White doesn't have any ko threats.": "白棋没有劫材。",
"Also correct, White shouldn't fight this ko.": "这样也对，白棋不该打这个劫。",
"Correct. It's a one step ko.": "结果是紧劫，提一手就能定胜负。",
"Correct, but White should play the main variation.": "白棋应该走主要变化。",
"Correct. It may look like Black's group only has false eyes. But Black's stones are all connected, so there's no way for White to atari Black to make him close the apparently 'false' eyes. In fact, since an eye is really just a liberty inside a group of stones that are all connected around the outside, Black actually has plenty of eyes, and lives with at least 9 points in this special case.": "看着像假眼，可黑棋外圈全连在一起，白棋没法打吃、逼黑棋把眼填上。所以这些眼都算数，黑棋至少活九目。",
"Correct. Even if White captures at A, she can only make one eye by doing so.": "白棋就算在 {A} 提子，也只有一只眼。",
"Correct. White can't live, even though she captured seven Black stones.": "白棋提了七颗黑子，还是活不了。",
"Correct, White shouldn't play this way.": "白棋不该这样走。",
"Correct. It's double ko, and Black's alive.": "这是连环劫，白棋提一边，黑棋就提另一边，所以黑棋活了。",
"Correct. Black lives with a double ko.": "这是连环劫，白棋提一边，黑棋就提另一边，所以黑棋活了。",
"Correct. Even if White connects at A, her stones are already dead because B and C are miai.": "白棋就算接在 {A} 也已经死了，{B} 和 {C} 黑棋总能下到一个。",
"Correct. Even if White connects at A, her stones are already dead because Black can play at B at anytime.": "白棋就算接在 {A} 也已经死了，黑棋随时可以下 {B}。",
"Correct. Even if White plays at A, Black is already alive in seki.": "白棋就算下 {A}，黑棋也已经双活。",
"Correct. Even if White plays at A, Black still lives in seki.": "白棋就算下 {A}，黑棋也还是双活。",
"Correct. White can't stop Black from capturing the marked stones.": "白棋拦不住黑棋吃掉圈出的这几颗子。",
"Correct. If Black throws in at R1 earlier in this sequence White loses two more points because she has to connect around a eventually. Now White doesn't have to connect.": "黑棋早点在 R1 扑一手更好，白棋以后得在 {A} 附近接上，会多亏两目。",
"Correct, White should just play this way and let Black live because trying to kill loses points.": "白棋这样让黑棋活就对了，硬要杀反而亏目。",
"Also correct. Black A is slightly better than B.": "这样也对。黑 {A} 比 {B} 稍好。",
"Correct, now White risks her whole group in a unfavorable ko.": "白棋整块棋都卷进了一个不利的劫。",
"Correct. White dies because of an overplay at A.": "白棋在 {A} 走得太贪，结果死了。",
"Correct, White dies because of an overplay at A.": "白棋在 {A} 走得太贪，结果死了。",
"Correct. White A was too greedy.": "白棋 {A} 太贪心了。",
"Correct. White lost a liberty when she played A. She should play the ko instead.": "白棋下 {A} 反而少了一口气，本来该选打劫。",
"Also correct. The main solution is slightly better because White won't actually play this sequence out, but will look for a way to trade instead. Throwing in at F3 is an unnecessary move that reduces the effectiveness of capturing two stones at F3.": "这样也对，主要变化稍好。在 F3 扑这一手没有必要，会让以后在 F3 吃两子的价值变小。",
"Correct. Black took control of the center because White struggled with A. Whatever White does next, there's still some life in Black B.": "白棋在 {A} 硬挣扎，黑棋因此占住了中间。白棋接下来怎么走，{B} 的黑子都还有活力。",
"Correct. White still has to play A.": "白棋还得补 {A}。",
"Correct. Now A and B (killing the corner) are miai for Black.": "{A} 和 {B} 黑棋总能下到一个，下到 {B} 就能杀掉角上。",
"Correct. Black takes the center, so White doesn't play L2. This is a solid and clear way to play.": "黑棋占住中间，白棋就没有下 L2。这样走结实又清楚。",
"Correct. White can't escape.": "白棋跑不掉了。",
"Also correct, but not ideal.": "这样也对，但不够理想。",
"Correct. Black has a ko for life.": "黑棋可以打劫求活。",
"Correct. Black can fight a ko for life.": "黑棋可以打劫求活。",
"Correct. It's a ko for life.": "这是关系死活的劫。",
"Correct. Black lives without ko, because of White's mistake at A.": "白棋 {A} 走错了，黑棋不用打劫就活了。",
"Correct, Black lives without ko.": "黑棋不用打劫就活了。",
"Also correct, but there's a slightly better way of playing.": "这样也对，还有稍好一点的走法。",
"Correct. Black captures White's four cutting stones.": "黑棋吃掉了切开自己的四颗白子。",
"Correct. White still has to play one more move here, so Black keeps sente or cuts with A next. White should have just played at B instead of the stone above it.": "白棋这里还得补一手，所以黑棋保住先手，或者接着在 {A} 断。白棋上面那手本来该下在 {B}。",
"Correct. Black's group in the lower left is dead, but it doesn't matter because Black traded it for the bigger group in the lower right, which is also dead now. If White plays A, Black can just answer at B, then White has to worry about C.": "左下的黑棋死了，但换来了右下更大的一块白棋，很划算。白棋下 {A}，黑棋应 {B}，白棋还得担心 {C}。",
"Correct. White can't save the cutting stones.": "切开黑棋的白子救不回来了。",
"Correct. Black moves out in the lower right.": "黑棋从右下走了出来。",
"Correct. White's eye shape is incomplete and White still owes Black a move at A. Later, if Black plays A, he can try to capture White, but Black needs to either be alive first, or have 10 liberties to win a capturing race. White's liberty count after A, H1, H2 is: 8 liberties for the 5 space big eye, -1 for the stone at H2, +2 external liberties = 9 liberties and sente. Note that Black can exchange E1 for F1 in sente, because it threatens to collapse White's big eye into a four shape. So you should assume E1 and F1 have already been played when counting liberties in this case.": "白棋的眼形还不完整，以后还得在 {A} 补一手。黑棋要去杀它，得先让自己活，或者有十口气，因为白棋的大眼有很多气。",
"Also correct. Black captured the cutting stones. This variation is second best.": "这样也对，黑棋吃掉了切开自己的白子。这是第二好的走法。",
"Also correct. Black wins the capturing race but White's dead stones still have two liberties. There's a weak point at A, so Black will have to be careful if fighting breaks out along the bottom. This variation is the third best.": "这样也对，黑棋对杀获胜，但死掉的白子还有两口气，{A} 也有弱点。这是第三好的走法。",
"Correct. It's a one eye vs no eye capturing race. The White stones in the corner are dead.": "这是“有眼杀无眼”，角上的白子死了。",
"Correct. White can't extend from atari because Black would still capture. Black's tesuji (move 3 - T5) reduced White's liberties.": "白棋被打吃后往外长也会被提。黑3 下在 T5 是紧气的手筋。",
"Correct. White died completely because of 5 (P2).": "因为 P2 这一手，白棋整块都死了。",
"Correct. It's a ladder.": "这是征子，白棋跑不掉。",
"Correct. Black made shape successfully.": "黑棋走出了好形。",
"Correct. A and B are miai, so Black's alive.": "{A} 和 {B} 两个点，黑棋总能下到一个，所以活了。",
"Correct. This is a one step ko where Black takes first. It's much better for Black than the main variation because White A was a mistake.": "这是黑棋先提的紧劫。白棋 {A} 走错了，所以比主要变化更好。",
"Correct. Black has escaped.": "黑棋逃出去了。",
"Correct. It's a ten thousand year ko: http://senseis.xmp.net/?MannenKo This is the best result for both players.": "这是“万年劫”，谁先动手谁吃亏。它是双方最好的结果。",
"Correct. Black's unconditionally alive because White made a mistake with A.": "白棋 {A} 走错了，黑棋净活。",
"Also correct, but giving up Black's two stones is unnecessary and loses about 5-6 points compared to the main variation.": "这样也对，但没必要送掉两颗黑子，比主要变化亏五六目。",
"Correct. It's a good time to exchange A for B before making two eyes here, but that's a small detail.": "做两只眼以前，先用 {A} 换 {B} 更好，不过这是小细节。",
"Correct. Black's alive.": "黑棋活了。",
"Correct. Black can play at A and make a bulky five shape whenever he wants to (which is dead - http://senseis.xmp.net/?BulkyFive). If White plays at A, she ataris herself and Black can capture.": "黑棋随时可以下 {A}，让白棋只剩刀把五那样的死形。白棋自己下 {A}，就只剩一口气，会被提掉。",
"Correct. Black A is already played on the vital point of White's shape.": "黑棋 {A} 已经占住了白棋做眼的要点。",
"Correct, even though White tried to resist, it's still a ko.": "白棋想抵抗，结果还是打劫。",
"Correct. If Black had exchanged A for B earlier, it would be slightly better now, but that's a minor detail.": "黑棋早点用 {A} 换 {B} 会稍好，不过这是小细节。",
"Also correct. Playing this move at A is slightly more certain and connects Black along the edge. White might connect at A now and try to kill Black.": "这样也对。最后一手下在 {A} 更稳，黑棋能沿着边连上。",
"Also correct. The variations aren't duplicated for this branch. In the main variation, Black plays A first instead.": "这样也对。主要变化里，黑棋先下 {A}。",
"Correct. A and B are miai for Black. If White plays C, Black plays D. White's dead.": "{A} 和 {B} 黑棋总能下到一个。白棋下 {C}，黑棋就应 {D}。白棋死了。",
"Correct. It's a temporary seki between the groups A and B, but Black will capture White's surrounding stones and the seki will collapse.": "{A} 和 {B} 两块棋暂时双活，但黑棋会吃掉外面的白子，双活就散了，白棋还是死。",
"Also correct. White can make a ko (with ko captures at A and B) in this case, but Black has too many outside liberties for it to mean much.": "这样也对。白棋能在 {A} 和 {B} 做出劫来，但黑棋外面气太多，没有什么用。",
}


def build():
    lessons = [l for l in json.loads((ROOT/'cloud/builtin-lessons.json').read_text()) if l['id'].startswith('ggg-')]
    out, missing = {}, set()
    for lesson in lessons:
        path = lesson['source']['url'].split('/weekly-go-problems/')[1]
        root = sgf.Parser((sgf.DATA/'raw/weekly-go-problems'/path).read_text(encoding='utf-8-sig')).parse()
        def name(raw):
            x, y = sgf.coord(raw, 19)
            return 'ABCDEFGHJKLMNOPQRST'[x]+str(19-y)
        def visit(node, line):
            for child in node['children']:
                props = child['props']
                raw = (props.get('B') or props.get('W') or [''])[0]
                if raw in ('', 'tt'):
                    continue
                here = line+[sgf.coord(raw, 19)]
                text = ' '.join('\n'.join(props.get('C', [])).split())
                if sgf.SUCCESS.match(text):
                    if text.lower().rstrip('.') not in PLAIN:
                        zh = ZH.get(text)
                        labels = {v.split(':')[1]: name(v.split(':')[0]) for v in props.get('LB', [])}
                        # One SGF mentions A without labelling it.
                        if zh and '{A}' in zh and 'A' not in labels:
                            zh = '白棋不该这样走。' if "shouldn't play A" in text else None
                        if zh is None:
                            missing.add(text)
                        else:
                            out.setdefault(lesson['id'], []).append({'moves': here, 'text': zh.format(**labels)})
                visit(child, here)
        visit(root, [])
    if missing:
        raise SystemExit('untranslated:\n'+'\n'.join(sorted(missing)))
    target = HERE/'author-notes-zh.json'
    target.write_text(json.dumps({'version': 1, 'lessons': out}, ensure_ascii=False, separators=(',', ':'))+'\n', encoding='utf-8')
    print(len(out), 'lessons', sum(map(len, out.values())), 'notes')


if __name__ == '__main__':
    build()
