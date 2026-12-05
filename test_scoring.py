"""Dead-stone evidence, reversible review, and the local HTTP scoring boundary."""
import copy
import unittest
from unittest.mock import patch

import server
import test_profiles
from free_play import count_area, score_position, score_with_dead, verify_score


class ScoringTest(unittest.TestCase):
    def board(self):
        board = server.blank(0, 'free', 9)['board']
        board[1][1] = board[1][2] = 1
        board[5][5] = 2
        return board

    def test_consensus_requires_every_stone_in_both_searches(self):
        board = self.board()
        before = copy.deepcopy(board)
        ownership = [[0] * 81 for _ in range(2)]
        for values in ownership:
            values[10] = values[11] = values[50] = -0.99
        score = score_position(board, ownership)
        self.assertEqual(score['dead'], [[1, 1], [2, 1]])
        self.assertEqual(score['uncertain'], [])
        self.assertEqual(score['source'], 'katago')
        self.assertEqual(score['removed_black'], 2)
        self.assertEqual(score['territory'][1][1], 2)
        self.assertEqual(score['territory'][5][5], 0)
        self.assertEqual(board, before)
        self.assertTrue(verify_score(board, score))
        ownership[1][11] = 0.5
        disputed = score_position(board, ownership)
        self.assertEqual(disputed['dead'], [])
        self.assertEqual(disputed['uncertain'], [[1, 1], [2, 1]])
        for values in ownership:
            values[50] = 0.99
        self.assertEqual(score_position(board, ownership)['dead'], [[5, 5]])
        with self.assertRaisesRegex(ValueError, '整块'):
            score_with_dead(board, [[1, 1]])
        with self.assertRaisesRegex(ValueError, '重复'):
            score_with_dead(board, [[1, 1], [2, 1], [1, 1]])

    def test_missing_evidence_and_tampered_or_legacy_scores(self):
        board = self.board()
        for ownership in (None, [], [[0]*81], [[float('nan')]*81, [0]*81], [[True]*81, [0]*81]):
            score = score_position(board, ownership)
            self.assertEqual(score['source'], 'unavailable')
            self.assertEqual(score['dead'], [])
            self.assertEqual(score['uncertain'], [[1, 1], [2, 1], [5, 5]])
            self.assertTrue(verify_score(board, score))
            self.assertEqual(score['black_area'], count_area(board)['black_area'])
        self.assertTrue(verify_score(board, count_area(board)))
        changed = copy.deepcopy(score)
        changed['white_total'] += 1
        self.assertFalse(verify_score(board, changed))
        changed = copy.deepcopy(score)
        changed['territory'][0][0] = 1
        self.assertFalse(verify_score(board, changed))

    def test_manual_review_requires_the_other_player_and_freezes_confirmation(self):
        state = server.blank(0, 'free', 9)
        state['board'] = self.board()
        state['match'] = {'id': 'synthetic', 'mode': 'two_player', 'black': {'profile_id': 'parent'}, 'white': {'profile_id': 'child'}}
        server.finish_match(state, {'type': 'count_score'}, 'parent')
        before = copy.deepcopy(state)
        server.finish_match(state, {'type': 'toggle_dead', 'x': 1, 'y': 1}, 'child')
        self.assertEqual(state['match']['score_proposal']['dead'], [[1, 1], [2, 1]])
        self.assertEqual(state['match']['result_proposal']['confirmed_by'], ['child'])
        self.assertEqual(state['board'], before['board'])
        self.assertEqual(state['moves'], before['moves'])
        with self.assertRaisesRegex(ValueError, '另一位'):
            server.finish_match(state, {'type': 'confirm_result'}, 'child')
        proposal = copy.deepcopy(state['match']['score_proposal'])
        server.finish_match(state, {'type': 'count_score', 'retry': True}, 'parent')
        self.assertEqual(state['match']['score_proposal'], proposal)
        server.finish_match(state, {'type': 'confirm_result'}, 'parent')
        self.assertTrue(verify_score(state['board'], state['match']['result']['score']))
        with self.assertRaisesRegex(ValueError, '已有确认'):
            server.finish_match(state, {'type': 'toggle_dead', 'x': 1, 'y': 1}, 'parent')
        server.finish_match(before, {'type': 'continue_match'}, 'parent')
        self.assertNotIn('score_proposal', before['match'])
        self.assertFalse(before['ended'])


class ScoringHTTPTest(unittest.TestCase):
    setUp = test_profiles.ProfilesHTTPTest.setUp
    tearDown = test_profiles.ProfilesHTTPTest.tearDown
    request = test_profiles.ProfilesHTTPTest.request
    state = test_profiles.ProfilesHTTPTest.state
    action = test_profiles.ProfilesHTTPTest.action

    def test_scoring_search_is_outside_lock_and_failure_preserves_manual_review(self):
        self.action('new', match_mode='two_player')
        self.action('play', x=0, y=0)
        before = self.action('play', x=8, y=8)
        seen = []

        def analyze(candidate):
            self.assertFalse(server.LOCK._is_owned())
            self.assertTrue(candidate['scoring'])
            self.assertEqual(candidate['board'], before['board'])
            seen.append(candidate)
            return {'ownership': [[0]*81, [0]*81]}

        with patch('engine.analyze', side_effect=analyze) as engine:
            preview = self.action('count_score')
            self.assertEqual(engine.call_count, 1)
            self.action('count_score')
            self.assertEqual(engine.call_count, 1)
        self.assertEqual(preview['match']['score_proposal']['source'], 'katago')
        changed = self.action('toggle_dead', x=0, y=0)
        with patch('engine.analyze', side_effect=RuntimeError('unavailable')):
            failed = self.action('count_score', retry=True)
        self.assertEqual(failed['match']['score_proposal'], changed['match']['score_proposal'])
        self.assertEqual(failed['match']['result_proposal'], changed['match']['result_proposal'])
        self.assertEqual(failed['moves'], before['moves'])
        self.assertEqual(len(seen), 1)

    def test_computation_rejects_a_concurrent_board_change(self):
        self.action('new', match_mode='two_player')
        before = self.action('play', x=0, y=0)

        def analyze(candidate):
            self.action('play', x=8, y=8)
            return {'ownership': [[0]*81, [0]*81]}

        with patch('engine.analyze', side_effect=analyze):
            code, result = self.request('POST', '/api/action', {'type': 'count_score', 'revision': before['revision']})
        self.assertEqual(code, 409)
        self.assertEqual(result['state']['board'][8][8], 2)
        self.assertNotIn('score_proposal', result['state']['match'])


if __name__ == '__main__':
    unittest.main()
