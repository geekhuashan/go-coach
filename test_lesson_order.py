"""Original positions for offline three-ply order proofs and teaching payloads."""
import copy
import unittest
from unittest.mock import patch

import curriculum
import engine
import lesson_review
import server
import test_profiles
from go_rules import group, key, play
from teacher_replay import teacher_replay


def exercise(size=9, owner=1, variant=0, closed=False):
    def transform(point):
        x, y = point
        if variant >= 4:
            x = size-1-x
        for _ in range(variant % 4):
            x, y = size-1-y, x
        return x, y

    # Two separate white stones. The central gap connects them if left open.
    pieces = [(2, 1, 2), (4, 1, 2), (1, 0, 1), (2, 2, 1), (5, 1, 1), (4, 2, 1)]
    if closed:
        pieces.append((3, 0, 1))
    stones = []
    for x, y, color in pieces:
        a, b = transform((x, y))
        stones.append(dict(x=a, y=b, color=owner if color == 1 else 3-owner))
    node = {'correct': True, 'children': []}
    for point in reversed([(3, 1), (4, 0), (1, 1)]):
        node = {'children': [{'move': list(transform(point)), **node}]}
    lesson = dict(id='synthetic-gate-order', title='比较关门次序', prompt='关门吃棋。', hint='数气。',
                  size=size, to_play=owner, skill='tsumego', difficulty=3, concept='制造闷吃',
                  sequence=True, objective={'kind': 'authored_solution'}, stones=stones, tree=node)
    return new_state(lesson), transform


def new_state(lesson):
    with patch.dict(curriculum._BY_ID, {lesson['id']: lesson}):
        return server.lesson_state(lesson['id'], 0)


def store_for(state):
    profile = server.make_profile('parent', '棋手', state)
    return dict(schema=2, revision=0, active_profile_id='parent', profiles={'parent': profile}, matches={})


def action(store, point, ai=False):
    lesson = store['profiles']['parent']['state']['lesson']
    with patch.dict(curriculum._BY_ID, {lesson['id']: lesson}):
        if ai:
            server.apply_store(store, {'type': 'ai_move'}, ai_choice=dict(x=point[0], y=point[1]))
        else:
            server.apply_store(store, dict(type='play', x=point[0], y=point[1]))
    return store['profiles']['parent']['state']


class LessonOrderTests(unittest.TestCase):
    def assert_completed(self, store, kind):
        profile = store['profiles']['parent']
        state = profile['state']
        self.assertIs(state['assessment']['correct'], True)
        self.assertEqual(state['assessment']['proof']['kind'], kind)
        self.assertEqual(state['lesson_progress']['status'], 'solved')
        self.assertTrue(state['lesson_playout'])
        self.assertTrue(state['assisted'])
        self.assertEqual(len(profile['attempts']), 1)
        self.assertTrue(profile['attempts'][0]['correct'])
        self.assertTrue(profile['attempts'][0]['assisted'])
        self.assertEqual(state['last_human_assessment'], state['assessment'])

    def test_transposition_for_both_colors_sizes_and_all_symmetries(self):
        for size in (9, 19):
            for owner in (1, 2):
                for variant in range(8):
                    with self.subTest(size=size, owner=owner, variant=variant):
                        state, point = exercise(size, owner, variant)
                        reference = teacher_replay(state)
                        store = store_for(state)
                        action(store, point((1, 1)))
                        self.assertEqual(store['profiles']['parent']['attempts'], [])
                        action(store, point((4, 0)), ai=True)
                        action(store, point((3, 1)))
                        self.assert_completed(store, 'transposition')
                        self.assertEqual(state['board'], reference['steps'][-1]['board'])
                        self.assertEqual(len(state['moves']), 3)
                        at = lambda p: lesson_review.coord(*point(p), size)
                        defender = '白' if owner == 1 else '黑'
                        self.assertEqual(state['assessment']['explanation'],
                                         f'你先下 {at((1, 1))}，{defender}棋应在 {at((4, 0))}，你再下 {at((3, 1))}。'
                                         '这次两手换了顺序，最后的棋形和参考答案完全一样。')

    def test_changed_reply_requires_a_rule_verified_immediate_capture(self):
        for size in (9, 19):
            for owner in (1, 2):
                state, point = exercise(size, owner, 3)
                store = store_for(state)
                action(store, point((1, 1)))
                action(store, point((size-1, size-1)), ai=True)
                action(store, point((3, 1)))
                self.assert_completed(store, 'forced_capture')
                board = state['board']
                seen = [key(frame['board']) for frame in state['history']] + [key(board)]
                for index, move in enumerate(state['assessment']['proof']['line']):
                    board, captured = play(board, *move, 3-owner if index % 2 == 0 else owner, seen)
                    seen.append(key(board))
                self.assertGreater(captured, 0)
                x, y = point((2, 1))
                self.assertEqual(board[y][x], 0)

    def test_actual_capture_on_third_move_or_later(self):
        for closed in (False, True):
            for owner in (1, 2):
                state, point = exercise(owner=owner, closed=closed)
                store = store_for(state)
                action(store, point((1, 1)))
                action(store, point((2, 0) if closed else (3, 2)), ai=True)
                action(store, point((3, 1)))
                if not closed:
                    self.assertIsNone(state['assessment']['correct'])
                    self.assertEqual(store['profiles']['parent']['attempts'], [])
                    action(store, point((8, 8)), ai=True)
                    action(store, point((2, 0)))
                self.assert_completed(store, 'capture')
                self.assertEqual(len(state['moves']), 3 if closed else 5)
                self.assertEqual(state['board'][1][2], 0)
                self.assertEqual(state['board'][1][4], 3-owner)

    def test_joining_the_target_to_the_side_with_many_liberties_stays_pending(self):
        state, _ = exercise()
        store = store_for(state)
        action(store, (1, 1))
        action(store, (3, 1), ai=True)
        stones, liberties = group(state['board'], 3, 1)
        self.assertTrue({(2, 1), (4, 1)} <= stones)
        self.assertGreaterEqual(len(liberties), 3)
        action(store, (8, 8))
        self.assertIsNone(state['assessment']['correct'])
        self.assertTrue(state['lesson_playout'])
        self.assertEqual(store['profiles']['parent']['attempts'], [])

    def test_incidental_capture_is_not_the_target(self):
        state, _ = exercise()
        lesson = state['lesson']
        lesson['stones'] += [dict(x=8, y=8, color=2), dict(x=7, y=8, color=1)]
        state = new_state(lesson)
        store = store_for(state)
        action(store, (1, 1))
        action(store, (3, 2), ai=True)
        action(store, (3, 1))
        action(store, (7, 7), ai=True)
        action(store, (8, 7))
        self.assertEqual(state['captures']['black'], 1)
        self.assertEqual(state['board'][1][2], 2)
        self.assertIsNone(state['assessment']['correct'])
        self.assertEqual(store['profiles']['parent']['attempts'], [])

    def test_failed_or_graded_first_move_cannot_be_reclassified(self):
        for correct in (False, True):
            state, _ = exercise()
            store = store_for(state)
            action(store, (1, 1))
            state['assessment']['correct'] = correct
            action(store, (4, 0), ai=True)
            action(store, (3, 1))
            self.assertIsNone(state['assessment']['correct'])
            self.assertEqual(store['profiles']['parent']['attempts'], [])
        state, _ = exercise()
        store = store_for(state)
        action(store, (1, 1))
        action(store, (4, 0), ai=True)
        state['assessment']['correct'] = False
        state['lesson_progress']['status'] = 'failed'
        action(store, (3, 1))
        self.assertIsNone(state['assessment']['correct'])
        self.assertEqual(store['profiles']['parent']['attempts'], [])

    def test_repeated_actions_cannot_settle_a_finished_playout_again(self):
        state, _ = exercise()
        store = store_for(state)
        action(store, (1, 1))
        action(store, (4, 0), ai=True)
        action(store, (3, 1))
        server.apply_store(store, {'type': 'play', 'x': 8, 'y': 8})
        state = server.active_state(store)
        self.assertEqual(len(store['profiles']['parent']['attempts']), 1)
        self.assertTrue(state['lesson_result']['correct'])
        self.assertEqual(state['lesson_progress']['status'], 'exploring')
        for request in ({'type': 'ai_move'}, {'type': 'review_move'}):
            with self.subTest(request=request), self.assertRaises(ValueError):
                server.apply_store(store, request)

    def test_only_single_capture_free_explicitly_correct_three_ply_answers(self):
        state, _ = exercise()
        lesson = state['lesson']
        changes = []
        for value in (False, 1, None):
            other = copy.deepcopy(lesson)
            other['tree']['children'][0]['children'][0]['children'][0]['correct'] = value
            changes.append(other)
        for depth in (0, 1):
            other = copy.deepcopy(lesson)
            node = other['tree'] if depth == 0 else other['tree']['children'][0]
            node['children'].append(copy.deepcopy(node['children'][0]))
            changes.append(other)
        other = copy.deepcopy(lesson)
        other['tree']['children'][0]['children'][0]['children'][0]['children'] = [dict(move=[8, 8], correct=True)]
        changes.append(other)
        other = copy.deepcopy(lesson)
        other['objective']['kind'] = 'capture'
        changes.append(other)
        other = copy.deepcopy(lesson)
        other['stones'].append(dict(x=4, y=0, color=1))
        other['tree']['children'][0]['children'][0]['move'] = [8, 8]
        changes.append(other)
        for index, other in enumerate(changes):
            with self.subTest(index=index):
                candidate = new_state(other)
                self.assertIsNone(lesson_review.short_answer(other, candidate['initial_board']))
                store = store_for(candidate)
                action(store, (1, 1))
                action(store, (8, 8), ai=True)
                action(store, (3, 1))
                self.assertIsNone(candidate['assessment']['correct'])
                self.assertEqual(store['profiles']['parent']['attempts'], [])

    def test_wrong_target_ambiguous_target_and_unrelated_concepts_are_not_inferred(self):
        state, _ = exercise()
        lessons = []
        for concept in ('真眼假眼', '枷吃', '连接'):
            other = copy.deepcopy(state['lesson'])
            other['concept'] = concept
            lessons.append(other)
        marked = copy.deepcopy(state['lesson'])
        marked['marks'] = [dict(x=4, y=1, label='目标')]
        lessons.append(marked)
        ambiguous = copy.deepcopy(state['lesson'])
        ambiguous['stones'] += [dict(x=0, y=1, color=2), dict(x=0, y=2, color=1)]
        lessons.append(ambiguous)
        for lesson in lessons:
            with self.subTest(concept=lesson['concept'], marks=lesson.get('marks')):
                candidate = new_state(lesson)
                self.assertIsNone(lesson_review.gate_order(lesson, candidate['initial_board']))
                store = store_for(candidate)
                action(store, (1, 1))
                action(store, (8, 8), ai=True)
                action(store, (3, 1))
                self.assertIsNone(candidate['assessment']['correct'])
                self.assertEqual(store['profiles']['parent']['attempts'], [])

    def test_real_history_is_required_for_every_move(self):
        state, _ = exercise()
        store = store_for(state)
        action(store, (1, 1))
        action(store, (4, 0), ai=True)
        action(store, (3, 1))
        self.assertEqual(lesson_review.reordered_proof(state)['kind'], 'transposition')
        changes = [lambda s: s['history'].pop(),
                   lambda s: s['history'][0]['board'][8].__setitem__(8, 2),
                   lambda s: s['history'][2].update(move_number=1),
                   lambda s: s['moves'][1].update(color=1),
                   lambda s: s['moves'][1].update({'pass': True}),
                   lambda s: s['board'][8].__setitem__(8, 1),
                   lambda s: s.update(to_play=1)]
        for change in changes:
            bad = copy.deepcopy(state)
            change(bad)
            self.assertIsNone(lesson_review.reordered_proof(bad))

    def test_forced_capture_respects_superko_for_capture_and_defense_continuations(self):
        state, _ = exercise()
        answer = lesson_review.short_answer(state['lesson'], state['initial_board'])
        board, seen, target = answer['boards'][-1], answer['seen'], {(2, 1)}
        self.assertIsNotNone(lesson_review._forced_capture(board, target, 1, seen))
        captured, _ = play(board, 2, 0, 1, seen)
        self.assertIsNone(lesson_review._forced_capture(board, target, 1, seen + [key(captured)]))
        escaped, _ = play(board, 2, 0, 2, seen)
        recaptured, _ = play(escaped, 3, 0, 1, seen + [key(escaped)])
        self.assertIsNone(lesson_review._forced_capture(board, target, 1, seen + [key(recaptured)]))


class GateOrderTeachingTests(unittest.TestCase):
    def test_payload_is_original_and_legal_for_colors_sizes_and_symmetries(self):
        for size in (9, 19):
            for owner in (1, 2):
                for variant in range(8):
                    state, point = exercise(size, owner, variant)
                    original = copy.deepcopy(state)
                    replay = teacher_replay(state)
                    self.assertEqual(replay['gate_order'], dict(target=list(point((2, 1))), side=list(point((4, 1)))))
                    board, seen = replay['initial_board'], [key(replay['initial_board'])]
                    for frame in replay['steps']:
                        move = frame['move']
                        board, captured = play(board, move['x'], move['y'], move['color'], seen)
                        self.assertEqual(captured, 0)
                        self.assertEqual(frame['board'], board)
                        seen.append(key(board))
                    swapped, seen = replay['initial_board'], [key(replay['initial_board'])]
                    for index in (2, 1, 0):
                        move = replay['steps'][index]['move']
                        swapped, captured = play(swapped, move['x'], move['y'], move['color'], seen)
                        self.assertEqual(captured, 0)
                        seen.append(key(swapped))
                    self.assertEqual(swapped, replay['steps'][-1]['board'])
                    with patch.object(server, 'engine_info', return_value={}):
                        self.assertNotIn('lesson_coach', server.public(state))
                    self.assertEqual(state, original)

    def test_public_reveals_only_attempted_relevant_order_before_or_after_completion(self):
        for reply, third, shown in [((4, 0), (3, 1), True), ((3, 1), (8, 8), True),
                                    ((8, 8), (7, 7), False), ((3, 2), (3, 1), True)]:
            with self.subTest(reply=reply, third=third):
                state, _ = exercise()
                store = store_for(state)
                with patch.object(server, 'engine_info', return_value={}):
                    self.assertNotIn('lesson_coach', server.public(state))
                    action(store, (1, 1))
                    for ply in (1, 2, 3):
                        if ply == 2:
                            action(store, reply, ai=True)
                        elif ply == 3:
                            action(store, third)
                        original = copy.deepcopy(state)
                        payload = server.public(state)
                        self.assertEqual(state, original)
                        if ply < 3 or shown:
                            order = payload['lesson_coach']['order']
                            self.assertEqual(set(order), {'initial_board', 'steps', 'gate_order', 'result'})
                            self.assertEqual(order['result'], state['assessment'].get('proof', {}).get('explanation'))
                            self.assertEqual(order['initial_board'], state['initial_board'])
                            self.assertEqual(len(order['steps']), 3)
                        else:
                            self.assertNotIn('lesson_coach', payload)
                    for changes in ({'demo_active': True}, {'mode': 'free'}, {'lesson_attempted': False}):
                        hidden = {**copy.deepcopy(state), **changes, 'lesson_coach': {'order': 'stale'}}
                        self.assertNotIn('lesson_coach', server.public(hidden))

    def test_reference_first_move_and_a_wrong_start_do_not_expose_gate_order(self):
        with patch.object(server, 'engine_info', return_value={}):
            state, _ = exercise()
            store = store_for(state)
            action(store, (3, 1))
            self.assertNotIn('lesson_coach', server.public(state))
            action(store, (1, 1))
            self.assertTrue(state['assessment']['correct'])
            self.assertNotIn('lesson_coach', server.public(state))
            state, _ = exercise()
            action(store_for(state), (8, 8))
            self.assertNotIn('lesson_coach', server.public(state))


class ContinuationReplayTests(unittest.TestCase):
    def test_only_last_eight_real_moves_are_replayed_with_passes(self):
        state = server.blank()
        for point in [(0, 0), (8, 8), (1, 0), None, (2, 0), (7, 8), (3, 0), (6, 8),
                      None, (5, 8), (4, 0), (4, 8)]:
            server.apply(state, {'type': 'pass'} if point is None else dict(type='play', x=point[0], y=point[1]))
        original = copy.deepcopy(state)
        replay = teacher_replay(state, continuation=True)
        self.assertEqual(state, original)
        self.assertEqual(replay['initial_board'], state['history'][4]['board'])
        self.assertEqual(len(replay['steps']), 8)
        self.assertEqual(replay['steps'][4]['move'], {'color': 1, 'pass': True})
        self.assertIn('停一手', replay['steps'][4]['text'])
        self.assertEqual(replay['steps'][4]['board'], replay['steps'][3]['board'])
        for index, frame in enumerate(replay['steps'], 4):
            self.assertEqual(frame['board'], state['history'][index+1]['board'] if index+1 < len(state['history']) else state['board'])
        for changes in ('board', 'color', 'turn', 'missing'):
            bad = copy.deepcopy(state)
            if changes == 'board':
                bad['history'][8]['board'][3][3] = 2
            elif changes == 'color':
                bad['moves'][8]['color'] = 2
            elif changes == 'turn':
                bad['to_play'] = 2
            else:
                bad['history'].pop()
            self.assertIsNone(teacher_replay(bad, continuation=True))
        server.apply(state, {'type': 'pass'})
        server.apply(state, {'type': 'pass'})
        ended = teacher_replay(state, continuation=True)
        self.assertEqual(len(ended['steps']), 8)
        self.assertTrue(all(frame['move'].get('pass') for frame in ended['steps'][-2:]))
        self.assertEqual(ended['steps'][-1]['board'], state['board'])

    def test_public_completed_continuation_uses_the_actual_tail_and_counts_passes(self):
        state, _ = exercise()
        store = store_for(state)
        action(store, (1, 1))
        action(store, (3, 2), ai=True)
        action(store, (3, 1))
        server.apply_store(store, {'type': 'ai_move'}, ai_choice={'pass': True})
        for point, ai in [((0, 8), False), ((8, 8), True), ((1, 8), False),
                          ((7, 8), True), ((2, 8), False), ((6, 8), True), ((2, 0), False)]:
            action(store, point, ai=ai)
        self.assertEqual(state['assessment']['proof']['kind'], 'capture')
        self.assertEqual(len(store['profiles']['parent']['attempts']), 1)
        with patch.object(server, 'engine_info', return_value={}):
            coach = server.public(state)['lesson_coach']
        replay = coach['replay']
        self.assertEqual(replay['label'], '我的走法')
        self.assertEqual(replay['initial_board'], state['history'][3]['board'])
        self.assertEqual(len(replay['steps']), 8)
        self.assertEqual(replay['steps'][0]['move'], {'color': 2, 'pass': True})
        self.assertEqual(replay['steps'][-1]['board'], state['board'])
        self.assertEqual(coach['text'], state['assessment']['explanation'])
        self.assertEqual(coach['order']['initial_board'], state['initial_board'])
        self.assertEqual(coach['order']['result'], state['assessment']['proof']['explanation'])


class LessonOrderHTTPTests(unittest.TestCase):
    request = test_profiles.ProfilesHTTPTest.request
    state = test_profiles.ProfilesHTTPTest.state
    action = test_profiles.ProfilesHTTPTest.action

    def setUp(self):
        test_profiles.ProfilesHTTPTest.setUp(self)
        state, _ = exercise()
        self.lesson_patch = patch.dict(curriculum._BY_ID, {state['lesson']['id']: state['lesson']})
        self.lesson_patch.start()

    def tearDown(self):
        self.lesson_patch.stop()
        test_profiles.ProfilesHTTPTest.tearDown(self)

    def test_http_completion_reload_and_stale_retry_keep_one_assisted_record(self):
        initial = self.action('lesson', id='synthetic-gate-order')
        self.assertNotIn('lesson_coach', initial)
        first = self.action('play', x=1, y=1)
        self.assertEqual(first['recent_attempts'], [])
        self.assertEqual(first['lesson_coach']['order']['initial_board'], initial['board'])
        with patch.object(engine, 'choose_move', return_value={'x': 4, 'y': 0}):
            replied = self.action('ai_move')
        solved = self.action('play', x=3, y=1)
        self.assertEqual(solved['assessment']['proof']['kind'], 'transposition')
        self.assertEqual(solved['lesson_coach']['order']['result'], solved['assessment']['proof']['explanation'])
        self.assertTrue(solved['lesson_playout'])
        self.assertEqual(len(solved['recent_attempts']), 1)
        self.assertTrue(solved['recent_attempts'][0]['assisted'])
        self.assertEqual(solved['learning']['independent_correct'], 0)
        code, _ = self.request('POST', '/api/action', dict(type='play', x=3, y=1, revision=replied['revision']))
        self.assertEqual(code, 409)
        code, continued = self.request('POST', '/api/action', dict(type='play', x=8, y=8, revision=solved['revision']))
        self.assertEqual(code, 200)
        server.STORE = server.load_store()
        server.STATE = server.active_state(server.STORE)
        restored = self.state()
        self.assertEqual(restored['board'], continued['board'])
        self.assertEqual(restored['recent_attempts'], continued['recent_attempts'])
        self.assertEqual(restored['lesson_coach']['order'], continued['lesson_coach']['order'])


if __name__ == '__main__':
    unittest.main()
