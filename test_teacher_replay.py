import copy
import json
import unittest
import curriculum
import server
from go_rules import play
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
