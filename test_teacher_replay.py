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
