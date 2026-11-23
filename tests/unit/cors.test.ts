describe('CORS origin check', () => {
  const load = (corsOrigin: string) => {
    let mod: typeof import('../../src/config/cors') | undefined;
    process.env.CORS_ORIGIN = corsOrigin;
    jest.isolateModules(() => {
      mod = require('../../src/config/cors');
    });
    return mod!.isOriginAllowed;
  };

  it('allows an exact configured origin', () => {
    const isAllowed = load('https://billpro.vercel.app');
    expect(isAllowed('https://billpro.vercel.app')).toBe(true);
  });

  it('rejects look-alike domains that merely end with the configured host', () => {
    const isAllowed = load('https://billpro.vercel.app');
    expect(isAllowed('https://evil-billpro.vercel.app')).toBe(false);
    expect(isAllowed('https://evilbillpro.vercel.app')).toBe(false);
    expect(isAllowed('http://billpro.vercel.app')).toBe(false);
  });

  it('supports explicit wildcard subdomain entries with a dot boundary', () => {
    const isAllowed = load('https://*.billpro.in');
    expect(isAllowed('https://shop1.billpro.in')).toBe(true);
    expect(isAllowed('https://evilbillpro.in')).toBe(false);
    expect(isAllowed('https://billpro.in.evil.com')).toBe(false);
  });
});
