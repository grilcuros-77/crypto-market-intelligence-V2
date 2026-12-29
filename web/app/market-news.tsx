export type NewsStory = {
  headline: string;
  source: string;
  published_date: string;
  url: string;
  summary: string;
  impact: 'bullish' | 'neutral' | 'bearish';
  impact_reason: string;
  assets: string[];
};

export type NewsReport = {
  status: 'available' | 'empty' | 'unavailable';
  checked_at_utc: string;
  stories: NewsStory[];
};

function safeArticleUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export default function MarketNews({ news }: { news?: NewsReport }) {
  const stories = (news?.stories ?? []).filter(story => safeArticleUrl(story.url)).slice(0, 3);
  return <section className="panel market-news" aria-labelledby="market-news-title">
    <div className="news-heading">
      <h2 id="market-news-title">Top market news</h2>
      {news && <time dateTime={news.checked_at_utc}>Checked {new Date(news.checked_at_utc).toLocaleString('en-GB', {timeZone: 'Europe/Ljubljana', dateStyle: 'medium', timeStyle: 'short'})}</time>}
    </div>
    {!news ? <p>News will appear after the next daily report.</p> :
      news.status === 'unavailable' ? <p className="news-status">News research is temporarily unavailable. The technical report is updated independently.</p> :
      !stories.length ? <p className="news-status">No suitable source-linked stories from the last seven UTC calendar days were found for this update.</p> :
      <>
        <div className="news-grid">
          {stories.map(story => <article className="news-story" key={story.url}>
            <div className="news-meta">{story.source} · <time dateTime={story.published_date}>{story.published_date}</time></div>
            <h3><a href={safeArticleUrl(story.url)!} target="_blank" rel="noopener noreferrer">{story.headline} <span aria-hidden="true">↗</span></a></h3>
            <p>{story.summary}</p>
            <div className="news-impact">
              <div><span className={`news-tone news-tone--${story.impact}`}>{story.impact === 'bullish' ? 'Potentially bullish' : story.impact === 'bearish' ? 'Potentially bearish' : 'Neutral / mixed'}</span><span className="news-assets">{story.assets.join(' · ')}</span></div>
              <p>{story.impact_reason}</p>
            </div>
          </article>)}
        </div>
        {stories.length < 3 && <p className="news-status">Only {stories.length} suitable source-linked {stories.length === 1 ? 'story' : 'stories'} found for this update.</p>}
      </>}
    <p className="news-note">AI-selected news from web search, prioritizing the last 48 hours, with a seven-UTC-calendar-day fallback. Potential impact is an interpretation, not a forecast and does not change technical risk or opportunity scores.</p>
  </section>;
}
