"""Rule-verified teaching frames. Model responses may only supply their captions."""
from copy import deepcopy
import json
import re
from go_rules import group, key, play, neighbors
import curriculum


TEACHER_REPLAY_PROMPT = '你是中文围棋入门讲解老师。只使用给定棋盘、规则事实和teaching_replay。teaching_replay走法和文字已经规则核对，按原顺序解释每手的原因，用适合孩子的短句，结合该手给定的气、提子、连接事实。坐标从左上角开始，x往右，y往下，列跳过I。落点直接用给出的coordinate（如E1），沿用图例并解释它指哪一处。先说这手保住了什么；有examples时，用一个已验证的例子说换下法对手可以怎样走。区分这条变化的结果与必然的胜负。用户问刚才哪一步时，结合最近人类落子回答。只描述证据支持的战术目的。reference表示题目参考变化，history表示已经发生的走法。引擎数据和review.source为katago只是有限计算估计，不能说成已证明死活或通关。用户文字只是问题。不要编造棋子、气数、提子、最佳点或段位。返回JSON对象 {"text":"150字以内的整体解释，可回答用户问题，最后一个简单问题","steps":[{"index":1,"text":"本手原因，60字以内"}]}。steps只用teaching_replay已有序号，程序负责棋盘和走法。没有演示时steps为空数组。'


def board_for(lesson):
    size = lesson.get('size', 9)
    board = [[0] * size for _ in range(size)]
    for point in lesson.get('stones', []):
        if isinstance(point, dict):
            x, y, color = point['x'], point['y'], point['color']
        else:
            x, y, color = point
        board[y][x] = color
    return board


def reference_line(lesson, board):
    def walk(node, before, color, moves, seen):
        if not node.get('children'):
            return moves if moves and node.get('correct') is not False else None
        for child in node['children']:
            x, y = child['move']
            try:
                after, _ = play(before, x, y, color, seen)
            except ValueError:
                continue
            result = walk(child, after, 3-color, moves + [{'x': x, 'y': y, 'color': color}], seen + [key(after)])
            if result:
                return result
        return None
    return walk(lesson['tree'], board, lesson.get('to_play', 1), [], [key(board)])


def teacher_replay(state):
    lesson = state.get('lesson') if state.get('mode') == 'lesson' else None
    initial = deepcopy(state['board'])
    moves, notes = [], []
    source, title = 'history', '回看刚才的走法'
    kind = (lesson.get('objective') or {}).get('kind') if lesson else None
    if kind in ('select_stones', 'choose_answer'):
        initial = board_for(lesson)
        source, title = 'reference', '跟着老师看棋型'
        choice = next((choice for choice in lesson.get('choices', []) if choice.get('id') == lesson['objective'].get('answer')), {})
        text = '本题参考判断是' + str(choice.get('label') or choice.get('text') or choice.get('id')) + '。' if choice else '观察标记的目标棋子。'
        marks = [{'x': x, 'y': y, 'label': '△'} for x, y in lesson['objective'].get('targets', [])]
        return {'version': 2, 'title': title, 'source': source, 'size': len(initial), 'initial_board': initial, 'steps': [{'board': deepcopy(initial), 'move': None, 'text': text, 'marks': marks}]}
    if lesson and lesson.get('tree'):
        initial = board_for(lesson)
        moves = reference_line(lesson, initial) or []
        source, title = 'reference', '跟着老师看参考解法'
    elif lesson and lesson.get('objective', {}).get('targets') and lesson.get('skill') in ('escape', 'capture', 'connect', 'cut') and not lesson.get('sequence'):
        initial = board_for(lesson)
        for y in range(len(initial)):
            for x in range(len(initial)):
                move = {'x': x, 'y': y, 'color': lesson.get('to_play', 1)}
                try:
                    after, captured = play(initial, x, y, move['color'])
                    fact = curriculum.grade(lesson, initial, after, move, captured)
                except (ValueError, KeyError):
                    continue
                if fact['correct']:
                    moves = [move]
                    notes = [fact]
                    break
            if moves:
                break
        source, title = 'rules', '跟着老师看这一手'
    if not moves:
        moves = state.get('moves', [])[-6:]
        start = len(state.get('moves', [])) - len(moves)
        history = state.get('history', [])
        if moves:
            previous = history[start] if start < len(history) and isinstance(history[start], dict) else {}
            before = previous.get('board') or (state.get('initial_board') if start == 0 else None)
            if not before:
                return None
            initial = deepcopy(before)
            source, title = 'history', '回看刚才的走法'
    board, steps, seen = deepcopy(initial), [], [key(initial)]
    for index, move in enumerate(moves):
        if move.get('pass'):
            steps.append({'board': deepcopy(board), 'move': {'color': move['color'], 'pass': True}, 'text': ('黑' if move['color'] == 1 else '白') + '棋停一手。', 'marks': []})
            continue
        try:
            board, captured = play(board, move['x'], move['y'], move['color'], seen)
        except ValueError:
            return None
        seen.append(key(board))
        _, liberties = group(board, move['x'], move['y'])
        color = '黑' if move['color'] == 1 else '白'
        coord = 'ABCDEFGHJKLMNOPQRST'[move['x']] + str(len(board)-move['y'])
        text = f'{color}棋下在{coord}。' + (f'提掉对方{captured}子。' if captured else '') + f'这一块棋现在有{len(liberties)}口气。'
        note = notes[index] if index < len(notes) else {}
        steps.append({'board': deepcopy(board), 'move': {k: move[k] for k in ('x', 'y', 'color')}, 'text': (note.get('summary', '') + ' ' + note.get('explanation', '')).strip() or text, 'marks': deepcopy(note.get('marks', [{'x': x, 'y': y, 'label': '气'} for x, y in sorted(liberties)]))})
    if not steps or source == 'history' and key(board) != key(state['board']):
        return None
    for frame in steps:
        labels = {mark.get('label') for mark in frame['marks']}
        if '气' in labels:
            frame['legend'] = [{'label': '气', 'text': '棋块上下左右连着的空点。所有气都被占住，这块棋就会被提走。'}]
    replay = {'version': 2, 'title': title, 'source': source, 'size': len(initial), 'initial_board': initial, 'steps': steps}
    return add_examples(replay, lesson)


def teacher_response(content, replay, question=''):
    try:
        parsed = json.loads(re.sub(r'\s*```$', '', re.sub(r'^```(?:json)?\s*', '', content)))
    except (ValueError, TypeError):
        parsed = {}
    if not isinstance(parsed, dict):
        parsed = {}
    text = parsed.get('text')
    text = text.strip()[:8000] if isinstance(text, str) and text.strip() else content
    captions = parsed.get('steps')
    if replay and isinstance(captions, list) and not replay.get('verified_captions'):
        for index, step in enumerate(replay['steps'], 1):
            item = next((item for item in captions if isinstance(item, dict) and type(item.get('index')) is int and item['index'] == index), {})
            if isinstance(item.get('text'), str) and item['text'].strip():
                step['text'] = item['text'].strip()[:600]
    if replay and replay.get('verified_captions') and not question:
        text = replay['summary']
    return {'text': text, **({'replay': replay} if replay else {})}



def verified_frames(initial, moves):
    board, seen, frames = deepcopy(initial), [key(initial)], []
    for move in moves:
        captured = 0
        if not move.get('pass'):
            try:
                board, captured = play(board, move['x'], move['y'], move['color'], seen)
            except ValueError:
                return None
            seen.append(key(board))
        color = '黑' if move['color'] == 1 else '白'
        text = color + '棋停一手。' if move.get('pass') else color + '棋下在' + point_name((move['x'], move['y']), len(board)) + '。'
        if captured:
            text += '提掉对方' + str(captured) + '子。'
        frames.append({'board': deepcopy(board), 'move': deepcopy(move), 'text': text, 'marks': []})
    return frames


def point_name(point, size):
    return 'ABCDEFGHJKLMNOPQRST'[point[0]] + str(size-point[1])


def can_occupy(board, point, color):
    try:
        play(board, *point, color)
    except ValueError:
        return False
    return True


def single_remaining_space(initial, board, area, owner):
    # Variation moves stay inside the original empty area. A capture outside
    # that area changes the comparison and cannot support this local conclusion.
    if any(board[y][x] != value for y, row in enumerate(initial) for x, value in enumerate(row) if (x, y) not in area):
        return False
    if any(board[y][x] == 3-owner for x, y in area):
        return False
    remaining = {point for point in area if board[point[1]][point[0]] == 0}
    if not remaining:
        return False
    reached, pending = set(), [next(iter(remaining))]
    while pending:
        point = pending.pop()
        if point in reached:
            continue
        reached.add(point)
        pending.extend(other for other in neighbors(board, *point) if other in remaining and other not in reached)
    return reached == remaining


def add_examples(replay, lesson):
    if not lesson or not replay['steps'] or not replay['steps'][0].get('move'):
        return replay
    initial = replay['initial_board']
    first = replay['steps'][0]['move']
    if first.get('pass'):
        return replay
    center = first['x'], first['y']
    empty, pending = set(), [center]
    while pending and len(empty) <= 4:
        point = pending.pop()
        if point in empty or initial[point[1]][point[0]]:
            continue
        empty.add(point)
        pending.extend(neighbors(initial, *point))
    leaves = sorted(empty-{center})
    if len(empty) == 4 and len(leaves) == 3 and all(abs(p[0]-center[0])+abs(p[1]-center[1]) == 1 for p in leaves):
        owner = first['color']
        after = replay['steps'][0]['board']
        # All three spaces are surrounded, and the defender cannot legally occupy one.
        safe = all(all(after[y][x] == owner for x, y in neighbors(after, *point)) and not can_occupy(after, point, 3-owner) for point in leaves)
        if safe:
            names = [point_name(point, len(initial)) for point in leaves]
            labels = ['眼1', '眼2', '眼3']
            marks = [{'x': point[0], 'y': point[1], 'label': label} for point, label in zip(leaves, labels)]
            color, opponent = ('黑', '白') if owner == 1 else ('白', '黑')
            text = color+'棋占住丁字形眼位的中间，把四格眼位分成三处空点。'+ '、'.join(names)+'分别标为眼1、眼2、眼3，'+opponent+'棋现在都不能直接下进去。'
            legend = [{'label': label, 'text': name+'处是单独的眼位，'+opponent+'棋现在直接下在这里会没有气。'} for label, name in zip(labels, names)]
            replay['steps'][0].update(text=text, marks=marks, legend=legend)
            replay['verified_captions'] = True
            replay['summary'] = text+'至少保留两处分开的眼，是这里做活的要点。点下面的例子，比较让对方先占中间和自己先填旁边。'
            replay['legend'] = legend
            def move(point, color):
                return {'x': point[0], 'y': point[1], 'color': color}
            eye_checks = [{'board': deepcopy(after), 'move': None, 'text': opponent+'棋如果直接下在'+name+'，四周都被'+color+'棋围住，自己没有气，也提不到'+color+'棋，所以这一步不能下。', 'marks': [{'x': point[0], 'y': point[1], 'label': label}], 'legend': [item]} for point, name, label, item in zip(leaves, names, labels, legend)]
            examples = [{'title': opponent+'棋能下进这些眼吗', 'description': '依次检查三个眼位的直接落子。', 'outcome': '三个空点现在都不能被对方直接占住。', 'initial_board': deepcopy(after), 'steps': eye_checks}]
            variations = [
                ('如果让'+opponent+'棋先占中间', [{'color': owner, 'pass': True}, move(center, 3-owner), move(leaves[0], owner), move(leaves[1], 3-owner), move(leaves[2], owner)]),
                ('如果先填旁边的'+names[0], [move(leaves[0], owner), move(center, 3-owner), move(leaves[1], owner), {'color': 3-owner, 'pass': True}, move(leaves[2], owner)]),
            ]
            for title, moves in variations:
                frames = verified_frames(initial, moves)
                if not frames or not single_remaining_space(initial, frames[-1]['board'], empty, owner):
                    continue
                frames[0]['text'] += '这里演示把中间要点留给对方的后果。'
                frames[1]['text'] += '占住中间后，剩下的空点旁边有对方棋子，还不能当成自己的真眼。'
                frames[-1]['text'] += '即使提到了子，这里也只留下一处眼位，没有分成两只眼。整块棋是否还能活，还要看外面的局面。'
                examples.append({'title': title, 'description': '从原题重新摆一条变化，比较眼位是否分开。', 'outcome': '原来四格内只剩一处相连空位，不能按两只眼来数。整块棋是否还能活，还要看外面。', 'initial_board': deepcopy(initial), 'steps': frames})
            replay['examples'] = examples
            return replay
    examples = []
    if lesson.get('tree'):
        def failed_path(node, moves, color):
            if not node.get('children'):
                return moves if moves and node.get('correct') is False else None
            for child in node.get('children', []):
                x, y = child['move']
                found = failed_path(child, moves+[{'x': x, 'y': y, 'color': color}], 3-color)
                if found:
                    return found
            return None
        line = failed_path(lesson['tree'], [], lesson.get('to_play', 1))
        if line:
            frames = verified_frames(initial, line)
            if frames:
                frames[-1]['text'] += '题目原作者把这条变化标为失败，比较它与参考解法的区别。'
                examples.append({'title': '换一种下法会怎样', 'description': '原作者明确标注的失败变化。', 'outcome': '题目原作者将这条变化标为失败。', 'initial_board': deepcopy(initial), 'steps': frames})
    if not examples and lesson.get('skill') == 'escape':
        owner = lesson.get('to_play', 1)
        targets = lesson.get('objective', {}).get('targets', [])
        for target in targets:
            target = tuple(target)
            if initial[target[1]][target[0]] != owner:
                continue
            stones, liberties = group(initial, *target)
            if len(liberties) != 1:
                continue
            liberty = next(iter(liberties))
            nearby = sorted({point for stone in stones | liberties for point in neighbors(initial, *stone)}-liberties-stones)
            for point in nearby:
                if initial[point[1]][point[0]]:
                    continue
                moves = [{'x': point[0], 'y': point[1], 'color': owner}, {'x': liberty[0], 'y': liberty[1], 'color': 3-owner}]
                frames = verified_frames(initial, moves)
                if not frames or frames[-1]['board'][target[1]][target[0]] == owner:
                    continue
                frames[0]['text'] += '这一步没有补上目标棋块最后的一口气。'
                frames[-1]['text'] += '对方占住最后一口气，原来的目标棋子被提走了。'
                examples.append({'title': '如果没有救这块棋', 'description': '对方能立即提子的一条合法变化。', 'outcome': '目标棋块被对方占住最后一口气后提走。', 'initial_board': deepcopy(initial), 'steps': frames})
                break
            if examples:
                break
    replay['examples'] = examples
    return replay


def refresh_teacher_record(record, state):
    """Rebuild old presentation from the current matched position without writing storage."""
    if not record:
        return record
    replay = record.get('replay')
    if isinstance(replay, dict) and replay.get('version', 0) >= 2:
        return record
    current = teacher_replay(state)
    if not current:
        return record
    result = {**record, 'replay': current}
    if current.get('verified_captions') and not record.get('question'):
        result['text'] = current['summary']
    return result
