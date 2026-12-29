import os
import unittest
from unittest.mock import patch, Mock
from datetime import datetime, timezone
from pathlib import Path
import tempfile
import json

import requests
from pipeline import run_daily as daily


class ReliabilityTests(unittest.TestCase):
    @patch.dict(os.environ, {'OPENAI_API_KEY': 'test-only'})
    @patch.object(daily.time, 'sleep')
    @patch.object(daily.requests, 'post')
    def test_timeout_then_success(self, post, sleep):
        response = Mock()
        response.json.return_value = {'status': 'completed', 'output': [{'content': [{'type': 'output_text', 'text': 'Test report'}]}]}
        post.side_effect = [requests.ReadTimeout(), response]
        self.assertEqual(daily.ai_summary([], 'test'), 'Test report')
        self.assertEqual(post.call_count, 2)
        self.assertEqual(post.call_args.kwargs['timeout'], (10, 180))
        sleep.assert_called_once_with(15)

    @patch.dict(os.environ, {'OPENAI_API_KEY': 'test-only'})
    @patch.object(daily.time, 'sleep')
    @patch.object(daily.requests, 'post', side_effect=requests.ReadTimeout())
    def test_exhausted_retries(self, post, sleep):
        text, status = daily.commentary_or_fallback([], 'test')
        self.assertEqual(status, 'unavailable')
        self.assertIn('temporarily unavailable', text)
        self.assertEqual(post.call_count, 4)
        self.assertEqual([x.args[0] for x in sleep.call_args_list], [15, 30, 60])

    @patch.dict(os.environ, {'OPENAI_API_KEY': 'test-only'})
    @patch.object(daily.time, 'sleep')
    @patch.object(daily.requests, 'post')
    def test_nonretryable_http_failure(self, post, sleep):
        response = requests.Response()
        response.status_code = 429
        response._content = b'{"error":{"code":"insufficient_quota"}}'
        post.side_effect = requests.HTTPError(response=response)
        self.assertEqual(daily.commentary_or_fallback([], 'test')[1], 'unavailable')
        self.assertEqual(post.call_count, 1)
        sleep.assert_not_called()

    def test_history_selection(self):
        now = 1800000000
        points = [
            [(now - 86400 - 3600)*1000, 100],
            [(now - 86400 + 1)*1000, 999],
            [(now - 7*86400 - 7201)*1000, 50],
            [(now - 30*86400)*1000, 80],
        ]
        refs = daily.eur_reference_prices(points, now)
        self.assertEqual(refs['1']['price_eur'], 100)
        self.assertIsNone(refs['7'])
        self.assertEqual(refs['30']['price_eur'], 80)

    def test_main_saves_report_when_commentary_fails(self):
        with tempfile.TemporaryDirectory() as folder, \
            patch.object(daily, 'REPORT_DIR', Path(folder)), \
            patch.object(daily,'get_json',return_value={}), \
            patch.object(daily,'market_snapshot',side_effect=lambda coin,symbol,*args: {'symbol':symbol,'price_eur':100,'risk':{'score':20}}), \
            patch.object(daily,'ai_summary',side_effect=requests.ReadTimeout()), \
            patch.object(daily,'portfolio_reference_data',return_value={'1':None,'7':None,'30':None}):
            daily.main()
            report=json.loads((Path(folder)/'latest.json').read_text())
            self.assertEqual(report['analysis_status'],'unavailable')
            self.assertEqual(report['schema_version'],6)
            self.assertEqual(len(report['markets']),3)
            self.assertEqual(report['markets'][0]['risk']['score'],20)
            self.assertEqual(len(list(Path(folder).glob('*.json'))),2)


if __name__ == '__main__':
    unittest.main()
