import * as FileSystem from 'expo-file-system/legacy';

import { MAX_IMPORT_FILE_BYTES } from '../../lib/import/limits';
import { UserFacingError } from '../../lib/userFacingError';
import { readImportText } from '../importService';

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
}));

const getInfoAsync = FileSystem.getInfoAsync as jest.Mock;
const readAsStringAsync = FileSystem.readAsStringAsync as jest.Mock;

describe('readImportText', () => {
  beforeEach(() => {
    readAsStringAsync.mockResolvedValue('Name\nPikachu');
  });

  it('refuses a file the picker reports as over 5 MB without reading it', async () => {
    await expect(readImportText('file:///big.csv', MAX_IMPORT_FILE_BYTES + 1)).rejects.toThrow(
      UserFacingError,
    );
    expect(readAsStringAsync).not.toHaveBeenCalled();
    expect(getInfoAsync).not.toHaveBeenCalled();
  });

  it('checks the size on disk when the picker gives none', async () => {
    getInfoAsync.mockResolvedValue({ exists: true, size: MAX_IMPORT_FILE_BYTES + 1 });
    await expect(readImportText('file:///big.csv', undefined)).rejects.toThrow(
      'This file is too big to import (over 5 MB). Split it and import the parts.',
    );
    expect(readAsStringAsync).not.toHaveBeenCalled();
  });

  it('reads a file within the limit', async () => {
    getInfoAsync.mockResolvedValue({ exists: true, size: 100 });
    await expect(readImportText('file:///ok.csv', null)).resolves.toBe('Name\nPikachu');
    await expect(readImportText('file:///ok.csv', 100)).resolves.toBe('Name\nPikachu');
  });
});
