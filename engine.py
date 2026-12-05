"""Local KataGo analysis adapter. No cloud calls; one persistent engine process."""
import atexit
import hashlib
import json
import math
import os
from pathlib import Path
import queue
import shutil
import subprocess
import threading
import time
import uuid

ROOT = Path(__file__).resolve().parent
_lock = threading.Lock()
_process = None
_output = queue.Queue()
_status = "尚未启动"
_last_error = ""
COLS = "ABCDEFGHJKLMNOPQRSTUVWXYZ"


def _paths():
    binary = os.environ.get("GO_COACH_KATAGO") or shutil.which("katago")
    if not binary and Path("/opt/homebrew/bin/katago").exists():
        binary = "/opt/homebrew/bin/katago"
    model = os.environ.get("GO_COACH_MODEL")
    if not model:
        candidates = sorted(Path("/opt/homebrew/share/katago").glob("*b18*.bin.gz"))
        candidates += sorted((ROOT / ".local/models").glob("*.bin.gz"))
        model = str(candidates[0]) if candidates else None
    return binary, model


def info():
    binary, model = _paths()
    return {"available": bool(binary and model and Path(model).is_file()),
            "name": "KataGo · 本地陪练", "status": _status,
            "note": "棋力较强，可暂停、悔棋；不是校准的入门段位。", "error": _last_error,
            "busy": _lock.locked(), "ready": _ready()}


def _ready():
    return _process is not None and _process.poll() is None and _status == "已就绪"


def close():
    global _process
    if _process is not None:
        _process.terminate()
        try:
            _process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            _process.kill()
        _process = None


atexit.register(close)


def _start():
    global _process, _output, _status
    if _process is not None and _process.poll() is None:
        return
    binary, model = _paths()
    if not binary or not model:
        raise RuntimeError("本地 KataGo 或模型尚未安装，仍可练题和双人摆棋。")
    (ROOT / ".local").mkdir(exist_ok=True)
    _output = queue.Queue()
    _status = "首次加载中"
    log = open(ROOT / ".local/engine.log", "a", encoding="utf-8")
    command = [binary, "analysis", "-config", str(ROOT / "analysis.cfg"), "-model", model]
    human = Path(os.environ.get("GO_COACH_HUMAN_MODEL", Path(model).with_name("human.bin.gz")))
    if human.is_file():
        command.extend(["-human-model", str(human)])
    _process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=log, text=True, bufsize=1, cwd=ROOT)
    log.close()
    process, output = _process, _output

    def reader():
        for line in process.stdout:
            try:
                output.put(json.loads(line))
            except json.JSONDecodeError:
                continue
        output.put({"_exit": True})

    threading.Thread(target=reader, daemon=True).start()


def _check_size(size):
    if type(size) is not int or not 2 <= size <= len(COLS):
        raise ValueError("棋盘大小超出坐标支持范围。")


def coordinate(x, y, size):
    _check_size(size)
    if type(x) is not int or type(y) is not int or not 0 <= x < size or not 0 <= y < size:
        raise ValueError("落子坐标超出当前棋盘。")
    return COLS[x] + str(size - y)


def parse_move(value, size):
    _check_size(size)
    if not isinstance(value, str):
        raise RuntimeError("引擎返回了无效坐标。")
    value = value.strip().upper()
    if value == 'PASS':
        return {'pass': True}
    if len(value) < 2 or value[0] not in COLS or not value[1:].isascii() or not value[1:].isdigit():
        raise RuntimeError("引擎返回了无效坐标。")
    x, y = COLS.index(value[0]), size - int(value[1:])
    if not 0 <= x < size or not 0 <= y < size:
        raise RuntimeError("引擎返回的落点超出当前棋盘。")
    return {'x': x, 'y': y}


def analysis_query(state, request_id):
    """Encode both supported board sizes without a fixed coordinate origin."""
    size = state['size']
    _check_size(size)
    initial = state.get('initial_board', state['board'])
    if len(initial) != size or any(len(row) != size for row in initial):
        raise ValueError("初始局面尺寸与当前棋盘不一致。")
    moves = state.get('moves', []) if 'initial_board' in state else []
    return {
        'id': request_id, 'boardXSize': size, 'boardYSize': size,
        'initialStones': [['B' if c == 1 else 'W', coordinate(x, y, size)]
                          for y, row in enumerate(initial) for x, c in enumerate(row) if c],
        'initialPlayer': 'B' if state.get('initial_player', state['to_play']) == 1 else 'W',
        'moves': [['B' if m['color'] == 1 else 'W',
                   'pass' if m.get('pass') else coordinate(m['x'], m['y'], size)] for m in moves],
        'rules': {'ko': 'POSITIONAL', 'scoring': 'AREA', 'tax': 'NONE',
                  'suicide': False, 'hasButton': False, 'whiteHandicapBonus': '0'},
        'komi': 7.5, 'maxVisits': 64, 'includeOwnership': False,
    }


def _run_query(query, timeout=90):
    """Send one bounded request while the caller holds the process lock."""
    global _status, _last_error
    deadline = time.monotonic() + timeout
    _start()
    try:
        _process.stdin.write(json.dumps(query) + "\n")
        _process.stdin.flush()
        while time.monotonic() < deadline:
            result = _output.get(timeout=max(0.1, deadline - time.monotonic()))
            if result.get("_exit"):
                raise RuntimeError("KataGo 进程退出，请检查本地 engine.log。")
            if result.get("id") != query['id']:
                continue
            if "error" in result:
                raise RuntimeError(result["error"])
            if result.get("isDuringSearch"):
                continue
            if "moveInfos" not in result:
                continue
            _status, _last_error = "已就绪", ""
            return result
        raise RuntimeError("KataGo 分析超时，可继续练题，稍后再试。")
    except (OSError, queue.Empty, RuntimeError) as exc:
        _status, _last_error = "暂不可用", str(exc) or "分析超时"
        close()
        raise RuntimeError(_last_error) from exc


def analyze(state):
    if state.get('scoring') is True:
        return scoring_analysis(state)
    if not _lock.acquire(timeout=2):
        raise RuntimeError("当前 KataGo 正在计算另一手，请稍后重试。")
    try:
        query = analysis_query(state, uuid.uuid4().hex)
        result = _run_query(query, timeout=8)
        return {"revision":state["revision"], "engine":"KataGo", "perspective":"black",
                "rootInfo":result.get("rootInfo",{}), "moves":result["moveInfos"][:8]}
    finally:
        _lock.release()


def scoring_analysis(state):
    """Predict each intersection from the current board with either side first."""
    deadline = time.monotonic() + 12
    if not _lock.acquire(timeout=2):
        raise RuntimeError('KataGo 正忙，请稍后再数子。')
    try:
        ownership = []
        for player in (1, 2):
            # Completed games can contain two passes. Treat the actual position
            # as a fresh setup so both searches can investigate remaining play.
            position = {'size': state['size'], 'board': state['board'], 'to_play': player}
            query = analysis_query(position, 'scoring-' + uuid.uuid4().hex)
            query.update(maxVisits=128, includeOwnership=True,
                         overrideSettings={'maxTime': 3, 'reportAnalysisWinratesAs': 'BLACK'})
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise RuntimeError('KataGo 数子分析超时，请稍后重试。')
            raw = _run_query(query, timeout=min(5, remaining))
            values = raw.get('ownership')
            if not isinstance(values, list) or len(values) != state['size'] ** 2 or any(
                type(value) not in (int, float) or not math.isfinite(value) or not -1 <= value <= 1
                for value in values
            ):
                raise RuntimeError('KataGo 未返回完整归属预测。')
            ownership.append(values)
        return {'revision': state['revision'], 'engine': 'KataGo',
                'perspective': 'black', 'ownership': ownership}
    finally:
        _lock.release()


def warm(timeout=90):
    """Load the model with a one-visit query so the next real move starts warm."""
    if not _lock.acquire(timeout=2):
        return {"ok": True, "ready": _ready(), "busy": True}
    try:
        if not _ready():
            query = analysis_query({'size': 9, 'board': [[0] * 9 for _ in range(9)], 'to_play': 1},
                                   'warm-' + uuid.uuid4().hex)
            query['maxVisits'] = 1
            _run_query(query, timeout=timeout)
        return {"ok": True, "ready": True, "busy": False}
    finally:
        _lock.release()


def review_points(state):
    """Accept exactly two named board coordinates, never client query options."""
    value = state.get('review')
    if not isinstance(value, dict) or set(value) != {'candidate', 'reference'}:
        raise ValueError('复核需要候选和参考两个落点。')
    if type(state.get('to_play')) is not int or state['to_play'] not in (1,2):
        raise ValueError('复核先行方无效。')
    points = {}
    for label in ('candidate', 'reference'):
        point = value[label]
        if not isinstance(point, dict) or set(point) != {'x','y'}:
            raise ValueError('复核落点只允许 x、y 坐标。')
        points[label] = coordinate(point['x'], point['y'], state['size'])
        if state['board'][point['y']][point['x']] != 0:
            raise ValueError('复核落点必须为空点。')
    return points


def review(state):
    """Compare two root constraints; return evidence without a life/death verdict."""
    points = review_points(state)
    queries = {}
    for label, point in points.items():
        query = analysis_query(state, uuid.uuid4().hex)
        query.update(maxVisits=128, includeOwnership=True,
                     allowMoves=[{'player':'B' if state['to_play']==1 else 'W',
                                  'moves':[point], 'untilDepth':1}],
                     overrideSettings={'maxTime':3,'reportAnalysisWinratesAs':'BLACK'})
        queries[label] = query
    deadline = time.monotonic() + 12
    if not _lock.acquire(timeout=2):
        raise RuntimeError('KataGo 正忙，请稍后再复核。')
    try:
        result = {'revision':state['revision'],'engine':'KataGo','perspective':'black'}
        for label, query in queries.items():
            remaining = deadline - time.monotonic()
            if remaining <= 0: raise RuntimeError('KataGo 复核超时，请稍后重试。')
            raw = _run_query(query, timeout=min(6, remaining))
            moves, ownership = raw.get('moveInfos'), raw.get('ownership')
            if not isinstance(raw.get('rootInfo'), dict) or not isinstance(moves,list) or not moves:
                raise RuntimeError('KataGo 未返回完整复核信息。')
            if any(not isinstance(m,dict) or m.get('move')!=points[label] for m in moves):
                raise RuntimeError('KataGo 未返回指定根落点的复核信息。')
            if not isinstance(ownership,list) or len(ownership)!=state['size']**2:
                raise RuntimeError('KataGo 未返回完整归属预测。')
            result[label] = {'move':points[label], 'rootInfo':raw['rootInfo'],
                             'moves':moves[:8], 'ownership':ownership}
        return result
    finally:
        _lock.release()


def local_region(state):
    """Return validated empty points a problem reply must stay within, or None."""
    region = state.get('region')
    if region is None:
        return None
    size = state['size']
    if not isinstance(region, list) or not 0 < len(region) <= size * size:
        raise ValueError('局部范围无效。')
    points = []
    for point in region:
        if not isinstance(point, dict) or set(point) != {'x', 'y'}:
            raise ValueError('局部范围只允许 x、y 坐标。')
        name = coordinate(point['x'], point['y'], size)
        if state['board'][point['y']][point['x']] == 0 and name not in points:
            points.append(name)
    return points or None


def _group_liberties(board, x, y):
    size = len(board)
    color = board[y][x]
    seen, libs, stack = {(x, y)}, set(), [(x, y)]
    while stack:
        a, b = stack.pop()
        for nx, ny in ((a - 1, b), (a + 1, b), (a, b - 1), (a, b + 1)):
            if 0 <= nx < size and 0 <= ny < size:
                v = board[ny][nx]
                if v == 0:
                    libs.add((nx, ny))
                elif v == color and (nx, ny) not in seen:
                    seen.add((nx, ny))
                    stack.append((nx, ny))
    return seen, len(libs)


def _tsumego_framed_state(state, region_names):
    """Fill distant empty space outside the local fight so KataGo never chases empty-board territory."""
    size = state['size']
    orig = state['board']
    init = state.get('initial_board', orig)
    pts = [(x, y) for y in range(size) for x in range(size) if orig[y][x] or init[y][x]]
    for name in region_names:
        m = parse_move(name, size)
        if not m.get('pass'):
            pts.append((m['x'], m['y']))
    if not pts:
        return state, 7.5
    min_x, max_x = min(p[0] for p in pts), max(p[0] for p in pts)
    min_y, max_y = min(p[1] for p in pts), max(p[1] for p in pts)
    outside_total = size * size - (max_x - min_x + 1) * (max_y - min_y + 1)
    if outside_total < 24:
        return state, 7.5

    cx = 0 if min_x == 0 else (size - 1 if max_x == size - 1 else (min_x + max_x) / 2)
    cy = 0 if min_y == 0 else (size - 1 if max_y == size - 1 else (min_y + max_y) / 2)
    d_sum = {1: [], 2: []}
    for y in range(size):
        for x in range(size):
            c = init[y][x] or orig[y][x]
            if c in (1, 2):
                d_sum[c].append(abs(x - cx) + abs(y - cy))
    avg1 = sum(d_sum[1]) / len(d_sum[1]) if d_sum[1] else 0
    avg2 = sum(d_sum[2]) / len(d_sum[2]) if d_sum[2] else 0
    outer_color = 1 if avg1 > avg2 else 2
    inner_color = 3 - outer_color

    f_init = [row[:] for row in init]
    f_curr = [row[:] for row in orig]
    ring, far = [], []
    for y in range(size):
        for x in range(size):
            if min_x <= x <= max_x and min_y <= y <= max_y:
                continue
            dist = max(0, min_x - x, x - max_x, min_y - y, y - max_y)
            if dist == 1:
                continue  # 1-line buffer keeps local border liberties untouched
            (ring if dist <= 3 else far).append((x, y))

    placed = []
    for x, y in ring:
        if not (x % 3 == 1 and y % 3 == 1) and f_curr[y][x] == 0 and f_init[y][x] == 0:
            f_init[y][x] = f_curr[y][x] = outer_color
            placed.append((x, y))
    half = len(far) // 2
    for idx, (x, y) in enumerate(reversed(far)):
        col = inner_color if idx < half else outer_color
        if not (x % 3 == 1 and y % 3 == 1) and f_curr[y][x] == 0 and f_init[y][x] == 0:
            f_init[y][x] = f_curr[y][x] = col
            placed.append((x, y))

    for x, y in placed:
        if f_curr[y][x] and (_group_liberties(f_curr, x, y)[1] < 2 or _group_liberties(f_init, x, y)[1] < 2):
            f_curr[y][x] = f_init[y][x] = 0

    b_out = sum(1 for y in range(size) for x in range(size)
                if not (min_x <= x <= max_x and min_y <= y <= max_y) and f_curr[y][x] == 1)
    w_out = sum(1 for y in range(size) for x in range(size)
                if not (min_x <= x <= max_x and min_y <= y <= max_y) and f_curr[y][x] == 2)
    komi = max(-150.0, min(150.0, round(((b_out - w_out) * 9 / 8) * 2) / 2 + 0.5))
    framed = dict(state, board=f_curr, initial_board=f_init)
    return framed, komi


def _local_kill_score(move_info, state, sign):
    ownership = move_info.get('ownership')
    size = state['size']
    if not isinstance(ownership, list) or len(ownership) != size * size:
        return None
    board = state['board']
    initial = state.get('initial_board', board)
    opp = 3 - state['to_play']
    total = 0.0
    weight = 0.0
    for y in range(size):
        for x in range(size):
            c = board[y][x]
            if not c:
                continue
            w = 3.0 if (c == opp and initial[y][x] == opp) else (2.0 if c == opp else 1.0)
            total += ownership[y * size + x] * sign * w
            weight += w
    if weight == 0:
        return None
    lead = move_info.get('scoreLead')
    tie = (lead * sign * 0.005) if isinstance(lead, (int, float)) else 0.0
    return (total / weight) + tie


HUMAN_PROFILES = ('rank_20k', 'rank_17k', 'rank_14k', 'rank_10k', 'rank_6k', 'rank_2k')


def opponent_profile(state):
    level, seed = state.get('opponent_level'), state.get('opponent_seed')
    if (type(level) is not int or not 1 <= level <= len(HUMAN_PROFILES)
            or not isinstance(seed, str) or not seed.strip() or len(seed) > 256
            or state.get('region') is not None or state.get('scoring')):
        raise ValueError('Invalid matched opponent')
    return HUMAN_PROFILES[level - 1]


def best_is_pass(result):
    best = next((m for m in result['moveInfos'] if m.get('order') == 0), None)
    if not best:
        raise RuntimeError('KataGo 未完成停手判断。')
    return best['move'].lower() == 'pass'


def human_move(state):
    profile = opponent_profile(state)
    size = state['size']
    query = analysis_query(state, uuid.uuid4().hex)
    # Search decides only whether to finish. Every played stone comes from HumanSL.
    query.update(maxVisits=1, includePolicy=True, overrideSettings={
        'humanSLProfile': profile, 'ignorePreRootHistory': False,
        'rootNumSymmetriesToSample': 8,
    })
    if not _lock.acquire(timeout=2):
        raise RuntimeError('KataGo 正忙，请稍后重试。')
    try:
        result = _run_query(query, timeout=10)
        policy = result.get('humanPolicy')
        if (not isinstance(policy, list) or len(policy) != size * size + 1
                or any(type(p) not in (float, int) or not math.isfinite(p) or not (p == -1 or 0 <= p <= 1)
                       for p in policy) or not any(p > 0 for p in policy)):
            raise RuntimeError('KataGo 未返回本档棋力的落子分布。')
        reply = {'opponent_level': state['opponent_level']}
        # Confirm possible endings separately so a beginner's early pass
        # cannot end a playable game. The stronger search never chooses a stone.
        last_pass = query['moves'] and query['moves'][-1][1] == 'pass'
        normal = result.get('policy') or []
        if last_pass or policy[-1] == max(policy) or (normal and normal[-1] == max(normal)):
            check = analysis_query(state, uuid.uuid4().hex)
            if best_is_pass(_run_query(check, timeout=5)):
                return {**reply, 'pass': True}
    finally:
        _lock.release()
    # A seeded exponential race samples in proportion to each legal weight.
    # Small rounding differences between servers rarely change the winner.
    key = json.dumps([state['opponent_seed'], profile, state['to_play'], state['board'],
                      query['moves']], separators=(',', ':')).encode()
    winner, lowest = None, math.inf
    for i, probability in enumerate(policy[:-1]):
        y, x = divmod(i, size)
        if probability <= 0 or state['board'][y][x]:
            continue
        digest = hashlib.sha256(key + i.to_bytes(2, 'big')).digest()
        uniform = (int.from_bytes(digest[:6], 'big') + 0.5) / (1 << 48)
        score = -math.log(uniform) / probability
        if score < lowest:
            winner, lowest = (x, y), score
    if winner is None:
        raise RuntimeError('KataGo 未返回合法落点。')
    return dict(reply, x=winner[0], y=winner[1])


def choose_move(state):
    if 'opponent_level' in state or 'opponent_seed' in state:
        return human_move(state)
    region = local_region(state)
    if region:
        # Problems are local fights: frame distant empty space so outside territory is worth 0,
        # keep both sides inside the local box for 6 plies, and prefer killing target stones.
        if not _lock.acquire(timeout=2):
            raise RuntimeError("当前 KataGo 正在计算另一手，请稍后重试。")
        try:
            framed, komi = _tsumego_framed_state(state, region)
            query = analysis_query(framed, uuid.uuid4().hex)
            mover = 'B' if state['to_play'] == 1 else 'W'
            other = 'W' if mover == 'B' else 'B'
            query.update(
                komi=komi,
                maxVisits=220,
                includeMovesOwnership=True,
                allowMoves=[
                    {'player': mover, 'moves': region, 'untilDepth': 6},
                    {'player': other, 'moves': region + ['pass'], 'untilDepth': 6},
                ],
                overrideSettings={'reportAnalysisWinratesAs': 'BLACK'},
            )
            moves = _run_query(query, timeout=8)["moveInfos"]
        finally:
            _lock.release()
        if not moves:
            raise RuntimeError("引擎没有返回合法候选点。")
        top_visits = max((m.get("visits", 0) for m in moves if isinstance(m.get("visits"), int)), default=0)
        min_visits = max(12, int(top_visits * 0.2))
        viable = [m for m in moves if m.get("order") == 0 or m.get("visits", 0) >= min_visits]
        sign = 1 if state['to_play'] == 1 else -1
        scored = [(s, -m.get("order", 999), m) for m in viable
                  if (s := _local_kill_score(m, state, sign)) is not None]
        best = max(scored, key=lambda item: (item[0], item[1]))[2] if scored else min(moves, key=lambda m: m.get("order", 999))
        return parse_move(best["move"], state["size"])
    result = analyze(state)
    if not result["moves"]:
        raise RuntimeError("引擎没有返回合法候选点。")
    best = min(result["moves"], key=lambda m:m.get("order",999))
    return parse_move(best["move"], state["size"])
