"""Ownership evidence for scoring completed games without replaying passes."""
import copy
import unittest
from unittest.mock import Mock, patch

import engine
from test_engine_sizes import state_for


class EngineScoringTest(unittest.TestCase):
    def test_either_player_searches_current_board_without_history_or_constraints(self):
        for size in (9, 19):
            state = state_for(size)
            state['scoring'] = True
            state['board'][0][0] = 1
            state['board'][-1][-1] = 2
            state['moves'] = [{'color': 1, 'pass': True}, {'color': 2, 'pass': True}]
            state['maxVisits'] = 999999
            state['allowMoves'] = [{'player': 'B', 'moves': ['pass']}]
            state['overrideSettings'] = {'maxTime': 999999}
            before = copy.deepcopy(state)
            queries = []

            def run(query, timeout):
                self.assertTrue(engine._lock.locked())
                self.assertGreater(timeout, 0)
                self.assertLessEqual(timeout, 5)
                queries.append(query)
                return {'ownership': [0.9 if query['initialPlayer'] == 'B' else -0.9] * size ** 2}

            with patch.object(engine, '_run_query', side_effect=run):
                result = engine.analyze(state)
            self.assertEqual(state, before)
            self.assertEqual(len(queries), 2)
            self.assertFalse(engine._lock.locked())
            self.assertNotEqual(queries[0]['id'], queries[1]['id'])
            for player, query in zip(('B', 'W'), queries):
                self.assertEqual(query['initialPlayer'], player)
                self.assertEqual(query['moves'], [])
                self.assertEqual(query['initialStones'], [
                    ['B', engine.coordinate(0, 0, size)],
                    ['W', engine.coordinate(size - 1, size - 1, size)],
                ])
                self.assertEqual(query['maxVisits'], 128)
                self.assertTrue(query['includeOwnership'])
                self.assertEqual(query['overrideSettings'], {'maxTime': 3, 'reportAnalysisWinratesAs': 'BLACK'})
                self.assertNotIn('allowMoves', query)
            self.assertEqual(result, {'revision': 42, 'engine': 'KataGo', 'perspective': 'black',
                                      'ownership': [[0.9] * size ** 2, [-0.9] * size ** 2]})

    def test_missing_nonfinite_or_invalid_ownership_never_produces_partial_evidence(self):
        for values in (None, [], [0] * 80, [True] * 81, ['0'] * 81,
                       [float('nan')] * 81, [float('inf')] * 81, [-1.01] * 81, [1.01] * 81):
            state = state_for(9) | {'scoring': True}
            with self.subTest(values_type=type(values).__name__), patch.object(
                engine, '_run_query', return_value={'ownership': values}
            ) as run:
                with self.assertRaisesRegex(RuntimeError, '完整归属预测'):
                    engine.analyze(state)
                self.assertEqual(run.call_count, 1)
                self.assertFalse(engine._lock.locked())
        with patch.object(engine, '_run_query', side_effect=[{'ownership': [0] * 81}, RuntimeError('timeout')]):
            with self.assertRaises(RuntimeError):
                engine.analyze(state)
        self.assertFalse(engine._lock.locked())

    def test_busy_or_expired_request_never_runs_search(self):
        state = state_for(9) | {'scoring': True}
        busy = Mock()
        busy.acquire.return_value = False
        with patch.object(engine, '_lock', busy), patch.object(engine, '_run_query') as run:
            with self.assertRaises(RuntimeError):
                engine.analyze(state)
            busy.acquire.assert_called_once_with(timeout=2)
            busy.release.assert_not_called()
            run.assert_not_called()
        with patch.object(engine.time, 'monotonic', side_effect=[0, 13]), patch.object(engine, '_run_query') as run:
            with self.assertRaisesRegex(RuntimeError, '超时'):
                engine.analyze(state)
            run.assert_not_called()
        self.assertFalse(engine._lock.locked())


if __name__ == '__main__':
    unittest.main()
