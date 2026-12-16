import copy
import json
import unittest
from unittest.mock import patch
import curriculum
import server
from go_rules import key, play
from teacher_replay import teacher_replay, teacher_response


class TeacherReplayTests(unittest.TestCase):
    def test_basic_answer_is_legal_and_preserves_exercise(self):
        state = server.lesson_state('escape-1-1', 1)
        original = copy.deepcopy(state)
        replay = teacher_replay(state)
        self.assertEqual(replay['source'], 'rules')
        step = replay['steps'][0]
        self.assertEqual(step['move'], {'x': 2, 'y': 4, 'color': 1})
        self.assertEqual(step['board'], play(state['board'], 2, 4, 1)[0])
        self.assertIn('解除打吃', step['text'])
        self.assertIn('立即提子', replay['examples'][0]['description'])
        self.assertEqual(len(replay['examples'][0]['steps']), 2)
        self.assertEqual(state, original)

    def test_model_only_supplies_captions_and_plain_text_remains_compatible(self):
        lesson = next(lesson for lesson in curriculum.catalog() if lesson.get('tree'))
        replay = teacher_replay(server.lesson_state(lesson['id'], 1))
        original = copy.deepcopy(replay)
        response = teacher_response(json.dumps({'text': '从第一手看起。', 'steps': [{'index': 1, 'text': '先占住这一口气。', 'move': {'x': 18, 'y': 18}, 'board': []}]}), replay)
        self.assertEqual(response['replay']['steps'][0]['text'], '先占住这一口气。')
        self.assertEqual(response['replay']['steps'][0]['move'], original['steps'][0]['move'])
        self.assertEqual(response['replay']['steps'][0]['board'], original['steps'][0]['board'])
        self.assertEqual(teacher_response('旧模型回复。', replay)['text'], '旧模型回复。')

    def test_actual_play_and_missing_history(self):
        state = server.blank()
        server.apply(state, {'type': 'play', 'x': 2, 'y': 2})
        replay = teacher_replay(state)
        self.assertEqual(replay['source'], 'history')
        self.assertEqual(replay['steps'][-1]['board'], state['board'])
        state['history'] = []
        state['initial_board'] = None
        self.assertIsNone(teacher_replay(state))

    def test_t_four_eye_markers_and_verified_comparisons(self):
        from teacher_replay import refresh_teacher_record
        from go_rules import key
        board = [[0]*9 for _ in range(9)]
        for x, y in [(2, 8), (3, 7), (4, 6), (5, 7), (6, 8)]:
            board[y][x] = 1
        lesson = {'id': 'synthetic-t-eye', 'size': 9, 'to_play': 1, 'sequence': True, 'tree': {'children': [{'move': [4, 8], 'correct': True}]}, 'stones': [{'x': x, 'y': y, 'color': color} for y, row in enumerate(board) for x, color in enumerate(row) if color]}
        state = {'mode': 'lesson', 'lesson': lesson, 'board': board}
        replay = teacher_replay(state)
        self.assertEqual(replay['version'], 2)
        self.assertEqual([mark['label'] for mark in replay['steps'][0]['marks']], ['眼1', '眼2', '眼3'])
        self.assertEqual(len(replay['examples']), 3)
        self.assertEqual(len(replay['examples'][0]['steps']), 3)
        self.assertTrue(all(example.get('outcome') for example in replay['examples']))
        for example in replay['examples']:
            before, seen = example['initial_board'], [key(example['initial_board'])]
            for frame in example['steps']:
                move = frame['move']
                if move and not move.get('pass'):
                    before, _ = play(before, move['x'], move['y'], move['color'], seen)
                    seen.append(key(before))
                self.assertEqual(frame['board'], before)
        updated = refresh_teacher_record({'text': '把乙当成一只眼。', 'replay': {'version': 1}}, state)
        self.assertEqual(updated['replay']['version'], 2)
        self.assertNotIn('乙', updated['text'])
        self.assertEqual(state['board'], board)
        answered = teacher_response(json.dumps({'text': '只有两只眼', 'steps': [{'index': 1, 'text': '误导字幕'}]}), replay)
        self.assertIn('三处空点', answered['replay']['steps'][0]['text'])
        self.assertEqual(answered['text'], replay['summary'])
        specific = teacher_response(json.dumps({'text': '你的问题单独回答。'}), replay, '为什么不提子？')
        self.assertEqual(specific['text'], '你的问题单独回答。')


    def test_surrounded_point_that_captures_a_wall_is_not_called_an_eye(self):
        board = [[0]*9 for _ in range(9)]
        for x, y in [(2, 8), (3, 7), (4, 6), (5, 7), (6, 8)]:
            board[y][x] = 1
        # The left wall stone has only the apparent eye as a liberty.
        for x, y in [(1, 8), (2, 7)]:
            board[y][x] = 2
        lesson = {'id': 'synthetic-false-t-eye', 'size': 9, 'to_play': 1, 'sequence': True, 'tree': {'children': [{'move': [4, 8], 'correct': True}]}, 'stones': [{'x': x, 'y': y, 'color': color} for y, row in enumerate(board) for x, color in enumerate(row) if color]}
        state = {'mode': 'lesson', 'lesson': lesson, 'board': board}
        replay = teacher_replay(state)
        after = replay['steps'][0]['board']
        _, captured = play(after, 3, 8, 2)
        self.assertEqual(captured, 1)
        self.assertFalse(replay.get('verified_captions'))
        self.assertNotIn('三处空点', replay.get('summary', ''))

    def test_comparison_with_an_outside_capture_has_no_single_eye_conclusion(self):
        from teacher_replay import single_remaining_space
        initial = [[0]*9 for _ in range(9)]
        initial[5][3] = 1
        area = {(3, 8), (4, 8), (5, 8), (4, 7)}
        final = copy.deepcopy(initial)
        for x, y in area-{(4, 8)}:
            final[y][x] = 1
        self.assertTrue(single_remaining_space(initial, final, area, 1))
        final[5][3] = 0
        self.assertFalse(single_remaining_space(initial, final, area, 1))


def order_eye_state(rectangle=False, owner=1, size=9, variant=0):
    """Generate an original edge pocket, with no imported textbook data."""
    area = {(x, y) for x in range(3, 6) for y in range(2)}
    if not rectangle:
        area.remove((5, 1))
    enemies = {(3, 0), (5, 0), (5, 1)} if rectangle else {(3, 0), (4, 1)}
    line = [(4, 0), (4, 1) if rectangle else (5, 0), (3, 1)]

    def transform(point):
        x, y = point
        if variant >= 4:
            x = size-1-x
        for _ in range(variant % 4):
            x, y = size-1-y, x
        return x, y

    stones = []
    for y in range(3):
        for x in range(2, 7):
            color = 3-owner if (x, y) in enemies else owner if (x, y) not in area else 0
            if color:
                a, b = transform((x, y))
                stones.append({'x': a, 'y': b, 'color': color})
    tree = {'correct': True}
    for point in reversed(line):
        tree = {'children': [{'move': list(transform(point)), 'explanation': '核对这一手的气与提子。', **tree}]}
    lesson = dict(id='synthetic-order-eye', title='比较做眼次序', prompt='先做眼。', hint='数气。',
                  skill='tsumego', difficulty=3, sequence=True, size=size, to_play=owner,
                  concept='胀死牛', objective={'kind': 'authored_solution'}, stones=stones, tree=tree)
    with patch.dict(curriculum._BY_ID, {lesson['id']: lesson}):
        return server.lesson_state(lesson['id'], 1)


class TeacherOrderTests(unittest.TestCase):
    def assert_legal_frames(self, initial, frames):
        board, seen = initial, [key(initial)]
        for frame in frames:
            self.assertTrue({'move', 'board', 'text', 'marks'} <= frame.keys())
            move = frame['move']
            board, _ = play(board, move['x'], move['y'], move['color'], seen)
            seen.append(key(board))
            self.assertEqual(frame['board'], board)
            self.assertTrue(frame['text'])

    def assert_order_examples(self, replay):
        self.assertTrue(any(example['split'] is False for example in replay['order_examples']))
        for example in replay['order_examples']:
            self.assertTrue({'title', 'initial_board', 'split', 'steps'} <= example.keys())
            self.assertEqual(len(example['steps']), 3)
            self.assert_legal_frames(example['initial_board'], example['steps'])
            before, end = example['steps'][1]['board'], example['steps'][2]
            captured = {(x, y) for y, row in enumerate(before) for x, value in enumerate(row)
                        if value == 3-end['move']['color'] and not end['board'][y][x]}
            self.assertEqual({(mark['x'], mark['y']) for mark in end['marks']}, captured)
            if not example['split']:
                self.assertEqual({mark['label'] for mark in end['marks']}, {'空'})

    def test_numbered_eyes_and_both_orders_are_legal_for_colors_sizes_and_symmetries(self):
        for size in (9, 19):
            for owner in (1, 2):
                for variant in range(8):
                    with self.subTest(size=size, owner=owner, variant=variant):
                        state = order_eye_state(owner=owner, size=size, variant=variant)
                        original = copy.deepcopy(state)
                        replay = teacher_replay(state)
                        self.assertEqual(len(replay['steps']), 3)
                        self.assertEqual(len(replay['continuation']), 2)
                        self.assertEqual([mark['label'] for mark in replay['continuation'][-1]['marks']], ['眼1', '眼2', '眼3'])
                        self.assert_legal_frames(replay['initial_board'], replay['steps']+replay['continuation'])
                        self.assert_order_examples(replay)
                        self.assertEqual({example['split'] for example in replay['order_examples']}, {False, True})
                        self.assertEqual(state, original)

    def test_single_eye_and_three_connected_spaces_have_distinct_labels(self):
        state = order_eye_state(rectangle=True)
        replay = teacher_replay(state)
        labels = [mark['label'] for mark in replay['continuation'][-1]['marks']]
        self.assertEqual(labels.count('眼'), 1)
        self.assertEqual(labels.count('空'), 3)
        self.assert_legal_frames(replay['initial_board'], replay['steps']+replay['continuation'])
        self.assert_order_examples(replay)

    def test_false_eye_and_unrelated_concept_do_not_receive_continuations(self):
        state = order_eye_state(rectangle=True)
        next(stone for stone in state['lesson']['stones'] if (stone['x'], stone['y']) == (2, 1))['color'] = 2
        state['board'][1][2] = state['initial_board'][1][2] = 2
        self.assertNotIn('continuation', teacher_replay(state))
        state = order_eye_state()
        state['lesson']['concept'] = '杀棋'
        self.assertNotIn('continuation', teacher_replay(state))

    def test_public_after_either_later_move_and_one_through_four_plies(self):
        for index in (1, 2):
            state = order_eye_state()
            move = teacher_replay(state)['steps'][index]['move']
            server.apply(state, {'type': 'play', 'x': move['x'], 'y': move['y']})
            self.assertTrue(state['lesson_attempted'])
            self.assertIsNone(state['assessment']['correct'])
            for count in range(1, 5):
                with self.subTest(start=index+1, count=count):
                    original = copy.deepcopy(state)
                    public = server.public(state)
                    order = public['lesson_coach']['order']
                    self.assertEqual({name: len(order[name]) for name in ('steps', 'continuation')}, {'steps': 3, 'continuation': 2})
                    replay = teacher_replay(state)
                    self.assertEqual(order, {name: replay[name] for name in ('steps', 'continuation', 'order_examples')})
                    self.assert_order_examples(order)
                    self.assertEqual(state, original)
                    branch = next(example for example in order['order_examples'] if example['split'] is False)
                    if count < 3:
                        following = branch['steps'][count]['move']
                        server.apply(state, {'type': 'play', 'x': following['x'], 'y': following['y']})
                    elif count == 3:
                        server.apply(state, {'type': 'play', 'x': 8, 'y': 8})

    def test_public_gates_and_discards_stale_top_level_payload(self):
        state = order_eye_state()
        first = teacher_replay(state)['steps'][-1]['move']
        server.apply(state, {'type': 'play', 'x': first['x'], 'y': first['y']})
        cases = [
            {'lesson_attempted': False}, {'mode': 'free'}, {'demo_active': True},
            {'assessment': {'correct': True}}, {'moves': []},
            {'moves': state['moves']*5},
        ]
        for changes in cases:
            with self.subTest(changes=changes):
                hidden = {**copy.deepcopy(state), **changes, 'lesson_coach': {'order': 'stale'}}
                with patch.object(server, 'teacher_replay', side_effect=AssertionError('answer gate was bypassed')):
                    self.assertNotIn('lesson_coach', server.public(hidden))
        for assessment in (None, {}, {'correct': None}, {'correct': False}):
            with self.subTest(assessment=assessment):
                self.assertIn('lesson_coach', server.public({**state, 'assessment': assessment}))

    def test_public_requires_failed_branch_prefix_with_only_first_move_for_short_history(self):
        state = order_eye_state()
        replay = teacher_replay(state)
        state.update(lesson_attempted=True, assessment={'correct': False})
        failed = next(example for example in replay['order_examples'] if example['split'] is False)
        split = next(example for example in replay['order_examples'] if example['split'] is True)
        failed_moves = [frame['move'] for frame in failed['steps']]
        split_moves = [frame['move'] for frame in split['steps']]
        other = {'x': 8, 'y': 8, 'color': 2}
        for moves in (failed_moves[:1], failed_moves[:1]+[other], failed_moves, failed_moves+[other]):
            with self.subTest(accepted=moves):
                self.assertIn('lesson_coach', server.public({**state, 'moves': moves}))
        rejected = [
            [replay['steps'][0]['move']], [{**failed_moves[0], 'pass': True}],
            [{**failed_moves[0], 'color': 2}], [other],
            [failed_moves[0], other, failed_moves[2]],
            [failed_moves[0], failed_moves[1], other], split_moves, split_moves+[other],
        ]
        for moves in rejected:
            with self.subTest(rejected=moves):
                self.assertNotIn('lesson_coach', server.public({**state, 'moves': moves}))
