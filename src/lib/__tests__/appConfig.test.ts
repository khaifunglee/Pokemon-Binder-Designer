import appConfig from '../../../app.json';

describe('app.json iOS permissions', () => {
  // "Save Image" in the share sheet runs inside the app, and iOS closes an app that adds to Photos
  // without this text. Expo Go has its own text, so the problem only shows in a real build.
  it('explains why a binder page is saved to Photos', () => {
    const infoPlist: Record<string, unknown> | undefined = (
      appConfig.expo.ios as { infoPlist?: Record<string, unknown> }
    ).infoPlist;
    expect(infoPlist?.NSPhotoLibraryAddUsageDescription).toEqual(expect.stringMatching(/\S/));
  });
});
