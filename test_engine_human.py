import unittest
from unittest.mock import patch

import engine


class MatchedPlay(unittest.TestCase):
    def setUp(self):
        self.state = dict(size=9, board=[[0] * 9 for _ in range(9)], to_play=1,
                          opponent_level=1, opponent_seed='one')
        self.state['board'][0][0] = 2
        self.result = dict(moveInfos=[dict(order=0, move='D4')],
                           humanPolicy=[0.4, -1, 0.25, 0.25] + [0] * 77 + [0.1])

    @patch.object(engine, '_run_query')
    def test_rank_is_per_query_and_only_human_weights_choose_stones(self, run):
        run.return_value = self.result
        for level, rank in enumerate((20, 17, 14, 10, 6, 2), 1):
            state = dict(self.state, opponent_level=level)
            move = engine.choose_move(state)
            self.assertEqual(move, engine.choose_move(state))
            self.assertEqual((move['opponent_level'], move['y']), (level, 0))
            self.assertIn(move['x'], (2, 3))
            query = run.call_args[0][0]
            self.assertTrue(query['includePolicy'])
            self.assertEqual(query['overrideSettings']['humanSLProfile'], f'rank_{rank}k')
        self.assertNotIn('overrideSettings', engine.analysis_query(self.state, 'normal'))
        choices = {engine.choose_move(dict(self.state, opponent_seed=str(i)))['x'] for i in range(32)}
        self.assertEqual(choices, {2, 3})

    @patch.object(engine, '_run_query')
    def test_pass_and_missing_policy(self, run):
        self.result['policy'] = [0] * 81 + [1]
        self.result['moveInfos'][0]['move'] = 'pass'
        run.return_value = self.result
        self.assertEqual(engine.choose_move(self.state), {'pass': True, 'opponent_level': 1})
        self.assertEqual(run.call_count, 2)
        self.assertNotIn('overrideSettings', run.call_args[0][0])
        run.side_effect = [self.result, {'moveInfos': [dict(order=0, move='D4')]}]
        self.assertIn(engine.choose_move(self.state)['x'], (2, 3))
        run.side_effect = None
        for invalid in (None, [], [0] * 82, [float('nan')] * 82):
            self.result['humanPolicy'] = invalid
            with self.assertRaises(RuntimeError):
                engine.choose_move(self.state)
