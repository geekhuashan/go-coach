"""Read-only free-game growth and standing-stone Chinese-area preview."""
from datetime import datetime
import math
from go_rules import group

METHOD = 'family-go-free-play-v1'
LEVEL_XP = 30
MIN_MOVES = 6


def count_area(board):
    return _area_score(board)[0]


def _area_score(board):
    size = len(board) if isinstance(board, list) else 0
    if size not in (9, 19) or any(not isinstance(row, list) or len(row) != size or any(type(value) is not int or value not in (0, 1, 2) for value in row) for row in board):
        raise ValueError('棋盘无法数子。')
    area = {1: 0, 2: 0}
    stones = {1: 0, 2: 0}
    territory = [[0] * size for _ in range(size)]
    seen = set()
    for y in range(size):
        for x in range(size):
            if board[y][x]:
                area[board[y][x]] += 1
                stones[board[y][x]] += 1
                continue
            if (x, y) in seen:
                continue
            queue = [(x, y)]
            borders = set()
            seen.add((x, y))
            for cx, cy in queue:
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if not 0 <= nx < size or not 0 <= ny < size:
                        continue
                    if board[ny][nx]:
                        borders.add(board[ny][nx])
                    elif (nx, ny) not in seen:
                        seen.add((nx, ny))
                        queue.append((nx, ny))
            if len(borders) == 1:
                owner = next(iter(borders))
                area[owner] += len(queue)
                for cx, cy in queue:
                    territory[cy][cx] = owner
    black, white = area[1], area[2] + 7.5
    score = dict(method='chinese-area-standing-v1', black_area=area[1], white_area=area[2], komi=7.5, black_total=black, white_total=white, winner='draw' if black == white else 'black' if black > white else 'white')
    return score, stones, territory


def _stone_points(board, points):
    if not isinstance(points, list):
        raise ValueError('死子标记格式无效。')
    found = set()
    size = len(board)
    for point in points:
        if not isinstance(point, list) or len(point) != 2 or any(type(value) is not int or not 0 <= value < size for value in point):
            raise ValueError('死子坐标无效。')
        x, y = point
        if not board[y][x] or (x, y) in found:
            raise ValueError('死子标记须为互不重复的棋子。')
        found.add((x, y))
    for x, y in found:
        if not set(group(board, x, y)[0]).issubset(found):
            raise ValueError('请按整块棋标记死子。')
    return [list(point) for point in sorted(found, key=lambda point: (point[1], point[0]))]


def score_with_dead(board, dead, *, uncertain=None, source='unavailable', adjusted=False):
    count_area(board)
    if source not in ('katago', 'unavailable') or type(adjusted) is not bool:
        raise ValueError('数子来源无效。')
    removed = _stone_points(board, dead)
    pending = _stone_points(board, [] if uncertain is None else uncertain)
    if set(map(tuple, removed)) & set(map(tuple, pending)):
        raise ValueError('死子和待核对棋子不能重叠。')
    cleaned = [row[:] for row in board]
    counts = {1: 0, 2: 0}
    for x, y in removed:
        counts[cleaned[y][x]] += 1
        cleaned[y][x] = 0
    score, stones, territory = _area_score(cleaned)
    return dict(score, dead=removed, uncertain=pending, territory=territory, source=source, adjusted=adjusted,
                removed_black=counts[1], removed_white=counts[2], black_stones=stones[1], white_stones=stones[2],
                black_territory=score['black_area']-stones[1], white_territory=score['white_area']-stones[2])


def score_position(board, ownership=None):
    count_area(board)
    size = len(board)
    valid = isinstance(ownership, list) and len(ownership) == 2 and all(
        isinstance(values, list) and len(values) == size*size and all(
            type(value) in (int, float) and math.isfinite(value) and -1 <= value <= 1 for value in values)
        for values in ownership)
    dead, uncertain, seen = [], [], set()
    for y in range(size):
        for x in range(size):
            if not board[y][x] or (x, y) in seen:
                continue
            stones = group(board, x, y)[0]
            seen.update(stones)
            sign = 1 if board[y][x] == 1 else -1
            if valid and all(values[b*size+a]*sign <= -0.95 for a, b in stones for values in ownership):
                dead.extend(map(list, stones))
            elif not valid or not all(values[b*size+a]*sign >= 0.8 for a, b in stones for values in ownership):
                uncertain.extend(map(list, stones))
    return score_with_dead(board, dead, uncertain=uncertain, source='katago' if valid else 'unavailable')


def verify_score(board, score):
    try:
        if not isinstance(score, dict):
            return False
        if 'dead' not in score:
            expected = count_area(board)
        else:
            expected = score_with_dead(board, score['dead'], uncertain=score.get('uncertain'), source=score.get('source'), adjusted=score.get('adjusted'))
        return all(score.get(field) == value for field, value in expected.items())
    except (ValueError, TypeError, IndexError, KeyError):
        return False


def scoring_requested(state):
    request = (state.get('match') or {}).get('score_request') or {}
    return bool(state.get('ended') and request.get('version') == 1 and isinstance(request.get('profile_id'), str) and
                request.get('move_number') == len(state.get('moves', [])) and
                request.get('passes') == state.get('passes') and
                request.get('to_play') == state.get('to_play') and
                request.get('board') == ''.join(str(cell) for row in state['board'] for cell in row) and
                any((state.get('match') or {}).get(side, {}).get('profile_id') == request.get('profile_id') for side in ('black', 'white')))


def valid_area_result(state, result):
    try:
        score=result.get('score')
        two_passes = state.get('passes', 0) >= 2 and len(state.get('moves', [])) >= 2 and all(move.get('pass') is True for move in state['moves'][-2:])
        return (two_passes or scoring_requested(state)) and verify_score(state.get('board'),score) and result.get('winner') == score['winner']
    except (ValueError, TypeError):
        return False


def free_play_award(state, profile_id):
    state = state or {}
    match = state.get('match') or {}
    if state.get('mode') != 'free' or not match or profile_id not in [match.get(side, {}).get('profile_id') for side in ('black', 'white')]:
        return None
    award = dict(id=match.get('id'), status='ineligible', points=0, outcome=None, reason='')
    result = match.get('result')
    if not result:
        pending=match.get('result_proposal') or match.get('score_proposal')
        reason='等待另一位参与者确认结果。' if match.get('result_proposal') else '请复核数子并确认结果。' if match.get('score_proposal') else '完成对局并确认结果后结算。'
        return dict(award, status='awaiting_confirmation' if pending else 'playing', reason=reason)
    size = state.get('size')
    initial = state.get('initial_board')
    if not state.get('ended') or state.get('demo_active') or state.get('match_id') != match.get('id') or size not in (9, 19) or not isinstance(initial, list) or len(initial) != size or any(not isinstance(row, list) or len(row) != size or any(type(value) is not int or value != 0 for value in row) for row in initial):
        return dict(award, reason='这局缺少可核对的完整自由对局记录。')
    human_ids = [match[side].get('profile_id') for side in ('black', 'white') if match.get(side, {}).get('type') == 'human']
    confirmed = result.get('confirmed_by')
    try:
        datetime.fromisoformat(result.get('confirmed_at', '').replace('Z', '+00:00'))
        valid_time = True
    except (ValueError, TypeError, AttributeError):
        valid_time = False
    if result.get('winner') not in ('black', 'white', 'draw') or not valid_time or not isinstance(confirmed, list) or any(not isinstance(identity, str) for identity in confirmed) or len(set(confirmed)) != len(confirmed) or any(identity not in human_ids for identity in confirmed):
        return dict(award, reason='对局结果缺少有效确认。')
    if result.get('reason') == 'area_confirmed' and not valid_area_result(state, result):
        return dict(award, reason='数子结果与最终棋盘不一致。')
    if match.get('mode') == 'two_player':
        resigned_side = 'white' if result['winner'] == 'black' else 'black' if result['winner'] == 'white' else None
        resigned = result.get('reason') == 'resign' and resigned_side and confirmed == [match[resigned_side].get('profile_id')]
        agreed = result.get('reason') in ('both_confirmed', 'area_confirmed') and len(confirmed) == 2
        if len(human_ids) != 2 or len(set(human_ids)) != 2 or not (resigned or agreed):
            return dict(award, reason='结果需要本人明确认输或双方确认。')
    elif match.get('mode') == 'human_ai':
        human_side = 'black' if match.get('human_color') == 1 else 'white' if match.get('human_color') == 2 else None
        other = 'white' if human_side == 'black' else 'black'
        if not human_side or len(human_ids) != 1 or match.get(human_side, {}).get('profile_id') != profile_id or match.get(other, {}).get('type') != 'ai' or result.get('reason') not in ('resign', 'area_confirmed') or result.get('reason') == 'resign' and result['winner'] != other or confirmed != [profile_id]:
            return dict(award, reason='人机结果需要本人认输或确认服务端数子。')
    else:
        return dict(award, reason='此模式没有自由对局积分。')
    moves = state.get('moves')
    if not isinstance(moves, list):
        return dict(award, reason='这局缺少落子记录。')
    counts = {1: 0, 2: 0}
    for index, move in enumerate(moves):
        if not isinstance(move, dict) or move.get('color') != 1 + index % 2 or type(move.get('pass')) is not bool or not move['pass'] and any(type(move.get(axis)) is not int or not 0 <= move[axis] < size for axis in ('x', 'y')):
            return dict(award, reason='这局落子记录无法核对。')
        if not move['pass']:
            counts[move['color']] += 1
    if min(counts.values()) < MIN_MOVES:
        return dict(award, reason='双方各落子6手后完成的对局才积累自由积分，停一手不计入。')
    side = 'black' if match['black'].get('profile_id') == profile_id else 'white'
    outcome = 'draw' if result['winner'] == 'draw' else 'win' if result['winner'] == side else 'loss'
    points = dict(win=13, draw=11, loss=10)[outcome]
    return dict(award, status='awarded', points=points, outcome=outcome, reason=f'本局已确认，获得{points}自由积分。')


def free_play_for(states, profile_id, current_state=None):
    unique, conflicts = {}, set()
    for state in states:
        identity = (state.get('match') or {}).get('id')
        if not isinstance(identity, str) or not identity:
            continue
        if identity in unique and unique[identity] != state:
            conflicts.add(identity)
        else:
            unique[identity] = state
    awards = [free_play_award(state, profile_id) for identity, state in unique.items() if identity not in conflicts]
    awards = [award for award in awards if award and award['status'] == 'awarded']
    xp = sum(award['points'] for award in awards)
    current = free_play_award(current_state, profile_id)
    if current and current['status'] == 'awarded' and not any(award['id'] == current['id'] and award['points'] == current['points'] for award in awards):
        current.update(status='ineligible', points=0, reason='这局尚未保存为唯一确认结果。')
    return dict(method=METHOD, xp=xp, level=1 + xp // LEVEL_XP, level_xp=xp % LEVEL_XP, next_level_xp=LEVEL_XP, xp_to_next=LEVEL_XP - xp % LEVEL_XP, settled_matches=len(awards), wins=sum(award['outcome'] == 'win' for award in awards), draws=sum(award['outcome'] == 'draw' for award in awards), losses=sum(award['outcome'] == 'loss' for award in awards), current_match=current, note='自由等级记录完整对局积累，正式围棋段位需另行评定。')
