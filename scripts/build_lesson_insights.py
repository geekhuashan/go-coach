#!/usr/bin/env python3
"""Offline KataGo evidence for the bundled multi-move problems.

Writes moves and verdicts only; all wording is produced from them by
cloud/lesson-insights.mjs, which replays every move through the app rules.

  python3 scripts/build_lesson_insights.py --katago BIN --config CFG \
      --fast b10.bin.gz --strong b28.bin.gz [--work DIR] [--only ID ...]

Stage 1/2 search with the fast network, stage 3 re-checks each published wrong
move with the strong one. A contrast is kept only if both networks agree.
Raw engine answers are cached in --work so that wording changes need no rerun.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT/'scripts')]
from go_rules import group, key, play
import import_gogameguru as sgf

COLS = 'ABCDEFGHJKLMNOPQRST'
VISITS = {'root': 200, 'skip': 200, 'final': 200, 'step': 120, 'try': 160, 'check': 6}
ALIVE = 0.55      # mean ownership that counts as settled
SWING = 1.0       # ownership change that counts as a changed fate
LESSER = re.compile(r"\b(ko|seki)\b.*\bBlack can do better", re.I | re.S)
MIN_LOSS = 4.0    # points; smaller losses are never called wrong


def gtp(p, size):
    return 'pass' if p is None else COLS[p[0]]+str(size-p[1])


def point(text, size):
    return None if text.lower() == 'pass' else [COLS.index(text[0]), size-int(text[1:])]


def board_of(lesson):
    size = lesson.get('size') or 9
    board = [[0]*size for _ in range(size)]
    for s in lesson['stones']:
        board[s['y']][s['x']] = s['color']
    return board


def reference(lesson):
    line, node = [], lesson['tree']
    while node.get('children'):
        node = node['children'][0]
        line.append(node['move'])
    return line


def author_tries(lesson):
    """First moves the SGF author drew but never led to a Correct node."""
    path = lesson.get('source', {}).get('url', '').split('/weekly-go-problems/')
    if len(path) != 2:
        return []
    root = sgf.Parser((sgf.DATA/'raw/weekly-go-problems'/path[1]).read_text(encoding='utf-8-sig')).parse()
    note = lambda node: '\n'.join(node['props'].get('C', [])).strip()
    def solved(node):
        return bool(sgf.SUCCESS.match(note(node))) or any(map(solved, node['children']))
    size = lesson.get('size') or 9
    def move(node):
        raw = (node['props'].get('B') or node['props'].get('W') or [''])[0]
        return None if raw in ('', 'tt') else sgf.coord(raw, size)
    def lesser(node, line):
        """Line to the author's 'it is only a ko/seki, Black can do better' note."""
        found = LESSER.search(note(node))
        if found:
            return found[1].lower(), line
        return next((hit for c in node['children'] if move(c) for hit in [lesser(c, line+[move(c)])] if hit), None)
    return [(move(c), lesser(c, [])) for c in root['children']
            if 'BW'[lesson['to_play']-1] in c['props'] and move(c) and not solved(c)]


def region(lesson):
    size = lesson.get('size') or 9
    points = [(s['x'], s['y']) for s in lesson['stones']]
    def walk(node):
        for child in node.get('children', []):
            points.append(tuple(child['move']))
            walk(child)
    walk(lesson['tree'])
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return {(x, y) for x in range(max(0, min(xs)-2), min(size, max(xs)+3))
            for y in range(max(0, min(ys)-2), min(size, max(ys)+3))}


def query(lesson, tag, moves, visits):
    size, first = lesson.get('size') or 9, lesson['to_play']
    inside = region(lesson)
    avoid = [gtp((x, y), size) for x in range(size) for y in range(size) if (x, y) not in inside]
    return dict(id=lesson['id']+'|'+tag, boardXSize=size, boardYSize=size, rules='chinese', komi=7.5,
                initialStones=[['BW'[s['color']-1], gtp((s['x'], s['y']), size)] for s in lesson['stones']],
                initialPlayer='BW'[first-1],
                moves=[['BW'[(first-1+i) % 2], gtp(m, size)] for i, m in enumerate(moves)],
                maxVisits=visits, includeOwnership=True,
                **({'avoidMoves': [dict(player=p, moves=avoid, untilDepth=24) for p in 'BW']} if avoid else {}))


class Engine:
    def __init__(self, args, model, name):
        self.command = [args.katago, 'analysis', '-config', args.config, '-model', model, '-override-config',
                        'numAnalysisThreads=8,numSearchThreadsPerAnalysisThread=1,nnMaxBatchSize=8,'
                        'numNNServerThreadsPerModel=4,reportAnalysisWinratesAs=BLACK,logToStderr=false,logDir='+str(args.work/'log')]
        self.cache_path = args.work/(name+'.jsonl')
        self.cache = {}
        if self.cache_path.exists():
            for line in self.cache_path.read_text().splitlines():
                row = json.loads(line)
                self.cache[row['key']] = row

    def run(self, queries):
        keys = {q['id']: hashlib.sha256(json.dumps(q, sort_keys=True).encode()).hexdigest()[:20] for q in queries}
        todo = [q for q in queries if keys[q['id']] not in self.cache]
        if todo:
            # Feed from a file: thousands of large replies would otherwise deadlock two pipes.
            source = self.cache_path.with_suffix('.in')
            source.write_text('\n'.join(map(json.dumps, todo))+'\n')
            with source.open() as stdin, self.cache_path.open('a') as out:
                process = subprocess.Popen(self.command, stdin=stdin, stdout=subprocess.PIPE, text=True)
                done = 0
                for line in process.stdout:
                    if not line.startswith('{'):
                        continue
                    row = json.loads(line)
                    if 'error' in row:
                        raise SystemExit(f"{row.get('id')}: {row['error']}")
                    if 'rootInfo' not in row:
                        continue
                    info = sorted(row['moveInfos'], key=lambda m: m['order'])[:8]
                    kept = dict(key=keys[row['id']], id=row['id'], score=row['rootInfo']['scoreLead'],
                                visits=row['rootInfo']['visits'], own=[round(v, 2) for v in row['ownership']],
                                moves=[dict(move=m['move'], visits=m['visits'], prior=round(m['prior'], 4),
                                            score=round(m['scoreLead'], 2), pv=m['pv'][:14]) for m in info])
                    self.cache[kept['key']] = kept
                    out.write(json.dumps(kept)+'\n')
                    out.flush()
                    done += 1
                    if done % 100 == 0:
                        print(f'  {done}/{len(todo)}', flush=True)
                if process.wait():
                    raise SystemExit('KataGo failed')
        return {q['id'].split('|')[0]+'|'+q['id'].split('|')[1]: self.cache[keys[q['id']]] for q in queries}


def blocks(board):
    seen, out = set(), []
    for y, row in enumerate(board):
        for x, color in enumerate(row):
            if color and (x, y) not in seen:
                stones, _ = group(board, x, y)
                seen |= stones
                out.append((color, sorted(stones)))
    return out


def fate(row, stones, color, size):
    """Mean ownership from the block owner's side: 1 alive, -1 dead."""
    value = sum(row['own'][y*size+x] for x, y in stones)/len(stones)
    return value if color == 1 else -value


def legal(board, moves, color, limit=12):
    """Longest legal prefix, as the app itself would replay it."""
    seen, out = [key(board)], []
    for p in moves[:limit]:
        if p is None:
            break
        try:
            board, _ = play(board, *p, color, seen)
        except ValueError:
            break
        seen.append(key(board))
        out.append(p)
        color = 3-color
    return out, board, seen


def changed(good, bad, board, size):
    """Initial blocks whose fate differs between two evaluations."""
    out = []
    for color, stones in blocks(board):
        a, b = fate(good, stones, color, size), fate(bad, stones, color, size)
        if abs(a-b) >= SWING:
            out.append(dict(color=color, at=list(stones[0]), n=len(stones), good=round(a, 2), bad=round(b, 2)))
    return sorted(out, key=lambda b: -b['n'])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ('katago', 'config', 'fast', 'strong'):
        ap.add_argument('--'+name, required=True)
    ap.add_argument('--work', type=Path, default=ROOT/'.local/insights')
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--output', type=Path, default=ROOT/'cloud/lesson-insights.json')
    args = ap.parse_args()
    args.work.mkdir(parents=True, exist_ok=True)
    foundation = subprocess.run(['node', '--input-type=module', '-e',
        "import {foundationLessons} from './cloud/foundation.mjs';console.log(JSON.stringify(foundationLessons))"],
        cwd=ROOT, check=True, capture_output=True, text=True).stdout
    lessons = [l for l in json.loads(foundation)+json.loads((ROOT/'cloud/builtin-lessons.json').read_text())
               if l.get('tree') and (not args.only or l['id'] in args.only)]
    fast, strong = Engine(args, args.fast, 'fast'), Engine(args, args.strong, 'strong')
    lines = {l['id']: reference(l) for l in lessons}

    print('stage 1: answers, skipped moves', len(lessons), flush=True)
    queries = []
    for l in lessons:
        line = lines[l['id']]
        queries += [query(l, 'root', [], VISITS['root']), query(l, 'skip', [None], VISITS['skip']),
                    query(l, 'final', line, VISITS['final'])]
        queries += [query(l, f'step{i}', line[:i]+[None], VISITS['step']) for i in range(2, len(line), 2)]
    first = fast.run(queries)

    tries = {}
    for l in lessons:
        size, good = l.get('size') or 9, {tuple(c['move']) for c in l['tree']['children']}
        drawn = [p for p, _ in author_tries(l) if tuple(p) not in good]
        # Tempting = high policy, or the point the opponent takes when Black does nothing.
        found = [(m['prior'], point(m['move'], size)) for m in first[l['id']+'|root']['moves']]
        found = [p for _, p in sorted(found, key=lambda m: -m[0]) if p and tuple(p) not in good]
        picked = []
        for p in drawn[:2]+found:
            if p not in picked:
                picked.append(p)
        tries[l['id']] = [(p, p in drawn) for p in picked[:4]]
    print('stage 2: tempting moves', sum(map(len, tries.values())), flush=True)
    second = fast.run([query(l, f'try{p[0]},{p[1]}', [p], VISITS['try']) for l in lessons for p, _ in tries[l['id']]])

    chosen, checks = {}, []
    for l in lessons:
        size, sign = l.get('size') or 9, 1 if l['to_play'] == 1 else -1
        final, rows = first[l['id']+'|final'], []
        for p, drawn in tries[l['id']]:
            row = second[f"{l['id']}|try{p[0]},{p[1]}"]
            loss = sign*(final['score']-row['score'])
            fates = changed(final, row, board_of(l), size)
            if loss >= MIN_LOSS and fates:
                rows.append((not drawn, -loss, p, row, drawn))
        rows.sort(key=lambda r: r[0])
        chosen[l['id']] = rows[:2]
        checks += [query(l, 'final', lines[l['id']], VISITS['check']), query(l, 'skip', [None], VISITS['check'])]
        checks += [query(l, f'try{r[2][0]},{r[2][1]}', [r[2]], VISITS['check']) for r in rows[:2]]
    print('stage 3: strong check', len(checks), flush=True)
    third = strong.run(checks)

    result = {}
    for l in lessons:
        size, me, board = l.get('size') or 9, l['to_play'], board_of(l)
        sign, line, name = (1 if me == 1 else -1), lines[l['id']], l['id']
        final, sure = first[name+'|final'], third[name+'|final']
        pv = lambda row: [point(t, size) for t in row['moves'][0]['pv']] if row['moves'] else []
        def contrast(tag, row, prefix):
            """Keep only what both networks say, with the strong line when it is long enough."""
            check = third[name+'|'+tag]
            loss = min(sign*(final['score']-row['score']), sign*(sure['score']-check['score']))
            weak = {tuple(b['at']): b for b in changed(final, row, board, size)}
            fates = [b for b in changed(sure, check, board, size) if tuple(b['at']) in weak]
            if loss < MIN_LOSS or not fates:
                return None
            _, after, seen = legal(board, prefix, me) if prefix else ([], board, None)
            reply, _, _ = legal(after, pv(row), 3-me)
            if not reply:
                return None
            return dict(reply=reply, loss=round(loss, 1), fates=[[*b['at'], b['good'], b['bad']] for b in fates])
        out = dict(line=line)
        skip = contrast('skip', first[name+'|skip'], [])
        if skip:
            out['skip'] = skip
        wrong = []
        for _, _, p, row, drawn in chosen[name]:
            item = contrast(f'try{p[0]},{p[1]}', row, [p])
            if item:
                wrong.append(dict(move=p, **item, **({'author': True} if drawn else {})))
        # Author lines that only reach a ko or seki where a clean result exists.
        for p, found in author_tries(l):
            if found and found[1] and len(wrong) < 2 and p not in [w['move'] for w in wrong] and p not in [c['move'] for c in l['tree']['children']]:
                _, after, _ = legal(board, [p], me)
                reply, _, _ = legal(after, found[1], 3-me, 30)
                if reply == found[1]:
                    wrong.append(dict(move=p, reply=reply, lesser=found[0], author=True))
        if wrong:
            out['wrong'] = wrong
        _, end, _ = legal(board, line, me, 99)
        follow, _, _ = legal(end, pv(final), 3-me if len(line) % 2 else me, 10)
        # Fate of every initial block once the answer is played, both networks agreeing.
        fates = []
        for color, stones in blocks(board):
            a, b = fate(final, stones, color, size), fate(sure, stones, color, size)
            if min(a, b) >= ALIVE or max(a, b) <= -ALIVE:
                fates.append([*stones[0], 1 if a > 0 else 0])
        out.update(follow=follow, fates=fates, score=[round(final['score'], 1), round(sure['score'], 1)])
        steps = {}
        for i in range(2, len(line), 2):
            row = first[f'{name}|step{i}']
            loss = sign*(final['score']-row['score'])
            _, here, _ = legal(board, line[:i], me, 99)
            reply, _, _ = legal(here, pv(row), 3-me, 6)
            if loss >= MIN_LOSS and reply and changed(final, row, board, size):
                steps[i] = reply
        if steps:
            out['steps'] = steps
        result[name] = out
    if args.only and args.output.exists():
        result = {**json.loads(args.output.read_text())['lessons'], **result}
    args.output.write_text(json.dumps({'version': 1, 'lessons': result}, ensure_ascii=False, separators=(',', ':'))+'\n')
    print('written', len(result), 'skip', sum('skip' in r for r in result.values()),
          'wrong', sum('wrong' in r for r in result.values()))


if __name__ == '__main__':
    main()
