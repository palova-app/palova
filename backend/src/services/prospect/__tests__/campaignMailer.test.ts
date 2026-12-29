describe('campaignMailer', () => {
  const OLD = process.env;
  beforeEach(() => { jest.resetModules(); process.env = { ...OLD }; });
  afterAll(() => { process.env = OLD; });

  it('sans CAMPAIGN_SMTP_HOST, la campagne est déclarée non configurée', async () => {
    delete process.env.CAMPAIGN_SMTP_HOST;
    process.env.SMTP_HOST = 'smtp.resend.com'; // le transport de l'APPLI est là, et ne doit pas servir
    const { campaignMailerReady } = await import('../campaignMailer');
    expect(campaignMailerReady()).toBe(false);
  });

  it('sans CAMPAIGN_SMTP_HOST, sendCampaignMail refuse au lieu de retomber sur celui de l’appli', async () => {
    delete process.env.CAMPAIGN_SMTP_HOST;
    process.env.SMTP_HOST = 'smtp.resend.com';
    const { sendCampaignMail } = await import('../campaignMailer');
    await expect(sendCampaignMail({ to: 'a@b.fr', subject: 's', text: 't' }))
      .rejects.toThrow('CAMPAIGN_SMTP_NOT_CONFIGURED');
  });

  it('avec CAMPAIGN_SMTP_HOST, le transport est prêt', async () => {
    process.env.CAMPAIGN_SMTP_HOST = 'ssl0.ovh.net';
    const { campaignMailerReady } = await import('../campaignMailer');
    expect(campaignMailerReady()).toBe(true);
  });
});
