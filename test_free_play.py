import copy
import unittest
from unittest.mock import patch

import server
import test_profiles
from free_play import count_area, free_play_award, free_play_for, score_position, score_with_dead, verify_score


def completed(winner='black', identity='one'):
    state=server.blank(0,'free',9)
    state['match']={'id':identity,'mode':'two_player','black':{'type':'human','profile_id':'parent'},'white':{'type':'human','profile_id':'child'}}
    state['match_id']=identity
    for i in range(6):
        server.move(state,i,0)
        server.move(state,i,8)
    server.finish_match(state,{'type':'propose_result','winner':winner},'parent')
    server.finish_match(state,{'type':'confirm_result'},'child')
    return state


class FreePlayTest(unittest.TestCase):
    def test_outcomes_levels_legacy_duplicates_and_conflicting_records(self):
        states=[completed('black','win'),completed('draw','draw'),completed('white','loss')]
        before=copy.deepcopy(states)
        result=free_play_for(states,'parent',states[-1])
        self.assertEqual([free_play_award(state,'parent')['points'] for state in states],[13,11,10])
        self.assertEqual((result['xp'],result['level'],result['level_xp'],result['xp_to_next']),(34,2,4,26))
        self.assertEqual(result['settled_matches'],3)
        self.assertEqual(free_play_for(states+states,'parent'),free_play_for(states,'parent'))
        conflicting=copy.deepcopy(states[0]);conflicting['match']['result']['winner']='white'
        self.assertEqual(free_play_for([states[0],conflicting],'parent')['xp'],0)
        self.assertEqual(free_play_for([],'parent',states[0])['current_match']['status'],'ineligible')
        self.assertEqual(states,before)

    def test_invalid_short_teaching_and_pass_only_evidence_skips_points(self):
        base=completed()
        for extra in ({'mode':'lesson'},{'ended':False},{'moves':base['moves'][:10]},{'moves':[dict(color=m['color'],**{'pass':True}) for m in base['moves']]}):
            state=copy.deepcopy(base);state.update(extra)
            self.assertNotEqual((free_play_award(state,'parent') or {}).get('status'),'awarded')
        for extra in ({'confirmed_by':['parent']},{'confirmed_by':['parent','parent']},{'confirmed_at':'unknown'}):
            state=copy.deepcopy(base);state['match']['result'].update(extra)
            self.assertEqual(free_play_award(state,'parent')['points'],0)
        self.assertIsNone(free_play_award(base,'outsider'))

    def test_area_uses_standing_stones_neutral_points_edges_and_white_komi(self):
        board=server.blank(0,'free',9)['board']
        self.assertEqual(count_area(board)['white_total'],7.5)
        board[0][1]=board[1][0]=1;board[8][8]=2
        self.assertEqual((count_area(board)['black_area'],count_area(board)['white_area']),(3,1))
        board[0][0]=2
        self.assertEqual(count_area(board)['white_area'],2)
        with self.assertRaises(ValueError):count_area([[0]])

    def test_explicit_two_player_confirmation_preserves_pass_turn_and_first_requester(self):
        state=completed()
        state['match'].pop('result')
        state['ended']=False
        state['moves'].append(dict(color=1,**{'pass':True}))
        state.update(passes=1,to_play=2,move_number=len(state['moves']))
        before=copy.deepcopy(state)
        server.finish_match(state,dict(type='count_score'),'parent')
        server.finish_match(state,dict(type='count_score'),'child')
        self.assertEqual(state['match']['result_proposal']['confirmed_by'],['parent'])
        with self.assertRaises(ValueError):
            server.finish_match(state,dict(type='confirm_result'),'parent')
        server.finish_match(state,dict(type='continue_match'),'child')
        self.assertEqual(state['passes'],1)
        self.assertEqual(state['moves'],before['moves'])
        self.assertEqual(state['to_play'],before['to_play'])
        server.finish_match(state,dict(type='count_score'),'parent')
        server.finish_match(state,dict(type='confirm_result'),'child')
        self.assertEqual(free_play_award(state,'parent')['status'],'awarded')
        state['match'].pop('score_request')
        self.assertEqual(free_play_award(state,'parent')['points'],0)


class FreePlayHTTPTest(unittest.TestCase):
    def setUp(self):
        test_profiles.ProfilesHTTPTest.setUp(self)
        self.engine_patch=patch('engine.analyze',side_effect=RuntimeError('test unavailable'))
        self.engine_patch.start()
        self.addCleanup(self.engine_patch.stop)

    tearDown=test_profiles.ProfilesHTTPTest.tearDown
    request=test_profiles.ProfilesHTTPTest.request
    state=test_profiles.ProfilesHTTPTest.state
    action=test_profiles.ProfilesHTTPTest.action

    def six_moves(self):
        for i in range(6):
            self.action('play',x=i,y=0)
            self.action('play',x=i,y=8)

    def test_shared_confirmed_game_survives_undo_resume_and_reload_once(self):
        s=self.action('new',match_mode='two_player');identity=s['match_id']
        self.six_moves();self.action('undo');self.action('play',x=5,y=8)
        s=self.action('propose_result',winner='black')
        self.assertEqual(s['rating']['free_play']['xp'],0)
        self.assertEqual(self.request('POST','/api/action',{'type':'confirm_result','revision':s['revision']})[0],400)
        self.action('switch_profile',profile_id='child');self.action('resume_match',match_id=identity)
        s=self.action('confirm_result')
        self.assertEqual(s['rating']['free_play']['xp'],10)
        self.action('switch_profile',profile_id='parent');s=self.action('resume_match',match_id=identity)
        self.assertEqual(s['rating']['free_play']['xp'],13)
        for action in ('undo','resign','confirm_result','continue_match'):
            self.assertEqual(self.request('POST','/api/action',{'type':action,'revision':s['revision']})[0],400)
        server.STORE=server.load_store();server.STATE=server.active_state(server.STORE)
        self.assertEqual(self.state()['rating']['free_play']['xp'],13)

    def test_resignation_is_immediate_but_zero_move_resignation_cannot_earn(self):
        self.action('new',match_mode='two_player');s=self.action('resign')
        self.assertEqual(s['match']['result']['winner'],'white')
        self.assertEqual(s['rating']['free_play']['xp'],0)
        self.action('new',match_mode='two_player');self.six_moves();s=self.action('resign')
        self.assertEqual(s['rating']['free_play']['xp'],10)
        self.assertEqual(s['rating']['free_play']['current_match']['outcome'],'loss')

    def test_normal_human_ai_area_preview_continue_and_server_confirm(self):
        self.action('new',match_mode='human_ai',human_color=1)
        for i,(x,y) in enumerate(((3,0),(3,1),(3,2),(3,3),(2,3),(1,3),(0,3))):
            self.action('play',x=x,y=y)
            with patch('engine.choose_move',return_value={'x':i,'y':8}):self.action('ai_move')
        self.action('pass')
        with patch('engine.choose_move',return_value={'pass':True}):s=self.action('ai_move')
        self.assertTrue(s['ended']);s=self.action('count_score')
        self.assertEqual(s['match']['score_proposal']['winner'],'black')
        self.assertEqual(s['rating']['free_play']['xp'],0)
        s=self.action('continue_match');self.assertFalse(s['ended'])
        self.assertNotIn('score_proposal',s['match'])
        self.action('pass')
        with patch('engine.choose_move',return_value={'pass':True}):self.action('ai_move')
        self.action('count_score');s=self.action('confirm_score',winner='white')
        self.assertEqual(s['match']['result']['winner'],'black')
        self.assertEqual(s['match']['result']['reason'],'area_confirmed')
        self.assertEqual(s['rating']['free_play']['xp'],13)
        self.assertEqual(self.request('POST','/api/action',{'type':'confirm_score','revision':s['revision']})[0],400)

    def test_explicit_finish_resume_and_confirm_without_passes(self):
        self.action('new',match_mode='human_ai',human_color=1)
        for i in range(6):
            self.action('play',x=i,y=0)
            with patch('engine.choose_move',return_value={'x':i,'y':8}):
                self.action('ai_move')
        before=self.state()
        preview=self.action('count_score')
        self.assertTrue(preview['ended'])
        self.assertEqual(preview['moves'],before['moves'])
        self.assertEqual(preview['passes'],0)
        self.assertEqual(preview['rating']['free_play']['xp'],0)
        recent=next(row for row in preview['recent_matches'] if row['id']==preview['match']['id'])
        self.assertTrue(recent['awaiting_score'])
        self.assertIsNone(recent['result'])
        self.assertNotIn('state',recent)
        resumed=self.action('continue_match')
        self.assertEqual(resumed['to_play'],before['to_play'])
        self.assertEqual(resumed['moves'],before['moves'])
        self.assertNotIn('score_request',resumed['match'])
        self.action('count_score')
        confirmed=self.action('confirm_score')
        self.assertEqual(confirmed['rating']['free_play']['xp'],10)
        recent=next(row for row in confirmed['recent_matches'] if row['id']==confirmed['match']['id'])
        self.assertFalse(recent['awaiting_score'])
        self.assertEqual(recent['result'],confirmed['match']['result'])
        self.assertEqual(confirmed['moves'],before['moves'])
        changed=copy.deepcopy(confirmed)
        changed['match']['score_request']['move_number']-=1
        self.assertEqual(free_play_award(changed,'parent')['points'],0)
        self.assertEqual(free_play_for([confirmed,confirmed],'parent')['settled_matches'],1)


if __name__=='__main__':unittest.main()
