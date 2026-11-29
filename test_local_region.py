import unittest
from unittest.mock import patch
import engine


def state(region=None):
    board = [[0] * 19 for _ in range(19)]
    board[0][0] = 2; board[1][1] = 1
    s = {'size': 19, 'board': board, 'to_play': 2, 'revision': 1}
    if region is not None:
        s['region'] = region
    return s


class LocalRegionTest(unittest.TestCase):
    def test_region_restricts_reply_with_allow_moves(self):
        seen = {}
        def run(query, timeout=90):
            seen.update(query)
            return {'moveInfos': [{'move': 'B19', 'order': 0}]}
        with patch.object(engine, '_run_query', side_effect=run):
            move = engine.choose_move(state([{'x': 1, 'y': 0}, {'x': 0, 'y': 1}, {'x': 1, 'y': 1}]))
        self.assertEqual(move, {'x': 1, 'y': 0})
        # occupied B18 is dropped; only empty named points reach KataGo, keeping both sides local for 6 plies
        self.assertEqual(seen['allowMoves'], [
            {'player': 'W', 'moves': ['B19', 'A18'], 'untilDepth': 6},
            {'player': 'B', 'moves': ['B19', 'A18', 'pass'], 'untilDepth': 6},
        ])

    def test_region_rejects_extra_fields(self):
        with self.assertRaises(ValueError):
            engine.local_region(state([{'x': 1, 'y': 0, 'player': 'B'}]))
        with self.assertRaises(ValueError):
            engine.local_region(state('A1'))

    def test_no_region_keeps_whole_board(self):
        self.assertIsNone(engine.local_region(state()))

    def test_region_prefers_killing_target_stones_via_ownership(self):
        s = state([{'x': 1, 'y': 0}, {'x': 0, 'y': 1}])
        s['initial_board'] = [row[:] for row in s['board']]
        # White to play (to_play=2): target black stone is at (1, 1) -> index 1*19 + 1 = 20.
        live_black = [0.0] * 361
        live_black[20] = 0.90   # Black lives if White plays A18
        dead_black = [0.0] * 361
        dead_black[20] = -0.95  # Black dies if White plays B19
        def run(query, timeout=90):
            self.assertTrue(query.get('includeMovesOwnership'))
            return {'moveInfos': [
                {'move': 'A18', 'order': 0, 'visits': 100, 'scoreLead': -30.0, 'ownership': live_black},
                {'move': 'B19', 'order': 1, 'visits': 80, 'scoreLead': -31.0, 'ownership': dead_black},
            ]}
        with patch.object(engine, '_run_query', side_effect=run):
            move = engine.choose_move(s)
        self.assertEqual(move, {'x': 1, 'y': 0})

    def test_server_sandbox_validation_preserves_history_and_rejects_dead_stones(self):
        import server
        init = [[0] * 9 for _ in range(9)]
        init[1][0] = 1; init[2][0] = 2; init[1][1] = 1; init[2][1] = 2
        board = [r[:] for r in init]
        board[0][0] = 1
        checked = server._validate_sandbox_state({
            'size': 9, 'board': board, 'initial_board': init,
            'initial_player': 1, 'to_play': 2, 'moves': [{'color': 1, 'x': 0, 'y': 0}],
        })
        self.assertEqual(len(checked['moves']), 1)
        self.assertTrue(checked.get('region'))
        dead = [[0] * 9 for _ in range(9)]
        dead[0][0] = 1; dead[0][1] = 2; dead[1][0] = 2
        with self.assertRaises(ValueError):
            server._validate_sandbox_state({'size': 9, 'board': dead, 'to_play': 2})


if __name__ == '__main__':
    unittest.main()
