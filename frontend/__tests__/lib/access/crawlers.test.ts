import { isSocialCrawler } from '@/lib/access/crawlers';

describe('isSocialCrawler', () => {
  it('reconnaît les robots d’aperçu des messageries', () => {
    for (const ua of [
      'WhatsApp/2.23.20.0 A',
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      'Twitterbot/1.0',
      'LinkedInBot/1.0 (compatible; Mozilla/5.0)',
      'TelegramBot (like TwitterBot)',
      'Mozilla/5.0 (compatible; Discordbot/2.0)',
      'Slackbot-LinkExpanding 1.0',
    ]) expect(isSocialCrawler(ua)).toBe(true);
  });

  it('insensible à la casse', () => {
    expect(isSocialCrawler('whatsapp/2.0')).toBe(true);
    expect(isSocialCrawler('FACEBOOKEXTERNALHIT/1.1')).toBe(true);
  });

  it('un vrai navigateur n’est pas un robot', () => {
    expect(isSocialCrawler('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15')).toBe(false);
    expect(isSocialCrawler('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36')).toBe(false);
  });

  it('en-tête absent → pas un robot', () => {
    expect(isSocialCrawler(null)).toBe(false);
    expect(isSocialCrawler('')).toBe(false);
  });
});
