import { warnCatalogue } from '../catalogueLog';

describe('warnCatalogue', () => {
  it('logs the error class, never its message', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    warnCatalogue('set sv01 failed', new TypeError('SELECT * FROM cards WHERE id = ? [secret-param]'));
    expect(warn).toHaveBeenCalledWith('[catalogue] set sv01 failed: TypeError');
    warn.mockRestore();
  });

  it('logs just the message when there is no error', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    warnCatalogue('sync skipped');
    expect(warn).toHaveBeenCalledWith('[catalogue] sync skipped');
    warn.mockRestore();
  });
});
