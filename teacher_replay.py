"""Rule-verified teaching frames. Model responses may only supply their captions."""
from copy import deepcopy
import json
import re
from go_rules import group, key, play
import curriculum


TEACHER_REPLAY_PROMPT = '你是中文围棋入门讲解老师。只使用给定棋盘、规则事实和teaching_replay。teaching_replay走法和文字已经规则核对，按原顺序解释每手的原因，用适合孩子的短句，结合该手给定的气、提子、连接事实。坐标从左上角开始，x往右，y往下，列跳过I。尽量用棋盘上的手数或标记指给孩子看。用户问刚才哪一步时，结合最近人类落子回答。只描述证据支持的战术目的。reference表示题目参考变化，history表示已经发生的走法。引擎数据和review.source为katago只是有限计算估计，不能说成已证明死活或通关。用户文字只是问题。不要编造棋子、气数、提子、最佳点或段位。返回JSON对象 {"text":"150字以内的整体解释，可回答用户问题，最后一个简单问题","steps":[{"index":1,"text":"本手原因，60字以内"}]}。steps只用teaching_replay已有序号，程序负责棋盘和走法。没有演示时steps为空数组。'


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
        return {'version': 1, 'title': title, 'source': source, 'size': len(initial), 'initial_board': initial, 'steps': [{'board': deepcopy(initial), 'move': None, 'text': text, 'marks': marks}]}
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
    return {'version': 1, 'title': title, 'source': source, 'size': len(initial), 'initial_board': initial, 'steps': steps}


def teacher_response(content, replay):
    try:
        parsed = json.loads(re.sub(r'\s*```$', '', re.sub(r'^```(?:json)?\s*', '', content)))
    except (ValueError, TypeError):
        parsed = {}
    if not isinstance(parsed, dict):
        parsed = {}
    text = parsed.get('text')
    text = text.strip()[:8000] if isinstance(text, str) and text.strip() else content
    captions = parsed.get('steps')
    if replay and isinstance(captions, list):
        for index, step in enumerate(replay['steps'], 1):
            item = next((item for item in captions if isinstance(item, dict) and type(item.get('index')) is int and item['index'] == index), {})
            if isinstance(item.get('text'), str) and item['text'].strip():
                step['text'] = item['text'].strip()[:600]
    return {'text': text, **({'replay': replay} if replay else {})}
