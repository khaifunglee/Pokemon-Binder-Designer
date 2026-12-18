import * as FileSystem from 'expo-file-system/legacy';

import { deletePickedFileCopy } from '../pickedFileCopy';

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///app/Library/Caches/',
  deleteAsync: jest.fn(),
}));

const deleteAsync = FileSystem.deleteAsync as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('deletePickedFileCopy', () => {
  it('deletes the picker copy in the cache directory', async () => {
    deleteAsync.mockResolvedValue(undefined);
    await deletePickedFileCopy('file:///app/Library/Caches/DocumentPicker/abc.csv');
    expect(deleteAsync).toHaveBeenCalledWith('file:///app/Library/Caches/DocumentPicker/abc.csv', {
      idempotent: true,
    });
  });

  it('deletes a picked backup copy the same way', async () => {
    deleteAsync.mockResolvedValue(undefined);
    await deletePickedFileCopy('file:///app/Library/Caches/DocumentPicker/backup.json');
    expect(deleteAsync).toHaveBeenCalledTimes(1);
  });

  it('never deletes a file outside the cache directory', async () => {
    await deletePickedFileCopy('file:///Users/me/Documents/collection.csv');
    await deletePickedFileCopy('file:///app/Library/Caches/../Documents/collection.csv');
    await deletePickedFileCopy('file:///app/Library/Caches/%2e%2e/Documents/collection.csv');
    expect(deleteAsync).not.toHaveBeenCalled();
  });

  it('never deletes the cache directory itself', async () => {
    await deletePickedFileCopy('file:///app/Library/Caches/');
    await deletePickedFileCopy('file:///app/Library/Caches//');
    await deletePickedFileCopy('file:///app/Library/Caches/.');
    await deletePickedFileCopy('file:///app/Library/Caches/./');
    await deletePickedFileCopy('file:///app/Library/Caches/%2e');
    expect(deleteAsync).not.toHaveBeenCalled();
  });

  it('does not throw when the delete fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    deleteAsync.mockRejectedValue(new Error('EACCES /app/Library/Caches/x.csv'));
    await expect(
      deletePickedFileCopy('file:///app/Library/Caches/DocumentPicker/abc.csv'),
    ).resolves.toBeUndefined();
    // Logged by class name only: the message holds a local path.
    expect(warn).toHaveBeenCalledWith('Could not delete the picked file copy', 'Error');
    warn.mockRestore();
  });
});
