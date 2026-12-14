"""Self-conformance tests for v02. These check the tool's own contract, not hair correctness."""
import json, tempfile, threading, unittest, urllib.request, urllib.error
from pathlib import Path
import numpy as np
import server as w

# A path within the demo canvas. Used only to exercise the code path.
STROKE = [[150, 60], [156, 80], [160, 100], [162, 120], [160, 140]]


class V02(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.old = w.SESSIONS
        cls.temp = tempfile.TemporaryDirectory(prefix='selftest_', dir=w.BASE)
        w.SESSIONS = Path(cls.temp.name)
        cls.http = w.ThreadingHTTPServer(('127.0.0.1', 0), w.Handler)
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()
        cls.url = f'http://127.0.0.1:{cls.http.server_port}'
        cls.sourceHash = w.digest(w.SOURCE.read_bytes())

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        assert w.digest(w.SOURCE.read_bytes()) == cls.sourceHash, 'source image changed'
        w.SESSIONS = cls.old
        cls.temp.cleanup()

    def setUp(self):
        self.s = w.create()
        self.p = w.location(self.s['id'])
        self.s = w.read(self.p)

    def act(self, a, **d):
        w.act(self.p, self.s, a, d)

    def stroke(self, width=8):
        self.act('stroke_propose', stroke=STROKE, width=width, rawCount=57, stabilizer=45)

    def adopt(self):
        self.stroke()
        self.act('approve', candidateId=self.s['candidate']['id'])

    # --- one-stroke selection ---
    def test_stroke_mask_stays_in_outer_band_and_covers_core(self):
        self.stroke(8)
        c = self.s['candidate']
        m = w.array(self.p, c['mask']) > 0
        outer = w.band(w.resample(STROKE), 8 * 2.2) > 0
        core = w.band(w.resample(STROKE), max(1, 8 * .35)) > 0
        self.assertFalse(np.any(m & ~outer), 'mask leaked outside the outer band')
        self.assertTrue(np.all(m[core]), 'sure-hair core was dropped')
        self.assertEqual(c['root'], STROKE[0])
        self.assertEqual(c['rootSource'], 'stroke_start')
        self.assertEqual(c['tip'], STROKE[-1])

    def test_root_is_provisional_and_editable(self):
        self.stroke()
        c = self.s['candidate']
        self.act('edit_candidate', entryId=c['entryId'], root=[151.5, 58])
        c = self.s['candidate']
        self.assertEqual(c['root'], [151.5, 58.0])
        self.assertEqual(c['rootSource'], 'user')
        self.assertEqual(c['rootCoords']['sheet'], [151.5+w.RECT[0], 58.0+w.RECT[1]])

    def test_coords_three_forms(self):
        self.stroke()
        rc = self.s['candidate']['rootCoords']
        self.assertEqual(rc['crop'], STROKE[0])
        self.assertEqual(rc['sheet'], [STROKE[0][0] + w.RECT[0], STROKE[0][1] + w.RECT[1]])
        self.assertAlmostEqual(rc['normalized'][0], STROKE[0][0] / w.W, places=4)
        ids = [t['id'] for t in w.TRANSFORMS]
        self.assertEqual(ids, ['crop_to_source'])
        self.assertEqual(w.TRANSFORMS[0]['offset'],list(w.RECT[:2]))

    def test_measured_is_measured_only(self):
        self.stroke()
        m = self.s['candidate']['measured']
        self.assertEqual(m['areaPx'], int((w.array(self.p, self.s['candidate']['mask']) > 0).sum()))
        for banned in ('sway', 'hidden', 'effort', 'failure', 'predict', 'swayPx', 'hiddenAreaPx'):
            self.assertNotIn(banned, m)
        self.assertIn('予測ではない', m['note'])

    def test_too_short_or_bad_width_rejected(self):
        with self.assertRaises(ValueError):
            self.act('stroke_propose', stroke=[[10, 10], [11, 10]], width=8)
        with self.assertRaises(ValueError):
            self.act('stroke_propose', stroke=STROKE, width=0)
        self.assertIsNone(self.s['candidate'])

    def test_second_proposal_blocked_while_selected(self):
        self.stroke()
        with self.assertRaises(ValueError):
            self.stroke()

    # --- approval boundary (inherited) ---
    def test_nothing_cut_before_approval(self):
        b = self.s['base']
        self.stroke()
        self.assertEqual(self.s['base'], b)
        self.assertEqual(self.s['parts'], [])

    def test_cut_recomposes_exactly(self):
        self.adopt()
        base = w.array(self.p, self.s['base'])
        part = w.array(self.p, self.s['parts'][0]['rgbaAsset'])
        out = base.copy()
        m = part[:, :, 3] > 0
        out[m] = part[m]
        self.assertTrue(np.array_equal(out, w.ORIGINAL))

    def test_fill_outside_hole_unchanged(self):
        self.adopt()
        before = w.array(self.p, self.s['base'])
        self.act('fill')
        f = self.s['fill']
        after = w.array(self.p, f['after'])
        hole = w.array(self.p, f['holeMask']) > 0
        self.assertTrue(np.array_equal(after[~hole], before[~hole]))
        self.act('keep_hole')
        self.assertIsNone(self.s['fill'])

    # --- judgments ---
    def test_decisions_are_fixed_values_and_separate_from_deselect(self):
        self.stroke()
        eid = self.s['candidate']['entryId']
        self.act('clear_selection')
        c = w.entry(self.s, eid)
        self.assertEqual(c['state'], 'candidate')            # deselect is not a judgment
        self.assertIsNone(c['decision'])
        self.act('select_candidate', entryId=eid)
        with self.assertRaises(ValueError):
            self.act('decide', entryId=eid, decision='reject')   # only fixed values
        self.act('decide', entryId=eid, decision='not_hair')
        c = w.entry(self.s, eid)
        self.assertEqual((c['state'], c['decision']), ('not_hair', 'not_hair'))
        self.assertIsNone(self.s['candidate'])

    def test_not_hair_is_restorable_with_history(self):
        self.stroke()
        eid = self.s['candidate']['entryId']
        self.act('decide', entryId=eid, decision='not_hair')
        self.act('restore_decision', entryId=eid)
        c = w.entry(self.s, eid)
        self.assertEqual(c['state'], 'candidate')
        self.assertEqual([h['decision'] for h in c['decisionHistory']], ['not_hair', 'restored'])
        events = (self.p / 'events.jsonl').read_text(encoding='utf8')
        self.assertIn('candidate_decided', events)
        self.assertIn('decision_restored', events)

    def test_not_now_and_not_hair_distinct(self):
        self.stroke()
        a = self.s['candidate']['entryId']
        self.act('decide', entryId=a, decision='not_now')
        self.act('stroke_propose', stroke=[[60, 60], [58, 90], [55, 120]], width=8)
        b = self.s['candidate']['entryId']
        self.act('decide', entryId=b, decision='not_hair')
        self.assertEqual(w.entry(self.s, a)['state'], 'not_now')
        self.assertEqual(w.entry(self.s, b)['state'], 'not_hair')

    # --- membership vs draw order ---
    def test_reorder_changes_draw_order_only(self):
        self.adopt()
        self.act('keep_hole')
        self.act('stroke_propose', stroke=[[60, 60], [58, 90], [55, 120]], width=8, belongsTo='前髪')
        self.act('approve', candidateId=self.s['candidate']['id'])
        a, b = self.s['parts']
        before = {x['id']: x['belongsTo'] for x in self.s['parts']}
        self.act('reorder', order=[b['id'], a['id']])
        after = {x['id']: (x['belongsTo'], x['drawOrder']) for x in self.s['parts']}
        self.assertEqual(after[a['id']], (before[a['id']], 1))
        self.assertEqual(after[b['id']], (before[b['id']], 0))
        with self.assertRaises(ValueError):
            self.act('reorder', order=[a['id']])

    def test_group_must_be_known(self):
        with self.assertRaises(ValueError):
            self.act('stroke_propose', stroke=STROKE, width=8, belongsTo='勝手な所属')

    def test_undo_redo_roundtrip(self):
        self.adopt()
        self.act('undo')
        self.act('undo')
        self.assertIsNone(self.s['candidate'])
        self.assertEqual(self.s['parts'], [])
        self.act('redo')
        self.assertIsNotNone(self.s['candidate'])

    # --- http boundary (inherited) ---
    def test_http_rejects_foreign_origin_and_missing_token(self):
        body = json.dumps(dict(sid=self.s['id'], action='clear_selection')).encode()
        for headers in ({'Content-Type': 'application/json'},
                        {'Content-Type': 'application/json', 'X-Workbench-Token': w.TOKEN, 'Origin': 'http://evil.example'}):
            req = urllib.request.Request(self.url + '/action', body, headers)
            with self.assertRaises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(req, timeout=10)
            self.assertEqual(e.exception.code, 403)

    def test_http_image_traversal_rejected(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(self.url + f'/image?sid={self.s["id"]}&name=..%2Fserver.py', timeout=10)
        self.assertEqual(e.exception.code, 400)

    def test_unresolved_hole_blocks_next_part(self):
        self.adopt()
        before=self.s['fill'].copy()
        with self.assertRaises(ValueError):
            self.stroke()
        self.assertEqual(self.s['fill'],before)

    def test_source_crop_change_rejected_on_resume(self):
        self.s['source']=dict(self.s['source'],cropRect=[1,0,221,265])
        w.write(self.p,self.s)
        with self.assertRaises(ValueError):
            w.read(self.p)

    def test_generic_not_target_decision(self):
        self.stroke()
        eid=self.s['candidate']['entryId']
        self.act('decide',entryId=eid,decision='not_target')
        self.assertEqual(w.entry(self.s,eid)['decision'],'not_target')
        self.act('restore_decision',entryId=eid)
        self.assertEqual(w.entry(self.s,eid)['state'],'candidate')

    def test_json_array_rejected_without_server_crash(self):
        req=urllib.request.Request(self.url+'/action',b'[]',{'Content-Type':'application/json','X-Workbench-Token':w.TOKEN})
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(req,timeout=10)
        self.assertEqual(e.exception.code,400)


if __name__ == '__main__':
    r = unittest.main(exit=False, verbosity=1).result
    out = dict(run=r.testsRun, failures=len(r.failures), errors=len(r.errors),
               kind='self_conformance（道具自身の契約。髪の正しさの検査ではない）')
    Path(__file__).with_name('test_results.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf8')
    print(out)
    raise SystemExit(not r.wasSuccessful())
