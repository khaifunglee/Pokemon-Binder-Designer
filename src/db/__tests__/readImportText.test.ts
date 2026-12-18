import * as FileSystem from 'expo-file-system/legacy';

import { MAX_IMPORT_FILE_BYTES } from '../../lib/import/limits';
import { UserFacingError } from '../../lib/userFacingError';
import { deletePickedFileCopy, readImportText } from '../importService';

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///app/Library/Caches/',
  getInfoAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));

const getInfoAsync = FileSystem.getInfoAsync as jest.Mock;
const readAsStringAsync = FileSystem.readAsStringAsync as jest.Mock;
const deleteAsync = FileSystem.deleteAsync as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('readImportText', () => {
  beforeEach(() => {
    readAsStringAsync.mockResolvedValue('Name\nPikachu');
  });

  it('refuses a file over 5 MB on disk without reading it', async () => {
    getInfoAsync.mockResolvedValue({ exists: true, size: MAX_IMPORT_FILE_BYTES + 1 });
    await expect(readImportText('file:///big.csv')).rejects.toThrow(UserFacingError);
    await expect(readImportText('file:///big.csv')).rejects.toThrow(
      'This file is too big to import (over 5 MB). Split it and import the parts.',
    );
    expect(readAsStringAsync).not.toHaveBeenCalled();
  });

  it('checks the size on disk, whatever size the picker reported', async () => {
    getInfoAsync.mockResolvedValue({ exists: true, size: MAX_IMPORT_FILE_BYTES + 1 });
    // The picker's size is the caller's claim; only the copy on disk is read.
    await expect(readImportText('file:///big.csv')).rejects.toThrow(UserFacingError);
    expect(getInfoAsync).toHaveBeenCalledWith('file:///big.csv');
  });

  it('reads a file within the limit', async () => {
    getInfoAsync.mockResolvedValue({ exists: true, size: 100 });
    await expect(readImportText('file:///ok.csv')).resolves.toBe('Name\nPikachu');
  });
});

describe('deletePickedFileCopy', () => {
  it('deletes the picker copy in the cache directory', async () => {
    deleteAsync.mockResolvedValue(undefined);
    await deletePickedFileCopy('file:///app/Library/Caches/DocumentPicker/abc.csv');
    expect(deleteAsync).toHaveBeenCalledWith('file:///app/Library/Caches/DocumentPicker/abc.csv', {
      idempotent: true,
    });
  });

  it('never deletes a file outside the cache directory', async () => {
    await deletePickedFileCopy('file:///Users/me/Documents/collection.csv');
    await deletePickedFileCopy('file:///app/Library/Caches/../Documents/collection.csv');
    await deletePickedFileCopy('file:///app/Library/Caches/%2e%2e/Documents/collection.csv');
    expect(deleteAsync).not.toHaveBeenCalled();
  });

  it('does not throw when the delete fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    deleteAsync.mockRejectedValue(new Error('EACCES /app/Library/Caches/x.csv'));
    await expect(
      deletePickedFileCopy('file:///app/Library/Caches/DocumentPicker/abc.csv'),
    ).resolves.toBeUndefined();
    // Logged by class name only: the message holds a local path.
    expect(warn).toHaveBeenCalledWith('Could not delete the imported file copy', 'Error');
    warn.mockRestore();
  });
});
