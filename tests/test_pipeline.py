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
            patch.object(daily,'portfolio_reference_data',return_value={'1':None,'7':None,'30':None}), \
            patch.object(daily.requests,'post',side_effect=requests.ReadTimeout()), \
            patch.dict(os.environ, {'OPENAI_API_KEY': 'test-only'}):
            daily.main()
            report=json.loads((Path(folder)/'latest.json').read_text())
            self.assertEqual(report['analysis_status'],'unavailable')
            self.assertEqual(report['schema_version'],7)
            self.assertEqual(report['news']['status'],'unavailable')
            self.assertEqual(report['news']['stories'],[])
            self.assertEqual(len(report['markets']),3)
            self.assertEqual(report['markets'][0]['risk']['score'],20)
            self.assertEqual(len(list(Path(folder).glob('*.json'))),2)


class NewsTests(unittest.TestCase):
    now = datetime(2026, 12, 29, 12, tzinfo=timezone.utc)

    def story(self, n=1, **overrides):
        return dict(headline=f'Story {n}', source='Test News', published_date='2026-12-29',
                    url=f'https://news.example.com/article/{n}', summary='A factual summary.',
                    impact='neutral', impact_reason='The effect is uncertain.', assets=['ETH']) | overrides

    def response(self, stories, urls):
        return {'status': 'completed', 'output': [
            {'type': 'web_search_call', 'status': 'completed', 'action': {'sources': [{'url': url} for url in urls]}},
            {'type': 'message', 'content': [{'type': 'output_text', 'text': json.dumps({'stories': stories})}]}
        ]}

    def test_source_links_dates_duplicates_and_maximum(self):
        valid = [self.story(n) for n in range(1, 5)]
        candidates = [self.story(20), self.story(21, published_date='2026-12-22'),
                      self.story(22, published_date='2026-12-30'),
                      self.story(23, url='javascript:alert(1)'), self.story(24, impact='buy'),
                      valid[0], valid[0], *valid[1:]]
        urls = [s['url'] for s in candidates if s != candidates[0]]
        stories = daily.parse_market_news(self.response(candidates, urls), self.now)
        self.assertEqual([s['headline'] for s in stories], ['Story 1', 'Story 2', 'Story 3'])

    def test_tracking_query_normalization_and_recent_fallback(self):
        story = self.story(published_date='2026-12-24')
        url = story['url'] + '?utm_source=chatgpt.com'
        result = daily.parse_market_news(self.response([story], [url]), self.now)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]['url'], url)

    def test_rejects_unsourced_and_requires_search(self):
        self.assertEqual(daily.parse_market_news(self.response([self.story()], []), self.now), [])
        result = self.response([self.story()], [self.story()['url']])
        result['output'].pop(0)
        with self.assertRaises(ValueError):
            daily.parse_market_news(result, self.now)

    @patch.dict(os.environ, {'OPENAI_API_KEY': 'test-only'})
    @patch.object(daily.requests, 'post')
    def test_news_request_bounded_and_linked(self, post):
        story = self.story()
        post.return_value.json.return_value = self.response([story], [story['url']])
        result = daily.market_news(self.now)
        self.assertEqual(result['status'], 'available')
        self.assertEqual(result['stories'][0]['url'], story['url'])
        post.assert_called_once()
        self.assertEqual(post.call_args.kwargs['timeout'], (10, 180))
        self.assertEqual(post.call_args.kwargs['json']['max_tool_calls'], 3)
        self.assertEqual(post.call_args.kwargs['json']['tools'][0]['type'], 'web_search')

    @patch.dict(os.environ, {'OPENAI_API_KEY': 'test-only'})
    @patch.object(daily.requests, 'post', side_effect=requests.ReadTimeout())
    def test_news_timeout_is_nonfatal_without_retry(self, post):
        result = daily.market_news(self.now)
        self.assertEqual(result['status'], 'unavailable')
        self.assertEqual(result['stories'], [])
        post.assert_called_once()


if __name__ == '__main__':
    unittest.main()
